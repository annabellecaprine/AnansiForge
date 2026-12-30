const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { stubTask, stubOriginLabel, buildStubVaultPrefill, storyStubAssets } = require('../js/stub_carryover.js');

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

const cliffStub = {
  id: 'stub-cliff', assetType: 'concept_stub', name: 'Cliff Seacord',
  intendedCategory: 'character', task: 'ExpandedCast', originKind: 'story',
  originLabel: 'Story: Special Assignment: Flying High', originStoryId: 'story-flying',
  notes: 'Somebody needs to keep Jenny busy'
};
let storyAssets = storyStubAssets([cliffStub], [], 'story-flying');
assert.strictEqual(storyAssets.length, 1);
assert.strictEqual(storyAssets[0].status, 'open');
assert.strictEqual(storyAssets[0].id, 'stub-cliff');

const cliffComponent = {
  id: 'vault-cliff', name: 'Cliff Seacord', category: 'character',
  tracker: { originStoryId: 'story-flying', sourceStubId: 'stub-cliff', task: 'ExpandedCast' }
};
storyAssets = storyStubAssets(
  [{ ...cliffStub, promotedToVaultId: 'vault-cliff', status: 'Built' }],
  [cliffComponent],
  'story-flying'
);
assert.strictEqual(storyAssets.length, 1, 'built stub and component provenance dedupe by stub UUID');
assert.strictEqual(storyAssets[0].status, 'built');
assert.strictEqual(storyAssets[0].promotedToVaultId, 'vault-cliff');

// Older build deleted the stub record; component provenance still closes the loop.
storyAssets = storyStubAssets([], [cliffComponent], 'story-flying');
assert.strictEqual(storyAssets.length, 1);
assert.strictEqual(storyAssets[0].id, 'stub-cliff');
assert.strictEqual(storyAssets[0].status, 'built');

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
