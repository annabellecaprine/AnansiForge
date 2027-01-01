'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/template_conversion.js');

// Saved shape with renamed label + custom Special Mechanics.
const shape = C.defaultShapeState();
shape.templates.character.elements
  .find(e => e.id === 'ACS-CHAR-APPEARANCE').label = 'What Your Eyeballs See';
shape.templates.scenario.elements.push({
  kind: 'field', id: 'AF-SPECIAL-MECHANICS', label: 'Special Mechanics',
  type: 'text', size: 'medium', guidance: 'Only when needed.', delphiApproved: false
});
const shapeRaw = JSON.stringify(shape);

// Renamed/custom content searchable even when legacy mirror is stale.
const character = {
  category: 'character', name: 'Zoe', content: '## Appearance\n\nStale mirror text.',
  templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'character',
    fields: { 'ACS-CHAR-APPEARANCE': 'Tall, athletic, composed.' },
    notes: { 'ACS-CHAR-NOTES': 'Private quixotic note.' },
    raw: '', versionTag: 'Primary | Firefly' }
};
let searchable = C.searchableText(character, shapeRaw);
assert.ok(searchable.includes('## What Your Eyeballs See'), 'renamed label searchable');
assert.ok(searchable.includes('Tall, athletic, composed.'), 'field content searchable');
assert.ok(!searchable.includes('Stale mirror'), 'stale mirror not searched');
assert.ok(!searchable.includes('quixotic'), 'private Notes not searchable by default');
assert.ok(!searchable.includes('Firefly'), 'Version Tag metadata not searchable as content');

const scenario = {
  category: 'scenario', name: 'Port', content: '## Setting\n\nOld.',
  templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'scenario',
    fields: { 'ACS-SCEN-SETTING': 'A port.', 'AF-SPECIAL-MECHANICS': 'Roll twice, keep worst.' },
    notes: {}, raw: '' }
};
searchable = C.searchableText(scenario, shapeRaw);
assert.ok(searchable.includes('## Special Mechanics'));
assert.ok(searchable.includes('Roll twice, keep worst.'));

// Legacy search unchanged; unknown IDs fall back to mirror exactly.
const legacy = { category: 'character', name: 'Old', content: '## Identity & Background\n\nLegacy searchable.' };
assert.strictEqual(C.searchableText(legacy, shapeRaw), legacy.content);
const unknown = { ...character, content: 'Mirror preserved verbatim.',
  templateData: { ...character.templateData,
    fields: { 'AF-UNKNOWN': 'Keep me.' } } };
assert.strictEqual(C.searchableText(unknown, shapeRaw), 'Mirror preserved verbatim.');

// Token parity: templateData count equals mirror count for same content.
const mirror = C.consumerContent(character, shapeRaw);
const mirrorRecord = { category: 'character', name: 'Zoe', content: mirror };
assert.strictEqual(C.consumerTokenCount(character, shapeRaw),
  Math.round(mirror.length / 4));
assert.strictEqual(C.consumerTokenCount(character, shapeRaw),
  C.consumerTokenCount(mirrorRecord, shapeRaw));

// Wiring: Vault search, omni-search, token estimates route through helper.
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
assert.ok(app.includes('templateConversion.searchableText(comp, savedShapeRaw)'),
  'vault search wiring');
const omni = fs.readFileSync(path.join(__dirname, '..', 'js', 'omni-search.js'), 'utf8');
assert.ok(omni.includes('.searchableText(item, savedShapeRaw)'), 'omni-search wiring');
assert.ok(omni.includes("typeOverride === 'component'"), 'omni components only');
const delphiModal = fs.readFileSync(
  path.join(__dirname, '..', 'js', 'modals', 'delphi_modal.js'), 'utf8');
assert.ok(!delphiModal.includes("String(c.content || '')") ||
  delphiModal.includes('consumerContent(c)'), 'delphi modal token wiring');
assert.strictEqual((delphiModal.match(/consumerContent\(c\)/g) || []).length, 3);
const interview = fs.readFileSync(
  path.join(__dirname, '..', 'js', 'modals', 'interview_modal.js'), 'utf8');
assert.ok(interview.includes('consumerTokenCount(activeComp)'), 'interview token wiring');
assert.ok(interview.includes('consumerContent(activeComp)'), 'interview prompt wiring');

console.log('search token parity ok');
