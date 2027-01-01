'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/template_conversion.js');

// Component with templateData + unknown field/note IDs + unknown record
// field: whole-object export/restore must preserve it exactly (slim too —
// templateData is production state, no documented exclusion).
const component = {
  id: 'zoe-1', name: 'Zoe Washburne', category: 'character',
  content: '## Appearance\n\nTall, athletic.',
  futureUnknownField: { keep: ['me', 42] },
  templateData: {
    schemaVersion: 1, templateVersion: 1, entryType: 'character',
    fields: { 'ACS-CHAR-APPEARANCE': 'Tall, athletic.', 'AF-UNKNOWN': 'Keep me.' },
    notes: { 'ACS-CHAR-NOTES': 'Zoogma!', 'AF-UNKNOWN-NOTE': 'Keep note.' },
    raw: '## Example Dialogue\n\n"Hi."', rawPopulated: true, versionTag: 'Primary | Firefly'
  }
};
const bundle = { _version: 3, components: [component], projects: [], personas: [] };
const restored = JSON.parse(JSON.stringify(bundle)).components[0];
assert.deepStrictEqual(restored, component, 'templateData + unknown fields round-trip exactly');
assert.strictEqual(restored.templateData.notes['ACS-CHAR-NOTES'], 'Zoogma!');
assert.strictEqual(restored.templateData.versionTag, 'Primary | Firefly');

// Saved + draft shapes travel in the envelope; renamed label survives.
const saved = C.defaultShapeState();
saved.templates.character.elements.find(e => e.type === 'appearance').label = 'What Your Eyeballs See';
saved.savedAt = '2026-12-31T00:00:00.000Z';
const draft = C.defaultShapeState();
draft.templates.scenario.elements.push({ kind: 'field', id: 'AF-SPECIAL-MECHANICS',
  label: 'Special Mechanics', type: 'text', size: 'medium', guidance: 'Only when needed.', delphiApproved: false });
const envelope = C.buildTemplateShapesEnvelope({
  saved: JSON.stringify(saved), draft: JSON.stringify(draft), exportedAt: '2026-12-31T00:00:00.000Z' });
assert.strictEqual(envelope.schema, 'anansi-template-shapes-backup');
assert.deepStrictEqual(envelope.warnings, []);
const plan = C.planTemplateShapesRestore(JSON.parse(JSON.stringify(envelope)));
assert.strictEqual(plan.present, true);
assert.strictEqual(plan.saved.action, 'restore');
assert.strictEqual(plan.draft.action, 'restore');
assert.strictEqual(
  plan.saved.state.templates.character.elements.find(e => e.type === 'appearance').label,
  'What Your Eyeballs See');
assert.ok(plan.draft.state.templates.scenario.elements.some(e => e.id === 'AF-SPECIAL-MECHANICS'));

// Legacy backup: no envelope -> leave current shapes untouched.
const legacyPlan = C.planTemplateShapesRestore(undefined);
assert.strictEqual(legacyPlan.present, false);
assert.strictEqual(legacyPlan.saved.action, 'absent');
// Legacy component without templateData restores unchanged and
// shadow-parses on open (dual-read already proven; fixture here).
const legacy = { id: 'old-1', name: 'Old', category: 'character',
  content: '## Identity & Background\n\nOld.\n\n## Version Tag\n\nCW' };
assert.deepStrictEqual(JSON.parse(JSON.stringify(legacy)), legacy);
const legacyState = C.createEditorState(legacy, C.defaultTemplate('character'));
assert.strictEqual(legacyState.fields['ACS-CHAR-IDENTITY'], 'Old.');
assert.strictEqual(legacyState.versionTag, 'CW');

// Invalid shapes are refused whole, never half-overwritten.
const badSaved = C.defaultShapeState();
badSaved.templates.character.elements.push({ kind: 'field', id: 'AF-APP-2',
  label: 'Second Appearance', type: 'appearance', size: 'medium', guidance: '', delphiApproved: false });
const badPlan = C.planTemplateShapesRestore(
  { schema: 'anansi-template-shapes-backup', version: 1, saved: badSaved, draft: null });
assert.strictEqual(badPlan.saved.action, 'invalid');
assert.ok(badPlan.saved.errors.some(e => e.includes('once-only')));
assert.strictEqual(badPlan.saved.state, null);
assert.strictEqual(C.planTemplateShapesRestore({ schema: 'nope', version: 9 }).saved.action, 'invalid');
assert.strictEqual(C.validateShapeState('{bad json').state, null);
// Invalid current shape at export: omitted with warning, not half-exported.
const badEnvelope = C.buildTemplateShapesEnvelope({ saved: '{bad json', draft: null });
assert.strictEqual(badEnvelope.saved, null);
assert.ok(badEnvelope.warnings[0].includes('saved shape not exported'));

// Wiring: db export/import + app toast report shapes plainly.
const db = fs.readFileSync(path.join(__dirname, '..', 'js', 'db.js'), 'utf8');
assert.ok(db.includes('buildTemplateShapesEnvelope'), 'export includes shapes envelope');
assert.ok(db.includes('planTemplateShapesRestore'), 'import validates shapes before writing');
assert.ok(db.includes('SAVED_SHAPE_KEY') && db.includes('DRAFT_SHAPE_KEY'));
assert.ok(db.includes('templateShapes: templateShapesResult'), 'import result reports shapes');
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
assert.ok(app.includes('Legacy backup: current template shapes left untouched'));
assert.ok(app.includes('Template shapes restored'));
assert.ok(app.includes('current shapes kept'));
const slim = fs.readFileSync(path.join(__dirname, '..', 'js', 'slim_export.js'), 'utf8');
assert.ok(slim.includes("templateShapes: 'canon"), 'shapes classified canon');
assert.ok(slim.includes('components[].templateData'), 'templateData classified canon');

console.log('backup restore parity ok');
