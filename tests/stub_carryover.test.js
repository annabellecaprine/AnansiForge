const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { stubTask, stubOriginLabel, buildStubVaultPrefill } = require('../js/stub_carryover.js');

const benny = {
  id: 'stub-benny',
  name: 'Benny',
  intendedCategory: 'character',
  universe: 'Other',
  project: 'Elton John',
  priority: 'P2',
  tags: ['Bad puns'],
  notes: 'Benny, because we have Jett...\n\nSeriously, do I have to explain the joke?',
  originKind: 'forge',
  originLabel: 'Forge'
};

assert.strictEqual(stubTask(benny), 'Elton John');
assert.strictEqual(stubOriginLabel(benny), 'Forge');
const prefill = buildStubVaultPrefill(benny);
assert.strictEqual(prefill.name, 'Benny');
assert.strictEqual(prefill.category, 'character');
assert.deepStrictEqual(prefill.tags, ['Bad puns']);
assert.strictEqual(prefill.priority, 'P2');
assert.match(prefill.content, /Benny, because we have Jett/);
assert.match(prefill.content, /Origin: Forge/);
assert.match(prefill.content, /Task: Elton John/);
assert.match(prefill.content, /Universe: Other/);
assert.strictEqual(prefill._stubTracker.task, 'Elton John');
assert.strictEqual(prefill._stubTracker.project, 'Elton John');
assert.strictEqual(prefill._stubTracker.sourceStubId, 'stub-benny');

const storyStub = {
  ...benny,
  id: 'stub-strange',
  name: 'Stephen Strange',
  project: '',
  task: 'ExpandedCast',
  originKind: 'story',
  originLabel: 'Story: Sanctum Repairs',
  originStoryId: 'story-1'
};
assert.strictEqual(stubOriginLabel(storyStub), 'Story: Sanctum Repairs');
assert.strictEqual(buildStubVaultPrefill(storyStub)._stubTracker.originStoryId, 'story-1');

// The wrong promotion path stays removed from the shipped UI/code.
const root = path.join(__dirname, '..');
for (const file of [
  'js/mission_control/tabs/mc_assets_tab.js',
  'js/mission_control/mc_modals.js',
  'js/mission-control.js'
]) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  assert(!source.includes('promoteStubToStory'), `${file} still promotes stubs to stories`);
  assert(!source.includes('mc-promote-stub-story'), `${file} still renders a stub-to-story button`);
}

console.log('stub carryover ok');
