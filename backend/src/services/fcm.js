// Android app notifications through Firebase Cloud Messaging (HTTP v1 API).
// Needs the Firebase service-account JSON (Admin → Settings → Push, or the
// FCM_SERVICE_ACCOUNT variable). No extra SDK: an OAuth token is minted from
// the service account with `jose`, cached for 50 minutes.
import { SignJWT, importPKCS8 } from 'jose';
import { logger } from '../lib/logger.js';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/identitytoolkit';
let cached = { key: '', token: '', exp: 0 };

/** Parses the service account (raw JSON or base64 of it). Returns null when unusable. */
export function parseServiceAccount(raw) {
  if (!raw) return null;
  let text = String(raw).trim();
  if (!text.startsWith('{')) {
    try {
      text = Buffer.from(text, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }
  try {
    const sa = JSON.parse(text);
    if (!sa.client_email || !sa.private_key || !sa.project_id) return null;
    return { ...sa, private_key: sa.private_key.replace(/\\n/g, '\n') };
  } catch {
    return null;
  }
}

async function accessToken(sa) {
  const key = `${sa.client_email}|${sa.private_key_id ?? ''}`;
  if (cached.key === key && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT', ...(sa.private_key_id ? { kid: sa.private_key_id } : {}) })
    .setIssuer(sa.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(await importPKCS8(sa.private_key, 'RS256'));
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`FCM auth failed (${res.status}): ${body.error_description ?? body.error ?? 'unknown'}`);
  cached = { key, token: body.access_token, exp: Date.now() + Math.min(body.expires_in ?? 3600, 3000) * 1000 };
  return cached.token;
}

/**
 * Sends one notification to one device.
 * @returns {'sent' | 'invalid' | 'failed'} 'invalid' means the token is dead and should be deleted.
 */
export async function sendFcm(rawServiceAccount, deviceToken, { title, body, url }) {
  const sa = parseServiceAccount(rawServiceAccount);
  if (!sa) return 'failed';
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: { title, body },
          data: { url: url ?? '/' },
          android: {
            priority: 'HIGH',
            ttl: '3600s',
            notification: { channel_id: 'foundback_updates', icon: 'ic_stat_foundback', color: '#0F4C4F', default_sound: true },
          },
        },
      }),
    });
    if (res.ok) return 'sent';
    const err = await res.json().catch(() => ({}));
    const status = err?.error?.status;
    const fcmCode = err?.error?.details?.find?.((d) => d.errorCode)?.errorCode;
    if (res.status === 404 || fcmCode === 'UNREGISTERED' || (status === 'INVALID_ARGUMENT' && /token/i.test(err?.error?.message ?? ''))) return 'invalid';
    logger.warn({ status: res.status, fcmStatus: status, fcmCode }, 'FCM send failed');
    return 'failed';
  } catch (err) {
    logger.warn({ err }, 'FCM send error');
    return 'failed';
  }
}

/**
 * Deletes a user's Firebase Authentication record (account deletion). Uses the
 * same service account as push; the Firebase Admin SDK service account may
 * manage users. Returns false when it can't (no key, or Firebase refused).
 */
export async function deleteFirebaseUser(rawServiceAccount, uid) {
  const sa = parseServiceAccount(rawServiceAccount);
  if (!sa || !uid) return false;
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/accounts:delete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: uid }),
    });
    if (res.ok) return true;
    const err = await res.json().catch(() => ({}));
    if (/USER_NOT_FOUND/.test(err?.error?.message ?? '')) return true;
    logger.warn({ status: res.status, msg: err?.error?.message }, 'Firebase user delete failed');
    return false;
  } catch (err) {
    logger.warn({ err }, 'Firebase user delete error');
    return false;
  }
}
