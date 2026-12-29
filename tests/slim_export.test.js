/**
 * Slim export / sidecars tests. Run: node tests/slim_export.test.js
 * Pure-module coverage (defaults, cap/sidecar split incl. orphans,
 * compiledCard strip/hash/repopulate decision, tolerant sidecar parse,
 * diff summary, disposable-store naming) plus source-level wiring
 * checks for db.js / app.js / assembler.js / index.html.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const SE = require('../js/slim_export.js');
const CR = require('../js/cover_references.js');

let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

const version = (id, componentId, timestamp) => ({
  id, componentId, timestamp, name: 'Comp ' + componentId, content: 'body ' + id,
});
const card = (name, description) => ({
  spec: 'chara_card_v2', spec_version: '2.0',
  data: { name, description, personality: 'steady', first_mes: 'hi', tags: ['a'] },
});

// --- Defaults ----------------------------------------------------------------

test('slim defaults: cap 3, sidecars on, compiled cards physical, covers out', () => {
  const d = SE.DEFAULT_EXPORT_OPTIONS;
  assert.strictEqual(d.versionCap, 3);
  assert.strictEqual(d.includeCovers, false);
  assert.strictEqual(d.includeHistorySidecar, true);
  assert.strictEqual(d.slimCompiledCards, true);
  assert.strictEqual(d.includeCompiledCardsSidecar, true);
  assert.deepStrictEqual(SE.normalizeExportOptions(), { ...d });
  assert.deepStrictEqual(SE.normalizeExportOptions({}), { ...d });
  // cover_references defaults agree (single slim story across modules)
  assert.strictEqual(CR.DEFAULT_EXPORT_OPTIONS.versionCap, 3);
  assert.strictEqual(CR.normalizeExportOptions({}).versionCap, 3);
});

test('explicit full export retains everything; explicit cap 0 is honoured', () => {
  const full = SE.normalizeExportOptions(SE.FULL_EXPORT_OPTIONS);
  assert.strictEqual(full.includeCovers, true);
  assert.strictEqual(full.versionCap, 0);
  assert.strictEqual(full.slimCompiledCards, false);
  assert.strictEqual(SE.isSlimExport(full), false);
  assert.strictEqual(SE.isSlimExport({}), true);
  assert.strictEqual(SE.normalizeExportOptions({ versionCap: 0 }).versionCap, 0);
  assert.strictEqual(SE.normalizeExportOptions({ versionCap: '5' }).versionCap, 5);
  assert.strictEqual(SE.normalizeExportOptions({ versionCap: 'junk' }).versionCap, 3);
  assert.strictEqual(SE.normalizeExportOptions({ slimCompiledCards: false }).slimCompiledCards, false);
});

test('disposable stores named; tracker metrics classified evidence only', () => {
  assert.deepStrictEqual(
    SE.DISPOSABLE_STORES.map(s => s.store),
    ['chat_history', 'snapshots', 'auto_backups', 'ensemble_runs', 'bio_assistant_sessions']);
  for (const s of SE.DISPOSABLE_STORES) {
    assert.strictEqual(SE.STORE_CLASSIFICATION[s.store], 'disposable');
    assert.ok(s.label && s.note, s.store + ' labelled');
  }
  assert.ok(SE.STORE_CLASSIFICATION['trackerRecords[].metricSnapshots'].includes('evidence'));
  assert.ok(SE.STORE_CLASSIFICATION.modelConfig.includes('secret'));
});

// --- Cap / history sidecar split ----------------------------------------------

test('cap 3 keeps newest 3 per component; remainder goes to sidecar', () => {
  const versions = [
    version('v1', 'c1', '2026-01-01T00:00:00Z'),
    version('v2', 'c1', '2026-01-02T00:00:00Z'),
    version('v3', 'c1', '2026-01-03T00:00:00Z'),
    version('v4', 'c1', '2026-01-04T00:00:00Z'),
    version('v5', 'c1', '2026-01-05T00:00:00Z'),
    version('w1', 'c2', '2026-01-01T00:00:00Z'),
  ];
  const split = SE.splitComponentVersions(versions, 3, ['c1', 'c2']);
  assert.deepStrictEqual(split.kept.map(v => v.id).sort(), ['v3', 'v4', 'v5', 'w1']);
  assert.deepStrictEqual(split.sidecar.map(v => v.id).sort(), ['v1', 'v2']);
  assert.strictEqual(split.counts.total, 6);
  assert.strictEqual(split.counts.beyondCap, 2);
  assert.strictEqual(split.counts.orphanSidecar, 0);
});

test('orphan versions (deleted components) archive whole to sidecar', () => {
  const versions = [
    version('v1', 'c1', '2026-01-01T00:00:00Z'),
    version('o1', 'deleted', '2026-01-01T00:00:00Z'),
    version('o2', 'deleted', '2026-01-02T00:00:00Z'),
    version('o3', 'deleted', '2026-01-03T00:00:00Z'),
    version('o4', 'deleted', '2026-01-04T00:00:00Z'),
  ];
  const split = SE.splitComponentVersions(versions, 3, ['c1']);
  assert.deepStrictEqual(split.kept.map(v => v.id), ['v1']);
  assert.strictEqual(split.sidecar.length, 4);
  assert.strictEqual(split.counts.orphan, 4);
  assert.strictEqual(split.counts.orphanSidecar, 4);
});

test('cap 0 = full: everything kept, sidecar empty; junk tolerated', () => {
  const versions = [version('v1', 'c1', '2026-01-01'), version('o1', 'gone', '2026-01-01')];
  const split = SE.splitComponentVersions(versions, 0, ['c1']);
  assert.strictEqual(split.kept.length, 2);
  assert.strictEqual(split.sidecar.length, 0);
  assert.strictEqual(split.counts.orphan, 1);
  assert.deepStrictEqual(SE.splitComponentVersions(null, 3, []).counts.total, 0);
  assert.strictEqual(SE.splitComponentVersions([null, 'x', version('v1', 'c1', '2026-01-01')], 3, ['c1']).kept.length, 1);
});

test('history sidecar manifest counts/hash; tolerant parse round-trips', async () => {
  const versions = [version('v1', 'c1', '2026-01-01'), version('o1', 'gone', '2026-01-01')];
  const sidecar = await SE.buildHistorySidecar({
    versions, counts: { total: 5, kept: 3, sidecar: 2, orphanSidecar: 1 },
    versionCap: 3, exportedAt: '2026-12-28T00:00:00Z',
  });
  assert.strictEqual(sidecar.schema, 'anansi-forge-history-sidecar');
  assert.strictEqual(sidecar.manifest.records, 2);
  assert.strictEqual(sidecar.manifest.counts.orphanSidecar, 1);
  assert.ok(sidecar.manifest.hash.startsWith('sha256:') || sidecar.manifest.hash.startsWith('fnv1a64:'));
  assert.ok(sidecar.manifest.bytes > 0);
  assert.ok(SE.isHistorySidecar(sidecar));
  assert.ok(!SE.isHistorySidecar({ _version: 3, components: [], component_versions: [] }));

  for (const input of [sidecar, JSON.stringify(sidecar), { component_versions: versions }, versions]) {
    const parsed = SE.parseHistorySidecar(input);
    assert.strictEqual(parsed.ok, true);
    assert.strictEqual(parsed.versions.length, 2);
  }
  const messy = SE.parseHistorySidecar({ component_versions: [version('v1', 'c1', 'x'), { id: 'bad' }, { componentId: 'c1' }, null] });
  assert.strictEqual(messy.versions.length, 1);
  assert.strictEqual(messy.skipped, 3);
  assert.strictEqual(SE.parseHistorySidecar('not json').ok, false);
  assert.strictEqual(SE.parseHistorySidecar({ nope: [] }).ok, false);
});

// --- compiledCard strip / reference -------------------------------------------

test('strip replaces body with {hash, assembledAt?, bytes, storage:physical}', async () => {
  const projects = [
    { id: 'p1', name: 'Hero', modifiedAt: '2026-12-01T00:00:00Z', compiledCard: card('Hero', 'brave') },
    { id: 'p2', name: 'NoCard', compiledCard: null },
    { id: 'p3', name: 'Ref', compiledCard: { hash: 'sha256:abc', bytes: 10, storage: 'physical' } },
  ];
  const { projects: out, entries, counts } = await SE.stripCompiledCards(projects);
  const ref = out[0].compiledCard;
  assert.strictEqual(ref.storage, 'physical');
  assert.ok(ref.hash.startsWith('sha256:') || ref.hash.startsWith('fnv1a64:'));
  assert.strictEqual(ref.assembledAt, '2026-12-01T00:00:00Z');
  assert.ok(ref.bytes > 0);
  assert.strictEqual(ref.data, undefined);
  assert.ok(SE.isCompiledCardReference(ref));
  assert.strictEqual(out[1].compiledCard, null);
  assert.strictEqual(out[2].compiledCard.hash, 'sha256:abc');
  assert.strictEqual(entries.length, 1);
  assert.strictEqual(entries[0].projectId, 'p1');
  assert.strictEqual(entries[0].hash, ref.hash);
  assert.deepStrictEqual(entries[0].compiledCard, projects[0].compiledCard);
  assert.strictEqual(counts.stripped, 1);
  assert.strictEqual(counts.alreadyReference, 1);
  assert.strictEqual(counts.missing, 1);
  // input never mutated
  assert.strictEqual(projects[0].compiledCard.data.name, 'Hero');
});

test('hash is canonical: key order does not change it, content does', async () => {
  const a = card('Hero', 'brave');
  const b = { data: { tags: ['a'], first_mes: 'hi', personality: 'steady', description: 'brave', name: 'Hero' }, spec_version: '2.0', spec: 'chara_card_v2' };
  assert.strictEqual(await SE.hashValue(a), await SE.hashValue(b));
  assert.notStrictEqual(await SE.hashValue(a), await SE.hashValue(card('Hero', 'cowardly')));
});

test('compiled-cards sidecar manifest + tolerant parse', async () => {
  const { entries } = await SE.stripCompiledCards([{ id: 'p1', name: 'Hero', compiledCard: card('Hero', 'brave') }]);
  const sidecar = await SE.buildCompiledCardsSidecar({ entries, exportedAt: '2026-12-28T00:00:00Z' });
  assert.strictEqual(sidecar.schema, 'anansi-forge-compiled-cards');
  assert.strictEqual(sidecar.manifest.records, 1);
  assert.ok(sidecar.manifest.hash);
  assert.ok(SE.isCompiledCardsSidecar(sidecar));
  for (const input of [sidecar, JSON.stringify(sidecar), { entries }, entries]) {
    const parsed = SE.parseCompiledCardsSidecar(input);
    assert.strictEqual(parsed.ok, true);
    assert.strictEqual(parsed.entries[0].projectId, 'p1');
    assert.strictEqual(parsed.entries[0].compiledCard.data.name, 'Hero');
  }
  const messy = SE.parseCompiledCardsSidecar({ compiledCards: [{ projectId: 'p1' }, { compiledCard: card('X', 'y') }, null] });
  assert.strictEqual(messy.entries.length, 0);
  assert.strictEqual(messy.skipped, 3);
});

// --- Diff / repopulate decision ------------------------------------------------

test('diff summary: identical, changed chars, added/removed fields', () => {
  const stored = card('Hero', 'brave');
  assert.strictEqual(SE.diffCompiledCards(stored, card('Hero', 'brave')).identical, true);
  const current = card('Hero', 'brave and kind');
  current.data.scenario = 'tavern';
  delete current.data.tags;
  const diff = SE.diffCompiledCards(stored, current);
  assert.strictEqual(diff.identical, false);
  const desc = diff.changedFields.find(f => f.field === 'data.description');
  assert.strictEqual(desc.storedChars, 5);
  assert.strictEqual(desc.currentChars, 14);
  assert.deepStrictEqual(diff.addedFields, ['data.scenario']);
  assert.deepStrictEqual(diff.removedFields, ['data.tags']);
  const text = SE.diffSummaryText(diff);
  assert.ok(text.includes('description (5 → 14 chars)'), text);
  assert.ok(SE.diffSummaryText(SE.diffCompiledCards(stored, stored)).includes('matches'));
});

test('repopulate decision: reference fills, differing body offers, identical keeps', async () => {
  const body = card('Hero', 'brave');
  const { projects } = await SE.stripCompiledCards([{ id: 'p1', compiledCard: body }]);
  const ref = projects[0].compiledCard;

  assert.strictEqual(SE.decideRepopulate({ storedCard: ref, sidecarCard: body }).action, 'repopulate');
  assert.strictEqual(SE.decideRepopulate({ storedCard: null, sidecarCard: body }).action, 'repopulate');
  assert.strictEqual(SE.decideRepopulate({ storedCard: ref, regeneratedCard: body }).action, 'repopulate');
  assert.strictEqual(SE.decideRepopulate({ storedCard: ref }).action, 'no-stored');
  assert.strictEqual(SE.decideRepopulate({ storedCard: body, sidecarCard: card('Hero', 'brave') }).action, 'identical');

  const offer = SE.decideRepopulate({ storedCard: body, regeneratedCard: card('Hero', 'changed') });
  assert.strictEqual(offer.action, 'offer-update');
  assert.ok(offer.diff.changedFields.length > 0);

  // apply honours the explicit decision and never mutates
  const project = { id: 'p1', compiledCard: body };
  const updated = SE.applyCompiledCardDecision(project, card('Hero', 'new'), 'update');
  assert.strictEqual(updated.compiledCard.data.description, 'new');
  assert.strictEqual(project.compiledCard.data.description, 'brave');
  const kept = SE.applyCompiledCardDecision(project, card('Hero', 'new'), 'keep');
  assert.strictEqual(kept.compiledCard.data.description, 'brave');
});

test('summarize + product-extension filenames', () => {
  const summary = SE.summarizeCompiledCards([
    { compiledCard: card('A', 'x') },
    { compiledCard: { hash: 'sha256:abc', storage: 'physical', bytes: 1 } },
    { compiledCard: null },
    {},
  ]);
  assert.deepStrictEqual(summary, { projects: 4, bodies: 1, references: 1, missing: 2 });
  const names = SE.exportFilenames('2026-12-28T12:00:00Z', true);
  assert.strictEqual(names.bundle, 'anansi-forge-backup-2026-12-28-slim.forge.json');
  assert.strictEqual(names.historySidecar, 'anansi-forge-backup-2026-12-28-slim-history.forge.json');
  assert.strictEqual(names.compiledCardsSidecar, 'anansi-forge-backup-2026-12-28-slim-compiled-cards.forge.json');
  assert.ok(names.bundle.endsWith('.json'), 'restore picker still accepts');
});

// --- Source wiring --------------------------------------------------------------

test('wiring: db package/sidecar APIs, dialog defaults, disposable naming, lookup hook', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const db = read('js/db.js');
  const app = read('js/app.js');
  const assembler = read('js/assembler.js');
  const index = read('index.html');

  assert.ok(index.includes('js/slim_export.js'), 'slim module loaded');
  assert.ok(index.indexOf('js/slim_export.js') < index.indexOf('js/db.js'), 'loads before db.js');

  assert.ok(db.includes('exportVaultPackage'), 'package export');
  assert.ok(db.includes('splitComponentVersions'), 'cap/orphan split in export');
  assert.ok(db.includes('stripCompiledCards'), 'compiled bodies stripped in slim');
  assert.ok(db.includes('importHistorySidecar') && db.includes('previewCompiledCardsSidecar')
    && db.includes('importCompiledCardsSidecar'), 'sidecar import APIs');
  assert.ok(db.includes('disposableStores'), 'manifest names disposable stores');
  assert.ok(db.includes("push('compiled_cards'"), 'section sizes include card bodies');

  assert.ok(app.includes('value="3"'), 'dialog version cap defaults to 3');
  assert.ok(app.includes('History sidecar download'), 'history sidecar option in dialog');
  assert.ok(app.includes('Compiled cards to physical storage'), 'compiled cards option in dialog');
  assert.ok(app.includes('Disposable stores — named, not exported'), 'disposable stores named in dialog');
  assert.ok(app.includes('FULL_EXPORT_OPTIONS'), 'explicit full export preset');
  assert.ok(app.includes('isHistorySidecar') && app.includes('isCompiledCardsSidecar'),
    'restore detects sidecars');
  assert.ok(app.includes('showCompiledCardsImportDialog'), 'stored-vs-current preview dialog');
  assert.ok(app.includes('Keep current (fill references only)'), 'keep decision offered');
  assert.ok(app.includes('Update to stored cards'), 'update decision offered');

  assert.ok(assembler.includes('checkCompiledCardOnLookup'), 'assembler lookup hook');
  assert.ok(assembler.includes('decideRepopulate'), 'lookup uses pure decision');
  assert.ok(assembler.includes('Keep stored'), 'lookup keep decision offered');
});

(async () => {
  for (const [name, fn] of queue) {
    await fn();
    passed++;
    console.log('ok -', name);
  }
  console.log(`\n${passed} slim export tests passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
