const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../js/ensemble_assembly.js');

const dick = {
  id: 'dick', name: 'Dick Grayson', category: 'character',
  content: '## Identity & Background\nEldest.\n\n## Relationships\nThese folks matter.\n\n## Guardrails\nNo killing.',
  templateData: { schemaVersion: 1, entryType: 'character', fields: {
    'ACS-CHAR-RELATIONSHIPS': 'These folks matter.'
  }, notes: {}, raw: '' }
};
const bruce = {
  id: 'bruce', name: 'Bruce Wayne', category: 'character',
  content: '## Identity & Background\nThe Bat.'
};
const batfamily = {
  id: 'ens-bat', name: 'Batfamily', category: 'ensemble',
  members: [{ componentId: 'dick' }, { componentId: 'bruce' }, { componentId: 'tim' }],
  relationshipBoxes: [
    { fromId: 'dick', toId: 'bruce', text: "Trusts Bruce's judgment, resents his silence." },
    { fromId: 'dick', toId: 'tim', text: 'Protective older brother.' }
  ],
  templateData: { schemaVersion: 1, entryType: 'ensemble', fields: {
    'ACS-ENS-SUMMARY': 'A family built from loss.',
    'ACS-ENS-FACTS': 'Operates from the Cave.',
    'ACS-ENS-GUARDRAILS': 'No one kills.',
    'ACS-ENS-RELATIONSHIPS': 'PROSE THAT MUST NOT COMPILE WHOLE'
  }, notes: {}, raw: '' },
  content: '## Summary\nA family built from loss.\n\n## Relationships\nPROSE THAT MUST NOT COMPILE WHOLE'
};
const titans = {
  id: 'ens-titans', name: 'Titans', category: 'ensemble',
  members: [{ componentId: 'dick' }, { componentId: 'bruce' }],
  relationshipBoxes: [
    { fromId: 'dick', toId: 'bruce', text: "Proving he no longer needs Bruce's approval." }
  ],
  content: '## Summary\nYoung heroes.'
};
const institute = {
  id: 'inst-x', name: 'The Institute', category: 'institution',
  members: [{ componentId: 'dick' }],
  relationshipBoxes: [{ fromId: 'dick', toId: 'inst-x', text: 'Sees the Institute as a second home.' }],
  templateData: { schemaVersion: 1, entryType: 'institution', fields: {
    'ACS-INST-IDENTITY': 'A school.'
  }, notes: {}, raw: '' }
};
const nameForId = id => ({ dick: 'Dick Grayson', bruce: 'Bruce Wayne', tim: 'Tim Drake', 'inst-x': 'The Institute' })[id] || id;

function planFor({ staged, attached, settings }) {
  const inputs = E.collectEnsembleInputs({ stagedComponents: staged, attachedComponents: attached });
  const s = E.projectEnsembleSettings(settings || {});
  return E.planDistribution({
    ensembles: inputs.ensembles, institutions: inputs.institutions,
    stagedIds: staged.map(c => c.id),
    endpointMode: s.ensembleEndpointMode, priorityOrder: s.relationshipPriority,
    overrides: s.ensembleOverrides,
    hasRelationships: { dick: true, bruce: false }
  });
}

// Staged ensemble: wrapped section only, never whole consumer content.
let plan = planFor({ staged: [dick, bruce, batfamily], attached: [] });
assert.strictEqual(plan.ensembleSections.length, 1);
assert(plan.ensembleSections[0].wrapped.startsWith('[character("Batfamily") {'));
assert(plan.ensembleSections[0].wrapped.includes('A family built from loss.'));
assert(!plan.ensembleSections[0].wrapped.includes('PROSE THAT MUST NOT COMPILE WHOLE'));

// Attached unstaged distributes + section; dedupe staged+ref by id.
plan = planFor({ staged: [dick, bruce], attached: [batfamily, institute] });
assert.strictEqual(plan.ensembleSections.length, 2);
assert(plan.perMember.dick.blocks.some(b => b.kind === 'institution'));
const deduped = E.collectEnsembleInputs({
  stagedComponents: [dick, batfamily], attachedComponents: [batfamily, institute, dick]
});
assert.deepStrictEqual(deduped.ensembles.map(c => c.id), ['ens-bat']);
assert.deepStrictEqual(deduped.institutions.map(c => c.id), ['inst-x']);

// Both default holds dick->tim back; either injects it.
assert(!plan.perMember.dick.blocks.some(b => b.toId === 'tim'));
plan = planFor({ staged: [dick, bruce], attached: [batfamily], settings: { ensembleEndpointMode: 'either' } });
assert(plan.perMember.dick.blocks.some(b => b.toId === 'tim'));

// Priority: character prose stays, institution block before ensemble block
// inside the Relationships section, before the next heading.
plan = planFor({ staged: [dick, bruce], attached: [batfamily, institute] });
let out = E.appendDistributedBlocks(dick.content, plan.perMember.dick.blocks, { nameForId });
const relAt = out.indexOf('These folks matter.');
const instAt = out.indexOf('second home');
const ensAt = out.indexOf("Trusts Bruce");
const guardAt = out.indexOf('## Guardrails');
assert(relAt !== -1 && relAt < instAt && instAt < ensAt && ensAt < guardAt, out);
assert(out.includes('- Toward The Institute: Sees the Institute as a second home.'));
assert(out.includes('- Toward Bruce Wayne (Batfamily):'));

