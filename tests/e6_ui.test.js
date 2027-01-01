const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../js/ensemble_assembly.js');

const dick = { id: 'dick', name: 'Dick Grayson', category: 'character', content: '## Relationships\nThese folks.' };
const bruce = { id: 'bruce', name: 'Bruce Wayne', category: 'character', content: '## Identity\nBat.' };
const batfamily = {
  id: 'ens-bat', name: 'Batfamily', category: 'ensemble',
  members: [{ componentId: 'dick' }, { componentId: 'bruce' }, { componentId: 'tim' }],
  relationshipBoxes: [
    { fromId: 'dick', toId: 'bruce', text: "Trusts Bruce's judgment, resents his silence." },
    { fromId: 'dick', toId: 'tim', text: 'Protective older brother.' }
  ],
  content: '## Summary\nFamily.'
};
const titans = {
  id: 'ens-titans', name: 'Titans', category: 'ensemble',
  members: [{ componentId: 'dick' }, { componentId: 'bruce' }],
  relationshipBoxes: [
    { fromId: 'dick', toId: 'bruce', text: "Proving he no longer needs Bruce's approval." }
  ],
  content: '## Summary\nYoung heroes.'
};
const batfamilyBefore = JSON.stringify(batfamily);
const titansBefore = JSON.stringify(titans);

function planWith(overrides, mode) {
  return E.planDistribution({
    ensembles: [batfamily, titans], institutions: [],
    stagedIds: ['dick', 'bruce'],
    endpointMode: mode || 'both',
    priorityOrder: ['character', 'institution', 'ensemble'],
    overrides: overrides || {},
    hasRelationships: { dick: true }
  });
}

// Priority arrows: move, edges, unknown, no mutation.
const order = ['character', 'institution', 'ensemble'];
assert.deepStrictEqual(E.movePriority(order, 'ensemble', -1), ['character', 'ensemble', 'institution']);
assert.deepStrictEqual(E.movePriority(order, 'character', 1), ['institution', 'character', 'ensemble']);
assert.deepStrictEqual(E.movePriority(order, 'character', -1), order);
assert.deepStrictEqual(E.movePriority(order, 'ensemble', 1), order);
assert.deepStrictEqual(E.movePriority(order, 'bogus', 1), order);
assert.deepStrictEqual(order, ['character', 'institution', 'ensemble']);
assert.strictEqual(E.PRIORITY_LABELS.character, "Character's own Relationships");
assert.strictEqual(E.PRIORITY_LABELS.institution, 'Institution — member to group');
assert.strictEqual(E.PRIORITY_LABELS.ensemble, 'Ensemble — member to member');

// Conflict + Use A/B writes {choice: ensembleId}; planner honors it.
let plan = planWith({});
assert.strictEqual(plan.conflicts.length, 1);
const conflict = plan.conflicts[0];
const key = E.conflictKey(conflict);
assert.strictEqual(key, E.overrideKey('dick', 'bruce', ['ens-titans', 'ens-bat']));

let overrides = E.applyOverride({}, conflict, { choice: 'ens-bat' });
assert.deepStrictEqual(overrides, { [key]: { choice: 'ens-bat' } });
plan = planWith(overrides);
assert(plan.conflicts[0].resolved);
assert.strictEqual(E.resolutionLabel(plan.conflicts[0]), 'A (Batfamily)');
assert(plan.perMember.dick.blocks.some(b => (b.text||'').includes("Trusts Bruce")));
assert(!plan.perMember.dick.blocks.some(b => (b.text||'').includes('Proving he')));

overrides = E.applyOverride(overrides, conflict, { choice: 'ens-titans' });
plan = planWith(overrides);
assert.strictEqual(E.resolutionLabel(plan.conflicts[0]), 'B (Titans)');
assert(plan.perMember.dick.blocks.some(b => (b.text||'').includes('Proving he')));

// Merge prefill A — B; Save merge writes {choice:'merged',text}.
assert.strictEqual(E.mergePrefill(conflict),
  "Trusts Bruce's judgment, resents his silence. — Proving he no longer needs Bruce's approval.");
overrides = E.applyOverride({}, conflict, { choice: 'merged', text: '  Trusts Bruce, proving independence.  ' });
assert.deepStrictEqual(overrides, { [key]: { choice: 'merged', text: 'Trusts Bruce, proving independence.' } });
plan = planWith(overrides);
assert.strictEqual(E.resolutionLabel(plan.conflicts[0]), 'merged text');
assert(plan.perMember.dick.blocks.some(b => b.text === 'Trusts Bruce, proving independence.'));

// Clear resolution returns unresolved; applyOverride never mutates input.
const cleared = E.applyOverride(overrides, conflict, null);
assert.deepStrictEqual(cleared, {});
assert.deepStrictEqual(overrides, { [key]: { choice: 'merged', text: 'Trusts Bruce, proving independence.' } });
plan = planWith(cleared);
assert(!plan.conflicts[0].resolved);
assert.strictEqual(E.resolutionLabel(plan.conflicts[0]), '');

// Source ensembles never mutated by resolutions.
assert.strictEqual(JSON.stringify(batfamily), batfamilyBefore);
assert.strictEqual(JSON.stringify(titans), titansBefore);

