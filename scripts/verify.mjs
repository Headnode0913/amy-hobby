import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptJsonWebCrypto, loadPasscode } from './crypto-util.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourcePath = path.join(rootDir, 'projects.source.json');
const dataPath = path.join(rootDir, 'data', 'projects.json');

function collectPublicFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, '/');
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    if (entry.name === '.env' || entry.name.startsWith('.env.')) continue;
    if (entry.name === 'projects.source.json') continue;
    if (entry.isDirectory()) {
      results.push(...collectPublicFiles(full, baseDir));
    } else if (/\.(html|css|js|mjs|json|md|svg)$/i.test(entry.name)) {
      results.push({ rel, full });
    }
  }
  return results;
}

async function main() {
  const passcode = loadPasscode(rootDir);
  const sourceItems = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  assert.ok(fs.existsSync(dataPath), 'data/projects.json must exist');

  const built = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  assert.equal(built.siteTitle, "Amy's Hobby Archive");
  assert.ok(Array.isArray(built.projects), 'built.projects must be an array');
  assert.equal(built.projects.length, sourceItems.length, 'project count mismatch');

  const expectedPublic = sourceItems.filter((p) => !p.isPrivate).length;
  const expectedPrivate = sourceItems.filter((p) => p.isPrivate).length;
  const publicProjects = built.projects.filter((p) => !p.isPrivate);
  const privateProjects = built.projects.filter((p) => p.isPrivate);
  assert.equal(
    publicProjects.length,
    expectedPublic,
    `Expected ${expectedPublic} public project(s), got ${publicProjects.length}`
  );
  assert.equal(
    privateProjects.length,
    expectedPrivate,
    `Expected ${expectedPrivate} private project(s), got ${privateProjects.length}`
  );

  // 1) Verify authCheck round-trip and wrong-PIN rejection
  const auth = await decryptJsonWebCrypto(built.authCheck, passcode);
  assert.equal(auth.ok, true, 'authCheck decryption must yield ok: true');

  const wrongPins = ['000000', `${passcode}0`, String(Number(passcode) + 1)];
  for (const wrong of wrongPins) {
    let rejected = false;
    try {
      await decryptJsonWebCrypto(built.authCheck, wrong);
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true, `Wrong passcode "${wrong}" must be rejected`);
  }

  // 2) Verify all private payloads decrypt 1:1 to source
  const sourceById = new Map(sourceItems.map((s) => [s.id, s]));
  const sensitiveTerms = new Set([passcode]);

  for (const item of privateProjects) {
    assert.equal('url' in item, false, `Private project ${item.id} must not expose plaintext url`);
    assert.equal('localPath' in item, false, `Private project ${item.id} must not expose plaintext localPath`);
    assert.equal('note' in item, false, `Private project ${item.id} must not expose plaintext note`);

    const src = sourceById.get(item.id);
    assert.ok(src, `Source missing for ${item.id}`);

    const decrypted = await decryptJsonWebCrypto(item.encryptedPayload, passcode);
    assert.equal(decrypted.url || '', src.url || '', `URL mismatch for ${item.id}`);
    assert.equal(decrypted.localPath || '', src.localPath || '', `localPath mismatch for ${item.id}`);
    assert.equal(decrypted.note || '', src.note || '', `note mismatch for ${item.id}`);

    if (src.url) {
      sensitiveTerms.add(src.url);
      try {
        const u = new URL(src.url);
        if (u.hostname !== 'github.com') {
          sensitiveTerms.add(u.hostname);
        } else {
          sensitiveTerms.add(u.pathname.replace(/^\//, ''));
        }
      } catch {
        // ignore non-standard URL
      }
    }
    if (src.localPath) {
      sensitiveTerms.add(src.localPath);
    }
  }

  // Also check generic local desktop path prefix without hardcoding it
  sensitiveTerms.add(['Desktop', 'Project'].join('\\'));

  // 3) Scan all public/tracked files for leaks
  const files = collectPublicFiles(rootDir);
  const leaks = [];
  for (const f of files) {
    const text = fs.readFileSync(f.full, 'utf8');
    for (const term of sensitiveTerms) {
      if (term && text.toLowerCase().includes(term.toLowerCase())) {
        leaks.push(`${f.rel} contains "${term}"`);
      }
    }
  }

  assert.equal(leaks.length, 0, `Sensitive data leak detected:\n${leaks.join('\n')}`);

  console.log('VERIFICATION PASSED:');
  console.log(`- Files scanned: ${files.length} (0 leaks found)`);
  console.log(`- Public projects: ${publicProjects.length} (${publicProjects.map((p) => p.id).join(', ')})`);
  console.log(`- Private encrypted projects verified 1:1 via Web Crypto: ${privateProjects.length}`);
  console.log(`- Wrong passcode rejections verified: ${wrongPins.length}`);
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err.message);
  process.exit(1);
});
