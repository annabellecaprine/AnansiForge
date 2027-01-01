/**
 * Cover references tests. Run: node tests/cover_references.test.js
 * Pure-module coverage (validation, matching, hash, purge eligibility for
 * both purge modes, resolution, export defaults, preview/status rendering)
 * plus source-level UI wiring checks for the typed-confirm gates.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const CR = require('../js/cover_references.js');

let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

const dataUrl = (text) => 'data:image/png;base64,' + Buffer.from(text).toString('base64');
const SHA = 'a'.repeat(64);

async function refFor(coverId, embeddedText, extra = {}) {
  return {
    coverId,
    galleryAssetId: 'asset-' + coverId,
    path: 'assets/' + coverId + '.png',
    sha256: embeddedText ? await CR.sha256DataUrl(dataUrl(embeddedText)) : SHA,
    suggestedMatch: [],
    ownerKind: 'project',
    ownerName: null,
    assigned: true,
    stolenAt: '2026-12-28T00:00:00Z',
    status: null,
    deleted: false,
    ...extra,
  };
}

// --- Validation / tolerant schema -------------------------------------------

test('canonical anansi-cover-references v1 envelope parses', () => {
  const out = CR.parseReferencesFile({
    schema: 'anansi-cover-references', version: 1,
    references: [{ coverId: 'p1', galleryAssetId: 'g1', path: 'assets/a.png', sha256: SHA, suggestedMatch: 'Hero', ownerKind: 'project', ownerName: 'Hero', assigned: true, stolenAt: '2026-12-28' }],
  });
  assert.strictEqual(out.ok, true, out.errors.join('; '));
  assert.strictEqual(out.references[0].coverId, 'p1');
  assert.deepStrictEqual(out.references[0].suggestedMatch, ['Hero']);
});

test('tolerant variations: aliases, spec-draft envelope, bare array, string input', () => {
  const draft = CR.parseReferencesFile(JSON.stringify({
    referenceVersion: 1,
    references: [{ id: 'Dick Grayson', assetId: 'g2', galleryRelativePath: 'assets/dick.png', contentHash: SHA.toUpperCase(), kind: 'character', name: 'Dick Grayson', isAssigned: 'false' }],
  }));
  assert.strictEqual(draft.ok, true, draft.errors.join('; '));
  const r = draft.references[0];
  assert.strictEqual(r.coverId, 'Dick Grayson');
  assert.strictEqual(r.galleryAssetId, 'g2');
  assert.strictEqual(r.path, 'assets/dick.png');
  assert.strictEqual(r.sha256, SHA);
  assert.strictEqual(r.ownerKind, 'character-name');
  assert.strictEqual(r.assigned, false);

  const bare = CR.parseReferencesFile([{ coverId: 'x', path: 'a.png' }]);
  assert.strictEqual(bare.ok, true);
  assert.ok(bare.warnings.length >= 1);

  const refsKey = CR.parseReferencesFile({ schema: 'anansi-cover-references', version: 'v1', refs: [{ coverId: 'y', url: 'https://example.com/c.png' }] });
  assert.strictEqual(refsKey.ok, true, refsKey.errors.join('; '));
  assert.strictEqual(refsKey.references[0].path, 'https://example.com/c.png');
});

test('suggestedMatch object/array forms normalize to names', () => {
  const out = CR.parseReferencesFile({ version: 1, references: [
    { coverId: 'a', path: 'a.png', suggestedMatch: [{ name: 'One' }, { name: 'Two' }] },
    { coverId: 'b', path: 'b.png', suggestedMatch: { id: 'proj-9' } },
  ] });
  assert.strictEqual(out.ok, true, out.errors.join('; '));
  assert.deepStrictEqual(out.references[0].suggestedMatch, ['One', 'Two']);
  assert.deepStrictEqual(out.references[1].suggestedMatch, ['proj-9']);
});

test('invalid files are rejected with errors, never throw', () => {
  assert.strictEqual(CR.parseReferencesFile('not json').ok, false);
  assert.strictEqual(CR.parseReferencesFile(null).ok, false);
  assert.strictEqual(CR.parseReferencesFile({ schema: 'something-else', version: 1, references: [] }).ok, false);
  assert.strictEqual(CR.parseReferencesFile({ schema: 'anansi-cover-references', version: 2, references: [{ coverId: 'a', path: 'a.png' }] }).ok, false);
  assert.strictEqual(CR.parseReferencesFile({ version: 1, references: [{ path: 'a.png' }] }).ok, false); // no coverId
  assert.strictEqual(CR.parseReferencesFile({ version: 1, references: [{ coverId: 'a', path: 'a.png', sha256: 'xyz' }] }).ok, false);
  assert.strictEqual(CR.parseReferencesFile({ version: 1, references: [{ coverId: '<script>', path: 'a.png' }] }).ok, false);
  assert.strictEqual(CR.parseReferencesFile({ version: 1, references: [{ coverId: 'a', path: 'javascript:alert(1)' }] }).ok, false);
  assert.strictEqual(CR.parseReferencesFile({ version: 1, references: [] }).ok, false);
});

// --- Trash / dangling handling ------------------------------------------------

test('trash/deleted and target-less references are dangling, never stored', async () => {
  const parsed = CR.parseReferencesFile({ schema: 'anansi-cover-references', version: 1, references: [
    { coverId: 'keep', galleryAssetId: 'g1', path: 'assets/keep.png', sha256: SHA },
    { coverId: 'trashed', galleryAssetId: 'g2', path: 'assets/t.png', sha256: SHA, status: 'trash' },
    { coverId: 'deleted-flag', galleryAssetId: 'g3', path: 'assets/d.png', deleted: true },
    { coverId: 'no-target', sha256: SHA, assigned: false },
  ] });
  assert.strictEqual(parsed.ok, true, parsed.errors.join('; '));
  const preview = await CR.buildPreview(parsed.references, { projects: [], components: [], covers: [] });
  assert.strictEqual(preview.summary.trash, 2);
  assert.strictEqual(preview.summary.dangling, 3);
  assert.deepStrictEqual(CR.importableReferences(preview).map(r => r.coverId), ['keep']);
  // A trash reference never resolves as a Gallery cover and never purges.
  const trashed = parsed.references[1];
  assert.strictEqual(CR.resolveCover(trashed, null).kind, 'none');
  assert.strictEqual(CR.isPurgeEligible(trashed, 'match'), false);
});

// --- Matching preview -----------------------------------------------------------

test('preview: matched / unmatched / ambiguous / duplicate coverId+hash', async () => {
  const hero = await refFor('proj-hero', 'hero-bytes', { ownerName: 'Hero' });
  const dick = await refFor('Dick Grayson', 'dick-bytes', { ownerKind: 'character-name', ownerName: 'Dick Grayson' });
  const orphan = await refFor('nobody', 'orphan-bytes', { ownerKind: 'orphan', ownerName: 'Nobody' });
  const dupHero = { ...hero };
  const sameImage = await refFor('proj-sidekick', null, { sha256: hero.sha256, ownerName: 'Sidekick' });
  const preview = await CR.buildPreview([hero, dick, orphan, dupHero, sameImage], {
    projects: [{ id: 'proj-hero', name: 'Hero' }, { id: 'proj-sidekick', name: 'Sidekick' }],
    components: [
      { id: 'c1', name: 'Dick Grayson - Nightwing', lineage: 'Dick Grayson' },
      { id: 'c2', name: 'Dick Grayson - Robin', lineage: 'Dick Grayson' },
    ],
    covers: [
      { id: 'proj-hero', dataUrl: dataUrl('hero-bytes') },
      { id: 'Dick Grayson', dataUrl: dataUrl('dick-bytes') },
    ],
    existingRefs: [{ coverId: 'nobody' }],
  });
  const byId = Object.fromEntries(preview.rows.map(r => [r.reference.coverId + ':' + r.skipOnImport, r]));
  assert.strictEqual(byId['proj-hero:false'].matchStatus, 'matched'); // exact project id
  assert.strictEqual(byId['Dick Grayson:false'].matchStatus, 'ambiguous'); // two components
  assert.strictEqual(byId['nobody:false'].matchStatus, 'unmatched');
  assert.strictEqual(byId['nobody:false'].alreadyStored, true);
  assert.strictEqual(preview.summary.duplicateCoverId, 2);
  assert.ok(preview.summary.duplicateHash >= 2);
  assert.strictEqual(byId['proj-hero:true'].skipOnImport, true); // second occurrence
  assert.deepStrictEqual(
    CR.importableReferences(preview).map(r => r.coverId),
    ['proj-hero', 'Dick Grayson', 'nobody', 'proj-sidekick']);
});

// --- Hash verification ------------------------------------------------------------

test('hash verify: match / mismatch / none', async () => {
  const ref = await refFor('p1', 'real-bytes');
  assert.strictEqual(await CR.verifyHash(ref, dataUrl('real-bytes')), 'match');
  assert.strictEqual(await CR.verifyHash(ref, dataUrl('other-bytes')), 'mismatch');
  assert.strictEqual(await CR.verifyHash(ref, null), 'none');
  assert.strictEqual(await CR.verifyHash({ ...ref, sha256: null }, dataUrl('real-bytes')), 'none');
  assert.strictEqual(await CR.verifyHash(ref, 'data:image/png;base64,%%%not-base64%%%'), 'none');
  assert.strictEqual(await CR.sha256DataUrl('not a data url'), null);
});

// --- Verified purge eligibility ------------------------------------------------------

test('verified purge: only reference + Gallery target + hash match', async () => {
  const good = await refFor('good', 'good-bytes');
  const badHash = await refFor('bad', 'expected-bytes');
  const noTarget = await refFor('notarget', 'nt-bytes', { galleryAssetId: null, path: null });
  const covers = [
    { id: 'good', dataUrl: dataUrl('good-bytes') },
    { id: 'bad', dataUrl: dataUrl('different-bytes') },
    { id: 'notarget', dataUrl: dataUrl('nt-bytes') },
    { id: 'unreferenced', dataUrl: dataUrl('free-bytes') },
  ];
  const plan = await CR.buildPurgePlan([good, badHash, noTarget], covers);
  assert.deepStrictEqual(plan.eligible.map(r => r.coverId), ['good']);
  assert.strictEqual(plan.eligibleBytes, Buffer.byteLength('good-bytes'));
  assert.strictEqual(plan.embeddedTotal, 4);
  const reasons = Object.fromEntries(plan.kept.map(r => [r.coverId, r.reason]));
  assert.strictEqual(reasons.bad, 'hash mismatch');
  assert.strictEqual(reasons.unreferenced, 'no reference');
  assert.strictEqual(CR.isPurgeEligible(good, 'none'), false);
  assert.strictEqual(CR.isPurgeEligible(null, 'match'), false);
});

// --- Trash purge plan ------------------------------------------------------------------

test('trash purge plan: every embedded cover selectable, reference removal counted', async () => {
  const ref = await refFor('with-ref', 'a-bytes');
  const covers = [
    { id: 'with-ref', dataUrl: dataUrl('a-bytes') },
    { id: 'no-ref', dataUrl: dataUrl('longer-bytes-here') },
  ];
  const plan = CR.buildTrashPurgePlan(covers, [ref]);
  assert.strictEqual(plan.total, 2);
  assert.strictEqual(plan.withReference, 1);
  assert.strictEqual(plan.rows[0].coverId, 'no-ref'); // largest first
  const sel = CR.trashSelectionSummary(plan, ['with-ref', 'no-ref', 'missing']);
  assert.strictEqual(sel.count, 2);
  assert.strictEqual(sel.referencesRemoved, 1);
  assert.strictEqual(sel.bytes, plan.totalBytes);
  const none = CR.trashSelectionSummary(plan, []);
  assert.strictEqual(none.count, 0);
});

// --- Resolution ---------------------------------------------------------------------------

test('resolution order: gallery URL -> gallery path placeholder -> embedded -> none', async () => {
  const embedded = dataUrl('embedded');
  const urlRef = await refFor('a', null, { path: 'https://example.com/cover.png' });
  let r = CR.resolveCover(urlRef, embedded);
  assert.strictEqual(r.kind, 'gallery');
  assert.strictEqual(r.src, 'https://example.com/cover.png');
  assert.strictEqual(r.placeholder, false);

  const pathRef = await refFor('b', null, { path: 'assets/b.png' });
  r = CR.resolveCover(pathRef, embedded);
  assert.strictEqual(r.kind, 'gallery');
  assert.strictEqual(r.src, null);
  assert.strictEqual(r.placeholder, true);
  assert.ok(r.displaySrc.startsWith('data:image/svg+xml'));
  assert.ok(decodeURIComponent(r.displaySrc).includes('assets/b.png'));
  assert.strictEqual(r.embedded, embedded, 'embedded retained for PNG until purge');

  r = CR.resolveCover(null, embedded);
  assert.strictEqual(r.kind, 'embedded');
  assert.strictEqual(r.src, embedded);

  r = CR.resolveCover(null, null);
  assert.strictEqual(r.kind, 'none');
  assert.ok(r.displaySrc.startsWith('data:image/svg+xml'));

  // Unsafe scheme never becomes a src.
  const evil = await refFor('c', null, { path: 'javascript:alert(1)', galleryAssetId: null });
  assert.strictEqual(CR.isUsableImageSrc(evil.path), false);
  assert.notStrictEqual(CR.resolveCover(evil, null).src, evil.path);
});

// --- Export defaults -------------------------------------------------------------------------

test('export slim by default; full only on explicit includeCovers:true', () => {
  assert.strictEqual(CR.DEFAULT_EXPORT_OPTIONS.includeCovers, false);
  assert.strictEqual(CR.normalizeExportOptions().includeCovers, false);
  assert.strictEqual(CR.normalizeExportOptions({}).includeCovers, false);
  assert.strictEqual(CR.normalizeExportOptions({ includeCovers: 'yes' }).includeCovers, false);
  assert.strictEqual(CR.normalizeExportOptions({ includeCovers: true }).includeCovers, true);
  const dbSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'db.js'), 'utf8');
  assert.ok(dbSrc.includes('includeCovers = false'), 'db exportVault defaults slim');
  assert.ok(dbSrc.includes('coverReferences'), 'slim export still carries references');
});

// --- Preview / status rendering -----------------------------------------------------------------

test('preview + purge + status rendering escapes file-derived text', async () => {
  const ref = await refFor('p1', 'x', { ownerName: '<img src=x onerror=alert(1)>', path: 'assets/<b>.png' });
  const preview = await CR.buildPreview([ref], { projects: [], components: [], covers: [] });
  const html = CR.renderPreviewHtml(preview);
  assert.ok(!html.includes('<img src=x'), 'owner name escaped');
  assert.ok(html.includes('&lt;img'));
  assert.ok(CR.previewSummaryText(preview.summary).includes('1 reference(s)'));
  const plan = await CR.buildPurgePlan([ref], [{ id: 'p1', dataUrl: dataUrl('x') }]);
  assert.ok(CR.renderPurgePlanHtml(plan).includes('purge-eligible'));
  const status = CR.statusText(
    { lastImportAt: 'T1', lastImportCount: 3, lastPurgeAt: 'T2', lastPurgeCount: 2, lastPurgeBytes: 2048, lastTrashPurgeAt: 'T3', lastTrashPurgeCount: 5, lastTrashPurgeBytes: 4096, lastTrashPurgeRefsRemoved: 1 },
    3, 7);
  assert.ok(status.includes('3 cover reference(s) stored'));
  assert.ok(status.includes('last purge T2'));
  assert.ok(status.includes('last TRASH purge T3'));
});

// --- UI wiring (source-level) ----------------------------------------------------------------------

test('UI: typed IMPORT / PURGE / PURGE TRASH gates + backup gate + separate modes', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const db = fs.readFileSync(path.join(__dirname, '..', 'js', 'db.js'), 'utf8');
  // Phase B removed the Forge Cover References button; scaffolding moved
  // to Dashboard Utilities. Module + gates remain for resolution/purge paths.
  assert.ok(!index.includes('id="btn-cover-references"'), 'button removed in Phase B');
  assert.ok(index.includes('js/cover_references.js'));
  assert.ok(app.includes("=== 'IMPORT'"), 'typed IMPORT gate');
  assert.ok(app.includes("=== 'PURGE'"), 'typed PURGE gate');
  assert.ok(app.includes("=== 'PURGE TRASH'"), 'typed PURGE TRASH gate');
  assert.ok(app.includes('Verified-reference purge') && app.includes('Trash purge'), 'modes labelled separately');
  assert.ok(app.includes('Download full backup first'), 'backup gate present');
  assert.ok(app.includes('backupDownloaded'), 'purges locked until backup');
  assert.ok(app.includes('anansi_cover_references_status'), 'durable status persisted');
  assert.ok(db.includes("createObjectStore('cover_refs'"), 'references in own store');
  assert.ok(db.includes('trashPurgeEmbeddedCovers'), 'trash purge storage path');
  // Assembler + Breakout resolve through the shared order.
  const assembler = fs.readFileSync(path.join(__dirname, '..', 'js', 'assembler.js'), 'utf8');
  const breakout = fs.readFileSync(path.join(__dirname, '..', 'js', 'breakout.js'), 'utf8');
  assert.ok(assembler.includes('ForgeDB.resolveCover'));
  assert.ok(breakout.includes('ForgeDB.resolveCover'));
  assert.ok(index.includes('id="assembler-cover-note"') && index.includes('id="breakout-cover-image"'));
});

(async () => {
  for (const [name, fn] of queue) {
    await fn();
    passed++;
    console.log('ok -', name);
  }
  console.log(`\n${passed} cover reference tests passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
