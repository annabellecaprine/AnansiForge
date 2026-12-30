const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { mergeProjectRecord } = require('../js/project_record.js');

const existing = {
  id: 'project-1',
  name: 'Hellfire Academy',
  componentIds: ['alex'],
  mappings: { alex: 'personality' },
  relationships: [{ source: 'alex', target: '{{User}}', dynamic: 'mentor' }],
  contentOverrides: { alex: 'tweaked' },
  compiledCard: { data: { name: 'Old card' } },
  universeId: 'x-men',
  assembledDelphi: { flags: [] },
  origin: 'story',
  originStoryId: 'story-1',
  notes: 'Private testing notes',
  futureReceipt: { id: 'receipt-1' },
  createdAt: '2026-12-01T00:00:00.000Z',
  modifiedAt: '2026-12-02T00:00:00.000Z'
};

// Export-shaped partial save: only assembly fields + compiled card.
let saved = mergeProjectRecord(existing, {
  id: 'project-1',
  name: 'Hellfire Academy',
  componentIds: ['alex', 'emma'],
  mappings: { alex: 'personality', emma: 'personality' },
  relationships: [],
  contentOverrides: {},
  compiledCard: { data: { name: 'New card' } }
}, { now: '2026-12-30T16:30:00.000Z' });

assert.deepStrictEqual(saved.componentIds, ['alex', 'emma']);
assert.strictEqual(saved.compiledCard.data.name, 'New card');
assert.strictEqual(saved.universeId, 'x-men');
assert.deepStrictEqual(saved.assembledDelphi, { flags: [] });
assert.strictEqual(saved.origin, 'story');
assert.strictEqual(saved.originStoryId, 'story-1');
assert.strictEqual(saved.notes, 'Private testing notes');
assert.deepStrictEqual(saved.futureReceipt, { id: 'receipt-1' });
assert.strictEqual(saved.createdAt, existing.createdAt);
assert.strictEqual(saved.modifiedAt, '2026-12-30T16:30:00.000Z');
assert.strictEqual(saved.savedAt, '2026-12-30T16:30:00.000Z');

// Undefined means no change; explicit null clears.
saved = mergeProjectRecord(existing, {
  id: 'project-1',
  universeId: undefined,
  notes: undefined,
  compiledCard: null
}, { now: '2026-12-30T16:31:00.000Z' });
assert.strictEqual(saved.universeId, 'x-men');
assert.strictEqual(saved.notes, 'Private testing notes');
assert.strictEqual(saved.compiledCard, null);

// Narrow patch preserves assembly and unknown fields.
saved = mergeProjectRecord(existing, { id: 'project-1', notes: 'Updated notes' }, {
  now: '2026-12-30T16:32:00.000Z'
});
assert.strictEqual(saved.notes, 'Updated notes');
assert.deepStrictEqual(saved.componentIds, ['alex']);
assert.deepStrictEqual(saved.futureReceipt, { id: 'receipt-1' });

// New Project defaults and supplied/imported identity.
saved = mergeProjectRecord(null, { name: '  New Bot  ' }, {
  id: 'project-new',
  now: '2026-12-30T16:33:00.000Z'
});
assert.strictEqual(saved.id, 'project-new');
assert.strictEqual(saved.name, 'New Bot');
assert.deepStrictEqual(saved.componentIds, []);
assert.deepStrictEqual(saved.mappings, {});
assert.deepStrictEqual(saved.relationships, []);
assert.strictEqual(saved.compiledCard, null);
assert.strictEqual(saved.createdAt, '2026-12-30T16:33:00.000Z');

// Existing identity/creation time win over stale incoming copies.
saved = mergeProjectRecord(existing, {
  id: 'stale-id',
  createdAt: '2026-12-29T00:00:00.000Z',
  name: 'Renamed'
}, { now: '2026-12-30T16:34:00.000Z' });
assert.strictEqual(saved.id, 'project-1');
assert.strictEqual(saved.createdAt, existing.createdAt);
assert.strictEqual(saved.name, 'Renamed');

// Wiring: db reads existing inside save/update, sandbox patches notes only,
// helper loads before db.
const root = path.join(__dirname, '..');
const db = fs.readFileSync(path.join(root, 'js/db.js'), 'utf8');
const sandbox = fs.readFileSync(path.join(root, 'js/sandbox.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const assembler = fs.readFileSync(path.join(root, 'js/assembler.js'), 'utf8');
assert.match(db, /async function saveProject[\s\S]*store\.get\(id\)[\s\S]*merge\(existing, incoming/);
assert.match(db, /async function updateProject[\s\S]*Project not found/);
assert.match(db, /saveProject,\s+updateProject,/);
assert.match(sandbox, /updateProject\(projectId, \{ notes \}\)/);
assert.doesNotMatch(sandbox, /saveProject\(activeProject\)/);
assert.ok(index.indexOf('js/project_record.js') < index.indexOf('js/db.js'));

assert.ok((assembler.match(/universeId: selectedUniverseId/g) || []).length >= 5,
  'every Assembler save path carries the selected universe');
assert.match(assembler, /selectedUniverseId = e\.target\.value \|\| null;[\s\S]*markProjectDirty\(\);/);
assert.match(assembler, /selectedUniverseId = story\.universe \|\| null/);
assert.match(assembler, /detectedUniverses\.size === 1/);

assert.ok((assembler.match(/assembledDelphi: assembledDelphiResult/g) || []).length >= 5,
  'every Assembler save path carries Delphi notes, including first Playtest save');
assert.match(assembler, /updateProject\(activeProjectId, \{\s+assembledDelphi: assembledDelphiResult/);

assert.match(assembler, /btn-assembler-save-project/);
assert.match(assembler, /btn-assembler-duplicate-project/);
assert.match(assembler, /async function saveProjectFromAssembler/);
assert.match(assembler, /componentIds: \[\.\.\.stagedIds\]/);
assert.match(assembler, /relationships: relationships\.map/);
assert.doesNotMatch(assembler, /activeProjectId = window\.ForgeDB\.generateId\(\);\s+\}\s+await window\.ForgeDB\.saveCover/);
assert.match(assembler, /const proj = await saveProjectFromAssembler\(\{ quiet: true \}\);[\s\S]*openNewReleaseForProject/);
assert.match(assembler, /duplicatedFromProjectId = source\.id/);

assert.match(assembler, /originStoryId: selectedLinkTarget\.startsWith\('story:'\)/);
assert.match(assembler, /linkedReleaseId: selectedLinkTarget\.startsWith\('release:'\)/);
assert.match(assembler, /syncProjectLinkTarget\(saved\.id, previousLinkTarget\)/);
assert.match(assembler, /select\.value = selectedLinkTarget/);
assert.match(assembler, /Draft Project created for/);
assert.match(assembler, /ensembleRefs: \[\]/);
assert.match(assembler, /castMode: 'baked'/);
assert.match(assembler, /deliberateExclusions: \[\]/);

console.log('project_record.test.js: all assertions passed');
