'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/template_conversion.js');
const E = require('../js/template_editor.js');

const chars = [
  { id: 'uuid-dick', name: 'Dick Grayson' },
  { id: 'uuid-bruce', name: 'Bruce Wayne' },
  { id: 'uuid-tim', name: 'Tim Drake' }
];
const ensTemplate = C.defaultTemplate('ensemble');
const instTemplate = C.defaultTemplate('institution');
const charTemplate = C.defaultTemplate('character');
const membersEl = ensTemplate.elements.find(e => e.type === 'members');
const ensRelEl = ensTemplate.elements.find(e => e.type === 'relationships');
const instMembersEl = instTemplate.elements.find(e => e.type === 'members');
const instRelEl = instTemplate.elements.find(e => e.type === 'relationships');

// Members renders a structured picker, never a raw textarea
let state = C.createEditorState({
  id: 'ens-1', category: 'ensemble', name: 'Batfamily',
  content: '## Summary\n\nFamily.',
  members: [{ componentId: 'uuid-dick', role: 'eldest' }, { componentId: 'uuid-gone', role: '' }],
  memberIds: ['uuid-dick', 'uuid-gone'],
  relationshipBoxes: [{ fromId: 'uuid-dick', toId: 'uuid-bruce', text: 'Trusts, resents silence.' }]
}, ensTemplate);
let html = E.membersFieldHTML(membersEl, state, { id: 'ens-1' }, chars);
assert.ok(!html.includes('<textarea'), 'members field has no raw textarea');
assert.ok(html.includes('Dick Grayson'), 'member name resolved from UUID');
assert.ok(html.includes('value="eldest"'), 'role input carries role');
assert.ok(html.includes('⚠ Unresolved UUID: uuid-gone'), 'unresolved UUID shown plainly');
assert.ok(html.includes('data-member-remove="1"'), 'unresolved member removable');
assert.ok(html.includes('data-member-add-select'), 'add-member select present');
assert.ok(html.includes('data-member-search'), 'searchable add');
assert.ok(!html.includes('<option value="uuid-dick">'), 'existing member excluded from add options (no duplicates)');
assert.ok(html.includes('<option value="uuid-bruce">Bruce Wayne</option>'), 'non-member offered');

// Add/remove/role helpers, duplicates prevented
let members = E.normalizeMembers(state.fields[membersEl.id]);
assert.deepStrictEqual(members.map(m => m.componentId), ['uuid-dick', 'uuid-gone']);
members = E.addMember(members, 'uuid-bruce');
members = E.addMember(members, 'uuid-bruce');
assert.deepStrictEqual(members.map(m => m.componentId), ['uuid-dick', 'uuid-gone', 'uuid-bruce'],
  'duplicate add prevented');
members = E.setMemberRole(members, 2, 'patriarch');
assert.strictEqual(members[2].role, 'patriarch');
members = E.removeMember(members, 1);
assert.deepStrictEqual(members.map(m => m.componentId), ['uuid-dick', 'uuid-bruce']);

// Boxes editor for ensemble; institution to includes the group itself
html = E.boxesFieldHTML(ensRelEl, state, { id: 'ens-1', category: 'ensemble' }, chars, ensTemplate);
assert.ok(html.includes('data-box-from="0"') && html.includes('data-box-to="0"'), 'box endpoint selects');
assert.ok(html.includes('Trusts, resents silence.'), 'box text editable');
assert.ok(!html.includes('(the group)'), 'ensemble has no group endpoint');

const instState = C.createEditorState({
  id: 'inst-1', category: 'institution', name: 'Wayne Manor',
  content: '## Identity\n\nA house.',
  members: [{ componentId: 'uuid-dick', role: 'ward' }],
  relationshipBoxes: [{ fromId: 'uuid-dick', toId: 'inst-1', text: 'Home, complicated.' }]
}, instTemplate);
html = E.boxesFieldHTML(instRelEl, instState,
  { id: 'inst-1', name: 'Wayne Manor', category: 'institution' }, chars, instTemplate);
assert.ok(html.includes('🏛 Wayne Manor (the group)'), 'institution group endpoint offered');
assert.ok(html.includes('value="inst-1" selected'), 'member->group box endpoint selected');

// Box helpers
let boxes = E.addBox([], 'uuid-dick', 'uuid-bruce');
boxes = E.setBoxValue(boxes, 0, 'text', 'Nuanced.');
assert.deepStrictEqual(boxes, [{ fromId: 'uuid-dick', toId: 'uuid-bruce', text: 'Nuanced.' }]);
assert.deepStrictEqual(E.removeBox(boxes, 0), []);

// Character Relationships remains prose
assert.strictEqual(E.isStructuredRelationships(charTemplate, { category: 'character' }), false);
assert.strictEqual(E.isStructuredRelationships(ensTemplate, {}), true);
assert.strictEqual(E.isStructuredRelationships(instTemplate, {}), true);

