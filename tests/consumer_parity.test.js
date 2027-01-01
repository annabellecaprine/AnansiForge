'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/template_conversion.js');

// Zoe-like character: templateData generated content equals the saved mirror
// section-for-section; Notes and Version Tag never transmit.
const charTemplate = C.defaultTemplate('character');
const legacy = [
  '## Identity & Background', '', 'Zoe Washburne, first mate.', '',
  '## Version Tag', '', 'Primary | Firefly', '',
  '## Core Psychology', '', 'Steady under fire.', '',
  '## Relationships', '', '**Wash:** Her beloved husband.', '',
  '## Appearance', '', 'Tall, athletic Black woman with long dark hair.', '',
  '## Portrayal Guardrails', '', 'Not an emotionless soldier.', '',
  '## Notes', '', "Zoe doesn't need to prove she's dangerous."
].join('\n');
const state = C.createEditorState({ category: 'character', name: 'Zoe Washburne', content: legacy }, charTemplate);
const saved = C.buildSavePayload({ id: 'zoe', name: 'Zoe Washburne', category: 'character', content: legacy }, state, charTemplate);
const info = C.consumerContentInfo(saved);
assert.strictEqual(info.source, 'templateData');
assert.strictEqual(info.content, saved.content, 'consumer content equals saved mirror');
for (const heading of ['Identity & Background', 'Core Psychology', 'Relationships', 'Appearance', 'Guardrails']) {
  assert.strictEqual(info.content.split('## ' + heading).length - 1, 1, heading + ' exactly once');
}
assert.ok(!info.content.includes('Version Tag'));
assert.ok(!info.content.includes('Primary | Firefly'));
assert.ok(!info.content.includes("doesn't need to prove"));
assert.ok(!info.content.includes('## Notes'));

// Legacy fallback: no templateData, content unchanged byte-for-byte.
const legacyOnly = { category: 'character', name: 'Old', content: '## Identity\n\nLegacy body.' };
assert.strictEqual(C.consumerContent(legacyOnly), legacyOnly.content);
assert.strictEqual(C.consumerContentInfo(legacyOnly).source, 'legacy');
// Invalid templateData also falls back, never throws.
assert.strictEqual(C.consumerContent({ category: 'character', content: 'L', templateData: { bogus: true } }), 'L');
assert.strictEqual(C.consumerContent(null), '');
assert.strictEqual(C.consumerContent({ category: 'bio', content: 'Bio raw.' }), 'Bio raw.');

// Unknown field IDs: fall back to legacy mirror, diagnostic flag set, no loss.
const unknown = {
  category: 'character', name: 'Ada', content: '## Identity & Background\n\nAda.\n\n## Custom Thing\n\nKeep me.',
  templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'character',
    fields: { 'ACS-CHAR-IDENTITY': 'Ada.', 'AF-CUSTOM-THING': 'Keep me.' }, notes: {}, raw: '' }
};
const unknownInfo = C.consumerContentInfo(unknown);
assert.strictEqual(unknownInfo.unknownFieldFallback, true);
assert.strictEqual(unknownInfo.source, 'legacy-unknown-fields');
assert.deepStrictEqual(unknownInfo.unknownFieldIds, ['AF-CUSTOM-THING']);
assert.strictEqual(unknownInfo.content, unknown.content, 'fallback preserves mirror exactly');
assert.ok(unknownInfo.content.includes('Keep me.'));

// Scenario Special Mechanics via saved shape: empty omitted, filled included.
const shape = C.defaultShapeState();
shape.templates.scenario.elements.push(
  { kind: 'divider', id: 'AF-DIV-MECH', label: 'Mechanics', includeHeading: true },
  { kind: 'field', id: 'AF-SPECIAL-MECHANICS', label: 'Special Mechanics', type: 'text',
    size: 'medium', guidance: 'Only when needed.', delphiApproved: false });
const scen = { category: 'scenario', name: 'S', content: 'stale mirror',
  templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'scenario',
    fields: { 'ACS-SCEN-SETTING': 'A port.' }, notes: {}, raw: '' } };
