import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function requireSecret(name, fallbackPrefix) {
  const val = process.env[name];
  if (val && val.trim().length >= 16) {
    return val.trim();
  }
  if (process.env.NODE_ENV === 'production' && !process.env.VERCEL) {
    throw new Error(`Missing required server secret: ${name}`);
  }
  return `${fallbackPrefix}_${crypto.randomBytes(24).toString('hex')}`;
}

export const config = Object.freeze({
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isVercel: Boolean(process.env.VERCEL),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:4000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  databasePath: process.env.VERCEL
    ? '/tmp/ewaypilot.db'
    : path.resolve(rootDir, process.env.DATABASE_PATH || './server/data/ewaypilot.db'),

  // Server-side ONLY secrets — NEVER serialized to client responses
  secrets: Object.freeze({
    nicEwayApiKey: requireSecret('NIC_EWAY_API_KEY', 'ewp_nic_ephemeral'),
    fastagTelematicsApiKey: requireSecret('FASTAG_TELEMATICS_API_KEY', 'ewp_ftg_ephemeral'),
    dispatchWebhookSecret: requireSecret('DISPATCH_WEBHOOK_SECRET', 'ewp_whk_ephemeral'),
    sessionHmacSecret: requireSecret('SESSION_HMAC_SECRET', 'ewp_ses_ephemeral'),
  }),
});

/**
 * Safe non-secret metadata for security posture UI (fingerprints only, never raw keys).
 */
export function getKeyFingerprint(secret) {
  const hash = crypto.scryptSync(String(secret), 'ewaypilot-key-fp-v1', 16).toString('hex');
  return `scrypt:${hash.slice(0, 8)}…${hash.slice(-4)}`;
}
