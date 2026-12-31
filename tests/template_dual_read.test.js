'use strict';
const assert = require('assert');
const C = require('../js/template_conversion.js');
const E = require('../js/template_editor.js');

// Defaults identical shape / IDs
const shape = C.defaultShapeState();
assert.strictEqual(shape.templates.character.elements[0].id, 'ACS-CHAR-IDENTITY');
assert.strictEqual(shape.templates.institution.elements.find(e => e.type === 'members').label, 'Associated Characters');
assert.strictEqual(C.resolveShapeState(null).source, 'built-in defaults');
assert.ok(C.resolveShapeState('{bad').warnings.length);

// Saved shape rename/reorder/custom optional Special Mechanics
const saved = C.defaultShapeState();
const scen = saved.templates.scenario;
scen.elements[0].label = 'Where It Happens';
scen.elements.push({ kind: 'divider', id: 'AF-DIV-MECH', label: 'Mechanics', includeHeading: true });
scen.elements.push({ kind: 'field', id: 'AF-SPECIAL-MECHANICS', label: 'Special Mechanics', type: 'text', size: 'medium', guidance: 'Only when needed.', delphiApproved: false });
const resolved = C.resolveShapeState(JSON.stringify(saved));
assert.strictEqual(resolved.source, 'saved Dashboard shape');
const template = resolved.state.templates.scenario;
let state = C.createEditorState({ category: 'scenario', name: 'Test', content: '## Setting\n\nA port.' }, template);
assert.strictEqual(state.fields['ACS-SCEN-SETTING'], 'A port.');
let mirror = C.generatedMirror(state, template);
assert.ok(mirror.includes('## Where It Happens'));
assert.ok(!mirror.includes('Special Mechanics'), 'empty optional custom field omitted');
state.fields['AF-SPECIAL-MECHANICS'] = 'Roll twice.';
mirror = C.generatedMirror(state, template);
assert.ok(mirror.includes('## Mechanics'));
assert.ok(mirror.includes('## Special Mechanics\n\nRoll twice.'));

// Legacy parse, aliases, Notes exclusion, Raw verbatim, version tag
const charTemplate = C.defaultTemplate('character');
state = C.createEditorState({
  category: 'character', name: 'Ada',
  content: '## Identity & Background\n\nAda.\n\n## Portrayal Guardrails\n\nStay kind.\n\n## Notes\n\nPrivate.\n\n## Example Dialogue\n\n"Hi > there"'
}, charTemplate);
assert.strictEqual(state.fields['ACS-CHAR-GUARDRAILS'], 'Stay kind.');
assert.strictEqual(state.notes['ACS-CHAR-NOTES'], 'Private.');
assert.ok(state.raw.includes('## Example Dialogue'));
mirror = C.generatedMirror(state, charTemplate);
assert.ok(!mirror.includes('Private.'));
assert.ok(mirror.endsWith('"Hi > there"'));

// templateData precedence over legacy content
state = C.createEditorState({
  category: 'character', name: 'Ada', content: '## Identity & Background\n\nLegacy.',
  templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'character',
    fields: { 'ACS-CHAR-IDENTITY': 'JSON wins.', 'AF-UNKNOWN': 'Keep me.' },
    notes: { 'AF-UNKNOWN-NOTE': 'Keep note.' }, raw: 'Raw verbatim.', versionTag: 'CW' }
}, charTemplate);
assert.strictEqual(state.fields['ACS-CHAR-IDENTITY'], 'JSON wins.');
mirror = C.generatedMirror(state, charTemplate);
assert.ok(!mirror.includes('Version Tag'), 'version tag metadata not generated into mirror');
assert.ok(!mirror.includes('CW'), 'version tag value not duplicated in mirror');
assert.deepStrictEqual(state.unknownFieldIds, ['AF-UNKNOWN']);
assert.deepStrictEqual(state.unknownNoteIds, ['AF-UNKNOWN-NOTE']);
assert.strictEqual(state.rawPopulated, true);

// Save payload preservation: unknown record/structured/Phase C fields
const ensTemplate = C.defaultTemplate('ensemble');
const existing = {
  id: 'ens1', name: 'Team', category: 'ensemble', content: 'old', customFuture: { keep: true },
  members: [{ componentId: 'a', role: 'Lead' }], memberIds: ['a'],
  relationshipBoxes: [{ fromId: 'a', toId: 'b', text: 'Trust.' }],
  setting: 'Phase C setting', notes: 'Top-level private'
};
state = C.createEditorState(existing, ensTemplate);
state.fields['ACS-ENS-SUMMARY'] = 'A team.';
const payload = C.buildSavePayload(existing, state, ensTemplate, { name: 'Team' });
assert.deepStrictEqual(payload.customFuture, { keep: true });
assert.deepStrictEqual(payload.members, existing.members);
assert.deepStrictEqual(payload.memberIds, ['a']);
assert.deepStrictEqual(payload.relationshipBoxes, existing.relationshipBoxes);
assert.strictEqual(payload.setting, 'Phase C setting');
assert.strictEqual(payload.notes, 'Top-level private');
assert.ok(payload.templateData.fields['ACS-ENS-MEMBERS']);
assert.ok(!payload.content.includes('Top-level private'));
assert.ok(!payload.content.includes('Lead'), 'structured-only members not duplicated into mirror');

// Structured text edit preserves structured data
let value = C.updateFieldValue([{ componentId: 'a' }], 'Prose.');
assert.deepStrictEqual(value, { structured: [{ componentId: 'a' }], text: 'Prose.' });
value = C.updateFieldValue(value, '');
assert.deepStrictEqual(value, [{ componentId: 'a' }]);
assert.ok(E.structuredSummary([{ componentId: 'a' }], null, 'members').includes('1 structured member'));

// Raw reparse preserves Notes/unknown/version
const prior = state;
const reparsed = C.reparseRawState(
  { category: 'character', name: 'Ada' }, 'character',
  '## Identity & Background\n\nEdited raw.', charTemplate,
  { ...prior, notes: { 'ACS-CHAR-NOTES': 'Still private.' },
    fields: { 'AF-UNKNOWN': 'Keep.' }, versionTag: 'YJ' });
assert.strictEqual(reparsed.fields['ACS-CHAR-IDENTITY'], 'Edited raw.');
assert.strictEqual(reparsed.notes['ACS-CHAR-NOTES'], 'Still private.');
assert.strictEqual(reparsed.fields['AF-UNKNOWN'], 'Keep.');
assert.strictEqual(reparsed.versionTag, 'YJ');

// Bio / Initial Message Raw-only
for (const category of ['bio', 'initial_message']) {
  const rawState = C.createEditorState({ category, content: '## Anything\n\nVerbatim.' }, null);
  assert.strictEqual(rawState.raw, '## Anything\n\nVerbatim.');
  assert.strictEqual(C.generatedMirror(rawState, null), '## Anything\n\nVerbatim.');
}

// Generated order follows template order
const ordered = C.defaultTemplate('scenario');
ordered.elements.reverse();
state = C.createEditorState({ category: 'scenario', content: '## Setting\n\nS\n\n## Tone\n\nT' }, ordered);
mirror = C.generatedMirror(state, ordered);
assert.ok(mirror.indexOf('## Tone') < mirror.indexOf('## Setting'));

console.log('template dual-read ok');
