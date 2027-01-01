'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/template_conversion.js');

function character(fields, notes) {
  return { category: 'character', name: 'Ada', content: 'legacy mirror',
    templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'character',
      fields: fields || {}, notes: notes || {}, raw: '' } };
}
const allFilled = {};
C.defaultTemplate('character').elements
  .filter(e => e.kind === 'field' && e.delphiApproved && e.type !== 'notes')
  .forEach(e => { allFilled[e.id] = 'Filled.'; });

// Field map: present/empty/missing by ID, renamed mapped, custom flagged.
let map = C.templateFieldMap(character({ 'ACS-CHAR-IDENTITY': 'Ada.' }));
let byId = Object.fromEntries(map.map(f => [f.id, f]));
assert.strictEqual(byId['ACS-CHAR-IDENTITY'].status, 'present');
assert.strictEqual(byId['ACS-CHAR-GUARDRAILS'].status, 'empty');
assert.strictEqual(byId['ACS-CHAR-GUARDRAILS'].delphiApproved, true);
assert.strictEqual(byId['ACS-RAW'].type, 'raw');

const custom = C.defaultShapeState();
custom.templates.character.elements =
  custom.templates.character.elements.filter(e => e.id !== 'ACS-CHAR-GUARDRAILS');
custom.templates.character.elements
  .find(e => e.id === 'ACS-CHAR-APPEARANCE').label = 'What Your Eyeballs See';
custom.templates.character.elements.push({ kind: 'field', id: 'AF-SPECIAL',
  label: 'Special Mechanics', type: 'text', size: 'medium',
  guidance: 'Only when needed.', delphiApproved: false });
map = C.templateFieldMap(character(allFilled), custom);
byId = Object.fromEntries(map.map(f => [f.id, f]));
assert.strictEqual(byId['ACS-CHAR-GUARDRAILS'].status, 'missing');
assert.strictEqual(byId['ACS-CHAR-APPEARANCE'].renamed, true);
assert.strictEqual(byId['ACS-CHAR-APPEARANCE'].standardLabel, 'Appearance');
assert.strictEqual(byId['AF-SPECIAL'].custom, true);

// Prompt context: silent when complete/default (calibration unchanged),
// explicit Template incomplete + ID mapping when missing/renamed/custom.
assert.strictEqual(C.delphiFieldMapContext(character(allFilled)), '');
const context = C.delphiFieldMapContext(character(allFilled), custom);
assert.ok(context.includes('[TEMPLATE FIELD MAP]'));
assert.ok(context.includes('ACS-CHAR-GUARDRAILS'));
assert.ok(context.includes('Template incomplete: missing Delphi Approved boxes: Guardrails (ACS-CHAR-GUARDRAILS)'));
assert.ok(context.includes('Do your best with what you see'));
assert.ok(context.includes('"What Your Eyeballs See" (standard label: Appearance)'));

// Guidance summary carries IDs, types, guidance, special/Raw/Notes rules.
const summary = C.buildFieldGuidanceSummary(custom.templates.character);
assert.ok(summary.includes('"ACS-CHAR-APPEARANCE" What Your Eyeballs See [appearance; Delphi Approved; special type: appearance]'));
assert.ok(summary.includes('"AF-SPECIAL" Special Mechanics'));
assert.ok(summary.includes('Only when needed.'));
assert.ok(summary.includes('"ACS-RAW" Raw'));
assert.ok(summary.includes('private Notes: never compiled'));
assert.ok(C.buildFieldGuidanceSummary(null, 'bio').includes('Raw-only'));

// Field-ID draft maps to templateData + mirror; Notes excluded; unknown -> Raw.
let mapped = C.mapDraftToTemplateData({ name: 'Ada', fields: {
  'ACS-CHAR-IDENTITY': 'Ada Lovelace.',
  'ACS-CHAR-NOTES': 'Zoogma private.',
  'AF-UNKNOWN': 'Mystery material.',
  'ACS-RAW': 'Verbatim tail.'
} }, custom.templates.character);
assert.strictEqual(mapped.source, 'field-ids');
assert.strictEqual(mapped.templateData.fields['ACS-CHAR-IDENTITY'], 'Ada Lovelace.');
assert.strictEqual(mapped.templateData.notes['ACS-CHAR-NOTES'], 'Zoogma private.');
assert.ok(!mapped.content.includes('Zoogma'), 'Notes excluded from mirror');
assert.ok(mapped.content.includes('## Identity & Background'));
assert.ok(mapped.content.includes('## Unknown field AF-UNKNOWN'));
assert.ok(mapped.content.includes('Verbatim tail.'));
assert.deepStrictEqual(mapped.unknownFieldIds, ['AF-UNKNOWN']);
assert.strictEqual(mapped.rawPopulated, true);