// Live counts text: mockup wording, unresolved split, empty plan.
plan = E.planDistribution({
  ensembles: [batfamily], institutions: [], stagedIds: ['dick', 'bruce'],
  endpointMode: 'both', priorityOrder: order, overrides: {}, hasRelationships: { dick: true }
});
assert.strictEqual(E.planSummary(plan).text, '1 boxes will inject · 1 held back — member not staged');
plan = planWith({});
const summary = E.planSummary(plan);
assert.strictEqual(summary.memberNotStaged, 1);
assert.strictEqual(summary.unresolved, 2);
assert(summary.text.includes('held back — member not staged'));
assert(summary.text.includes('held back — unresolved conflict'));
assert.strictEqual(E.planSummary(null).text, '0 boxes will inject · 0 held back');

// Frozen conflict order: known keys keep place, new append, vanished drop.
const c2 = { fromId: 'bruce', toId: 'dick', sources: [
  { ensembleId: 'ens-bat', ensembleName: 'Batfamily', text: 'Proud.' },
  { ensembleId: 'ens-titans', ensembleName: 'Titans', text: 'Distant.' }
] };
let ordered = E.orderConflicts([conflict, c2], []);
assert.deepStrictEqual(ordered.keys, [key, E.conflictKey(c2)]);
ordered = E.orderConflicts([c2, conflict], ordered.keys);
assert.deepStrictEqual(ordered.conflicts.map(c => c.fromId), ['dick', 'bruce'],
  'plan order flip does not re-sort under editing');
ordered = E.orderConflicts([c2], ordered.keys);
assert.deepStrictEqual(ordered.keys, [E.conflictKey(c2)]);

// --- Source wiring / copy assertions ---
const root = path.join(__dirname, '..');
const assembler = fs.readFileSync(path.join(root, 'js/assembler.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

// Cards sit after Cast Relationships, before Receipts.
const castAt = index.indexOf('<h3>Cast Relationships</h3>');
const assemblyAt = index.indexOf('id="assembler-ensemble-assembly"');
const checkerAt = index.indexOf('id="assembler-ensemble-checker"');
const receiptsAt = index.indexOf('id="assembler-receipts-accordion"');
assert(castAt !== -1 && castAt < assemblyAt && assemblyAt < checkerAt && checkerAt < receiptsAt);
assert(index.includes('No ensembles or institutions staged or attached.'));

// Cache bumps.
assert(index.includes('style.css?v=22.2'));
assert(index.includes('js/ensemble_assembly.js?v=2'));
assert(index.includes('js/assembler.js?v=20.7.0'));

// Mockup copy + icon/text states.
for (const copy of [
  'Ensemble Assembly', 'Require both members present',
  'Off = inject when either endpoint is staged', '● On', '○ Off',
  'Relationship order', 'Ensemble Checker', 'warn only, export never blocked',
  '✓ No conflicts', 'Merge and edit', 'Save merge', 'Clear resolution',
  'Choice applies to this Project only. Source ensembles are never changed.',
  '✓ Resolved — using', 'Unresolved — neither box injects until you choose'
]) assert(assembler.includes(copy), 'missing copy: ' + copy);
assert(assembler.includes('Use ${letter}'));

// Persistence via existing patch/autosave path.
assert(assembler.includes("projectEnsembleEndpointMode = e.target.checked ? 'both' : 'either'"));
assert(assembler.includes('E.movePriority('));
assert(assembler.includes("{ choice: useBtn.dataset.e6Use }"));
assert(assembler.includes("{ choice: 'merged', text: textValue }"));
assert(assembler.includes('E.applyOverride(projectEnsembleOverrides, conflict, null)'));
assert(assembler.includes('markProjectDirty();\n      updateTokensEstimate();'),
  'settings/resolutions persist via markProjectDirty autosave');
assert(assembler.includes('ensembleEndpointMode: projectEnsembleEndpointMode'));
assert(assembler.includes('ensembleOverrides: JSON.parse(JSON.stringify(projectEnsembleOverrides'));

// Refresh rides updateTokensEstimate; frozen order + merge drafts preserved.
assert(assembler.includes('renderEnsembleAssembly(plan, nameById)'));
assert(assembler.includes('E.orderConflicts(plan.conflicts || [], frozenConflictKeys)'));
assert(assembler.includes('ensembleMergeDrafts[e.target.dataset.e6Merge] = e.target.value'));
assert(assembler.includes("active.classList.contains('e6-merge-text')"),
  'checker not rebuilt under active merge edit');
assert(assembler.includes('wireEnsembleAssembly();'));

// Health warning, warn-only.
assert(assembler.includes('Ensemble Checker: ${unresolvedConflicts} unresolved relationship conflict'));
assert(assembler.includes('Export is not blocked.'));

// Styles present, labels not color alone.
for (const cls of ['.e6-toggle-row', '.e6-priority-row', '.e6-conflict-sources', '.e6-conflict-resolved']) {
  assert(css.includes(cls), 'missing css ' + cls);
}
assert(assembler.includes('aria-label="Move'));
assert(assembler.includes('aria-pressed='));

console.log('e6 ui ok');
