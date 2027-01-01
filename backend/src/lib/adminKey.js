// Access for the RTL Command Center to the admin API with a key (see ADMIN_API_KEY_SHA256).
import crypto from 'node:crypto';
import { env } from '../config/env.js';

export const ADMIN_KEY_HEADER = 'x-rtl-admin-key';

/** True only for the key whose hash is configured. Always false when none is set. */
export function adminKeyOk(key, hash = env.ADMIN_API_KEY_SHA256) {
  if (!hash || typeof key !== 'string' || key.length < 32 || key.length > 200) return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(key).digest(), Buffer.from(hash, 'hex'));
}