// Renamed-label mirror heading + label-keyed draft fallback.
mapped = C.mapDraftToTemplateData({ fields: {
  'ACS-CHAR-APPEARANCE': 'Dark hair.', 'Core Psychology': 'Curious.'
} }, custom.templates.character);
assert.ok(mapped.content.includes('## What Your Eyeballs See'));
assert.strictEqual(mapped.templateData.fields['ACS-CHAR-CORE-PSYCHOLOGY'], 'Curious.');

// Legacy heading draft fallback preserved, Notes heading excluded.
mapped = C.mapDraftToTemplateData({ name: 'Ada', content:
  '## Identity & Background\n\nAda.\n\n## Portrayal Guardrails\n\nStay true.\n\n## Notes\n\nZoogma legacy.' },
  C.defaultTemplate('character'));
assert.strictEqual(mapped.source, 'legacy-headings');
assert.strictEqual(mapped.templateData.fields['ACS-CHAR-GUARDRAILS'], 'Stay true.');
assert.ok(!mapped.content.includes('Zoogma legacy.'));

// Raw-only types.
mapped = C.mapDraftToTemplateData({ fields: { 'ACS-RAW': 'Bio prose.' } }, null, 'bio');
assert.strictEqual(mapped.content, 'Bio prose.');
assert.strictEqual(mapped.templateData.raw, 'Bio prose.');

// Delphi wiring: snapshot/hash untouched, context only appended to prompt,
// field map + completeness in result payloads.
global.window = { AnansiTemplateConversion: C };
global.localStorage = { getItem: () => JSON.stringify(custom) };
delete require.cache[require.resolve('../js/delphi.js')];
require('../js/delphi.js');
const Delphi = global.window.Delphi;
const saved = character(allFilled);
saved.content = C.consumerContent(saved, custom);
const snap = Delphi.buildComponentContentSnapshot(saved);
assert.ok(!snap.includes('[TEMPLATE FIELD MAP]'), 'snapshot excludes field map');
assert.ok(Delphi.delphiFieldMapContext(saved).includes('Template incomplete'));
assert.strictEqual(Delphi.templateFieldMap(saved)
  .find(f => f.id === 'ACS-CHAR-GUARDRAILS').status, 'missing');
global.localStorage = { getItem: () => null };
assert.strictEqual(Delphi.delphiFieldMapContext(character(allFilled)), '',
  'complete default shape: prompt unchanged for calibration');

const delphiSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'delphi.js'), 'utf8');
assert.ok(delphiSrc.includes('templateFieldMap: templateFieldMap(comp)'));
assert.ok(delphiSrc.includes('templateFieldMaps:'));
assert.ok(delphiSrc.includes('fieldMapContext'));

const parlor = fs.readFileSync(path.join(__dirname, '..', 'js', 'parlor.js'), 'utf8');
assert.ok(parlor.includes('buildFieldGuidanceSummary'));
assert.ok(parlor.includes('"fields": { "<field ID>"'));
assert.ok(parlor.includes('mapDraftToTemplateData'));
assert.ok(parlor.includes('templateData: mapped.templateData'));
assert.ok(!parlor.includes('exact markdown headers'), 'legacy heading format retired');

const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
assert.ok(app.includes('prefill.templateData'), 'editor prefill carries templateData');

const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
assert.ok(index.includes('js/delphi.js?v=19.10.3'));
assert.ok(index.includes('js/parlor.js?v=17.5'));
assert.ok(index.includes('js/template_conversion.js?v=8'));
assert.ok(index.includes('js/app.js?v=19.43'));

console.log('e7 delphi ai ok');
