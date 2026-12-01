const assert = require('node:assert/strict');
const { test } = require('node:test');
const { formatSelector, downloadError } = require('../lib/downloader');

test('selects direct separate tracks with combined fallback and portrait quality limits', () => {
  const format = formatSelector('360');
  assert.ok(format.includes('bestvideo[protocol=https][aspect_ratio<1][width<=?360]+bestaudio[protocol=https]'));
  assert.ok(format.includes('best[protocol=https][aspect_ratio>=?1][height<=?360]'));
  assert.ok(format.includes('[protocol=http]'));
  assert.doesNotMatch(format, /m3u8|manifest|\*/);
  assert.doesNotMatch(formatSelector('best'), /height|width|aspect_ratio/);
});

test('classifies downloader errors without disclosing raw paths, URLs, or tokens', () => {
  const cases = [
    ['ERROR: ffmpeg not found', /FFMPEG_PATH/],
    ['ERROR: Requested format is not available', /Best Available/],
    ["Sign in to confirm you're not a bot", /bot verification/],
    ['ERROR: Private video', /permission/],
    ['Sign in to confirm your age', /age verification/],
    ['HTTP Error 403: Forbidden', /refused or rate-limited/],
    ['No supported JavaScript runtime', /JavaScript extraction failed/],
    ['Video unavailable', /unavailable, removed/],
    ['Connection timed out', /could not be reached/],
    ['secret/path https://example.com/?token=secret', /could not be downloaded/],
  ];
  for (const [input, expected] of cases) {
    const message = downloadError(input);
    assert.match(message, expected);
    assert.doesNotMatch(message, /secret|https:\/\//);
  }
});