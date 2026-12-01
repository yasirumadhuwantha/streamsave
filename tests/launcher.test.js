const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { localConfig, startLocal } = require('../launch');

test('launcher overrides public settings while preserving download preferences', () => {
  const config = localConfig({ HOST: '0.0.0.0', NODE_ENV: 'production',
    COOKIE_SECURE: 'true', PUBLIC_ORIGIN: 'https://example.com', PORT: '3456', FILE_TTL_SECONDS: '7200' });
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.secureCookies, false);
  assert.equal(config.origin, '');
  assert.equal(config.port, 3456);
  assert.equal(config.ttlMs, 7200000);
});

test('launcher starts loopback server before opening browser and reports occupied ports', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-test-'));
  const config = localConfig({ PORT: '0', DOWNLOAD_DIR: dir });
  let opened;
  const local = await startLocal(config, url => { opened = url; });
  t.after(async () => {
    local.close();
    local.server.closeAllConnections();
    await new Promise(resolve => local.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(local.server.address().address, '127.0.0.1');
  assert.equal(opened, local.url);
  assert.equal(config.origin, local.url);
  assert.equal((await fetch(`${opened}/healthz`)).status, 200);
  const session = await fetch(`${opened}/api/files`);
  assert.equal(session.status, 200);
  assert.doesNotMatch(session.headers.get('set-cookie'), /; Secure/i);
  await assert.rejects(startLocal({ ...config, port: local.server.address().port }, () => {
    assert.fail('Browser must not open if startup fails');
  }), /already in use/);
});