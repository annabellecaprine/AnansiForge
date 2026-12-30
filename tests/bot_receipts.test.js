const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../js/bot_receipts.js');

assert.equal(B.phaseFor(null, null), 'project');
assert.equal(B.phaseFor({ visibility: 'Private' }, null), 'private-testing');
assert.equal(B.phaseFor({ visibility: 'Pre-Release' }, null), 'legacy-bot-unknown');
assert.equal(B.phaseFor({ visibility: 'Pre-Release' }, {}), 'pre-release-bot');
assert.equal(B.phaseFor({ visibility: 'Public' }, {}), 'released-bot');
assert.equal(B.nextVersion([{ version: 1 }, { version: 3 }]), 4);

const assets = B.collectBioAssets({ blocks: [{ type: 'hero', data: { imageUrl: 'https://example.test/a.png', imageAlt: 'A' } }, { data: { cards: [{ imageUrl: 'asset:cover', title: 'Cover' }] } }] });
assert.equal(assets.length, 2);
assert.equal(assets[0].url, 'https://example.test/a.png');
assert.equal(assets[1].title, 'Cover');

const assembler = fs.readFileSync(path.join(__dirname, '..', 'js', 'assembler.js'), 'utf8');
assert.match(assembler, /kind: 'bot-freeze'/);
assert.match(assembler, /characterCard: card/);
assert.match(assembler, /assetManifest/);
assert.match(assembler, /bot-keep-stored/);
assert.match(assembler, /markLatestBotApplied/);
console.log('bot_receipts.test.js: all assertions passed');
