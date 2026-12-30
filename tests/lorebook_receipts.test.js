const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../js/lorebook_receipts.js');

assert.equal(R.fingerprint({ b: 2, a: 1 }), R.fingerprint({ a: 1, b: 2 }));
assert.notEqual(R.fingerprint('a'), R.fingerprint('b'));

const entries = Array.from({ length: 40 }, (_, i) => ({ name: `Character Number ${i} - Variant` }));
const note = R.buildJanitorNote({
  name: 'Avengers',
  exportedAt: '2026-12-30T16:43:00.000Z',
  entries,
  payloadHash: 'abcdef1234567890'
});
assert.ok(note.length <= 480, note.length);
assert.match(note, /40 entries/);
assert.match(R.buildJanitorNote({ name: 'Bucky', exportedAt: '2026-12-30T16:53:00.000Z', entries: [{ name: 'James Buchanan Barnes' }], payloadHash: '94be9c24' }), /1 entry/);
assert.match(note, /\+[0-9]+ more — full manifest in Anansi Studio/);
assert.doesNotMatch(note, /Variant/);

const receipt = {
  appliedAt: null,
  entries: [
    { componentId: 'a', contentHash: '1', keysHash: 'k1' },
    { componentId: 'b', contentHash: '2', keysHash: 'k2' }
  ]
};
assert.equal(R.compareManifest(null, []).state, 'unknown-legacy');
assert.equal(R.compareManifest(receipt, receipt.entries).state, 'exported-not-applied');
assert.equal(R.compareManifest({ ...receipt, appliedAt: 'x' }, receipt.entries).state, 'current-applied');
const stale = R.compareManifest(receipt, [
  { componentId: 'a', contentHash: 'changed', keysHash: 'k1' },
  { componentId: 'c', contentHash: '3', keysHash: 'k3' }
]);
assert.equal(stale.state, 'stale');
assert.deepEqual(stale.added, ['c']);
assert.deepEqual(stale.removed, ['b']);
assert.deepEqual(stale.changed, ['a']);

const assembler = fs.readFileSync(path.join(__dirname, '..', 'js', 'assembler.js'), 'utf8');
const db = fs.readFileSync(path.join(__dirname, '..', 'js', 'db.js'), 'utf8');
assert.match(assembler, /saveProjectReceipt\(\{/);
assert.match(assembler, /Copy Lorebook Note|copyLatestLorebookNote/);
assert.match(assembler, /markLatestLorebookApplied/);
assert.match(db, /project_receipts/);
assert.match(db, /DB_VERSION = 19/);
assert.doesNotMatch(db, /if \(db\.objectStoreNames\.contains\('identities'\)\) db\.deleteObjectStore\('identities'\);\s+db\.createObjectStore\('identities'/);

console.log('lorebook_receipts.test.js: all assertions passed');