assert.ok(!C.consumerContent(scen, shape).includes('Special Mechanics'));
scen.templateData.fields['AF-SPECIAL-MECHANICS'] = 'Roll twice.';
const scenOut = C.consumerContent(scen, shape);
assert.ok(scenOut.includes('## Mechanics'));
assert.ok(scenOut.includes('## Special Mechanics\n\nRoll twice.'));

// Ensemble structured members/boxes preserved, not duplicated into content.
const ens = { category: 'ensemble', name: 'Team', content: 'stale',
  members: [{ componentId: 'a', role: 'Lead' }], memberIds: ['a'],
  relationshipBoxes: [{ fromId: 'a', toId: 'b', text: 'Trust.' }],
  templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'ensemble',
    fields: { 'ACS-ENS-SUMMARY': 'A team.', 'ACS-ENS-RELATIONSHIPS': 'They trust each other.' },
    notes: {}, raw: '' } };
const ensOut = C.consumerContent(ens);
assert.ok(ensOut.includes('## Summary\n\nA team.'));
assert.ok(ensOut.includes('They trust each other.'));
assert.ok(!ensOut.includes('Lead'), 'structured member not duplicated');
assert.strictEqual(ensOut.toLowerCase().split('trust').length - 1, 1, 'relationship text once, box not duplicated');

// Delphi completeness: missing = standard box absent from shape; empty listed.
const full = C.delphiCompleteness(saved);
assert.strictEqual(full.complete, true);
assert.ok(full.empty.some(e => e.id === 'ACS-CHAR-VOICE'), 'unfilled standard box listed as empty');
const noGuardrails = C.defaultShapeState();
noGuardrails.templates.character.elements =
  noGuardrails.templates.character.elements.filter(e => e.id !== 'ACS-CHAR-GUARDRAILS');
const incomplete = C.delphiCompleteness(saved, noGuardrails);
assert.strictEqual(incomplete.templateIncomplete, true);
assert.deepStrictEqual(incomplete.missing, [{ id: 'ACS-CHAR-GUARDRAILS', label: 'Guardrails' }]);

// Delphi snapshot body parity: templateData record snapshot equals the
// snapshot built from its mirror content; hash identical.
global.window = { AnansiTemplateConversion: C };
global.localStorage = { getItem: () => null };
require('../js/delphi.js');
const Delphi = global.window.Delphi;
assert.ok(Delphi && Delphi.buildComponentContentSnapshot && Delphi.delphiCompleteness);
const snapFromData = Delphi.buildComponentContentSnapshot(saved);
const snapFromMirror = Delphi.buildComponentContentSnapshot(
  { name: saved.name, category: 'character', content: saved.content });
assert.strictEqual(snapFromData, snapFromMirror);
assert.strictEqual(Delphi.computeContentHash(snapFromData), Delphi.computeContentHash(snapFromMirror));
assert.ok(!snapFromData.includes('Version Tag'));
assert.ok(!snapFromData.includes("doesn't need to prove"));
assert.strictEqual(Delphi.delphiCompleteness(saved).complete, true);

// Wiring: assembler routes through helper, overrides win, universe untouched.
const assembler = fs.readFileSync(path.join(__dirname, '..', 'js', 'assembler.js'), 'utf8');
assert.ok(assembler.includes('finalContentFor(id, comp)'));
assert.ok(assembler.includes('openTweakModal(id, comp.name, consumerContent(comp))'));
assert.ok(assembler.includes('contentOverrides[id] !== undefined ? contentOverrides[id] : consumerContent(comp)'));
assert.ok(assembler.includes('uni.content'), 'universe content path retained');
// Remaining comp.content mentions: helper fallback, relationship injection
// reading already-resolved finalComp content (x2), and its explanatory comment.
assert.strictEqual(assembler.split('comp.content').length - 1, 4);
const delphiSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'delphi.js'), 'utf8');
assert.ok(delphiSrc.includes('consumerBody(comp)'));

console.log('consumer parity ok');
