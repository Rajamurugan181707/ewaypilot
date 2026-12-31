import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAuditChain } from './db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

let passed = 0;
let failed = 0;

function assertCheck(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`[PASS] ${name} — ${detail}`);
  } else {
    failed += 1;
    console.error(`[FAIL] ${name} — ${detail}`);
  }
}

// ============================================================================
// 1. STATIC & GIT SECRET LEAK AUDIT (Safe-to-Push to GitHub Verification)
// ============================================================================
const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
assertCheck('Gitignore excludes .env', /^\.env$/m.test(gitignore) && /\.env\.local/m.test(gitignore), '.env and .env.local blocked from Git');
assertCheck('Gitignore excludes SQLite DB files', /server\/data\/\*\.db/m.test(gitignore), 'Local DB files excluded from Git');

// Load real .env secrets (if present) so we can verify NONE of their values appear anywhere in repo or dist
const envPath = path.join(rootDir, '.env');
const realSecretValues = [];
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^(NIC_EWAY_API_KEY|FASTAG_TELEMATICS_API_KEY|DISPATCH_WEBHOOK_SECRET|SESSION_HMAC_SECRET)=(.+)$/);
    if (m && m[2].trim().length >= 16) realSecretValues.push(m[2].trim());
  }
}

const secretFindings = [];
const scanRoots = ['src', 'server', 'api', 'dist', 'index.html', 'package.json', 'vercel.json', '.env.example', 'README.md'];
const SECRET_PATTERNS = [
  /VITE_.*(SECRET|KEY|TOKEN|PASSWORD)/i,
  /ewp_nic_live_[a-f0-9]{16,}/i,
  /ewp_ftg_live_[a-f0-9]{16,}/i,
  /ewp_whk_[a-f0-9]{16,}/i,
  /ewp_ses_[a-f0-9]{16,}/i,
  /sk_live_[a-zA-Z0-9]{16,}/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[a-zA-Z0-9]{30,}/,
];

function scanPath(rel) {
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(full)) {
      if (entry === 'data' || entry === 'node_modules') continue;
      scanPath(path.join(rel, entry));
    }
    return;
  }
  if (!/\.(ts|tsx|js|mjs|cjs|json|html|css|md|example)$/.test(rel)) return;
  const norm = rel.replace(/\\/g, '/');
  if (norm === 'server/security-check.mjs' || norm === 'server/security-test.mjs') return;
  const content = fs.readFileSync(full, 'utf8');
  for (const pat of SECRET_PATTERNS) {
    if (pat.test(content)) secretFindings.push(`${rel} matched ${pat}`);
  }
  for (const val of realSecretValues) {
    if (content.includes(val)) secretFindings.push(`${rel} contains raw .env secret!`);
  }
}

for (const r of scanRoots) scanPath(r);
assertCheck(
  'Zero API keys or secrets in source, config, or built dist/',
  secretFindings.length === 0,
  secretFindings.length === 0 ? `Scanned ${scanRoots.join(', ')} — 0 leaks` : secretFindings.join('; ')
);

