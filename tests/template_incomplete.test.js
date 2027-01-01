'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/template_conversion.js');

function character(fields) {
  return { category: 'character', name: 'Ada', content: 'legacy mirror',
    templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'character',
      fields: fields || {}, notes: {}, raw: '' } };
}
const allFilled = {};
C.defaultTemplate('character').elements
  .filter(e => e.kind === 'field' && e.delphiApproved && e.type !== 'notes')
  .forEach(e => { allFilled[e.id] = 'Filled.'; });

// Complete: silent by default, subtle line only when asked.
let completeness = C.delphiCompleteness(character(allFilled));
assert.strictEqual(completeness.complete, true);
assert.strictEqual(C.templateCompletenessNotice(completeness), '');
assert.strictEqual(
  C.templateCompletenessNotice(completeness, { includeComplete: true }),
  '✓ Template complete: all Delphi Approved boxes present.');

// Empty-but-present is separate from missing, never "incomplete".
completeness = C.delphiCompleteness(character({}));
assert.strictEqual(completeness.complete, true);
assert.strictEqual(completeness.templateIncomplete, false);
assert.ok(completeness.empty.length > 0);
let notice = C.templateCompletenessNotice(completeness);
assert.ok(notice.startsWith('ℹ Delphi Approved boxes present but empty:'));
assert.ok(!notice.includes('Template incomplete'));

// Renamed Delphi Approved box still counts present by ID.
const renamed = C.defaultShapeState();
renamed.templates.character.elements
  .find(e => e.id === 'ACS-CHAR-APPEARANCE').label = 'What Your Eyeballs See';
completeness = C.delphiCompleteness(character(allFilled), renamed);
assert.strictEqual(completeness.complete, true);
assert.strictEqual(C.templateCompletenessNotice(completeness), '');

// Deleted box = missing; custom fields do not affect completeness.
const deleted = C.defaultShapeState();
deleted.templates.character.elements = deleted.templates.character.elements
  .filter(e => e.id !== 'ACS-CHAR-GUARDRAILS');
deleted.templates.character.elements.push({ kind: 'field', id: 'AF-CUSTOM',
  label: 'Special Mechanics', type: 'text', size: 'medium', guidance: '', delphiApproved: false });
completeness = C.delphiCompleteness(character(allFilled), deleted);
assert.strictEqual(completeness.templateIncomplete, true);
assert.deepStrictEqual(completeness.missing,
  [{ id: 'ACS-CHAR-GUARDRAILS', label: 'Guardrails' }]);
notice = C.templateCompletenessNotice(completeness);
assert.strictEqual(notice,
  '⚠ Template incomplete: missing Delphi Approved boxes: Guardrails. ' +
  'Delphi will do its best with what it sees.');

// Missing + empty listed separately in one notice.
completeness = C.delphiCompleteness(character({}), deleted);
notice = C.templateCompletenessNotice(completeness);
assert.ok(notice.includes('missing Delphi Approved boxes: Guardrails.'));
assert.ok(notice.includes('Empty Delphi Approved boxes:'));
assert.ok(notice.includes('Identity & Background'));

// Legacy record: shape-level missing still surfaces; content untouched.
const legacy = { category: 'character', name: 'Old', content: '## Identity & Background\n\nOld.' };
completeness = C.delphiCompleteness(legacy, deleted);
assert.strictEqual(completeness.templateIncomplete, true);
assert.strictEqual(C.consumerContent(legacy, deleted), legacy.content);

// Snapshot/hash unchanged for complete and incomplete shapes.
global.window = { AnansiTemplateConversion: C };
global.localStorage = { getItem: () => null };
require('../js/delphi.js');
const Delphi = global.window.Delphi;
const saved = character(allFilled);
saved.content = C.consumerContent(saved);
const snap = Delphi.buildComponentContentSnapshot(saved);
assert.ok(!snap.includes('Template incomplete'));
assert.ok(!snap.includes('Template complete'));
assert.strictEqual(Delphi.computeContentHash(snap),
  Delphi.computeContentHash(Delphi.buildComponentContentSnapshot(
    { name: 'Ada', category: 'character', content: saved.content })));

// Wiring: editor status + Delphi modal/report, durable not toast.
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
assert.ok(app.includes('C.templateCompletenessNotice(completeness)'));
const modal = fs.readFileSync(
  path.join(__dirname, '..', 'js', 'modals', 'delphi_modal.js'), 'utf8');
assert.ok(modal.includes('templateCompletenessHTML(comp, false)'), 'pre-run notice');
assert.ok(modal.includes('templateCompletenessHTML(comp, true)'), 'report notice');
assert.ok(modal.includes('role="status"'), 'not color alone');
const delphiSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'delphi.js'), 'utf8');
// E7: field-map context may enter the prompt when incomplete/renamed/custom,
// but never the snapshot (asserted above) and never for complete defaults.
assert.ok(delphiSrc.includes('delphiFieldMapContext'),
  'E7 prompt context wired outside snapshot');

console.log('template incomplete ok');