// Priority reorder flips institution/ensemble block order.
plan = planFor({ staged: [dick, bruce], attached: [batfamily, institute],
  settings: { relationshipPriority: ['character', 'ensemble', 'institution'] } });
out = E.appendDistributedBlocks(dick.content, plan.perMember.dick.blocks, { nameForId });
assert(out.indexOf("Trusts Bruce") < out.indexOf('second home'));

// Renamed heading label is found; Relationships fallback still works.
const renamed = '## Bonds\nThese folks matter.\n\n## Guardrails\nNo killing.';
out = E.appendDistributedBlocks(renamed, plan.perMember.dick.blocks,
  { headingLabel: 'Bonds', nameForId });
assert(out.indexOf('second home') < out.indexOf('## Guardrails'));
assert(E.hasRelationshipsSection(renamed, 'Bonds'));
assert(!E.hasRelationshipsSection(renamed, 'Relationships'));

// Raw fallback: no Relationships section -> appended at end with heading.
plan = planFor({ staged: [dick, bruce], attached: [{
  ...batfamily,
  relationshipBoxes: [{ fromId: 'bruce', toId: 'dick', text: 'Proud, rarely says so.' }]
}] });
out = E.appendDistributedBlocks(bruce.content, plan.perMember.bruce.blocks, { nameForId });
assert(out.endsWith('## Relationships\n- Toward Dick Grayson (Batfamily): Proud, rarely says so.'), out);

// Manual Cast Relationships rows come after distributed blocks (assembler
// injects them onto this output; simulate its markdown append shape).
const manual = out + '\n\nRelationships:\n- Toward {{User}}: Wary, warming.';
assert(manual.indexOf('Proud, rarely') < manual.indexOf('Wary, warming'));

// Override respected; unresolved conflict injects nothing for the pair.
plan = planFor({ staged: [dick, bruce], attached: [batfamily, titans] });
assert.strictEqual(plan.conflicts.length, 1);
assert(!(plan.perMember.dick && plan.perMember.dick.blocks.some(b => b.toId === 'bruce' && b.kind === 'ensemble')));
const key = E.overrideKey('dick', 'bruce', ['ens-bat', 'ens-titans']);
plan = planFor({ staged: [dick, bruce], attached: [batfamily, titans],
  settings: { ensembleOverrides: { [key]: { choice: 'merged', text: 'Trusts Bruce, proving independence.' } } } });
out = E.appendDistributedBlocks(dick.content, plan.perMember.dick.blocks, { nameForId });
assert(out.includes('- Toward Bruce Wayne (merged): Trusts Bruce, proving independence.'));

// Settings defaults + normalization.
assert.deepStrictEqual(E.projectEnsembleSettings(null), {
  ensembleEndpointMode: 'both',
  relationshipPriority: ['character', 'institution', 'ensemble'],
  ensembleOverrides: {}
});
assert.strictEqual(E.projectEnsembleSettings({ ensembleEndpointMode: 'bogus' }).ensembleEndpointMode, 'both');

// Token estimate length includes sections + injection.
plan = planFor({ staged: [dick, bruce], attached: [batfamily, institute] });
const planned = E.plannedTextLength(plan, nameForId);
assert(planned > plan.ensembleSections[0].wrapped.length);
assert(planned >= plan.ensembleSections.reduce((n, s) => n + s.wrapped.length, 0));

// --- Source wiring assertions ---
const root = path.join(__dirname, '..');
const assembler = fs.readFileSync(path.join(root, 'js/assembler.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert(index.indexOf('js/ensemble_assembly.js?v=1') !== -1);
assert(index.indexOf('js/ensemble_assembly.js') < index.indexOf('js/assembler.js'),
  'planner loads before assembler');
assert(index.includes('js/assembler.js?v=20.6.0'));
assert(assembler.includes('buildEnsemblePlan(stagedComps, attachedComps, nameById)'));
assert(assembler.includes('E.isEnsembleCategory(comp.category)'),
  'staged ensemble excluded from whole-content buckets');
assert(assembler.includes('appendDistributedBlocks'));
assert(assembler.includes('personalityParts.push(section.wrapped)'));
assert(assembler.includes('E.plannedTextLength(plan, plan._nameForId)'),
  'token estimate includes planned injection');
assert(assembler.includes('applyEnsembleSettings(project)'));
assert(assembler.includes('ensembleEndpointMode: projectEnsembleEndpointMode'));
assert(assembler.includes('relationshipPriority: [...projectRelationshipPriority]'));
assert(assembler.includes('ensembleOverrides: JSON.parse(JSON.stringify(projectEnsembleOverrides'));
assert(assembler.includes('resetEnsembleSettings()'));

console.log('e6 compile ok');
