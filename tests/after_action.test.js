const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../js/after_action.js');

const note = A.normalize({
  environment: ' JanitorAI Private ',
  model: ' JLLM ',
  workedWell: ' Cast stayed distinct ',
  traction: { friction: 'traction', momentum: 'builds', cast: 'bogus' }
});
assert.equal(note.environment, 'JanitorAI Private');
assert.equal(note.traction.friction, 'traction');
assert.equal(note.traction.cast, undefined);
assert.equal(A.hasFinding(note), true);
assert.equal(A.hasFinding(A.normalize({})), false);
assert.match(A.summarize(note), /traction/);

const assembler = fs.readFileSync(path.join(__dirname, '..', 'js', 'assembler.js'), 'utf8');
assert.match(assembler, /kind: 'after-action'/);
assert.match(assembler, /botReceiptId/);
assert.match(assembler, /lorebookReceiptId/);
console.log('after_action.test.js: all assertions passed');
