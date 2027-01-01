// Forgotten staff password and the Command Center's admin key.
import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { pool, query } from '../src/db/pool.js';
import { hashPassword } from '../src/lib/password.js';
import { adminKeyOk } from '../src/lib/adminKey.js';
import { sendStaffReset } from '../src/routes/adminAuth.js';
import { app, onboardedUser } from './helpers.js';

const email = `staff-${Date.now()}@test.foundback.invalid`;
const OLD = 'Old-Pass#2026x';
const NEW = 'New-Pass#2026y';
afterAll(() => pool.end());

describe('staff password reset', () => {
  it('works once, only with a strong password', async () => {
    await query(`INSERT INTO users (email, email_verified, display_name, role, password_hash, language, text_dir, onboarding_completed_at) VALUES ($1, true, 'Staff', 'admin', $2, 'en', 'ltr', now())`, [email, await hashPassword(OLD)]);
    const token = await sendStaffReset(email, '127.0.0.1');
    expect(token).toBeTruthy();
    const reset = (password, t = token) => request(app).post('/api/auth/admin/reset').send({ token: t, password });
    expect((await reset('weak')).body.error.code).toBe('PASSWORD_WEAK');
    expect((await reset(NEW, `${token}x`)).body.error.code).toBe('RESET_EXPIRED');
    await reset(NEW).expect(200);
    expect((await reset(OLD)).body.error.code).toBe('RESET_EXPIRED');
    await request(app).post('/api/auth/admin/login').send({ email, password: OLD }).expect(401);
    await request(app).post('/api/auth/admin/login').send({ email, password: NEW }).expect(200);
  });

  it('gives the same answer for every address, and members get no staff link', async () => {
    const member = await onboardedUser('PK');
    expect(await sendStaffReset(member.user.email, '127.0.0.1')).toBeNull();
    const a = await request(app).post('/api/auth/forgot').send({ email }).expect(200);
    const b = await request(app).post('/api/auth/forgot').send({ email: 'nobody@test.foundback.invalid' }).expect(200);
    expect(a.body).toEqual(b.body);
  });
});

describe('admin key', () => {
  const key = crypto.randomBytes(32).toString('hex');
  it('is off by default and accepts only the right key', async () => {
    expect(adminKeyOk(key)).toBe(false);
    await request(app).get('/api/admin/users').set('x-rtl-admin-key', key).expect(401);
    env.ADMIN_API_KEY_SHA256 = crypto.createHash('sha256').update(key).digest('hex');
    await request(app).get('/api/admin/users').set('x-rtl-admin-key', key).expect(200);
    await request(app).get('/api/admin/settings').set('x-rtl-admin-key', key).expect(200);
    await request(app).get('/api/admin/users').set('x-rtl-admin-key', `${key}0`).expect(401);
    await request(app).get('/api/admin/users').expect(401);
    await request(app).get('/api/me').set('x-rtl-admin-key', key).expect(401);
    env.ADMIN_API_KEY_SHA256 = '';
  });
});
