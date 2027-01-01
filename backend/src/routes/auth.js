// /api/auth — Firebase sign-in (Google / email), refresh rotation, logout.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { isSupportedLanguage, textDirFor } from '../data/languages.js';
import { audit } from '../lib/audit.js';
import { badRequest, forbidden } from '../lib/errors.js';
import { validate } from '../lib/validate.js';
import { authLimiter, refreshLimiter } from '../middleware/rateLimit.js';
import { verifyFirebaseToken } from '../services/firebase.js';
import {
  clearRefreshCookie,
  deliverRefresh,
  issueSession,
  readRefreshToken,
  revokeRefreshFamily,
  rotateRefreshToken,
} from '../services/tokens.js';
import { loadUser, serializeMe } from '../services/users.js';
import { settings } from '../services/settings.js';
import { logger } from '../lib/logger.js';
import { sendStaffReset } from './adminAuth.js';

export const authRouter = Router();

const language = z
  .string()
  .optional()
  .transform((l) => (l && isSupportedLanguage(l) ? l : 'en'));

async function respondWithSession(req, res, userId, status = 200) {
  const user = await loadUser(userId);
  if (user.status === 'banned') throw forbidden('ACCOUNT_BANNED', 'This account has been suspended.');
  const { accessToken, refresh } = await issueSession(user, req);
  const extra = deliverRefresh(req, res, refresh);
  res.status(status).json({ accessToken, ...extra, user: await serializeMe(user) });
}

/** Staff accounts with a password must use /admin/login (password + 2-step code). */
function assertNotStaff(user) {
  if (user && ['admin', 'moderator'].includes(user.role) && user.password_hash) {
    throw forbidden('STAFF_LOGIN_REQUIRED', 'Staff accounts sign in at /admin/login.');
  }
}

// Firebase Authentication (Google or email + password). The web app signs in
// with Firebase, then sends the Firebase ID token here; we verify it and start
// our own session (short access token + rotating refresh cookie).
authRouter.post(
  '/firebase',
  authLimiter,
  validate({ body: z.object({ idToken: z.string().min(20).max(4096), language }) }),
  async (req, res) => {
    const s = await settings();
    if (!s.firebase_project_id) throw badRequest('SIGNIN_NOT_CONFIGURED', 'Sign-in is not set up yet.');
    const fb = await verifyFirebaseToken(req.body.idToken, s.firebase_project_id);

    const isGoogle = fb.provider === 'google.com';
    const isPassword = fb.provider === 'password';
    if (!isGoogle && !isPassword) throw badRequest('PROVIDER_NOT_ALLOWED', 'Please sign in with Google or email.');
    if (isGoogle && !s.google_signin_enabled) throw badRequest('GOOGLE_DISABLED', 'Google sign-in is turned off.');
    if (isPassword && !s.email_signin_enabled) throw badRequest('EMAIL_SIGNIN_DISABLED', 'Email sign-in is turned off. Please use Google.');
    if (!fb.email) throw badRequest('EMAIL_REQUIRED', 'Your account needs an email address.');
    if (!fb.emailVerified) throw forbidden('EMAIL_NOT_VERIFIED', 'Please verify your email address first.');

    const cols = 'id, status, role, password_hash, firebase_uid';
    let found = (await query(`SELECT ${cols} FROM users WHERE firebase_uid = $1`, [fb.uid])).rows[0];
    if (!found) {
      // Same verified mailbox = same person, so link an existing account.
      found = (await query(`SELECT ${cols} FROM users WHERE email = $1`, [fb.email])).rows[0];
      if (found && found.firebase_uid && found.firebase_uid !== fb.uid) {
        throw forbidden('ACCOUNT_CONFLICT', 'This email is linked to a different sign-in. Please contact support.');
      }
    }
    // A deleted account is gone: signing in again starts a brand-new account.
    if (found?.status === 'deleted') {
      await query('UPDATE users SET firebase_uid = NULL, email = NULL WHERE id = $1', [found.id]);
      found = undefined;
    }
    assertNotStaff(found);

    let userId = found?.id;
    let created = false;
    if (!userId) {
      if (!s.registration_open) throw forbidden('REGISTRATION_CLOSED', 'New sign-ups are paused. Please try again later.');
      const { rows } = await query(
        `INSERT INTO users (firebase_uid, email, email_verified, email_verified_at, display_name, language, text_dir, auth_provider)
         VALUES ($1,$2,true,now(),$3,$4,$5,$6) RETURNING id`,
        [fb.uid, fb.email, fb.name ? fb.name.slice(0, 40) : null, req.body.language, textDirFor(req.body.language), fb.provider],
      );
      userId = rows[0].id;
      created = true;
    } else {
      await query(
        `UPDATE users SET firebase_uid = $2, email = $3, email_verified = true, auth_provider = $4,
                email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1`,
        [userId, fb.uid, fb.email, fb.provider],
      );
    }
    await audit({ actorId: userId, action: `auth.${created ? 'signup' : 'signin'}_${isGoogle ? 'google' : 'email'}`, ip: req.ip });
    await respondWithSession(req, res, userId, created ? 201 : 200);
  },
);

// Forgotten password. Members reset through Firebase (the web app asks Firebase directly); staff passwords are ours,
// so this sends their link. The answer is the same for every address.
authRouter.post(
  '/forgot',
  authLimiter,
  validate({ body: z.object({ email: z.string().trim().toLowerCase().email().max(200) }) }),
  async (req, res) => {
    // Not awaited: the time it takes must not tell whether the address is a staff account.
    sendStaffReset(req.body.email, req.ip).catch((err) => logger.error({ err: err.message }, 'staff reset email failed'));
    res.json({ ok: true });
  },
);

// Rotate the refresh cookie and return a fresh access token.
authRouter.post('/refresh', refreshLimiter, async (req, res) => {
  try {
    const { user, accessToken, refresh } = await rotateRefreshToken(readRefreshToken(req), req);
    const extra = deliverRefresh(req, res, refresh);
    res.json({ accessToken, ...extra, user: await serializeMe(await loadUser(user.id)) });
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
});

authRouter.post('/logout', async (req, res) => {
  await revokeRefreshFamily(readRefreshToken(req));
  clearRefreshCookie(res);
  res.status(204).end();
});

