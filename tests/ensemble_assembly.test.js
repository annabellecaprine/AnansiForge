const assert = require('assert');
const {
  normalizeEnsembleRecord, planDistribution, overrideKey
} = require('../js/ensemble_assembly.js');

const batfamily = {
  id: 'ens-bat', name: 'Batfamily', category: 'ensemble',
  members: [{ componentId: 'dick', role: 'eldest' }, { componentId: 'bruce' }, { componentId: 'tim' }],
  memberIds: ['dick', 'bruce', 'tim'],
  relationshipBoxes: [
    { fromId: 'dick', toId: 'bruce', text: "Trusts Bruce's judgment, resents his silence." },
    { fromId: 'dick', toId: 'tim', text: 'Protective older brother.' },
    { fromId: 'bruce', toId: 'dick', text: 'Proud, rarely says so.' },
    { fromId: 'dick', toId: 'bruce', text: '' }
  ],
  templateData: { schemaVersion: 1, entryType: 'ensemble', fields: {
    'ACS-ENS-SUMMARY': 'A family built from loss.',
    'ACS-ENS-FACTS': 'Operates from the Cave.',
    'ACS-ENS-GUARDRAILS': 'No one kills.',
    'ACS-ENS-NOTES': 'private'
  }, notes: {}, raw: '' }
};
const titans = {
  id: 'ens-titans', name: 'Titans', category: 'ensemble',
  members: [{ componentId: 'dick' }, { componentId: 'bruce' }],
  relationshipBoxes: [
    { fromId: 'dick', toId: 'bruce', text: "Proving he no longer needs Bruce's approval." }
  ],
  content: '## Summary\nYoung heroes.\n\n## Guardrails\nFound family first.'
};
const institute = {
  id: 'inst-x', name: 'The Institute', category: 'institution',
  members: [{ componentId: 'dick' }],
  relationshipBoxes: [
    { fromId: 'dick', toId: 'inst-x', text: 'Sees the Institute as a second home.' },
    { fromId: 'tim', toId: 'inst-x', text: 'Tim studies here.' },
    { fromId: 'dick', toId: 'bruce', text: 'Member-to-member inside institution record.' }
  ],
  templateData: { schemaVersion: 1, entryType: 'institution', fields: {
    'ACS-INST-IDENTITY': 'A school.',
    'ACS-INST-RULE': 'No powers in the halls.'
  }, notes: {}, raw: '' }
};

// Normalize: members/boxes, group split, wrapped section, Notes excluded.
const norm = normalizeEnsembleRecord(batfamily);
assert.deepStrictEqual(norm.memberIds, ['dick', 'bruce', 'tim']);
assert.strictEqual(norm.boxes.length, 3);
assert.strictEqual(norm.groupBoxes.length, 0);
assert(norm.wrapped.startsWith('[character("Batfamily") {'));
assert(norm.wrapped.endsWith('}]'));
assert(norm.sectionText.includes('## Summary\nA family built from loss.'));
assert(norm.sectionText.includes('## Guardrails\nNo one kills.'));
assert(!norm.sectionText.includes('private'));

const normInst = normalizeEnsembleRecord(institute);
assert.strictEqual(normInst.groupBoxes.length, 2);
assert.strictEqual(normInst.boxes.length, 1);
assert(normInst.sectionText.includes('## The Rule'));

// Legacy headings fallback for section body.
const normTitans = normalizeEnsembleRecord(titans);
assert(normTitans.sectionText.includes('Young heroes.'));
assert(normTitans.wrapped.includes('[character("Titans")'));

// templateData structured wins over top-level.
const tdStructured = normalizeEnsembleRecord({
  id: 'e1', name: 'E1', category: 'ensemble',
  members: [{ componentId: 'old' }],
  relationshipBoxes: [{ fromId: 'old', toId: 'x', text: 'old box' }],
  templateData: { schemaVersion: 1, entryType: 'ensemble', fields: {
    'ACS-ENS-MEMBERS': [{ componentId: 'new', role: 'lead' }],
    'ACS-ENS-RELATIONSHIPS': { structured: [{ fromId: 'new', toId: 'y', text: 'new box' }], text: 'prose' }
  }, notes: {}, raw: '' }
});
assert.deepStrictEqual(tdStructured.memberIds, ['new']);
assert.strictEqual(tdStructured.boxes[0].text, 'new box');

