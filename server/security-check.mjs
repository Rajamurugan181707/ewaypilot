import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAuditChain, seedDatabaseIfEmpty } from './db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

let failures = 0;
function check(label, ok, detail) {
  if (ok) {
    console.log(`[PASS] ${label}: ${detail}`);
  } else {
    console.error(`[FAIL] ${label}: ${detail}`);
    failures += 1;
  }
}

// 1. Verify .gitignore protects .env
const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
check('.gitignore protects .env', /^\.env$/m.test(gitignore), '.env is excluded from version control');

// 2. Scan src/ for forbidden VITE_ secret prefixes or hardcoded keys
const srcDir = path.join(rootDir, 'src');
const leaked = [];
function scanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scanDir(full);
    else if (/\.(ts|tsx|js|jsx|html)$/.test(entry.name)) {
      const content = fs.readFileSync(full, 'utf8');
      if (/VITE_.*(SECRET|KEY|TOKEN|PASSWORD)/i.test(content) || /ewp_nic_live_|sk_live_/i.test(content)) {
        leaked.push(full);
      }
    }
  }
}
scanDir(srcDir);
check('Zero client-side secret leaks', leaked.length === 0, leaked.length === 0 ? 'Clean src/ tree' : `Found in ${leaked.join(', ')}`);

// 3. Verify SQLite audit log SHA-256 hash chain
seedDatabaseIfEmpty();
const chain = verifyAuditChain();
check('SQLite SHA-256 audit hash chain', chain.valid, `${chain.checked} entries verified (head: ${chain.headHash || 'n/a'})`);

process.exit(failures > 0 ? 1 : 0);