// Save payload sync: templateData + top-level members/memberIds/boxes
state.fields[membersEl.id] = E.structuredFieldValue(members, '');
state.fields[ensRelEl.id] = E.structuredFieldValue(
  [{ fromId: 'uuid-dick', toId: 'uuid-bruce', text: 'Trusts, resents silence.' }], '');
let payload = C.buildSavePayload(
  { id: 'ens-1', category: 'ensemble', name: 'Batfamily', members: [], memberIds: [], relationshipBoxes: [] },
  state, ensTemplate, { id: 'ens-1', name: 'Batfamily', category: 'ensemble' });
assert.deepStrictEqual(payload.memberIds, ['uuid-dick', 'uuid-bruce']);
assert.strictEqual(payload.members[1].role, 'patriarch');
assert.deepStrictEqual(payload.relationshipBoxes,
  [{ fromId: 'uuid-dick', toId: 'uuid-bruce', text: 'Trusts, resents silence.' }]);
assert.deepStrictEqual(payload.templateData.fields[membersEl.id], members,
  'templateData carries structured members');
assert.ok(!payload.content.includes('uuid-dick'), 'structured UUIDs not duplicated into mirror');
assert.ok(!payload.content.includes('Trusts, resents silence.'), 'boxes not duplicated into mirror');

// Removing the last member syncs as explicit empty
state.fields[membersEl.id] = [];
payload = C.buildSavePayload(
  { id: 'ens-1', category: 'ensemble', members: [{ componentId: 'uuid-dick' }], memberIds: ['uuid-dick'] },
  state, ensTemplate, { id: 'ens-1', category: 'ensemble' });
assert.deepStrictEqual(payload.members, []);
assert.deepStrictEqual(payload.memberIds, []);

// Legacy text preserved visible + through save, never silently dropped
const legacyState = C.createEditorState({
  id: 'ens-2', category: 'ensemble', name: 'Legacy Team',
  content: '## Summary\n\nOld.\n\n## Members\n\nDick, Bruce and whoever shows up.\n\n## Relationships\n\nComplicated prose bonds.'
}, ensTemplate);
assert.strictEqual(E.legacyTextOf(legacyState.fields[membersEl.id]),
  'Dick, Bruce and whoever shows up.');
html = E.membersFieldHTML(membersEl, legacyState, { id: 'ens-2' }, chars);
assert.ok(html.includes('Legacy text preserved'), 'legacy text visible in collapsed area');
assert.ok(html.includes('Dick, Bruce and whoever shows up.'), 'legacy text shown');
assert.ok(html.includes('data-template-legacy-field'), 'legacy text editable/clearable');
payload = C.buildSavePayload(
  { id: 'ens-2', category: 'ensemble', members: [{ componentId: 'uuid-tim', role: 'robin' }], memberIds: ['uuid-tim'] },
  legacyState, ensTemplate, { id: 'ens-2', category: 'ensemble' });
assert.ok(payload.content.includes('Dick, Bruce and whoever shows up.'),
  'legacy members prose survives in mirror');
assert.ok(payload.content.includes('Complicated prose bonds.'),
  'prose-only legacy relationships survives in mirror');
assert.deepStrictEqual(payload.memberIds, ['uuid-tim'],
  'prose-only field does not clobber top-level members');

// Legacy text + structured: both kept, structured syncs
legacyState.fields[membersEl.id] = E.structuredFieldValue(
  [{ componentId: 'uuid-dick', role: '' }], 'Dick, Bruce and whoever shows up.');
payload = C.buildSavePayload(
  { id: 'ens-2', category: 'ensemble', members: [], memberIds: [] },
  legacyState, ensTemplate, { id: 'ens-2', category: 'ensemble' });
assert.deepStrictEqual(payload.memberIds, ['uuid-dick']);
assert.strictEqual(payload.templateData.fields[membersEl.id].text,
  'Dick, Bruce and whoever shows up.', 'legacy text preserved beside structured');
assert.ok(payload.content.includes('Dick, Bruce and whoever shows up.'));

// Character save never syncs boxes from prose relationships
const charState = C.createEditorState({
  id: 'char-1', category: 'character', name: 'Dick Grayson',
  content: '## Identity & Background\n\nDick.\n\n## Relationships\n\nBruce is complicated.'
}, charTemplate);
payload = C.buildSavePayload(
  { id: 'char-1', category: 'character', relationshipBoxes: [{ fromId: 'a', toId: 'b', text: 'keep' }] },
  charState, charTemplate, { id: 'char-1', category: 'character' });
assert.deepStrictEqual(payload.relationshipBoxes, [{ fromId: 'a', toId: 'b', text: 'keep' }],
  'character prose relationships untouched, top-level preserved');
assert.ok(payload.content.includes('Bruce is complicated.'));

// Wiring: app passes characters, cache bumps present
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
assert.ok(app.includes('characters: templateCharacterList'), 'app passes character list to editor');
assert.ok(app.includes('loadTemplateCharacters()'), 'app loads character list on editor open');
const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
assert.ok(index.includes('template_editor.js?v=5'));
assert.ok(index.includes('template_conversion.js?v=8'));
assert.ok(index.includes('app.js?v=19.43'));

console.log('members picker ok');