// Both-endpoints default: tim unstaged holds dick->tim back.
let plan = planDistribution({
  ensembles: [batfamily], institutions: [institute],
  stagedIds: ['dick', 'bruce']
});
assert.strictEqual(plan.endpointMode, 'both');
assert.deepStrictEqual(plan.priorityOrder, ['character', 'institution', 'ensemble']);
const dickBlocks = plan.perMember.dick.blocks;
assert.deepStrictEqual(dickBlocks.map(b => b.kind), ['character', 'institution', 'ensemble']);
assert.strictEqual(dickBlocks[0].text, null);
assert(dickBlocks[1].text.includes('second home'));
assert(dickBlocks[2].text.includes("Trusts Bruce"));
assert.strictEqual(plan.perMember.bruce.blocks.length, 2);
assert(plan.heldBack.some(h => h.toId === 'tim' && h.reason === 'member not staged'));
assert(plan.heldBack.some(h => h.fromId === 'tim' && h.kind === 'institution'));
assert.strictEqual(plan.counts.inject, 3);
assert.strictEqual(plan.ensembleSections.length, 2);
assert(plan.ensembleSections[0].wrapped.includes('[character("Batfamily")'));

// Either mode loosens: dick->tim injects with dick staged.
plan = planDistribution({
  ensembles: [batfamily], stagedIds: ['dick', 'bruce'], endpointMode: 'either'
});
assert(plan.perMember.dick.blocks.some(b => b.toId === 'tim'));
assert(!plan.heldBack.some(h => h.toId === 'tim'));

// Priority reorder: ensemble before institution before character.
plan = planDistribution({
  ensembles: [batfamily], institutions: [institute],
  stagedIds: ['dick', 'bruce'],
  priorityOrder: ['ensemble', 'institution', 'character']
});
assert.deepStrictEqual(plan.perMember.dick.blocks.map(b => b.kind),
  ['ensemble', 'institution', 'character']);

// Conflict: same pair, differing text, unresolved injects nothing for pair.
plan = planDistribution({
  ensembles: [batfamily, titans], stagedIds: ['dick', 'bruce', 'tim']
});
assert.strictEqual(plan.conflicts.length, 1);
assert.strictEqual(plan.conflicts[0].fromId, 'dick');
assert.strictEqual(plan.conflicts[0].sources.length, 2);
assert.strictEqual(plan.conflicts[0].resolved, false);
assert(!plan.perMember.dick.blocks.some(b => b.toId === 'bruce' && b.kind === 'ensemble'));
assert(plan.heldBack.some(h => h.reason === 'unresolved conflict'));

// Override A / B / merged; sources never mutated.
const key = overrideKey('dick', 'bruce', ['ens-titans', 'ens-bat']);
const before = JSON.stringify([batfamily, titans]);
plan = planDistribution({
  ensembles: [batfamily, titans], stagedIds: ['dick', 'bruce', 'tim'],
  overrides: { [key]: { choice: 'B', ensembleId: 'ens-titans' } }
});
assert.strictEqual(plan.conflicts[0].resolved, true);
assert(plan.perMember.dick.blocks.some(b => b.text && b.text.includes('no longer needs')));
plan = planDistribution({
  ensembles: [batfamily, titans], stagedIds: ['dick', 'bruce', 'tim'],
  overrides: { [key]: { choice: 'merged', text: 'Trusts Bruce, proving independence.' } }
});
assert(plan.perMember.dick.blocks.some(b => b.text === 'Trusts Bruce, proving independence.' && b.override));
assert.strictEqual(JSON.stringify([batfamily, titans]), before);

// Identical duplicate pair is not a conflict, injects once.
const dupe = JSON.parse(JSON.stringify(titans));
dupe.relationshipBoxes[0].text = "Trusts Bruce's judgment, resents his silence.";
plan = planDistribution({ ensembles: [batfamily, dupe], stagedIds: ['dick', 'bruce', 'tim'] });
assert.strictEqual(plan.conflicts.length, 0);
assert.strictEqual(plan.perMember.dick.blocks.filter(b => b.toId === 'bruce').length, 1);

// Raw fallback flag when member has no Relationships field.
plan = planDistribution({
  ensembles: [batfamily], stagedIds: ['dick', 'bruce'],
  hasRelationships: { dick: false, bruce: true }
});
assert.strictEqual(plan.perMember.dick.rawFallback, true);
assert.strictEqual(plan.perMember.bruce.rawFallback, false);

// Empty input is a clean empty plan.
plan = planDistribution({});
assert.deepStrictEqual(plan.counts, { inject: 0, heldBack: 0 });
assert.deepStrictEqual(plan.conflicts, []);

console.log('ensemble assembly planner ok');