// ============================================================================
// 2. LIVE PENETRATION & RUNTIME SECURITY TESTS
// ============================================================================
async function runLiveTests() {
  // 2a. Security headers & X-Powered-By removal
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assertCheck('Helmet CSP header present', Boolean(healthRes.headers.get('content-security-policy')), 'CSP active');
  assertCheck('X-Content-Type-Options: nosniff', healthRes.headers.get('x-content-type-options') === 'nosniff', 'nosniff active');
  assertCheck('X-Powered-By disabled', !healthRes.headers.get('x-powered-by'), 'Express fingerprint hidden');
  assertCheck('Referrer-Policy: no-referrer', healthRes.headers.get('referrer-policy') === 'no-referrer', 'no-referrer active');

  // 2b. Unauthenticated mutation blocked (HTTP 401)
  const unauthRes = await fetch(`${BASE_URL}/api/eway-bills/ewb_01/part-b`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newVehicleNumber: 'MH12AB1234', reasonCode: 'TRANSHIPMENT_BREAKDOWN', placeOfChange: 'Pune' }),
  });
  assertCheck('Unauthenticated Part-B mutation blocked', unauthRes.status === 401, `HTTP ${unauthRes.status}`);

  // 2c. Forged HMAC session token blocked (HTTP 401)
  const forgedRes = await fetch(`${BASE_URL}/api/eway-bills/ewb_01/part-b`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': 'eyJyb2xlIjoiQURNSU4ifQ.forgedsignature123' },
    body: JSON.stringify({ newVehicleNumber: 'MH12AB1234', reasonCode: 'TRANSHIPMENT_BREAKDOWN', placeOfChange: 'Pune' }),
  });
  assertCheck('Forged HMAC session token rejected', forgedRes.status === 401, `HTTP ${forgedRes.status}`);

  // 2d. RBAC AUDITOR role blocked from mutating (HTTP 403)
  const auditLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'audit@ewaypilot.in', password: process.env.DEMO_AUDITOR_PASSWORD }),
  });
  const auditJson = await auditLogin.json();
  const auditorWrite = await fetch(`${BASE_URL}/api/eway-bills/ewb_01/part-b`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': auditJson.sessionToken },
    body: JSON.stringify({ newVehicleNumber: 'MH12AB1234', reasonCode: 'TRANSHIPMENT_BREAKDOWN', placeOfChange: 'Pune' }),
  });
  assertCheck('RBAC AUDITOR write blocked (403 Forbidden)', auditorWrite.status === 403, `HTTP ${auditorWrite.status}`);

  // 2e. SQL Injection attempt blocked by Zod runtime validation (HTTP 400)
  const anon = await (await fetch(`${BASE_URL}/api/auth/session`, { method: 'POST' })).json();
  const anonWrite = await fetch(`${BASE_URL}/api/eway-bills/ewb_01/part-b`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': anon.sessionToken },
    body: '{}',
  });
  assertCheck('Anonymous session is read-only', anonWrite.status === 403, `HTTP ${anonWrite.status}`);

  const dispSession = await (await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ops@ewaypilot.in', password: process.env.DEMO_DISPATCHER_PASSWORD }),
  })).json();
  const sqliRes = await fetch(`${BASE_URL}/api/eway-bills/ewb_01/part-b`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EWP-Session': dispSession.sessionToken },
    body: JSON.stringify({ newVehicleNumber: "' OR 1=1; DROP TABLE eway_bills; --", reasonCode: 'TRANSHIPMENT_BREAKDOWN', placeOfChange: 'Pune' }),
  });
  assertCheck('SQLi payload rejected by Zod schema', sqliRes.status === 400, `HTTP ${sqliRes.status}`);

  // 2f. Security posture endpoint never leaks raw .env secrets
  const postureText = await (await fetch(`${BASE_URL}/api/security/posture`)).text();
  const leakedInApi = realSecretValues.some((v) => postureText.includes(v));
  assertCheck('API responses never expose raw .env keys', !leakedInApi, 'Only SHA-256 key fingerprints returned');

  // 2g. CORS blocks untrusted external origin
  const corsRes = await fetch(`${BASE_URL}/api/health`, {
    headers: { Origin: 'https://evil-attacker.example' },
  });
  assertCheck('CORS blocks untrusted origins', corsRes.headers.get('access-control-allow-origin') !== 'https://evil-attacker.example', 'Untrusted origin rejected');

  // 2h. SHA-256 Audit Chain Integrity
  const chain = verifyAuditChain();
  assertCheck('SQLite SHA-256 audit hash chain valid', chain.valid, `${chain.checked} chained entries verified (head: ${chain.headHash})`);

  console.log(`\nSecurity Test Summary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

runLiveTests().catch((err) => {
  console.error('[FATAL] Security test suite error:', err.message);
  process.exit(1);
});
