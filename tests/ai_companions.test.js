'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/template_conversion.js');

const root = path.join(__dirname, '..');
const parlor = fs.readFileSync(path.join(root, 'js', 'parlor.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// Setup offers Companion, Institution, and Ensemble as distinct types.
assert.ok(parlor.includes('<option value="companion">🔗 Companion (Bonded presence)</option>'));
assert.ok(parlor.includes('<option value="institution">🏛 Institution / Location (Place / governing culture)</option>'));
assert.ok(parlor.includes('<option value="ensemble">👥 Ensemble (Team / relationships)</option>'));
assert.ok(!parlor.includes('<option value="organization">'), 'setup has no legacy category option');

// Output category offers the same distinct types and no legacy category.
const outputStart = index.indexOf('id="forge-output-category"');
const outputEnd = index.indexOf('</select>', outputStart);
const outputSelect = index.slice(outputStart, outputEnd);
for (const value of ['companion', 'institution', 'ensemble']) {
  assert.ok(outputSelect.includes(`value="${value}"`), `output includes ${value}`);
}
assert.ok(!outputSelect.includes('value="organization"'), 'output has no legacy category');
assert.ok(index.includes('js/parlor.js?v=17.5'));

// Companion prompt semantics: host-agnostic, agency-positive, bond defaults.
for (const phrase of [
  'host-agnostic by default',
  'attach to {{User}}',
  'attach to a named character',
  'remain unattached',
  'player keeps authorship',
  'blank-to-fill',
  '## Overview', '## Personality', '## Perception', '## Communication',
  '## Agency', '## Manifestation', '## Capabilities', '## Initiative',
  '## Combined Identity', '## Bond Defaults'
]) assert.ok(parlor.includes(phrase), `companion guidance includes ${phrase}`);

// Institution is place/culture; Ensemble is team/relationships.
assert.ok(parlor.includes('Institutions are the place and its governing culture'));
assert.ok(parlor.includes('An ensemble is the team'));
assert.ok(parlor.includes('member-to-member dynamics'));
assert.ok(!parlor.includes('organization: `'), 'no legacy guidance key');
assert.ok(!parlor.includes('Organization (Faction / Group)'));
assert.ok(!parlor.includes('create the org'));

// Legacy mapping is explicit and narrow; anchored records keep legacyCategory.
assert.ok(parlor.includes('Legacy category mapping note'));
assert.ok(parlor.includes("return category === 'organization' ? 'institution' : category;"));
assert.ok(parlor.includes('legacyCategory: c.category'));
assert.ok(parlor.includes('consumerContent(target.item)'), 'anchored context uses consumer content');
assert.ok(parlor.includes('outputCategory.addEventListener(\'change\''));
assert.ok(parlor.includes('assetCategory = normalizeForgeCategory(outputCategory.value);'));
assert.ok(parlor.includes('const category = normalizeForgeCategory(outputCategory.value);'));

// Companion field-ID draft maps through E7, Notes private, mirror complete.
let mapped = C.mapDraftToTemplateData({ name: 'Lantern', fields: {
  'ACS-COMP-OVERVIEW': 'A small bonded light.',
  'ACS-COMP-PERSONALITY': 'Dry, loyal, curious.',
  'ACS-COMP-AGENCY': 'Offers warnings and waits for the player to choose.',
  'ACS-COMP-INITIATIVE': 'Flickers when danger is near.',
  'ACS-COMP-BOND-DEFAULTS': 'Trust begins cautious; host details blank-to-fill.',
  'ACS-COMP-NOTES': 'Zoogma private companion note.'
} }, C.defaultTemplate('companion'));
assert.strictEqual(mapped.templateData.entryType, 'companion');
assert.strictEqual(mapped.templateData.fields['ACS-COMP-OVERVIEW'], 'A small bonded light.');
assert.strictEqual(mapped.templateData.notes['ACS-COMP-NOTES'], 'Zoogma private companion note.');
assert.ok(mapped.content.includes('## Overview'));
assert.ok(mapped.content.includes('## Bond Defaults'));
assert.ok(!mapped.content.includes('Zoogma'), 'companion Notes excluded from mirror');
assert.ok(C.buildFieldGuidanceSummary(C.defaultTemplate('companion')).includes('ACS-COMP-BOND-DEFAULTS'));

// Institution and Ensemble drafts stay distinct.
mapped = C.mapDraftToTemplateData({ fields: {
  'ACS-INST-IDENTITY': 'The Ashen Court.',
  'ACS-INST-RULE': 'Guests are never turned away hungry.',
  'ACS-INST-NOTES': 'Private institution note.'
} }, C.defaultTemplate('institution'));
assert.strictEqual(mapped.templateData.entryType, 'institution');
assert.ok(mapped.content.includes('## Identity'));
assert.ok(!mapped.content.includes('Private institution note.'));

mapped = C.mapDraftToTemplateData({ fields: {
  'ACS-ENS-SUMMARY': 'A rescue team held together by debt and affection.',
  'ACS-ENS-FACTS': 'They answer the bell together.',
  'ACS-ENS-NOTES': 'Private ensemble note.'
} }, C.defaultTemplate('ensemble'));
assert.strictEqual(mapped.templateData.entryType, 'ensemble');
assert.ok(mapped.content.includes('## Summary'));
assert.ok(!mapped.content.includes('Private ensemble note.'));

// Anchored companion consumer content comes from templateData, Notes excluded.
const anchored = { category: 'companion', name: 'Lantern', content: 'stale mirror',
  templateData: { schemaVersion: 1, templateVersion: 1, entryType: 'companion',
    fields: { 'ACS-COMP-OVERVIEW': 'Current companion overview.' },
    notes: { 'ACS-COMP-NOTES': 'Zoogma anchored private.' }, raw: '' } };
const consumer = C.consumerContent(anchored);
assert.ok(consumer.includes('Current companion overview.'));
assert.ok(!consumer.includes('Zoogma anchored private.'));

console.log('ai companions ok');
