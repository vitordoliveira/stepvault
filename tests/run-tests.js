const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const extDir = path.join(root, 'extension');

console.log('=== StepVault Automated Verification ===');

// 1. Validate manifest.json
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
assert.strictEqual(manifest.manifest_version, 3, 'Must be Manifest V3');
assert.ok(!manifest.host_permissions, 'Should not request broad host_permissions for fast CWS approval');
assert.ok(manifest.permissions.includes('activeTab'), 'Must include activeTab');
assert.ok(manifest.permissions.includes('scripting'), 'Must include scripting');
assert.ok(manifest.permissions.includes('storage'), 'Must include storage');
for (const size of ['16', '32', '48', '128']) {
  const iconPath = path.join(extDir, manifest.icons[size]);
  assert.ok(fs.existsSync(iconPath) && fs.statSync(iconPath).size > 100, `Missing or empty icon ${size}px`);
}
console.log('PASS [1/4] Manifest V3 schema, minimal permissions, and icons');

// 2. Syntax-check all extension JS files
const jsFiles = ['storage.js', 'background.js', 'content.js', 'popup.js', 'editor.js'];
for (const f of jsFiles) {
  execFileSync(process.execPath, ['--check', path.join(extDir, f)]);
}
console.log('PASS [2/4] JS syntax check on all 5 extension scripts');

// 3. Verify landing page & privacy policy exist
assert.ok(fs.existsSync(path.join(root, 'landing', 'index.html')));
assert.ok(fs.existsSync(path.join(root, 'landing', 'privacy.html')));
assert.ok(fs.existsSync(path.join(root, 'store-assets', 'store-listing.md')));
console.log('PASS [3/4] Landing page, privacy policy, and store listing kit');

// 4. Verify storage quota gating logic in isolated context
const vm = require('vm');
const mem = {};
const chromeMock = {
  storage: {
    local: {
      async get(keys) {
        const out = {};
        for (const k of keys) if (k in mem) out[k] = mem[k];
        return out;
      },
      async set(obj) { Object.assign(mem, obj); },
      async remove(k) { delete mem[k]; }
    }
  }
};
const ctx = { chrome: chromeMock, self: {}, Date, URLSearchParams, fetch: async () => ({ ok: false, json: async () => ({}) }) };
ctx.self = ctx;
vm.runInNewContext(fs.readFileSync(path.join(extDir, 'storage.js'), 'utf8'), ctx);
(async () => {
  const s = ctx.StepVaultStore;
  assert.strictEqual((await s.recordExportUsage()).allowed, true);
  assert.strictEqual((await s.recordExportUsage()).allowed, true);
  assert.strictEqual((await s.recordExportUsage()).allowed, true);
  assert.strictEqual((await s.recordExportUsage()).allowed, false, '4th free export must be gated');
  mem.sv_license = { key: 'SV-TEST-KEY-1234', valid: true, planLabel: 'Pro Lifetime', expiresAt: Date.now() + 86400000 };
  assert.strictEqual((await s.recordExportUsage()).allowed, true, 'Pro license must unlock unlimited exports');
  console.log('PASS [4/4] Free-tier export quota (3/mo) and Pro license unlock logic');
  console.log('ALL 4/4 CHECKS PASSED');
})().catch((err) => { console.error(err); process.exit(1); });
