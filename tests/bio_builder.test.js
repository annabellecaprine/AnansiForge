/**
 * Bio Builder core tests. Run: node tests/bio_builder.test.js
 * Golden fixtures in tests/fixtures/ pin renderer output; regenerate
 * deliberately with UPDATE_GOLDEN=1 after an intended renderer change.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Core = require('../js/bio_builder/bio_core.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

function sampleDraft() {
  const draft = {
    palette: { ...Core.DEFAULT_PALETTE },
    blocks: [
      { id: 'block-panel', type: 'text_panel', overrides: {}, data: {
        eyebrow: 'WATCHTOWER // CASE FILE', heading: 'Platinum Trace',
        body: '**Warning:** the signal is *live*.\n\nSecond paragraph with [a link](https://example.com).',
        callout: true, imageUrl: 'https://example.com/cover.webp', imageAlt: 'Cover art',
        imageDecorative: false, imagePosition: 'top' } },
      { id: 'block-fold-a', type: 'foldout', overrides: {}, data: {
        label: '01 / Briefing', body: 'Briefing body.', defaultOpen: true, group: 'Channels' } },
      { id: 'block-fold-b', type: 'foldout', overrides: {}, data: {
        label: '02 / Notes', body: 'Notes body.', defaultOpen: false, group: 'Channels' } },
      { id: 'block-fold-c', type: 'foldout', overrides: {}, data: {
        label: 'Credits', body: 'Credit body.', defaultOpen: false, group: '' } },
      { id: 'block-gallery', type: 'gallery', overrides: {}, data: {
        heading: 'Exhibits', layout: 'swipe', aspect: 'landscape', cropPosition: 'center',
        cards: [
          { id: 'card-1', imageUrl: 'https://example.com/a.webp', imageAlt: 'Scene A', imageDecorative: false, label: 'EXHIBIT A', title: 'Arrival', caption: 'First scene' },
          { id: 'card-2', imageUrl: '', imageAlt: '', imageDecorative: false, label: 'EXHIBIT B', title: 'Text card', caption: '' }
        ] } },
      { id: 'block-selector', type: 'nested_selector', overrides: {}, data: {
        eyebrow: '', heading: 'LUNA // CONFIGURATION SELECTOR',
        items: [
          { id: 'form-1', name: 'Autonomous', subtitle: 'The Companion', imageUrl: 'https://example.com/luna.webp', imageAlt: 'Robotic wolf', imageDecorative: false, intro: '',
            readouts: [
              { id: 'r-1', label: 'Sensors', body: 'Independent observation and conversation.' },
              { id: 'r-2', label: 'Weapons', body: 'None deployed.' }
            ] },
          { id: 'form-2', name: 'Lupine', subtitle: 'The Hunter', imageUrl: '', imageAlt: '', imageDecorative: false, intro: '',
            readouts: [{ id: 'r-3', label: 'Sensors', body: 'Tracking suite.' }] }
        ] } },
      { id: 'block-chat', type: 'chat_thread', overrides: {}, data: {
        channel: '#field-team', subtitle: 'Fictional thread',
        speakers: [
          { id: 'sp-1', name: 'Oracle', accent: '#35C4E8', avatarUrl: '', avatarAlt: '', avatarDecorative: true },
          { id: 'sp-2', name: 'Nightwing', accent: '#C9A227', avatarUrl: '', avatarAlt: '', avatarDecorative: true }
        ],
        messages: [
          { id: 'm-1', speakerId: 'sp-1', text: 'The second camera came back online.' },
          { id: 'm-2', speakerId: 'sp-2', text: 'Then why is it still showing yesterday?' }
        ] } },
      { id: 'block-intake', type: 'intake_slip', overrides: {}, data: {
        heading: 'EVIDENCE INTAKE',
        rows: [{ id: 'row-1', label: 'EXHIBIT', value: 'PT-01' }, { id: 'row-2', label: 'STATUS', value: 'UNVERIFIED' }],
        note: 'Original record retained.', tornEdge: true, paper: '#F4EFE5', ink: '#302923' } },
      { id: 'block-exhibit', type: 'image_exhibit', overrides: {}, data: {
        imageUrl: 'https://example.com/summons.webp', imageAlt: 'Quiet Council summons',
        imageDecorative: false, caption: 'The summons.', enlarge: true, originalLabel: 'View original' } },
      { id: 'block-receipt', type: 'receipt', overrides: {}, data: {
        heading: 'BAR TAB', currency: '$',
        lines: [
          { id: 'l-1', quantity: 2, item: 'Whiskey', unitPrice: '14.50' },
          { id: 'l-2', quantity: 1, item: 'Comped round', unitPrice: '-10' },
          { id: 'l-3', quantity: 3, item: 'Soda', unitPrice: '0.1' }
        ],
        note: 'Pay up.', tornEdge: true, paper: '#F4EFE5', ink: '#302923' } }
    ]
  };
  return draft;
}

test('registry contains the block menu in order', () => {
  assert.deepStrictEqual(Core.BLOCK_ORDER,
    ['text_panel', 'foldout', 'gallery', 'nested_selector', 'chat_thread', 'intake_slip', 'image_exhibit', 'receipt', 'divider', 'stat_meters', 'alert_banner', 'content_warning', 'letter', 'pull_quote', 'tracklist', 'redacted_doc', 'inventory', 'tag_pills', 'timeline', 'vitals', 'ornament_divider', 'section', 'phone']);
  for (const type of Core.BLOCK_ORDER) {
    const def = Core.BLOCK_TYPES[type];
    assert.ok(def.name && def.description && def.fields.length && def.defaults && def.render, type);
  }
});

test('block menu groups every block exactly once, in menu order', () => {
  const groups = Core.menuBlockGroups();
  assert.deepStrictEqual(groups.map(g => g.id), ['structure', 'artifacts']);
  assert.deepStrictEqual(groups.map(g => g.name), ['Structure', 'Artifacts']);
  assert.deepStrictEqual(groups[0].types,
    ['section', 'text_panel', 'tag_pills', 'foldout', 'gallery', 'nested_selector', 'image_exhibit', 'divider', 'ornament_divider']);
  assert.deepStrictEqual(groups[1].types,
    ['chat_thread', 'letter', 'alert_banner', 'content_warning', 'pull_quote', 'timeline', 'stat_meters', 'vitals', 'intake_slip', 'receipt', 'inventory', 'tracklist', 'redacted_doc', 'phone']);
  const grouped = groups.flatMap(g => g.types);
  assert.deepStrictEqual([...grouped].sort(), [...Core.BLOCK_ORDER].sort(),
    'every registered block in exactly one menu group');
  // Section-child menu: same grouping, section itself excluded.
  const childGroups = Core.menuBlockGroups(['section']);
  assert.ok(!childGroups.flatMap(g => g.types).includes('section'));
  assert.ok(childGroups.flatMap(g => g.types).includes('phone'), 'phone may sit in a section');
  assert.strictEqual(childGroups[0].types[0], 'text_panel');
  const appGroups = Core.menuBlockGroups(['phone']);
  assert.ok(!appGroups.flatMap(g => g.types).includes('phone'), 'no phone in a phone app');
  assert.ok(appGroups.flatMap(g => g.types).includes('section'), 'section may sit in an app');
});

test('golden render of a full sample bio', () => {
  const html = Core.renderDraft(sampleDraft());
  const fixture = path.join(__dirname, 'fixtures', 'sample-bio.html');
  if (process.env.UPDATE_GOLDEN === '1') fs.writeFileSync(fixture, html + '\n');
  assert.strictEqual(html + '\n', fs.readFileSync(fixture, 'utf8'));
});

test('render is deterministic and compact', () => {
  const a = Core.renderDraft(sampleDraft());
  const b = Core.renderDraft(sampleDraft());
  assert.strictEqual(a, b);
  assert.ok(!a.includes('\n'), 'no stray newlines');
  assert.ok(!/<script|<style|class=/.test(a), 'inline styles only');
});

test('markdown-lite escapes raw HTML and rejects bad links', () => {
  const html = Core.renderMarkdownLite('<div>**bold**</div> [x](javascript:alert(1)) [ok](https://example.com)');
  assert.ok(html.includes('&lt;div&gt;<strong>bold</strong>'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('href="https://example.com"'));
});

test('validation rejects javascript URLs and bad colors', () => {
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'text_panel' });
  const id = draft.blocks[0].id;
  assert.throws(() => Core.applyOperation(draft,
    { kind: 'updateBlock', id, patch: { imageUrl: 'javascript:alert(1)' } }), /http\(s\) URL/);
  assert.throws(() => Core.applyOperation(draft,
    { kind: 'setPalette', palette: { accent: 'red' } }), /hex color/);
});

test('foldout group: one default-open enforced, shared name exported', () => {
  const html = Core.renderDraft(sampleDraft());
  const names = [...html.matchAll(/<details name="(bb-g-[^"]+)"/g)].map(m => m[1]);
  assert.strictEqual(names.length, 2);
  assert.strictEqual(names[0], names[1]);
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'foldout' });
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'foldout' });
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id: draft.blocks[0].id, patch: { group: 'G', defaultOpen: true } });
  assert.throws(() => Core.applyOperation(draft,
    { kind: 'updateBlock', id: draft.blocks[1].id, patch: { group: 'g', defaultOpen: true } }),
    /more than one default-open/);
});

test('nested selector inner groups are per outer item', () => {
  const html = Core.renderDraft(sampleDraft());
  const inner = [...html.matchAll(/<details name="(bb-sel-[^"]+)" open/g)].map(m => m[1]);
  // outer group + two inner groups (first readout of each form)
  assert.strictEqual(new Set(inner).size, 3);
  assert.ok(html.includes('01 / Autonomous · The Companion'));
  assert.ok(html.includes('02 / Lupine · The Hunter'));
});

test('image exhibit targets the JanitorAI-prefixed ID; preview simulates it', () => {
  const html = Core.renderDraft(sampleDraft());
  const id = html.match(/<div id="(bb-exhibit-[^"]+)" popover="auto"/)[1];
  assert.ok(html.includes(`popovertarget="user-content-${id}"`));
  assert.ok(!html.includes('user-content-user-content'));
  const preview = Core.previewHtml(html);
  assert.ok(preview.includes(`id="user-content-${id}"`));
});

test('receipt arithmetic in integer cents with negative comp line', () => {
  const { lines, totalCents } = Core.receiptTotals(sampleDraft().blocks.at(-1).data);
  assert.strictEqual(lines[0].lineTotalCents, 2900);
  assert.strictEqual(lines[1].lineTotalCents, -1000);
  assert.strictEqual(lines[2].lineTotalCents, 30);
  assert.strictEqual(totalCents, 1930);
  assert.strictEqual(Core.formatMoney(totalCents, '$'), '$19.30');
});

test('duplicate regenerates ids and remaps chat speakers', () => {
  let draft = { palette: { ...Core.DEFAULT_PALETTE }, blocks: [sampleDraft().blocks.find(b => b.type === 'chat_thread')] };
  draft = Core.applyOperation(draft, { kind: 'duplicateBlock', id: 'block-chat' });
  const [orig, copy] = draft.blocks;
  assert.notStrictEqual(orig.id, copy.id);
  assert.notStrictEqual(orig.data.speakers[0].id, copy.data.speakers[0].id);
  assert.strictEqual(copy.data.messages[0].speakerId, copy.data.speakers[0].id);
  assert.deepStrictEqual(Core.validateDraft(draft), []);
});

test('unknown blocks are preserved and warned, not rendered', () => {
  const draft = { palette: { ...Core.DEFAULT_PALETTE }, blocks: [
    { id: 'x1', type: 'future_block', data: { anything: true }, overrides: {} },
    { id: 'x2', type: 'text_panel', data: { ...Core.BLOCK_TYPES.text_panel.defaults(), heading: 'Hi', futureField: 'kept' }, overrides: {} }
  ] };
  const html = Core.renderDraft(draft);
  assert.ok(html.includes('Hi'));
  const warnings = Core.collectWarnings(draft);
  assert.ok(warnings.some(w => w.kind === 'unknown'));
  const next = Core.applyOperation(draft, { kind: 'setPalette', palette: { accent: '#FF0000' } });
  assert.strictEqual(next.blocks[0].data.anything, true);
  assert.strictEqual(next.blocks[1].data.futureField, 'kept');
});

test('alt warnings fire only without alt and without decorative mark', () => {
  const draft = sampleDraft();
  assert.strictEqual(Core.collectWarnings(draft).filter(w => w.kind === 'alt').length, 0);
  draft.blocks[0].data.imageAlt = '';
  assert.strictEqual(Core.collectWarnings(draft).filter(w => w.kind === 'alt').length, 1);
  draft.blocks[0].data.imageDecorative = true;
  assert.strictEqual(Core.collectWarnings(draft).filter(w => w.kind === 'alt').length, 0);
});

test('plain-text Bio import: one panel, heading lifted, sections bolded', () => {
  const draft = Core.draftFromPlainTextBio('# Luna\n\n*Tagline*\n\n**Hook** paragraph.\n\n## The Premise\nBody text.\n\n---\n\nClosing.');
  assert.strictEqual(draft.blocks.length, 1);
  assert.strictEqual(draft.blocks[0].data.heading, 'Luna');
  assert.ok(draft.blocks[0].data.body.includes('**The Premise**'));
  assert.ok(draft.blocks[0].data.body.includes('---'));
  assert.ok(!Core.looksLikeHtml('# Luna\n\nplain **text**'));
  assert.ok(Core.looksLikeHtml('<div>styled</div>'));
});

test('palette overrides resolve over shared tokens', () => {
  const draft = sampleDraft();
  draft.blocks[0].overrides = { panel: '#123456' };
  const resolved = Core.resolvePalette(draft.palette, draft.blocks[0]);
  assert.strictEqual(resolved.panel, '#123456');
  assert.strictEqual(resolved.accent, Core.DEFAULT_PALETTE.accent);
  assert.ok(Core.renderDraft(draft).includes('#123456'));
});

test('contrast ratio sanity', () => {
  assert.strictEqual(Core.contrastRatio('#000000', '#FFFFFF'), 21);
  assert.ok(Core.contrastRatio(Core.DEFAULT_PALETTE.text, Core.DEFAULT_PALETTE.panel) > 7);
});

test('registry extension: a new block type needs no editor-core changes', () => {
  // The Receipt was meant to prove this; it shipped built-in, so this
  // throwaway block is the standing proof. Menu, forms, validation, and
  // operations all derive from the registry entry alone.
  Core.registerBlock({
    type: 'test_throwaway',
    name: 'Throwaway', thumb: '🧪',
    description: 'Test-only block proving registry extension.',
    fields: [
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Test heading.' },
      { key: 'link', type: 'url', label: 'Link', purpose: 'Test URL validation.' }
    ],
    defaults: () => ({ heading: '', link: '' }),
    render: (block, p) => `<div style="background:${p.panel};color:${p.text}">${Core.esc(block.data.heading)}</div>`
  });
  assert.ok(Core.BLOCK_ORDER.includes('test_throwaway'), 'appears in block menu order');
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'test_throwaway' });
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id: draft.blocks[0].id, patch: { heading: 'Extended' } });
  assert.ok(Core.renderDraft(draft).includes('Extended'));
  assert.throws(() => Core.applyOperation(draft,
    { kind: 'updateBlock', id: draft.blocks[0].id, patch: { link: 'javascript:alert(1)' } }), /http\(s\) URL/);
  draft = Core.applyOperation(draft, { kind: 'duplicateBlock', id: draft.blocks[0].id });
  assert.strictEqual(draft.blocks.length, 2);
});

test('block label is editor-only: stored on block, never exported', () => {
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'chat_thread' });
  draft = Core.applyOperation(draft, { kind: 'setBlockLabel', id: draft.blocks[0].id, label: '  Opening banter  ' });
  assert.strictEqual(draft.blocks[0].label, 'Opening banter');
  assert.ok(!Core.renderDraft(draft).includes('Opening banter'));
  draft = Core.applyOperation(draft, { kind: 'setBlockLabel', id: draft.blocks[0].id, label: '' });
  assert.strictEqual(draft.blocks[0].label, undefined);
});


test('placeholder images: validation, variants, render, warnings', () => {
  assert.ok(Core.isPlaceholderUrl('placeholder:cover-hero'));
  assert.ok(!Core.isPlaceholderUrl('placeholder:'));
  assert.ok(!Core.isPlaceholderUrl('https://example.com/x.png'));
  assert.strictEqual(Core.placeholderVariant('placeholder:hero-portrait'), 'portrait');
  assert.strictEqual(Core.placeholderVariant('placeholder:hero', 'square'), 'square');
  assert.strictEqual(Core.placeholderVariant('placeholder:hero'), 'landscape');
  assert.ok(Core.placeholderImageUrl('placeholder:hero-banner').endsWith('/assets/placeholder-banner.svg'));
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'image_exhibit',
    data: { imageUrl: 'placeholder:summons', imageAlt: 'Quiet Council summons', caption: 'The summons.' } });
  const html = Core.renderDraft(draft);
  assert.ok(html.includes('placeholder-landscape.svg'), 'branded placeholder exported');
  assert.ok(html.includes('alt="Quiet Council summons"'), 'description preserved as alt');
  assert.ok(!html.includes('popovertarget'), 'no enlarge/original for placeholder');
  const warnings = Core.collectWarnings(draft);
  assert.ok(warnings.some(w => w.kind === 'placeholder'), 'unresolved placeholder warned');
  assert.throws(() => Core.applyOperation(draft,
    { kind: 'updateBlock', id: draft.blocks[0].id, patch: { imageUrl: 'placeholder:Bad Slug!' } }), /placeholder/);
});

test('proposal parse: planning vs build, malformed rejected', () => {
  assert.strictEqual(Core.parseProposal('Just planning prose.'), null);
  const parsed = Core.parseProposal('Summary here.\n```json\n{"operations":[{"kind":"setPalette","palette":{"accent":"#FF0000"}}]}\n```');
  assert.strictEqual(parsed.summary, 'Summary here.');
  assert.strictEqual(parsed.operations.length, 1);
  assert.throws(() => Core.parseProposal('```json\n{nope}\n```'), /did not parse/);
  assert.throws(() => Core.parseProposal('```json\n{"ops":[]}\n```'), /operations/);
  assert.throws(() => Core.parseProposal('```json\n{"operations":[]}\n```\n```json\n{"operations":[]}\n```'), /exactly one/);
});

test('proposal apply: temp ids, diff, contrast warning, draft untouched on failure', () => {
  const before = Core.emptyDraft();
  const { draft, diff } = Core.applyProposal(before, [
    { kind: 'addBlock', type: 'chat_thread', tempId: 'tmp1', label: 'Banter',
      data: { channel: '#field', speakers: [{ id: 'sp1', name: 'Oracle', accent: '#35C4E8' }],
              messages: [{ id: 'm1', speakerId: 'sp1', text: 'Hello.' }] } },
    { kind: 'setBlockLabel', id: 'tmp1', label: 'Opening banter' },
    { kind: 'setPalette', palette: { accent: '#132238' } }
  ]);
  assert.strictEqual(draft.blocks.length, 1);
  assert.notStrictEqual(draft.blocks[0].id, 'tmp1');
  assert.strictEqual(draft.blocks[0].label, 'Opening banter');
  assert.ok(diff.added[0].includes('Opening banter'));
  assert.ok(diff.paletteChanges.some(c => c.includes('accent')));
  assert.ok(diff.warnings.some(w => w.kind === 'contrast'), 'low contrast flagged');
  assert.strictEqual(before.blocks.length, 0, 'original draft untouched');
  assert.throws(() => Core.applyProposal(before, [
    { kind: 'addBlock', type: 'text_panel', data: { imageUrl: 'https://invented.example/x.png' } }
  ]), /never a real URL/);
  assert.throws(() => Core.applyProposal(before, [
    { kind: 'addBlock', type: 'text_panel', data: { body: '<div>raw</div>' } }
  ]), /Raw HTML/);
  assert.throws(() => Core.applyProposal(before, [{ kind: 'nukeEverything' }]), /Unknown operation/);
});

test('proposal apply: redacted existing image restored, replaceDraft ids regenerated', () => {
  let before = Core.emptyDraft();
  before = Core.applyOperation(before, { kind: 'addBlock', type: 'text_panel',
    data: { heading: 'Old', imageUrl: 'https://example.com/real.png', imageAlt: 'Real' } });
  const { draft } = Core.applyProposal(before, [
    { kind: 'updateBlock', id: before.blocks[0].id,
      patch: { heading: 'New', imageUrl: 'placeholder:existing-image-1' } }
  ], { existingPlaceholders: { 'placeholder:existing-image-1': 'https://example.com/real.png' } });
  assert.strictEqual(draft.blocks[0].data.imageUrl, 'https://example.com/real.png');
  assert.strictEqual(draft.blocks[0].data.heading, 'New');
  const replaced = Core.applyProposal(before, [
    { kind: 'replaceDraft', draft: { palette: { accent: '#C9A227' },
      blocks: [{ id: 'model-id', type: 'foldout', label: 'Cast', data: { label: 'Cast', body: 'Notes.' } }] } }
  ]);
  assert.notStrictEqual(replaced.draft.blocks[0].id, 'model-id');
  assert.strictEqual(replaced.draft.palette.accent, '#C9A227');
  assert.ok(replaced.diff.removed.length === 1 && replaced.diff.added.length === 1);
});

test('proposal parser tolerates stray fences and think blocks', () => {
  const reply = '<think>planning</think>Summary here.\n```\nnot json\n```\n```json\n{"operations":[{"kind":"setPalette","palette":{"accent":"#FFD700"}}]}\n```';
  const parsed = Core.parseProposal(reply);
  assert.strictEqual(parsed.operations.length, 1);
  assert.ok(parsed.summary.includes('Summary here'));
  assert.throws(() => Core.parseProposal('```json\n{"operations":[]}\n```\n```json\n{"operations":[]}\n```'),
    /exactly one/);
});

test('divider renders label/rule and blocks get breathing room', () => {
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'text_panel' });
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'divider' });
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id: draft.blocks[1].id, patch: { label: 'The Residents', style: 'ornament', size: 'large' } });
  const html = Core.renderDraft(draft);
  assert.ok(html.includes('THE RESIDENTS') || html.includes('The Residents'));
  assert.ok(html.includes('✦ ✦ ✦'));
  assert.ok(html.includes('height:14px'), 'spacer between blocks');
});

test('new blocks render: meters, banner, letter, quote, tracklist, redacted, inventory', () => {
  let draft = Core.emptyDraft();
  const add = (type, patch) => {
    draft = Core.applyOperation(draft, { kind: 'addBlock', type });
    draft = Core.applyOperation(draft, { kind: 'updateBlock', id: draft.blocks[draft.blocks.length-1].id, patch });
  };
  add('stat_meters', { heading: 'POWER GRID', max: 7, imageUrl:'placeholder:hero-portrait', imageAlt:'Hero portrait', imagePosition:'left', stats: [{ id:'s1', label:'Strength', value:6, color:'#3FA34D', note:'' }] });
  add('alert_banner', { tone:'classified', text:'Eyes only', scroll:true });
  add('letter', { style:'telegram', heading:'WESTERN UNION', body:'Arriving Tuesday. Stop.', signature:'— P.' });
  add('pull_quote', { quote:'No matter where you go, there you are.', attribution:'B. Banzai' });
  add('tracklist', { title:'Hong Kong Cavaliers — Live', artist:'The Cavaliers', coverUrl:'placeholder:album-square', coverAlt:'Album art', tracks:[{ id:'t1', title:'Jet Car', artist:'', duration:'3:42', playing:true }] });
  add('redacted_doc', { heading:'FILE 7', body:'Subject [[Raven Darkholme]] was seen at [[the facility]].', });
  add('inventory', { heading:'LOADOUT', items:[{ id:'i1', name:'Vibranium shield', tag:'EQUIPPED', detail:'Painted, scratched, beloved.' }] });
  const html = Core.renderDraft(draft);
  for (const needle of ['POWER GRID','6/7','EYES ONLY','<marquee','WESTERN UNION','ARRIVING TUESDAY','there you are','Jet Car','placeholder-square.svg','placeholder-portrait.svg','Raven Darkholme','EQUIPPED','Vibranium shield']) {
    assert.ok(html.toLowerCase().includes(needle.toLowerCase()), 'missing: ' + needle);
  }
});

test('enlarge buttons in gallery and selector: unique popovers, placeholders skipped', () => {
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'gallery', data: {
    heading: 'Documents', layout: 'grid', aspect: 'natural', cropPosition: 'center', enlargeImages: true,
    cards: [
      { id: 'doc-1', imageUrl: 'https://example.com/doc-a.webp', imageAlt: 'Document A', imageDecorative: false, label: 'DOC A', title: 'Schematic', caption: 'Readable at full size' },
      { id: 'doc-2', imageUrl: 'placeholder:doc-b', imageAlt: 'Document B to come', imageDecorative: false, label: 'DOC B', title: 'Pending', caption: '' },
      { id: 'doc-3', imageUrl: 'https://example.com/doc-c.webp', imageAlt: 'Document C', imageDecorative: false, label: 'DOC C', title: 'Memo', caption: '' }
    ] } });
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'nested_selector', data: {
    heading: 'Dossiers', enlargeImages: true,
    items: [{ id: 'agent-1', name: 'Carter', subtitle: 'Officer', imageUrl: 'https://example.com/carter.webp', imageAlt: 'Carter dossier page', imageDecorative: false, intro: '', readouts: [] }] } });
  const html = Core.renderDraft(draft);
  const popIds = [...html.matchAll(/<div id="(bb-exhibit-[^"]+)" popover="auto"/g)].map(m => m[1]);
  assert.strictEqual(popIds.length, 3, 'two gallery cards + one selector item enlarge; placeholder does not');
  assert.strictEqual(new Set(popIds).size, 3, 'popover ids unique per card/item');
  for (const id of popIds) assert.ok(html.includes(`popovertarget="user-content-${id}"`), id);
  assert.ok(html.includes('Schematic — Readable at full size'), 'caption carried into popover');
  const preview = Core.previewHtml(html);
  for (const id of popIds) assert.ok(preview.includes(`id="user-content-${id}"`), 'preview simulates prefix: ' + id);
  // Default off: existing bios render unchanged.
  let plain = Core.emptyDraft();
  plain = Core.applyOperation(plain, { kind: 'addBlock', type: 'gallery', data: {
    cards: [{ id: 'c1', imageUrl: 'https://example.com/x.webp', imageAlt: 'X', imageDecorative: false, label: '', title: 'X', caption: '' }] } });
  assert.ok(!Core.renderDraft(plain).includes('popovertarget'));
});

test('section container: children render/validate/warn/duplicate/propose', () => {
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'section', label: 'Tech intel', data: {
    heading: '02 / TECHNICAL INTELLIGENCE', defaultOpen: true, group: 'Dossier',
    children: [
      { type: 'text_panel', label: 'Brief', data: { heading: 'Flight Assembly', body: 'Recovered **schematics**.' } },
      { type: 'gallery', data: { heading: 'Documents', enlargeImages: true, cards: [
        { imageUrl: 'https://example.com/doc.webp', imageAlt: 'Schematic page', title: 'Document A' },
        { imageUrl: 'placeholder:doc-b', imageAlt: 'Pending page', title: 'Document B' } ] } },
      { type: 'chat_thread', data: { channel: '#field', speakers: [{ id: 'sp1', name: 'Carter', accent: '#C9A227' }],
        messages: [{ id: 'm1', speakerId: 'sp1', text: 'Report.' }] } },
      { type: 'future_block', data: { anything: true } }
    ] } });
  const section = draft.blocks[0];
  assert.strictEqual(section.data.children.length, 4);
  assert.ok(section.data.children.every(c => c.id), 'child ids assigned');
  assert.ok(section.data.children[1].data.cards.every(c => c.id), 'child list item ids assigned');
  const html = Core.renderDraft(draft);
  assert.ok(html.includes('02 / TECHNICAL INTELLIGENCE'));
  assert.ok(html.includes('Flight Assembly') && html.includes('#field'));
  assert.ok(html.includes('name="bb-g-'), 'exclusive group exported');
  assert.ok(html.includes('popovertarget="user-content-bb-exhibit-'), 'child gallery enlarge works');
  const warnings = Core.collectWarnings(draft);
  assert.ok(warnings.some(w => w.kind === 'unknown' && w.message.includes('TECHNICAL')), 'unknown child warned with section context');
  assert.ok(warnings.some(w => w.kind === 'placeholder' && w.message.includes('TECHNICAL')), 'child placeholder warned');
  // No section in a section; child validation recurses.
  assert.throws(() => Core.applyOperation(draft, { kind: 'updateBlock', id: section.id,
    patch: { children: [{ type: 'section', data: { heading: 'Nested', children: [] } }] } }),
    /cannot contain other sections/);
  assert.throws(() => Core.applyOperation(draft, { kind: 'updateBlock', id: section.id,
    patch: { children: [{ type: 'text_panel', data: { imageUrl: 'javascript:alert(1)' } }] } }),
    /http\(s\) URL/);
  // Duplicate regenerates child ids and remaps child chat speakers.
  const dup = Core.applyOperation(draft, { kind: 'duplicateBlock', id: section.id });
  const [orig, copy] = dup.blocks;
  assert.notStrictEqual(orig.data.children[0].id, copy.data.children[0].id);
  assert.strictEqual(copy.data.children[2].data.messages[0].speakerId,
    copy.data.children[2].data.speakers[0].id);
  // Assistant proposal creating a section; child ids freshened.
  const { draft: proposed, diff } = Core.applyProposal(Core.emptyDraft(), [
    { kind: 'addBlock', type: 'section', tempId: 'tmp1', label: 'Comms', data: {
      heading: '03 / INTERCEPTED COMMUNICATIONS',
      children: [{ id: 'model-child', type: 'foldout', data: { label: 'Intercept', body: 'Extract.' } }] } }
  ]);
  assert.notStrictEqual(proposed.blocks[0].data.children[0].id, 'model-child');
  assert.ok(diff.added.some(n => n.includes('Section')) && diff.added.some(n => n.includes('Foldout')));
  assert.ok(Core.renderDraft(proposed).includes('INTERCEPTED COMMUNICATIONS'));
  // Empty section warned.
  const empty = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'section',
    data: { heading: 'Empty', children: [] } });
  assert.ok(Core.collectWarnings(empty).some(w => w.kind === 'empty-section'));
});

test('completeness warnings: silent drops, replaceDraft, lost image slots', () => {
  let before = Core.emptyDraft();
  before = Core.applyOperation(before, { kind: 'addBlock', type: 'section', label: 'Intel', data: {
    heading: '02 / INTEL', children: [
      { type: 'gallery', data: { cards: [{ imageUrl: 'placeholder:doc-a', imageAlt: 'Doc A', title: 'A' }] } },
      { type: 'foldout', label: 'Memo', data: { label: 'Memo', body: 'Text.' } } ] } });
  before = Core.applyOperation(before, { kind: 'addBlock', type: 'text_panel', label: 'Hook',
    data: { heading: 'Hook', imageUrl: 'placeholder:hero', imageAlt: 'Hero' } });
  const sectionId = before.blocks[0].id;

  // Incremental update that quietly drops a section child + its image.
  const dropped = Core.applyProposal(before, [
    { kind: 'updateBlock', id: sectionId, patch: { children: [
      { type: 'foldout', label: 'Memo', data: { label: 'Memo', body: 'Text.' } } ] } }
  ]);
  assert.ok(dropped.diff.warnings.some(w => w.kind === 'completeness' && /without an explicit delete/.test(w.message)),
    'silent child drop flagged');
  assert.ok(dropped.diff.warnings.some(w => /Image slots drop from 2 to 1/.test(w.message)),
    'lost image slot flagged');

  // Explicit delete is not flagged as unexpected.
  const explicit = Core.applyProposal(before, [
    { kind: 'deleteBlock', id: before.blocks[1].id }
  ]);
  assert.ok(!explicit.diff.warnings.some(w => /without an explicit delete/.test(w.message)));
  assert.ok(explicit.diff.warnings.some(w => /Image slots drop/.test(w.message)),
    'image loss still surfaced even when deliberate');

  // replaceDraft over a non-empty bio is called out by name.
  const replaced = Core.applyProposal(before, [
    { kind: 'replaceDraft', draft: { blocks: [
      { type: 'text_panel', data: { heading: 'New hook' } } ] } }
  ]);
  assert.ok(replaced.diff.warnings.some(w => /replaces the ENTIRE draft/.test(w.message) && w.message.includes('Section')),
    'whole-draft replacement flagged with existing contents');

  // Pure addition: no completeness warnings.
  const added = Core.applyProposal(before, [
    { kind: 'addBlock', type: 'divider', data: { label: 'END' } }
  ]);
  assert.ok(!added.diff.warnings.some(w => w.kind === 'completeness'));
});

test('trusted asset manifest: parse, restore on apply, unknown refs rejected', () => {
  const parsed = Core.parseAssetManifest([
    '# Daedalus art',
    'Carter dossier page = https://example.com/carter.webp',
    'Flight Assembly Schematic | https://example.com/schematic.webp',
    'Cover art https://example.com/cover.webp',
    'Carter dossier page = https://example.com/dupe.webp',
    'not a manifest line',
    'Bad scheme = javascript:alert(1)'
  ].join('\n'));
  assert.deepStrictEqual(parsed.assets.map(a => a.slug),
    ['carter-dossier-page', 'flight-assembly-schematic', 'cover-art']);
  assert.strictEqual(parsed.errors.length, 3, 'duplicate, malformed, and bad-scheme lines reported');
  const assets = Object.fromEntries(parsed.assets.map(a => [a.slug, a.url]));

  const { draft } = Core.applyProposal(Core.emptyDraft(), [
    { kind: 'addBlock', type: 'section', data: { heading: '02 / INTEL', children: [
      { type: 'gallery', data: { enlargeImages: true, cards: [
        { imageUrl: 'asset:carter-dossier-page', imageAlt: 'Carter dossier', title: 'Document A' },
        { imageUrl: 'placeholder:pending-doc', imageAlt: 'Pending', title: 'Document B' } ] } } ] } }
  ], { assets });
  const card = draft.blocks[0].data.children[0].data.cards[0];
  assert.strictEqual(card.imageUrl, 'https://example.com/carter.webp', 'asset ref restored to real URL');
  assert.ok(Core.renderDraft(draft).includes('popovertarget'), 'restored asset can enlarge');

  assert.throws(() => Core.applyProposal(Core.emptyDraft(), [
    { kind: 'addBlock', type: 'image_exhibit', data: { imageUrl: 'asset:invented-thing', imageAlt: 'X' } }
  ], { assets }), /Unknown asset reference/);
  assert.throws(() => Core.applyProposal(Core.emptyDraft(), [
    { kind: 'addBlock', type: 'image_exhibit', data: { imageUrl: 'asset:carter-dossier-page', imageAlt: 'X' } }
  ]), /Unknown asset reference/, 'no manifest, no asset refs');

  // Hand-typed unresolved ref in Builder: valid draft, warned, renders placeholder.
  let manual = Core.emptyDraft();
  manual = Core.applyOperation(manual, { kind: 'addBlock', type: 'image_exhibit',
    data: { imageUrl: 'asset:missing-page', imageAlt: 'Missing page', enlarge: true } });
  const html = Core.renderDraft(manual);
  assert.ok(html.includes('placeholder-landscape.svg') && !html.includes('popovertarget'));
  assert.ok(Core.collectWarnings(manual).some(w => w.kind === 'asset'));
});

test('ornament divider: mirroring, pair swaps, caps, presets, palette render', () => {
  // Mirror reverses and swaps paired flourishes inward.
  assert.strictEqual(Core.mirrorMotif('❄ ༺ ✧ 🎄 ✦ 🔔 ✦'), '✦ 🔔 ✦ 🎄 ✧ ༻ ❄');
  assert.strictEqual(Core.mirrorMotif('✟ ༺ ☙ 🦇 ✦ 🕯 ✦'), '✦ 🕯 ✦ 🦇 ❧ ༻ ✟');
  assert.strictEqual(Core.mirrorMotif('✧ ⟨ ◇'), '◇ ⟩ ✧');
  assert.strictEqual(Core.mirrorMotif('« ‹ ( [ {'), '} ] ) › »');
  // Grapheme-aware parsing: variation selectors / ZWJ stay whole.
  assert.deepStrictEqual(Core.parseGlyphs('❄️ ✦'), ['❄️', '✦']);
  assert.deepStrictEqual(Core.parseGlyphs('✦✧·'), ['✦', '✧', '·']);

  // Defaults are the Christmas preset; render mirrors and uses palette.
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'ornament_divider' });
  const id = draft.blocks[0].id;
  assert.strictEqual(draft.blocks[0].data.center, '⚜');
  let html = Core.renderDraft(draft);
  assert.ok(html.includes('clamp(10px,2.8vw,18px)'), 'raised desktop glyph ceiling');
  assert.ok(html.includes(Core.DEFAULT_PALETTE.accent), 'palette accent, not hardcoded gold');
  assert.ok(html.includes('linear-gradient'), 'plaque frame by default');
  assert.ok(html.indexOf('❄') < html.indexOf('⚜') && html.lastIndexOf('❄') > html.indexOf('⚜'),
    'motif mirrored around center');

  // Preset selection fills center/motif/frame (Assistant one-field use).
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id, patch: { preset: 'minimal' } });
  assert.strictEqual(draft.blocks[0].data.center, '❦');
  assert.strictEqual(draft.blocks[0].data.frame, false);
  html = Core.renderDraft(draft);
  assert.ok(!html.includes('linear-gradient'), 'minimal is frameless');
  for (const preset of Core.ORNAMENT_PRESETS) {
    const d = Core.normalizeOrnamentData({ preset: preset.id });
    assert.strictEqual(d.center, preset.center, preset.id);
    assert.strictEqual(d.motif, preset.motif, preset.id);
    assert.strictEqual(d.frame, preset.frame, preset.id);
    const glyphs = Core.parseGlyphs(preset.motif);
    assert.ok(glyphs.length >= 5 && glyphs.length <= 9, preset.id + ' motif in grammar');
  }

  // Validation caps: center one glyph, motif nine, overcomposition safe.
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id, patch: {
    preset: 'custom', center: '⚜☠✶', motif: '✦ ✧ · ★ ☆ ✩ ✪ ✫ ✬ ✭ ✮ ✯' } });
  assert.strictEqual(draft.blocks[0].data.center, '⚜');
  assert.strictEqual(Core.parseGlyphs(draft.blocks[0].data.motif).length, 9);

  // Editing away from an applied preset flips the selector to custom.
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id, patch: { preset: 'gothic' } });
  assert.strictEqual(draft.blocks[0].data.center, '☠');
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id, patch: { center: '🦇' } });
  assert.strictEqual(draft.blocks[0].data.preset, 'custom');

  // Picker palette is curated and substantial; Assistant rules encoded.
  const pickerCount = Core.ORNAMENT_GLYPH_GROUPS.reduce((n, g) => n + g.glyphs.length, 0);
  assert.ok(pickerCount >= 60 && pickerCount <= 110, 'picker glyph count: ' + pickerCount);
  const desc = Core.BLOCK_TYPES.ornament_divider.description;
  for (const rule of ['LEFT side only', 'two emoji', 'custom', 'do not frame every divider']) {
    assert.ok(desc.includes(rule), 'assistant rule: ' + rule);
  }

  // Works as a section child like any ordinary block.
  let sectioned = Core.emptyDraft();
  sectioned = Core.applyOperation(sectioned, { kind: 'addBlock', type: 'section', data: {
    heading: 'CAST', children: [{ type: 'ornament_divider', data: { preset: 'nautical' } }] } });
  assert.strictEqual(sectioned.blocks[0].data.children[0].data.center, '🧭');
  assert.ok(Core.renderDraft(sectioned).includes('🧭'));
});

test('phone artifact: chrome, exclusive apps, scroll pane, nesting, caps', () => {
  let draft = Core.emptyDraft();
  draft = Core.applyOperation(draft, { kind: 'addBlock', type: 'phone', label: 'Reina phone', data: {
    time: '11:45', place: 'Friday · Tokyo', owner: 'Reina’s phone',
    photoUrl: 'placeholder:reina-portrait', photoAlt: 'Reina in a pink cardigan',
    apps: [
      { icon: '✉✉', name: 'Messages', badge: 'Draft · You ♡', color: '#338C72', children: [
        { type: 'chat_thread', data: { channel: '', speakers: [{ id: 'sp1', name: 'Reina', accent: '#C0506B' }],
          messages: [{ id: 'm1', speakerId: 'sp1', text: 'oh good' }] } },
        { type: 'foldout', data: { label: 'Earlier', body: 'Excavation depth.' } } ] },
      { icon: '✎', name: 'Diary', badge: '11:45 pm', color: 'not-a-color', children: [
        { type: 'section', data: { heading: 'Entries', children: [
          { type: 'text_panel', data: { heading: 'Unsent', body: 'Draft **again**.' } } ] } } ] },
      { icon: '❀', name: 'Photos', badge: '5 photos', color: '#7A5AA8', children: [] }
    ] } });
  const phone = draft.blocks[0];
  assert.strictEqual(phone.data.apps.length, 3);
  assert.strictEqual(phone.data.apps[0].icon, '✉', 'icon truncated to one glyph');
  assert.strictEqual(phone.data.apps[1].color, '#B07A3C', 'bad icon color falls back');
  assert.ok(phone.data.apps.every(a => a.id), 'app ids assigned');
  assert.ok(phone.data.apps[0].children.every(c => c.id), 'app child ids assigned');
  const html = Core.renderDraft(draft);
  assert.ok(html.includes('Reina’s phone') && html.includes('Friday · Tokyo'));
  assert.ok(html.includes('Draft · You ♡') && html.includes('oh good'));
  assert.ok(html.includes('Unsent'), 'section inside app renders');
  assert.ok(html.includes('placeholder-portrait.svg'), 'photo placeholder renders');
  const groups = [...html.matchAll(/<details name="(bb-phone-[^"]+)"/g)].map(m => m[1]);
  assert.strictEqual(groups.length, 3, 'one details per app');
  assert.ok(groups.every(g => g === groups[0]), 'apps share one exclusive group');
  assert.ok(html.includes('overflow-y:auto'), 'internal scroll pane');
  assert.ok(!html.includes('scroll-snap'), 'no scroll-snap (fought the reader in prototype)');
  // A second phone gets a different exclusive group.
  const two = Core.applyOperation(draft, { kind: 'duplicateBlock', id: phone.id });
  const allGroups = [...Core.renderDraft(two).matchAll(/<details name="(bb-phone-[^"]+)"/g)].map(m => m[1]);
  assert.strictEqual(new Set(allGroups).size, 2, 'duplicate phone has its own group');
  // Duplicate remaps chat speakers inside apps.
  const copy = two.blocks[1];
  assert.strictEqual(copy.data.apps[0].children[0].data.messages[0].speakerId,
    copy.data.apps[0].children[0].data.speakers[0].id);
  assert.notStrictEqual(copy.data.apps[0].children[0].id, phone.data.apps[0].children[0].id);
  // Warnings: empty app + unresolved photo placeholder.
  const warnings = Core.collectWarnings(draft);
  assert.ok(warnings.some(w => w.kind === 'empty-app' && w.message.includes('Photos')));
  assert.ok(warnings.some(w => w.kind === 'placeholder' && w.message.includes('Reina')));
  // No phone in a phone; child validation recurses into apps.
  assert.throws(() => Core.applyOperation(draft, { kind: 'updateBlock', id: phone.id,
    patch: { apps: [{ icon: '📱', name: 'Meta', badge: '', color: '#333333',
      children: [{ type: 'phone', data: { apps: [] } }] }] } }),
    /cannot contain another device/);
  assert.throws(() => Core.applyOperation(draft, { kind: 'updateBlock', id: phone.id,
    patch: { apps: [{ icon: '✉', name: 'Messages', badge: '', color: '#338C72',
      children: [{ type: 'text_panel', data: { imageUrl: 'javascript:alert(1)' } }] }] } }),
    /http\(s\) URL/);
  // App cap: normalization trims to 8.
  const many = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'phone', data: {
    apps: Array.from({ length: 12 }, (_, i) => ({ icon: '▣', name: 'App ' + i, badge: '', color: '#333333', children: [] })) } });
  assert.strictEqual(many.blocks[0].data.apps.length, Core.PHONE_MAX_APPS);
  // Phone inside a section renders; flatten sees through both.
  const inSection = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'section', data: {
    heading: 'Device', children: [{ type: 'phone', data: { owner: 'Pocket', apps: [
      { icon: '✉', name: 'Messages', badge: '', color: '#338C72', children: [
        { type: 'text_panel', data: { body: 'Inside.' } } ] } ] } }] } });
  assert.ok(Core.renderDraft(inSection).includes('Inside.'));
  assert.deepStrictEqual(Core.flattenBlocks(inSection.blocks).map(b => b.type),
    ['section', 'phone', 'text_panel']);
  // Assistant proposal: phone with app children, ids freshened, diff sees children.
  const { draft: proposed, diff } = Core.applyProposal(Core.emptyDraft(), [
    { kind: 'addBlock', type: 'phone', tempId: 'tmp1', label: 'Her phone', data: {
      time: '23:45', owner: 'Her phone', photoUrl: 'placeholder:owner-portrait', photoAlt: 'Owner',
      apps: [{ id: 'app1', icon: '✉', name: 'Messages', badge: 'Draft', color: '#338C72', children: [
        { id: 'model-child', type: 'chat_thread', data: { speakers: [{ id: 's1', name: 'Her', accent: '#C0506B' }],
          messages: [{ id: 'mm1', speakerId: 's1', text: 'awake?' }] } } ] }] } }
  ]);
  assert.notStrictEqual(proposed.blocks[0].data.apps[0].children[0].id, 'model-child');
  assert.ok(diff.added.some(n => n.includes('Device')) && diff.added.some(n => n.includes('Chat Thread')));
  assert.ok(Core.renderDraft(proposed).includes('awake?'));
  // Assistant rules present in registry description.
  const desc = Core.BLOCK_TYPES.phone.description;
  for (const phrase of ['discovery artifact', '3–6 rows', 'teasing badge', 'One device per bio', 'never a device inside a device']) {
    assert.ok(desc.includes(phrase), 'description carries rule: ' + phrase);
  }
});

test('device themes: skins, compatibility, non-clobbering switch', () => {
  assert.strictEqual(Core.BLOCK_TYPES.phone.name, 'Device', 'display name is Device, type id stays phone');
  assert.deepStrictEqual(Core.DEVICE_THEME_IDS, ['phone', 'communicator', 'terminal', 'grimoire', 'case_file']);

  // Compatibility: legacy phone data (no theme field) renders as the
  // original phone — golden substrings from the pre-theme render.
  const legacy = { id: 'golden1', type: 'phone', overrides: {}, data: {
    time: '11:45', place: 'Friday · Tokyo', owner: 'Reina’s phone',
    photoUrl: '', photoAlt: '', photoDecorative: false,
    apps: [
      { id: 'a1', icon: '✉', name: 'Messages', badge: 'Draft', color: '#338C72',
        children: [{ id: 'c1', type: 'text_panel', data: { body: 'hi' }, overrides: {} }] },
      { id: 'a2', icon: '✎', name: 'Diary', badge: '', color: '#B07A3C', children: [] } ] } };
  const legacyHtml = Core.BLOCK_TYPES.phone.render(Core.clone(legacy), Core.DEFAULT_PALETTE);
  for (const frag of ['max-width:360px', 'border-radius:32px', 'font:38px Georgia,serif',
    'Tap the app title to return home', '▂▄▆ ▰', 'Nothing here yet.']) {
    assert.ok(legacyHtml.includes(frag), 'legacy phone render keeps: ' + frag);
  }
  const legacyDraft = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'phone', data: Core.clone(legacy.data) });
  assert.strictEqual(legacyDraft.blocks[0].data.theme, 'phone', 'legacy data defaults to phone theme');
  assert.strictEqual(legacyDraft.blocks[0].data.owner, 'Reina’s phone', 'legacy header untouched');

  // Each theme: fresh block via theme field fills header + seed rows,
  // renders its chrome/footer, exclusive group + free scroll intact.
  const expectations = {
    communicator: ['T-04:12', 'Ops', 'Medbay', '2 unread', 'Tap a channel title to return to standby', 'LINK ▂▄▆'],
    terminal: ['&gt; READY', '/logs', '/system', 'HOST // ARCHIVE-07', 'Select a directory to return to root', 'monospace'],
    grimoire: ['Grimoire', 'Chapters', 'Warnings', 'read last', 'Close a chapter to return to the index', 'double #8A6D2F'],
    case_file: ['CASE FILE', 'Suspects', 'Evidence', '14 items', 'Tap a tab to return to the cover sheet', 'FILE COPY']
  };
  for (const [theme, frags] of Object.entries(expectations)) {
    const d = Core.applyOperation(Core.emptyDraft(),
      { kind: 'addBlock', type: 'phone', data: { theme } });
    const block = d.blocks[0];
    assert.strictEqual(block.data.theme, theme);
    assert.strictEqual(block.data.apps.length, 3, theme + ' seeds 3 rows');
    const html = Core.renderDraft(d);
    for (const frag of frags) assert.ok(html.includes(frag), theme + ' renders: ' + frag);
    const groups = [...html.matchAll(/<details name="(bb-phone-[^"]+)"/g)].map(m => m[1]);
    assert.strictEqual(groups.length, 3, theme + ' one details per row');
    assert.ok(groups.every(g => g === groups[0]), theme + ' exclusive group shared');
    assert.ok(html.includes('overflow-y:auto') && !html.includes('scroll-snap'),
      theme + ' free-scroll pane, no snap');
  }

  // Theme switch does not clobber user content: edited header + apps
  // with children survive; untouched defaults re-fill.
  let d = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'phone', data: {
    time: '23:59', owner: 'Her phone',
    apps: [{ icon: '✉', name: 'Messages', badge: 'Draft', color: '#338C72',
      children: [{ type: 'text_panel', data: { body: 'keep me' } }] }] } });
  const id = d.blocks[0].id;
  d = Core.applyOperation(d, { kind: 'updateBlock', id, patch: { theme: 'terminal' } });
  assert.strictEqual(d.blocks[0].data.time, '23:59', 'edited clock survives theme switch');
  assert.strictEqual(d.blocks[0].data.owner, 'Her phone', 'edited owner survives');
  assert.strictEqual(d.blocks[0].data.place, 'HOST // ARCHIVE-07', 'empty place fills from theme');
  assert.strictEqual(d.blocks[0].data.apps.length, 1, 'user rows not re-seeded');
  assert.ok(Core.renderDraft(d).includes('keep me'), 'row children survive switch');
  assert.ok(Core.renderDraft(d).includes('Select a directory'), 'chrome re-skinned');

  // Untouched defaults DO re-seed on switch (fresh phone -> grimoire).
  let fresh = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'phone' });
  fresh = Core.applyOperation(fresh,
    { kind: 'updateBlock', id: fresh.blocks[0].id, patch: { theme: 'grimoire' } });
  assert.deepStrictEqual(fresh.blocks[0].data.apps.map(a => a.name),
    ['Chapters', 'Warnings', 'Marginalia'], 'untouched seed rows re-seed per theme');
  assert.strictEqual(fresh.blocks[0].data.time, 'Grimoire');

  // Invalid theme falls back to phone; Assistant rules cover themes.
  const bad = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'phone', data: { theme: 'hologram' } });
  assert.strictEqual(bad.blocks[0].data.theme, 'phone');
  const desc = Core.BLOCK_TYPES.phone.description;
  for (const phrase of ['communicator (team ops', 'terminal (system/logs', 'grimoire (magic/knowledge',
    'case_file (investigation', 'Choose the device the character would actually carry']) {
    assert.ok(desc.includes(phrase), 'description carries theme rule: ' + phrase);
  }
});

test('tag pills: render, link chips, styles, cap, rules', () => {
  const d = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'tag_pills', data: {
    style: 'filled', alignment: 'center',
    pills: [
      { label: 'Slow Burn', icon: '🔥', link: '' },
      { label: 'Part Two', icon: '', link: 'https://example.com/bot' },
      { label: '  ', icon: '', link: '' },
      { label: '<b>Dead Dove</b>', icon: '🕊️✨', link: '' }
    ] } });
  const html = Core.renderDraft(d);
  assert.ok(html.includes('🔥 Slow Burn'), 'icon + label render');
  assert.ok(html.includes('<a href="https://example.com/bot"'), 'link chip is an anchor');
  const rawBad = { id: 'raw', type: 'tag_pills', overrides: {}, data: { pills: [
    { label: 'X', icon: '', link: 'javascript:alert(1)' } ] } };
  assert.ok(!Core.BLOCK_TYPES.tag_pills.render(rawBad, Core.DEFAULT_PALETTE).includes('javascript:'),
    'bad link never renders as href even unvalidated');
  assert.ok(html.includes('&lt;b&gt;Dead Dove&lt;/b&gt;'), 'labels escaped');
  assert.ok(html.includes('justify-content:center') && html.includes('flex-wrap:wrap'), 'centered wrapping row');
  assert.ok(!html.includes('class='), 'inline styles only');
  // Cap: normalize trims to 12, direct validation errors beyond it.
  const many = Array.from({ length: 15 }, (_, i) => ({ label: 'Tag ' + i, icon: '', link: '' }));
  const capped = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'tag_pills', data: { pills: many } });
  assert.strictEqual(capped.blocks[0].data.pills.length, 12, 'normalize caps at 12');
  const raw = { id: 'x', type: 'tag_pills', overrides: {}, data: { pills: many } };
  assert.ok(Core.validateBlock(raw).some(e => /At most 12 pills/.test(e.message)), 'validation errors past cap');
  // Empty pills warn and render nothing.
  const empty = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'tag_pills', data: { pills: [] } });
  assert.ok(!Core.renderDraft(empty).includes('border-radius:999px'), 'empty pills render no strip');
  assert.ok(Core.collectWarnings(empty).some(w => w.kind === 'empty-pills'));
  const desc = Core.BLOCK_TYPES.tag_pills.description;
  for (const phrase of ['tags are promises', 'never invent a URL', '3 to 7 pills']) {
    assert.ok(desc.includes(phrase), 'description carries rule: ' + phrase);
  }
});

test('timeline: rail render, images, cap, rules', () => {
  const d = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'timeline', data: {
    eyebrow: 'Previously on', heading: 'The Long Road',
    entries: [
      { marker: 'YEAR 01', title: 'The Meeting', body: 'They **met** under a broken sign.', imageUrl: '', imageAlt: '', imageDecorative: false },
      { marker: 'NOW', title: 'The Return', body: 'She is back.', imageUrl: 'placeholder:landscape', imageAlt: '', imageDecorative: true },
      { marker: '', title: '', body: '', imageUrl: '', imageAlt: '', imageDecorative: false }
    ] } });
  const html = Core.renderDraft(d);
  assert.ok(html.includes('YEAR 01') && html.includes('The Meeting'), 'marker + title render');
  assert.ok(html.includes('<strong>met</strong>'), 'markdown-lite in beats');
  assert.ok(html.includes('border-left:2px solid'), 'rail renders');
  assert.ok(html.includes('placeholder-landscape.svg'), 'placeholder image resolves');
  assert.ok(!html.includes('scroll-snap') && !html.includes('class='), 'inline only, no snap');
  const many = Array.from({ length: 15 }, (_, i) => ({ marker: 'Y' + i, title: 'Beat ' + i, body: '' }));
  const capped = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'timeline', data: { entries: many } });
  assert.strictEqual(capped.blocks[0].data.entries.length, 12, 'normalize caps at 12');
  const raw = { id: 'x', type: 'timeline', overrides: {}, data: { entries: many } };
  assert.ok(Core.validateBlock(raw).some(e => /At most 12 beats/.test(e.message)));
  const empty = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'timeline', data: { entries: [] } });
  assert.ok(!Core.renderDraft(empty).includes('border-left:2px'), 'empty timeline renders no rail');
  assert.ok(Core.collectWarnings(empty).some(w => w.kind === 'empty-timeline'));
  const desc = Core.BLOCK_TYPES.timeline.description;
  for (const phrase of ['turning point, not a summary', 'spoiler judgment', 'present tense of the opening']) {
    assert.ok(desc.includes(phrase), 'description carries rule: ' + phrase);
  }
});

test('vitals grid: tiles, columns, cap, rules', () => {
  const d = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type: 'vitals', data: {
    heading: 'Vitals', columns: '3',
    facts: [
      { label: 'Age', value: '34' }, { label: 'Pronouns', value: 'she/her' },
      { label: 'Role', value: 'Field medic' }, { label: '', value: '' }
    ] } });
  const html = Core.renderDraft(d);
  assert.ok(html.includes('repeat(3,minmax(0,1fr))'), 'fixed 3-column grid');
  assert.ok(html.includes('Age') && html.includes('Field medic'), 'label/value tiles render');
  assert.ok(!html.includes('class='), 'inline styles only');
  const many = Array.from({ length: 15 }, (_, i) => ({ label: 'F' + i, value: 'v' + i }));
  const capped = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'vitals', data: { facts: many } });
  assert.strictEqual(capped.blocks[0].data.facts.length, 12, 'normalize caps at 12');
  const raw = { id: 'x', type: 'vitals', overrides: {}, data: { facts: many } };
  assert.ok(Core.validateBlock(raw).some(e => /At most 12 facts/.test(e.message)));
  const empty = Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'vitals', data: { facts: [] } });
  assert.ok(!Core.renderDraft(empty).includes('display:grid'), 'empty vitals renders no grid');
  assert.ok(Core.collectWarnings(empty).some(w => w.kind === 'empty-vitals'));
  const desc = Core.BLOCK_TYPES.vitals.description;
  for (const phrase of ['scannable facts only', 'never invented measurements', 'do not duplicate prose']) {
    assert.ok(desc.includes(phrase), 'description carries rule: ' + phrase);
  }
});

test('gallery layouts: bento/square/polaroid, legacy swipe/grid byte-identical', () => {
  const mk = (layout) => ({ id: 'g1', type: 'gallery', overrides: {}, data: {
    heading: 'Exhibits', layout, aspect: 'landscape', cropPosition: 'center', enlargeImages: false,
    cards: [
      { id: 'c1', imageUrl: 'https://example.com/a.webp', imageAlt: 'A', imageDecorative: false, label: 'EXHIBIT A', title: 'Arrival', caption: 'First' },
      { id: 'c2', imageUrl: '', imageAlt: '', imageDecorative: false, label: '', title: 'Text', caption: '' }
    ] } });
  const render = (layout) => Core.BLOCK_TYPES.gallery.render(mk(layout), Core.DEFAULT_PALETTE);
  // Pinned pre-change output (captured 2026-12-24 before moodboard layouts).
  assert.strictEqual(render('swipe'), "<div style=\"margin:2px 0 8px;font-size:1.35rem;font-weight:800;line-height:1.15;color:#F4F7FB;margin:12px 0 4px\">Exhibits</div><div tabindex=\"0\" role=\"region\" aria-label=\"Exhibits\" style=\"display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x proximity;padding:8px 4px\"><div style=\"box-sizing:border-box;flex:0 0 min(82%,250px);scroll-snap-align:start;padding:14px;border-radius:12px;background:#132238;color:#F4F7FB;border:1px solid #35C4E844;line-height:1.45;overflow-wrap:anywhere\"><img src=\"https://example.com/a.webp\" alt=\"A\" loading=\"lazy\" style=\"display:block;width:100%;height:auto;border-radius:8px;aspect-ratio:3/2;object-fit:cover;object-position:center;margin:0 0 10px\"><div style=\"color:#F4F7FB;font:700 11px monospace;letter-spacing:.18em;text-transform:uppercase\">EXHIBIT A</div><div style=\"font-weight:800;font-size:1.05rem;line-height:1.2;margin:2px 0 4px\">Arrival</div><div style=\"opacity:.85;font-size:.92rem\">First</div></div><div style=\"box-sizing:border-box;flex:0 0 min(82%,250px);scroll-snap-align:start;padding:14px;border-radius:12px;background:#132238;color:#F4F7FB;border:1px solid #35C4E844;line-height:1.45;overflow-wrap:anywhere\"><div style=\"font-weight:800;font-size:1.05rem;line-height:1.2;margin:2px 0 4px\">Text</div></div></div>");
  assert.strictEqual(render('grid'), "<div style=\"margin:2px 0 8px;font-size:1.35rem;font-weight:800;line-height:1.15;color:#F4F7FB;margin:12px 0 4px\">Exhibits</div><div tabindex=\"0\" role=\"region\" aria-label=\"Exhibits\" style=\"display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;padding:4px\"><div style=\"box-sizing:border-box;min-width:0;padding:14px;border-radius:12px;background:#132238;color:#F4F7FB;border:1px solid #35C4E844;line-height:1.45;overflow-wrap:anywhere\"><img src=\"https://example.com/a.webp\" alt=\"A\" loading=\"lazy\" style=\"display:block;width:100%;height:auto;border-radius:8px;aspect-ratio:3/2;object-fit:cover;object-position:center;margin:0 0 10px\"><div style=\"color:#F4F7FB;font:700 11px monospace;letter-spacing:.18em;text-transform:uppercase\">EXHIBIT A</div><div style=\"font-weight:800;font-size:1.05rem;line-height:1.2;margin:2px 0 4px\">Arrival</div><div style=\"opacity:.85;font-size:.92rem\">First</div></div><div style=\"box-sizing:border-box;min-width:0;padding:14px;border-radius:12px;background:#132238;color:#F4F7FB;border:1px solid #35C4E844;line-height:1.45;overflow-wrap:anywhere\"><div style=\"font-weight:800;font-size:1.05rem;line-height:1.2;margin:2px 0 4px\">Text</div></div></div>");
  const bento = render('bento');
  assert.ok(bento.includes('grid-column:span 2;grid-row:span 2'), 'bento hero spans 2x2');
  assert.ok(bento.includes('aspect-ratio:1/1;object-fit:cover'), 'bento crops square');
  const square = render('square');
  assert.ok(square.includes('repeat(2,minmax(0,1fr))'), 'square is 2-column');
  const polaroid = render('polaroid');
  assert.ok(polaroid.includes('background:#FBF8F1'), 'polaroid white frame');
  assert.ok(polaroid.includes('Arrival — First'), 'polaroid caption joins title/caption');
  assert.ok(polaroid.includes('overflow-x:auto') && !polaroid.includes('scroll-snap'),
    'polaroid free-scrolls, no snap');
  for (const html of [bento, square, polaroid]) assert.ok(!html.includes('class='), 'inline only');
  const desc = Core.BLOCK_TYPES.gallery.description;
  for (const phrase of ['moodboard', 'captions whisper', 'do not mix document artwork']) {
    assert.ok(desc.includes(phrase), 'description carries rule: ' + phrase);
  }
});

test('preview controls: width presets and backgrounds wired (editor-only)', () => {
  const tab = fs.readFileSync(path.join(__dirname, '..', 'js', 'bio_builder', 'bio_builder_tab.js'), 'utf8');
  for (const frag of ["data-bb-width=\"tablet\"", "tablet: '768px'", "phone: '390px'",
    'data-bb-bg="#f4f1ea"', 'data-bb-bg="#2a1e3f"', 'bb-preview-bg-custom',
    'background:${state.previewBg}']) {
    assert.ok(tab.includes(frag), 'preview control present: ' + frag);
  }
});


test('regression: top-level block field paths not corrupted by Array.map (2026-12-24)', () => {
  // renderBlocks once did blocks.map(blockHTML); map passes
  // (block, index, array), so blockHTML's prefix received the blocks
  // array and every top-level field path became
  // "[object Object],\u2026items.0.imageUrl". Edits never committed;
  // URL fields visibly reverted to placeholder on blur.
  const tab = fs.readFileSync(path.join(__dirname, '..', 'js', 'bio_builder', 'bio_builder_tab.js'), 'utf8');
  assert.ok(!tab.includes('.map(blockHTML)'), 'blockHTML must not be passed bare to Array.map');
  assert.ok(tab.includes('state.draft.blocks.map((block, i) => blockHTML(block, i))'),
    'top-level render passes explicit (block, index)');
  assert.ok(tab.includes("if (typeof prefix !== 'string') prefix = '';"),
    'blockHTML guards non-string prefix');
  // Drafts polluted by the bug get garbage keys stripped on normalize.
  let draft = { palette: { ...Core.DEFAULT_PALETTE }, blocks: [
    { id: 'sel', type: 'nested_selector', overrides: {}, data: {
      eyebrow: '', heading: 'Choose', enlargeImages: false,
      '[object Object],[object Object]heading': 'polluted',
      items: [{ id: 'i1', name: 'The Usual', subtitle: '', imageUrl: 'placeholder:cori-tomboy-portrait',
        imageAlt: 'Cori', imageDecorative: false, intro: '', readouts: [] }] } } ] };
  draft = Core.applyOperation(draft, { kind: 'updateBlock', id: 'sel', patch: {
    ...draft.blocks[0].data,
    items: [{ ...draft.blocks[0].data.items[0],
      imageUrl: 'https://ella.janitorai.com/media-approved/new.webp' }] } });
  assert.strictEqual(draft.blocks[0].data.items[0].imageUrl,
    'https://ella.janitorai.com/media-approved/new.webp', 'placeholder replaced by real URL');
  assert.ok(!Object.keys(draft.blocks[0].data).some(k => k.includes('[object Object]')),
    'polluted keys stripped');
});

test('bio themes: capture, apply non-clobbering, accent slot, inheritance', () => {
  // Capture from a finished team bio: modal signature wins.
  let src = { palette: { background: '#081426', panel: '#10233F', text: '#F5F9FF', accent: '#38BDF8' }, blocks: [] };
  src = Core.applyOperation(src, { kind: 'addBlock', type: 'gallery', data: { layout: 'grid', aspect: 'portrait', cropPosition: 'top', cards: [] } });
  src = Core.applyOperation(src, { kind: 'addBlock', type: 'gallery', data: { layout: 'grid', aspect: 'portrait', cropPosition: 'top', cards: [] } });
  src = Core.applyOperation(src, { kind: 'addBlock', type: 'gallery', data: { layout: 'polaroid', cards: [] } });
  src = Core.applyOperation(src, { kind: 'addBlock', type: 'phone', data: { theme: 'communicator' } });
  src = Core.applyOperation(src, { kind: 'addBlock', type: 'tag_pills', data: { style: 'filled', alignment: 'center', pills: [{ label: 'Team' }] } });
  src = Core.applyOperation(src, { kind: 'addBlock', type: 'ornament_divider', data: { preset: 'sci-fi' } });
  src = Core.applyOperation(src, { kind: 'addBlock', type: 'divider', data: { label: 'THE TEAM', style: 'ornament', size: 'large' } });
  const theme = Core.captureBioTheme(src, 'Young Justice');
  assert.strictEqual(theme.defaults.gallery.layout, 'grid', 'modal gallery layout captured');
  assert.strictEqual(theme.defaults.deviceTheme, 'communicator');
  assert.strictEqual(theme.defaults.tagPills.style, 'filled');
  assert.strictEqual(theme.defaults.ornament.preset, 'sci-fi');
  assert.strictEqual(theme.defaults.divider.style, 'ornament');
  assert.ok(!('label' in theme.defaults.divider), 'divider label is content, not captured');

  // Apply to another character: palette + accent slot, generic fields
  // adopt, edited fields survive.
  let d = Core.emptyDraft();
  d = Core.applyOperation(d, { kind: 'addBlock', type: 'gallery' }); // generic swipe
  d = Core.applyOperation(d, { kind: 'addBlock', type: 'tag_pills',
    data: { style: 'soft', alignment: 'left', pills: [{ label: 'Speedster' }] } }); // edited style
  d = Core.applyOperation(d, { kind: 'applyTheme', theme, accent: '#FFD54F' });
  assert.strictEqual(d.palette.background, '#081426');
  assert.strictEqual(d.palette.accent, '#FFD54F', 'per-character accent slot');
  assert.strictEqual(d.theme.name, 'Young Justice');
  assert.strictEqual(d.theme.accentOverride, '#FFD54F');
  assert.strictEqual(d.blocks[0].data.layout, 'grid', 'generic gallery adopts theme');
  assert.strictEqual(d.blocks[1].data.style, 'soft', 'edited pill style never clobbered');
  assert.strictEqual(d.blocks[1].data.alignment, 'center', 'generic pill alignment adopts');

  // New blocks inherit; explicit Assistant data wins over defaults.
  d = Core.applyOperation(d, { kind: 'addBlock', type: 'phone' });
  assert.strictEqual(d.blocks[2].data.theme, 'communicator');
  assert.deepStrictEqual(d.blocks[2].data.apps.map(a => a.name), ['Ops', 'Intel', 'Medbay']);
  d = Core.applyOperation(d, { kind: 'addBlock', type: 'gallery', data: { layout: 'polaroid', cards: [] } });
  assert.strictEqual(d.blocks[3].data.layout, 'polaroid', 'explicit layout wins');
  assert.strictEqual(d.blocks[3].data.aspect, 'portrait', 'absent fields fill from theme');
  const child = Core.newBlock('ornament_divider', d.theme);
  assert.strictEqual(child.data.preset, 'sci-fi', 'container children inherit via newBlock(theme)');

  // Round-trip export/import: fresh id, user theme.
  const imported = Core.parseBioThemeImport(Core.serializeBioTheme(theme));
  assert.notStrictEqual(imported.id, theme.id);
  assert.strictEqual(imported.builtin, false);
  assert.strictEqual(imported.defaults.deviceTheme, 'communicator');
  assert.throws(() => Core.parseBioThemeImport('{"nope":1}'), /does not contain/);
  assert.ok(Core.BUILTIN_BIO_THEMES.length >= 3, 'built-in seed themes exist');
  assert.ok(Core.bioThemeSummary(theme).includes('communicator device'));
});

test('bio themes: Assistant catalog proposal op + wiring', () => {
  const saved = Core.captureBioTheme(
    { palette: { background: '#101010', panel: '#202020', text: '#FFFFFF', accent: '#FF0000' }, blocks: [] },
    'My Team');
  const applied = Core.applyProposal(Core.emptyDraft(), [
    { kind: 'applyTheme', theme: 'My Team', accent: '#00FF00' },
    { kind: 'addBlock', type: 'divider', data: { label: 'TEAM' } }
  ], { bioThemes: [saved] });
  assert.strictEqual(applied.draft.theme.name, 'My Team', 'saved theme applied by name');
  assert.strictEqual(applied.draft.palette.accent, '#00FF00');
  assert.ok(applied.diff.lines.some(l => l.includes('Bio Theme applied: My Team')),
    'diff names theme application for accept decision');
  assert.throws(() => Core.applyProposal(Core.emptyDraft(),
    [{ kind: 'applyTheme', theme: 'Invented Theme' }], { bioThemes: [saved] }),
    /Unknown Bio Theme/, 'model cannot invent a theme');

  const db = fs.readFileSync(path.join(__dirname, '..', 'js', 'db.js'), 'utf8');
  for (const frag of ["'bio_themes'", 'getAllBioThemes', 'saveBioTheme', 'deleteBioTheme',
    'bioThemes,', "'bioThemes'"]) {
    assert.ok(db.includes(frag), 'db wiring: ' + frag);
  }
  const dbVersion = Number((db.match(/DB_VERSION = (\d+)/) || [])[1]);
  assert.ok(dbVersion >= 16, 'db wiring: DB_VERSION at least 16, got ' + dbVersion);
  const tab = fs.readFileSync(path.join(__dirname, '..', 'js', 'bio_builder', 'bio_builder_tab.js'), 'utf8');
  for (const frag of ['bb-theme-select', 'bb-theme-accent', 'Save current as theme',
    'captureBioTheme', 'parseBioThemeImport', 'theme: state.draft.theme']) {
    assert.ok(tab.includes(frag), 'builder theme UI: ' + frag);
  }
  const asst = fs.readFileSync(path.join(__dirname, '..', 'js', 'bio_builder', 'bio_assistant_tab.js'), 'utf8');
  for (const frag of ['## Bio Themes', 'suggest that theme by name',
    'Applying is always the user', 'bioThemes: state.themes', 'const cap = 24']) {
    assert.ok(asst.includes(frag), 'assistant theme awareness: ' + frag);
  }
});


test('image placement: uniform vocabulary, none hides, legacy defaults identical', () => {
  // Audit table pinned: every image-bearing block/item exposes a
  // *Position choice from the common vocabulary, after URL/alt/decorative.
  const fieldOf = (fields, key) => fields.find(f => f.key === key);
  const itemFieldOf = (type, listKey, key) =>
    fieldOf(Core.BLOCK_TYPES[type].fields, listKey).itemFields.find(f => f.key === key);
  const ALL = ['top', 'left', 'right', 'bottom', 'none'];
  assert.deepStrictEqual(Core.IMAGE_POSITIONS, ALL);
  const audit = [
    ['text_panel', fieldOf(Core.BLOCK_TYPES.text_panel.fields, 'imagePosition'), ALL],
    ['gallery card', itemFieldOf('gallery', 'cards', 'imagePosition'), ['top', 'bottom', 'none']],
    ['nested_selector item', itemFieldOf('nested_selector', 'items', 'imagePosition'), ALL],
    ['chat avatar', itemFieldOf('chat_thread', 'speakers', 'avatarPosition'), ['left', 'right', 'none']],
    ['image_exhibit', fieldOf(Core.BLOCK_TYPES.image_exhibit.fields, 'imagePosition'), ['top', 'none']],
    ['stat_meters', fieldOf(Core.BLOCK_TYPES.stat_meters.fields, 'imagePosition'), ALL],
    ['tracklist cover', fieldOf(Core.BLOCK_TYPES.tracklist.fields, 'coverPosition'), ALL],
    ['timeline beat', itemFieldOf('timeline', 'entries', 'imagePosition'), ALL],
    ['device photo', fieldOf(Core.BLOCK_TYPES.phone.fields, 'photoPosition'), ALL]
  ];
  for (const [where, field, options] of audit) {
    assert.ok(field, where + ' has a position field');
    assert.strictEqual(field.type, 'choice', where);
    assert.deepStrictEqual(field.options, options, where + ' options');
    assert.ok(field.purpose.includes('none hides'), where + ' purpose explains none');
  }
  // Cluster order is URL, alt, decorative, position everywhere.
  for (const [type, prefix] of [['text_panel', 'image'], ['stat_meters', 'image'],
      ['tracklist', 'cover'], ['phone', 'photo'], ['image_exhibit', 'image']]) {
    const keys = Core.BLOCK_TYPES[type].fields.map(f => f.key);
    const at = keys.indexOf(prefix + 'Url');
    assert.deepStrictEqual(keys.slice(at, at + 4),
      [prefix + 'Url', prefix + 'Alt', prefix + 'Decorative', prefix + 'Position'],
      type + ' image cluster order');
  }

  const img = 'https://example.com/pic.webp';
  const render1 = (type, data) => {
    const d = Core.applyOperation(Core.emptyDraft(), { kind: 'addBlock', type, data });
    return { draft: d, html: Core.renderDraft(d) };
  };
  const before = (html, a, b, msg) => assert.ok(html.indexOf(a) > -1 && html.indexOf(a) < html.indexOf(b), msg);

  // Legacy data (no position field) renders exactly as the explicit
  // legacy default, per block.
  const legacyPairs = [
    ['text_panel', { heading: 'H', body: 'B', imageUrl: img, imageAlt: 'A' }, { imagePosition: 'top' }],
    ['image_exhibit', { imageUrl: img, imageAlt: 'A', caption: 'C' }, { imagePosition: 'top' }],
    ['stat_meters', { heading: 'S', imageUrl: img, imageAlt: 'A', stats: [{ label: 'X', value: 3 }] }, { imagePosition: 'left' }],
    ['tracklist', { title: 'T', artist: 'Ar', coverUrl: img, coverAlt: 'A', tracks: [{ title: 'One' }] }, { coverPosition: 'left' }],
    ['phone', { owner: 'Reina', photoUrl: img, photoAlt: 'A' }, { photoPosition: 'right' }],
    ['gallery', { cards: [{ imageUrl: img, imageAlt: 'A', title: 'Card' }] }, { cards: [{ imageUrl: img, imageAlt: 'A', title: 'Card', imagePosition: 'top' }] }],
    ['nested_selector', { items: [{ name: 'Form', imageUrl: img, imageAlt: 'A', intro: 'Intro', readouts: [] }] },
      { items: [{ name: 'Form', imageUrl: img, imageAlt: 'A', imagePosition: 'top', intro: 'Intro', readouts: [] }] }],
    ['timeline', { entries: [{ marker: 'NOW', title: 'Beat', body: 'Body', imageUrl: img, imageAlt: 'A' }] },
      { entries: [{ marker: 'NOW', title: 'Beat', body: 'Body', imageUrl: img, imageAlt: 'A', imagePosition: 'bottom' }] }],
    ['chat_thread', { speakers: [{ id: 's1', name: 'Reina', avatarUrl: img, avatarAlt: 'A' }],
        messages: [{ speakerId: 's1', text: 'hi' }] },
      { speakers: [{ id: 's1', name: 'Reina', avatarUrl: img, avatarAlt: 'A', avatarPosition: 'left' }] }]
  ];
  for (const [type, data, patch] of legacyPairs) {
    const a = render1(type, data).html;
    const b = render1(type, { ...data, ...patch }).html;
    const strip = (h) => h.replace(/bb-(sel|phone|exhibit)-[a-z0-9]+/g, 'bb-X');
    assert.strictEqual(strip(a), strip(b), type + ' legacy default render identical');
    assert.ok(a.includes(img), type + ' legacy image shown');
  }

  // none hides the image (and exhibit/enlarge) but retains URL/alt data.
  const noneCases = [
    ['text_panel', { heading: 'H', body: 'B', imageUrl: img, imageAlt: 'A', imagePosition: 'none' }],
    ['image_exhibit', { imageUrl: img, imageAlt: 'A', caption: 'C', imagePosition: 'none' }],
    ['stat_meters', { heading: 'S', imageUrl: img, imageAlt: 'A', imagePosition: 'none', stats: [{ label: 'X', value: 3 }] }],
    ['tracklist', { title: 'T', coverUrl: img, coverAlt: 'A', coverPosition: 'none', tracks: [{ title: 'One' }] }],
    ['phone', { owner: 'Reina', photoUrl: img, photoAlt: 'A', photoPosition: 'none' }],
    ['gallery', { enlargeImages: true, cards: [{ imageUrl: img, imageAlt: 'A', title: 'Card', imagePosition: 'none' }] }],
    ['nested_selector', { enlargeImages: true, items: [{ name: 'Form', imageUrl: img, imageAlt: 'A', imagePosition: 'none', intro: 'Intro', readouts: [] }] }],
    ['timeline', { entries: [{ marker: 'NOW', title: 'Beat', body: 'Body', imageUrl: img, imageAlt: 'A', imagePosition: 'none' }] }],
    ['chat_thread', { speakers: [{ id: 's1', name: 'Reina', avatarUrl: img, avatarAlt: 'A', avatarPosition: 'none' }],
      messages: [{ speakerId: 's1', text: 'hi' }] }]
  ];
  for (const [type, data] of noneCases) {
    const { draft, html } = render1(type, data);
    assert.ok(!html.includes(img), type + ' none hides image');
    assert.ok(!html.includes('Enlarge'), type + ' none hides enlarge');
    assert.ok(JSON.stringify(draft).includes(img), type + ' none retains URL in data');
  }
  // Hidden placeholder slots do not warn; visible stat/tracklist ones do.
  const hidden = render1('text_panel', { body: 'B', imageUrl: 'placeholder:hero', imageAlt: '', imagePosition: 'none' }).draft;
  assert.ok(!Core.collectWarnings(hidden).some(w => w.kind === 'placeholder' || w.kind === 'alt'),
    'none suppresses placeholder/alt warnings');
  for (const [type, data] of [
    ['stat_meters', { imageUrl: 'placeholder:hero', imageAlt: '', stats: [{ label: 'X', value: 1 }] }],
    ['tracklist', { title: 'T', coverUrl: 'placeholder:cover', coverAlt: '', tracks: [{ title: 'One' }] }]
  ]) {
    const d = render1(type, data).draft;
    assert.ok(Core.collectWarnings(d).some(w => w.kind === 'placeholder'), type + ' placeholder warns');
  }

  // Placement actually moves the image.
  before(render1('text_panel', { heading: 'Head', body: 'B', imageUrl: img, imageAlt: 'A', imagePosition: 'left' }).html,
    img, 'Head', 'panel left: image before heading');
  before(render1('text_panel', { heading: 'Head', body: 'B', imageUrl: img, imageAlt: 'A', imagePosition: 'right' }).html,
    'Head', img, 'panel right: heading before image');
  before(render1('stat_meters', { heading: 'Stats', imageUrl: img, imageAlt: 'A', imagePosition: 'bottom', stats: [{ label: 'X', value: 3 }] }).html,
    'Stats', img, 'stat bottom: stats before banner');
  before(render1('stat_meters', { heading: 'Stats', imageUrl: img, imageAlt: 'A', imagePosition: 'right', stats: [{ label: 'X', value: 3 }] }).html,
    'Stats', img, 'stat right: text before portrait');
  before(render1('gallery', { cards: [{ imageUrl: img, imageAlt: 'A', title: 'CardTitle', imagePosition: 'bottom' }] }).html,
    'CardTitle', img, 'gallery bottom: caption text before image');
  before(render1('nested_selector', { items: [{ name: 'Form', imageUrl: img, imageAlt: 'A', imagePosition: 'bottom', intro: 'IntroText', readouts: [] }] }).html,
    'IntroText', img, 'selector bottom: intro before image');
  before(render1('timeline', { entries: [{ marker: 'NOW', title: 'Beat', body: 'BodyText', imageUrl: img, imageAlt: 'A', imagePosition: 'top' }] }).html,
    img, 'BodyText', 'timeline top: image before beat');
  before(render1('tracklist', { title: 'Album', coverUrl: img, coverAlt: 'A', coverPosition: 'right', tracks: [{ title: 'One' }] }).html,
    'Album', img, 'tracklist right: title before cover');
  before(render1('tracklist', { title: 'Album', coverUrl: img, coverAlt: 'A', coverPosition: 'bottom', tracks: [{ title: 'One' }] }).html,
    'One', img, 'tracklist bottom: tracks before cover');
  before(render1('phone', { owner: 'OwnerLabel', photoUrl: img, photoAlt: 'A', photoPosition: 'left' }).html,
    img, 'OwnerLabel', 'device left: photo before owner');
  before(render1('chat_thread', { speakers: [{ id: 's1', name: 'Reina', avatarUrl: img, avatarAlt: 'A', avatarPosition: 'right' }],
      messages: [{ speakerId: 's1', text: 'hi' }] }).html,
    'Reina', img, 'chat right: name before avatar');

  // Assistant knows the vocabulary: registry descriptions + prompt line.
  for (const type of ['text_panel', 'gallery', 'nested_selector', 'chat_thread',
      'image_exhibit', 'stat_meters', 'tracklist', 'timeline', 'phone']) {
    assert.ok(Core.BLOCK_TYPES[type].description.includes('none'), type + ' description mentions none');
  }
  const asst = fs.readFileSync(path.join(__dirname, '..', 'js', 'bio_builder', 'bio_assistant_tab.js'), 'utf8');
  assert.ok(asst.includes('Image placement is uniform across blocks'), 'assistant prompt placement line');
  assert.ok(asst.includes('set none instead of deleting an image field'), 'assistant quick-edit rule');
});

test('guide: renders, reference generated from registry, demos live, nav wired', () => {
  const Guide = require('../js/guide.js');
  const html = Guide.renderGuideHTML(Core);
  for (const id of ['guide-hook', 'guide-getting-started', 'guide-feature-map', 'guide-promises', 'guide-demos', 'guide-concepts', 'guide-faq', 'guide-assistant', 'guide-recipes', 'guide-reference']) {
    assert.ok(html.includes('id="' + id + '"'), 'guide section ' + id);
  }
  // Reference covers every grouped registry block (an earlier test
  // registers a throwaway ungrouped block; grouped total is the truth).
  const grouped = Core.menuBlockGroups().reduce((n, g) => n + g.types.length, 0);
  const cards = (html.match(/class="guide-block-card"/g) || []).length;
  assert.strictEqual(cards, grouped, 'reference card count matches grouped registry');
  assert.ok(html.includes('data-guide-block-count="' + grouped + '"'), 'block count attribute');
  for (const group of Core.menuBlockGroups()) {
    assert.ok(html.includes('<h3>' + group.name + '</h3>'), 'reference group ' + group.name);
    for (const type of group.types) {
      assert.ok(html.includes('<code>' + type + '</code>'), 'reference lists ' + type);
      assert.ok(html.includes(Core.BLOCK_TYPES[type].name.replace(/&/g, '&amp;')), 'reference names ' + type);
    }
  }
  assert.ok(html.includes('top / left / right / bottom / none'), 'placement options generated');
  assert.ok(Core.renderDraft(Guide.demos.afterBioDraft(Core)).includes('Mara Voss'));
  assert.ok(Core.renderDraft(Guide.demos.ornamentDraft(Core)).length > 0);
  for (const id of Core.DEVICE_THEME_IDS) {
    assert.ok(Core.renderDraft(Guide.demos.deviceDraft(Core, id)).length > 0, 'device demo ' + id);
    assert.ok(html.includes('data-guide-device="' + id + '"'), 'device flip button ' + id);
  }
  assert.ok(Core.renderDraft(Guide.demos.selectorDraft(Core)).includes('The Household'));
  assert.ok(Core.renderDraft(Guide.demos.factsDraft(Core)).includes('Black Tie'));
  const layouts = Core.BLOCK_TYPES.gallery.fields.find(f => f.key === 'layout').options;
  for (const l of layouts) {
    assert.ok(Core.renderDraft(Guide.demos.galleryDraft(Core, l)).length > 0, 'gallery demo ' + l);
  }
  for (const theme of Core.BUILTIN_BIO_THEMES) {
    const rendered = Core.renderDraft(Guide.demos.themeDemoDraft(Core, theme));
    assert.ok(rendered.includes(theme.palette.background), 'theme demo applies ' + theme.name);
  }
  // No external references except the canonical share URL the
  // "Share this guide" affordance copies (Phase 3).
  assert.ok(!/https?:\/\//.test(html.split(Guide.GUIDE_URL).join('')), 'guide has no external references beyond its own share URL');
  assert.ok(html.includes('data-guide-share'), 'in-app guide has share affordance');
  assert.ok(html.includes('Share this guide'), 'share affordance labeled');
  assert.ok(html.includes('href="guide.html"'), 'in-app guide links the shareable page');
  // Getting Started spine + feature map (Bradley, Dec 24 2026): order
  // is hook -> getting started -> feature map -> promises/demos.
  assert.ok(html.indexOf('id="guide-getting-started"') < html.indexOf('id="guide-feature-map"'), 'getting started before feature map');
  assert.ok(html.indexOf('id="guide-feature-map"') < html.indexOf('id="guide-promises"'), 'feature map before promises');
  assert.ok(html.indexOf('id="guide-getting-started"') < html.indexOf('id="guide-demos"'), 'getting started before demos');
  for (const id of ['guide-map-vault','guide-map-token-budget','guide-map-export-card','guide-map-export-lorebook','guide-map-stories','guide-map-universes','guide-map-characters','guide-map-companions','guide-map-scenarios','guide-map-bios','guide-map-messages','guide-map-orgs','guide-map-launchpad','guide-map-metrics','guide-map-bio-builder','guide-map-ai-forge','guide-map-voice-test','guide-map-delphi','guide-map-bio-assistant']) {
    assert.ok(html.includes('id="' + id + '"'), 'feature map item ' + id);
  }
  for (const needle of ['Getting started: your first bot, no AI required','Use some or all of it, as fits your workflow','Token Budget','Export PNG Card','Character Voice Rapid Test','First-timer questions','What if I clear my browser?']) {
    assert.ok(html.includes(needle), 'guide getting-started copy: ' + needle);
  }
  // Phase 2: deep concepts, Assistant craft, recipes; nav anchors resolve.
  for (const id of ['guide-concept-vault','guide-concept-lorebooks','guide-concept-companions','guide-concept-themes','guide-concept-backups','guide-recipe-quiet','guide-recipe-ensemble','guide-recipe-team','guide-recipe-convert','guide-recipe-device']) {
    assert.ok(html.includes('id="' + id + '"'), 'guide phase2 section ' + id);
  }
  for (const m of html.matchAll(/href="#(guide-[a-z-]+)"/g)) {
    assert.ok(html.includes('id="' + m[1] + '"'), 'guide nav anchor resolves: ' + m[1]);
  }
  for (const needle of ['Lorebook Keywords','Export Lorebook','Bonded Companion','Save current as theme','Character accent','toolbox is a menu, not a checklist','never sees or invents real image URLs','Specify what you want, not what you fear','Accept all','Save to Bio']) {
    assert.ok(html.includes(needle), 'guide phase2 copy: ' + needle);
  }
  // AI-optional is a headline theme, not fine print (Bradley, Dec 24 2026).
  for (const needle of [
    'AI is optional here',
    'no model configured and no API key',
    'AI Assist, if you want it',
    'Everything that uses AI in AnansiForge is optional',
    'No API key is needed to use the Forge',
    'bring your own model',
    'Optional: brief the Assistant',
    'AI Assist (optional)'
  ]) {
    assert.ok(html.includes(needle), 'guide AI-optional copy: ' + needle);
  }
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  for (const needle of ['id="btn-guide"', 'id="btn-welcome-guide"', 'id="guide-view"', 'id="guide-root"', 'js/guide.js?v=']) {
    assert.ok(index.includes(needle), 'index wires ' + needle);
  }
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('AnansiGuide.mountGuide'), 'app mounts guide');
  assert.ok(app.includes("showView('guide-view')"), 'app routes to guide view');
});

test('guide standalone: shareable page mounts renderer without app boot', () => {
  const Guide = require('../js/guide.js');
  const page = fs.readFileSync(path.join(__dirname, '..', 'guide.html'), 'utf8');
  for (const needle of ['<title>AnansiForge Guide', 'name="description"', 'rel="canonical"',
    'property="og:title"', 'property="og:description"', 'property="og:url"', 'name="twitter:card"',
    Guide.GUIDE_URL]) {
    assert.ok(page.includes(needle), 'guide.html head: ' + needle);
  }
  assert.ok(page.includes('js/bio_builder/bio_core.js?v='), 'standalone loads registry');
  assert.ok(page.includes('js/guide.js?v='), 'standalone loads guide renderer');
  assert.ok(page.includes('style.css?v='), 'standalone loads stylesheet');
  for (const banned of ['js/app.js', 'js/db.js', 'js/llm.js', 'mission-control', 'bio_builder_tab', 'bio_assistant_tab']) {
    assert.ok(!page.includes(banned), 'standalone does not load ' + banned);
  }
  assert.ok(page.includes('mountGuide') && page.includes('standalone: true'), 'standalone mounts in standalone mode');
  assert.ok(page.includes('id="guide-root"'), 'standalone mount root');
  const external = page.match(/https?:\/\/[^"'\s]+/g) || [];
  for (const url of external) {
    assert.ok(url.startsWith('https://annabellecaprine.github.io/AnansiForge/') || url === 'http://www.w3.org/2000/svg', 'standalone external ref same-origin: ' + url); // w3.org = favicon SVG namespace, never fetched
  }
  const html = Guide.renderGuideHTML(Core, { standalone: true });
  for (const id of ['guide-hook', 'guide-getting-started', 'guide-feature-map', 'guide-demos', 'guide-reference']) {
    assert.ok(html.includes('id="' + id + '"'), 'standalone section ' + id);
  }
  const grouped = Core.menuBlockGroups().reduce((n, g) => n + g.types.length, 0);
  assert.strictEqual((html.match(/class="guide-block-card"/g) || []).length, grouped,
    'standalone reference matches grouped registry');
  assert.ok(html.includes('Open AnansiForge'), 'standalone CTA into the Forge');
  assert.ok(html.includes('href="./"'), 'standalone CTA targets app root');
  assert.ok(html.includes('data-guide-share'), 'standalone share affordance');
  assert.ok(html.includes('AI is optional here'), 'standalone AI-optional emphasis');
  assert.ok(!Guide.renderGuideHTML(Core).includes('guide-footer'), 'in-app guide has no standalone footer');
  // Scroll regression (Dec 24 2026): app locks html+body overflow hidden;
  // standalone must unlock BOTH or the viewport cannot scroll.
  assert.ok(page.includes('<html lang="en" class="guide-standalone">'), 'standalone html carries unlock class');
  const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
  assert.ok(/html\.guide-standalone[\s\S]{0,200}?overflow-y:\s*auto/.test(css), 'standalone html scrolls vertically');
  assert.ok(/html\.guide-standalone[\s\S]{0,200}?height:\s*auto/.test(css), 'standalone html height unlocked');
  assert.ok(/body\.guide-standalone \{[\s\S]{0,400}?overflow:\s*visible/.test(css), 'standalone body does not trap scroll');
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('guide-standalone'), 'in-app page keeps app viewport lock');
});

test('content warning: checked-only grouping, auto title, commentary/footer, never concealed', () => {
  const mk = (data) => Core.applyOperation(Core.emptyDraft(),
    { kind: 'addBlock', type: 'content_warning', data });
  // Example-equivalent: Violence + War, HYDRA disclaimer as footer.
  const html = Core.renderDraft(mk({
    checked: ['war-themes', 'violence'],
    footer: 'In no way should this bot be interpreted as an endorsement of HYDRA, its actions, or its ideals.'
  }));
  assert.ok(html.includes('⚠ DEAD DOVE WARNING'), 'auto Dead Dove title');
  assert.ok(html.includes('<strong>Violence and Abuse:</strong> Violence, graphic or non-graphic.'));
  assert.ok(html.includes('<strong>War and Exploitation:</strong> War themes.'));
  assert.ok(html.indexOf('Violence and Abuse') < html.indexOf('War and Exploitation'),
    'catalog order regardless of checked order');
  assert.ok(!html.includes('Sexual consent') && !html.includes('Murder'),
    'unchecked categories and items omitted entirely');
  assert.ok(html.includes('background:#E9DEC3') && html.includes('#9C3028'),
    'parchment example colors');
  assert.ok(html.includes('exercise their own judgment'), 'default judgment paragraph');
  assert.ok(html.includes('endorsement of HYDRA'), 'footer disclaimer');
  assert.ok(!/<details|<summary/.test(html), 'no collapse/conceal markup, ever');

  // Content-warning-only items title as CONTENT WARNING; fetish
  // groups from both severities merge into one line.
  const cw = Core.renderDraft(mk({ checked: ['infidelity', 'watersports'] }));
  assert.ok(cw.includes('⚠ CONTENT WARNING') && !cw.includes('DEAD DOVE'));
  const merged = Core.renderDraft(mk({ checked: ['vore', 'watersports'] }));
  assert.strictEqual(merged.split('<strong>Explicit fetish content:</strong>').length - 1, 1,
    'same-label groups merge');
  assert.ok(merged.includes('Vore, Watersports.'));

  // Forced titles render as forced but warn when they misstate.
  const forced = mk({ checked: ['infidelity'], titleMode: 'dead_dove' });
  assert.ok(Core.renderDraft(forced).includes('DEAD DOVE WARNING'));
  assert.ok(Core.collectWarnings(forced).some(w => w.kind === 'warning-title'));
  const understated = mk({ checked: ['murder'], titleMode: 'content_warning' });
  assert.ok(Core.collectWarnings(understated).some(w => w.kind === 'warning-title'));

  // Empty warns and does not render; custom-only is allowed.
  const empty = mk({});
  assert.ok(!Core.renderDraft(empty).includes('WARNING'));
  assert.ok(Core.collectWarnings(empty).some(w => w.kind === 'empty-content-warning'));
  const customOnly = Core.renderDraft(mk({
    customItems: '**Body horror:** transformation sequences.',
    commentary: 'Played for dread, never for shock value.'
  }));
  assert.ok(customOnly.includes('<strong>Body horror:</strong> transformation sequences.'));
  assert.ok(customOnly.includes('Played for dread'), 'commentary renders');
  assert.ok(customOnly.includes('⚠ CONTENT WARNING'), 'custom-only auto title');

  // Styles + validation + normalization.
  assert.ok(Core.renderDraft(mk({ checked: ['murder'], style: 'dark' })).includes('#E05252'));
  assert.ok(Core.renderDraft(mk({ checked: ['murder'], style: 'palette' }))
    .includes(Core.DEFAULT_PALETTE.panel));
  assert.throws(() => mk({ checked: ['not-a-theme'] }), /unknown warning item id/);
  const normalized = mk({ checked: ['violence', 'violence', 'murder'] });
  assert.deepStrictEqual(normalized.blocks[0].data.checked, ['murder', 'violence'],
    'deduped into catalog order');

  // Assistant grammar: last block, hard-coded themes only, no conceal.
  const desc = Core.BLOCK_TYPES.content_warning.description;
  assert.ok(/LAST block/.test(desc) && /hard-coded/.test(desc) && /never bury/.test(desc));
  const checkedField = Core.BLOCK_TYPES.content_warning.fields.find(f => f.key === 'checked');
  assert.ok(checkedField.purpose.includes('violence (Violence, graphic or non-graphic)'),
    'Assistant sees item ids');
  const assistant = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'bio_builder', 'bio_assistant_tab.js'), 'utf8');
  assert.ok(assistant.includes('content_warning block as the FINAL block'),
    'Assistant prompt: final block placement');
});

console.log('\n' + passed + ' tests passed.');
