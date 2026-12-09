import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pool } from '../src/db/pool.js';
import { app, auth, firebaseToken, freshEmail } from './helpers.js';
import { parseServiceAccount } from '../src/services/fcm.js';

afterAll(() => pool.end());

const NATIVE = { 'X-FoundBack-Client': 'native', Origin: 'https://localhost' };

describe('Android app (native client)', () => {
  it('gets the refresh token in the body (no cookie) and can rotate it', async () => {
    const idToken = await firebaseToken({ email: freshEmail('PK') });
    const signin = await request(app).post('/api/auth/firebase').set(NATIVE).send({ idToken, language: 'en' });
    expect(signin.status).toBe(201);
    expect(signin.headers['set-cookie']).toBeUndefined();
    expect(signin.headers['access-control-allow-origin']).toBe('https://localhost');
    expect(typeof signin.body.refreshToken).toBe('string');

    const r1 = await request(app).post('/api/auth/refresh').set(NATIVE).send({ refreshToken: signin.body.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(signin.body.refreshToken);
    expect(r1.body.accessToken).toBeTruthy();

    // Re-using the old token after the grace window is theft: but within it, still fine.
    await request(app).post('/api/auth/logout').set(NATIVE).send({ refreshToken: r1.body.refreshToken }).expect(204);
    const after = await request(app).post('/api/auth/refresh').set(NATIVE).send({ refreshToken: r1.body.refreshToken });
    expect(after.status).toBe(401);
  });

  it('ignores a body refresh token from web clients', async () => {
    const idToken = await firebaseToken({ email: freshEmail('GB') });
    const signin = await request(app).post('/api/auth/firebase').set(NATIVE).send({ idToken });
    const web = await request(app).post('/api/auth/refresh').send({ refreshToken: signin.body.refreshToken });
    expect(web.status).toBe(401);
  });

  it('registers and removes an FCM device token', async () => {
    const idToken = await firebaseToken({ email: freshEmail('AE') });
    const signin = await request(app).post('/api/auth/firebase').set(NATIVE).send({ idToken });
    const token = `dev-${Date.now()}:APA91b${'x'.repeat(60)}`;
    await request(app).post('/api/push/native/register').set(auth(signin.body.accessToken)).send({ token }).expect(201);
    const { rows } = await pool.query('SELECT keys FROM push_subscriptions WHERE endpoint = $1', [`fcm:${token}`]);
    expect(rows[0].keys.type).toBe('fcm');
    await request(app).post('/api/push/native/unregister').set(auth(signin.body.accessToken)).send({ token }).expect(204);
    expect((await pool.query('SELECT 1 FROM push_subscriptions WHERE endpoint = $1', [`fcm:${token}`])).rowCount).toBe(0);
    // Web push can't pose as a device token.
    await request(app)
      .post('/api/push/subscribe')
      .set(auth(signin.body.accessToken))
      .send({ endpoint: `fcm:${token}`, keys: { p256dh: 'a', auth: 'b' } })
      .expect(400);
  });

  it('parses a service account given as JSON or base64', () => {
    const sa = { project_id: 'p', client_email: 'x@p.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n' };
    expect(parseServiceAccount(JSON.stringify(sa))?.private_key).toContain('\nabc\n');
    expect(parseServiceAccount(Buffer.from(JSON.stringify(sa)).toString('base64'))?.project_id).toBe('p');
    expect(parseServiceAccount('{"nope":1}')).toBeNull();
  });
});

describe('child-safety reports', () => {
  it('accepts the child_safety reason', async () => {
    const { rows } = await pool.query("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'reports_reason_check'");
    expect(rows[0].d).toContain('child_safety');
  });
});
