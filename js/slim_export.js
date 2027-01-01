/**
 * js/slim_export.js
 * AnansiForge slim export / portability sidecars — pure logic only.
 *
 * Bradley's rulings (2026-12-28, slim/portability audit):
 *   - Slim export caps component_versions at 3 per component by default;
 *     everything beyond the cap — and every version of a deleted
 *     (orphan) component — moves to a separate history sidecar download,
 *     never deleted.
 *   - compiledCard bodies are derived data: out of the slim backup,
 *     replaced by a reference {hash, assembledAt?, bytes,
 *     storage:'physical'}, with the bodies themselves exported to a
 *     physical-storage sidecar file (like cover images live outside the
 *     backup). On lookup/import the stored card is compared against a
 *     freshly regenerated one and the user decides update vs keep.
 *     A full export explicitly retains the bodies in the backup.
 *   - Stores that never travel are named disposable, not silently
 *     absent: chat_history, snapshots, auto_backups, ensemble_runs,
 *     bio_assistant_sessions.
 *   - Tracker metric series are classified evidence; rollup/sidecar is
 *     a later slice — no tracker change here beyond classification.
 *   - Side A/B: actor anchors are token economy, not secrets; secret
 *     URLs / API keys stay shielded and never enter an export. Nothing
 *     in this module reads model config, so nothing secret can ride.
 *
 * No DOM, no IndexedDB — db.js owns storage, app.js owns UI/downloads.
 * Loadable in Node for tests (module.exports), browser as
 * window.SlimExport.
 */
(() => {
  'use strict';

  const HISTORY_SCHEMA = 'anansi-forge-history-sidecar';
  const COMPILED_CARDS_SCHEMA = 'anansi-forge-compiled-cards';
  const SIDECAR_VERSION = 1;
  const PRODUCT = 'AnansiForge';
  const DEFAULT_VERSION_CAP = 3;

  // Slim by default. A full export is an explicit choice:
  // { includeCovers: true, versionCap: 0, slimCompiledCards: false,
  //   includeHistorySidecar: false, includeCompiledCardsSidecar: false }
  // (see FULL_EXPORT_OPTIONS).
  const DEFAULT_EXPORT_OPTIONS = Object.freeze({
    includeCovers: false,
    includeActivityLog: true,
    versionCap: DEFAULT_VERSION_CAP,
    includeHistorySidecar: true,
    slimCompiledCards: true,
    includeCompiledCardsSidecar: true,
  });

  const FULL_EXPORT_OPTIONS = Object.freeze({
    includeCovers: true,
    includeActivityLog: true,
    versionCap: 0,
    includeHistorySidecar: false,
    slimCompiledCards: false,
    includeCompiledCardsSidecar: false,
  });

  // Every store named, per the portability standard: canon / derived /
  // history / evidence / disposable / secret. Disposable stores are
  // listed in the export dialog so their absence is a decision on the
  // record, not a silent gap.
  const DISPOSABLE_STORES = Object.freeze([
    Object.freeze({ store: 'chat_history', label: 'Chat history', note: 'Sandbox/parlor conversation state. Disposable — regenerates by chatting.' }),
    Object.freeze({ store: 'snapshots', label: 'Snapshots', note: 'Point-in-time vault snapshots. Disposable — the backup itself is the snapshot that travels.' }),
    Object.freeze({ store: 'auto_backups', label: 'Auto-backups', note: 'Silent 30-minute rollback copies. Disposable — never exported.' }),
    Object.freeze({ store: 'ensemble_runs', label: 'Ensemble runs', note: 'Delphi ensemble run records. Disposable — rerun to regenerate.' }),
    Object.freeze({ store: 'bio_assistant_sessions', label: 'Bio Assistant sessions', note: 'Bio Assistant working sessions. Disposable — accepted bios live on the project record.' }),
  ]);

  const STORE_CLASSIFICATION = Object.freeze({
    components: 'canon',
    projects: 'canon',
    'projects[].compiledCard': 'derived (physical-storage sidecar; reference in slim)',
    component_versions: 'history (cap in slim, remainder in history sidecar)',
    trackerRecords: 'canon',
    'trackerRecords[].metricSnapshots': 'evidence (classification only; rollup/sidecar later)',
    bioBuilderRecords: 'canon',
    bioThemes: 'canon',
    templateShapes: 'canon (saved + draft template shapes; production state)',
    'components[].templateData': 'canon (fields/raw/notes/versionTag; slim and full)',
    projectReceipts: 'evidence (export/freeze receipts; bodies not duplicated)',
    personas: 'canon',
    universes: 'canon',
    coverReferences: 'canon (references; images are physical files)',
    covers: 'derived/presentation (full export only)',
    activity_log: 'evidence',
    chat_history: 'disposable',
    snapshots: 'disposable',
    auto_backups: 'disposable',
    ensemble_runs: 'disposable',
    bio_assistant_sessions: 'disposable',
    modelConfig: 'secret (API keys / secret URLs never exported)',
  });

  function normalizeExportOptions(options) {
    const o = options && typeof options === 'object' ? options : {};
    const bool = (v, dflt) => (v === undefined || v === null ? dflt : v === true);
    let versionCap = DEFAULT_VERSION_CAP;
    if (o.versionCap !== undefined && o.versionCap !== null && o.versionCap !== '') {
      const n = parseInt(o.versionCap, 10);
      versionCap = Number.isFinite(n) ? Math.max(0, n) : DEFAULT_VERSION_CAP;
    }
    return {
      includeCovers: o.includeCovers === true,
      includeActivityLog: o.includeActivityLog !== false,
      versionCap,
      includeHistorySidecar: bool(o.includeHistorySidecar, true),
      slimCompiledCards: bool(o.slimCompiledCards, true),
      includeCompiledCardsSidecar: bool(o.includeCompiledCardsSidecar, true),
    };
  }

  function isSlimExport(options) {
    const o = normalizeExportOptions(options);
    return !o.includeCovers || !o.includeActivityLog || o.versionCap > 0 || o.slimCompiledCards;
  }

  // --- Canonical JSON + hashing -------------------------------------------
  // Stable key order so hashes/diffs do not depend on insertion order.
  function canonicalStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']';
    const keys = Object.keys(value).sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}';
  }

  function byteLength(text) {
    return new TextEncoder().encode(String(text)).length;
  }

  // SHA-256 where WebCrypto is available (browser secure context, Node);
  // FNV-1a 64 fallback so a file:// session still gets a drift hash.
  // The prefix records which algorithm produced the value.
  async function hashText(text) {
    const s = String(text);
    try {
      const subtle = globalThis.crypto && globalThis.crypto.subtle;
      if (subtle && subtle.digest) {
        const digest = await subtle.digest('SHA-256', new TextEncoder().encode(s));
        const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
        return 'sha256:' + hex;
      }
    } catch (e) { /* fall through to FNV */ }
    let h = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    const mask = 0xffffffffffffffffn;
    for (const byte of new TextEncoder().encode(s)) {
      h ^= BigInt(byte);
      h = (h * prime) & mask;
    }
    return 'fnv1a64:' + h.toString(16).padStart(16, '0');
  }

  async function hashValue(value) {
    return hashText(canonicalStringify(value));
  }

  // --- Component version cap / history sidecar split ----------------------
  // Kept: newest `cap` versions per known component. Sidecar: everything
  // beyond the cap plus ALL orphan versions (component deleted — that
  // history may be the only copy of deleted work, so it archives whole).
  // cap 0 = no cap (full export): everything stays in the bundle.
  function splitComponentVersions(versions, cap, knownComponentIds) {
    const list = Array.isArray(versions) ? versions.filter(v => v && typeof v === 'object') : [];
    const capN = Math.max(0, parseInt(cap, 10) || 0);
    const known = knownComponentIds ? new Set(knownComponentIds) : null;
    const isOrphan = (v) => known !== null && !known.has(v.componentId);

    if (capN === 0) {
      return {
        kept: [...list],
        sidecar: [],
        counts: {
          total: list.length, kept: list.length, sidecar: 0,
          orphan: list.filter(isOrphan).length, orphanSidecar: 0, beyondCap: 0, cap: 0,
        },
      };
    }

    const byComp = new Map();
    const sidecar = [];
    let orphanSidecar = 0;
    for (const v of list) {
      if (isOrphan(v)) { sidecar.push(v); orphanSidecar++; continue; }
      const cid = v.componentId || 'unknown';
      if (!byComp.has(cid)) byComp.set(cid, []);
      byComp.get(cid).push(v);
    }
    const kept = [];
    let beyondCap = 0;
    for (const versionsForComp of byComp.values()) {
      versionsForComp.sort((a, b) => {
        const dt = new Date(b.timestamp || 0) - new Date(a.timestamp || 0);
        if (dt !== 0) return dt;
        return String(b.id || '').localeCompare(String(a.id || ''));
      });
      kept.push(...versionsForComp.slice(0, capN));
      const extra = versionsForComp.slice(capN);
      beyondCap += extra.length;
      sidecar.push(...extra);
    }
    return {
      kept,
      sidecar,
      counts: {
        total: list.length, kept: kept.length, sidecar: sidecar.length,
        orphan: orphanSidecar, orphanSidecar, beyondCap, cap: capN,
      },
    };
  }

  async function buildHistorySidecar({ versions, counts, versionCap, exportedAt } = {}) {
    const list = Array.isArray(versions) ? versions : [];
    const at = exportedAt || new Date().toISOString();
    return {
      schema: HISTORY_SCHEMA,
      version: SIDECAR_VERSION,
      product: PRODUCT,
      exportedAt: at,
      manifest: {
        kind: 'history',
        versionCap: versionCap === undefined ? DEFAULT_VERSION_CAP : versionCap,
        counts: counts || { total: list.length, sidecar: list.length },
        records: list.length,
        bytes: byteLength(JSON.stringify(list)),
        hash: await hashValue(list),
        disposableStores: DISPOSABLE_STORES.map(s => s.store),
      },
      component_versions: list,
    };
  }

  // Tolerant: envelope, {component_versions:[...]}, {versions:[...]},
  // bare array, or a JSON string of any of those.
  function parseHistorySidecar(input) {
    let data = input;
    if (typeof input === 'string') {
      try { data = JSON.parse(input); } catch (e) { return { ok: false, versions: [], skipped: 0, errors: ['Not valid JSON.'] }; }
    }
    let list = null;
    let manifest = null;
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === 'object') {
      manifest = data.manifest || null;
      if (Array.isArray(data.component_versions)) list = data.component_versions;
      else if (Array.isArray(data.versions)) list = data.versions;
      else if (Array.isArray(data.history)) list = data.history;
    }
    if (!list) return { ok: false, versions: [], skipped: 0, errors: ['No component_versions list found — not a history sidecar.'] };
    const versions = [];
    let skipped = 0;
    for (const v of list) {
      if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !v.id
        || typeof v.componentId !== 'string' || !v.componentId || /[<>"']/.test(v.id)) {
        skipped++;
        continue;
      }
      versions.push(v);
    }
    return { ok: true, versions, skipped, manifest, errors: [] };
  }

  function isHistorySidecar(data) {
    return !!(data && typeof data === 'object' && !Array.isArray(data)
      && (data.schema === HISTORY_SCHEMA
        || (Array.isArray(data.component_versions) && !Array.isArray(data.components) && data._version === undefined)));
  }

  // --- compiledCard strip / reference / repopulate ------------------------
  function isCompiledCardReference(value) {
    return !!(value && typeof value === 'object'
      && value.storage === 'physical'
      && typeof value.hash === 'string' && value.hash.length > 0
      && value.data === undefined && value.spec === undefined);
  }

  function hasCompiledCardBody(value) {
    return !!(value && typeof value === 'object' && !isCompiledCardReference(value)
      && (value.data !== undefined || value.spec !== undefined));
  }

  async function compiledCardReference(card, project) {
    const canonical = canonicalStringify(card);
    const ref = {
      hash: await hashText(canonical),
      bytes: byteLength(canonical),
      storage: 'physical',
    };
    const assembledAt = card.assembledAt || card._assembledAt
      || (project && (project.modifiedAt || project.updatedAt)) || null;
    if (assembledAt) ref.assembledAt = assembledAt;
    return ref;
  }

  // Returns stripped project clones (input never mutated) plus one
  // sidecar entry per body removed. Projects with no card, or already
  // holding a reference, pass through unchanged with no entry.
  async function stripCompiledCards(projects) {
    const list = Array.isArray(projects) ? projects : [];
    const out = [];
    const entries = [];
    let alreadyReference = 0;
    let missing = 0;
    for (const project of list) {
      if (!project || typeof project !== 'object') { out.push(project); continue; }
      const card = project.compiledCard;
      if (card === null || card === undefined) { missing++; out.push({ ...project }); continue; }
      if (isCompiledCardReference(card)) { alreadyReference++; out.push({ ...project }); continue; }
      if (!hasCompiledCardBody(card)) { missing++; out.push({ ...project, compiledCard: null }); continue; }
      const reference = await compiledCardReference(card, project);
      entries.push({
        projectId: project.id,
        projectName: project.name || null,
        hash: reference.hash,
        bytes: reference.bytes,
        assembledAt: reference.assembledAt || null,
        compiledCard: card,
      });
      out.push({ ...project, compiledCard: reference });
    }
    return {
      projects: out,
      entries,
      counts: {
        projects: list.length,
        stripped: entries.length,
        alreadyReference,
        missing,
        bytes: entries.reduce((n, e) => n + e.bytes, 0),
      },
    };
  }

  async function buildCompiledCardsSidecar({ entries, exportedAt } = {}) {
    const list = Array.isArray(entries) ? entries : [];
    return {
      schema: COMPILED_CARDS_SCHEMA,
      version: SIDECAR_VERSION,
      product: PRODUCT,
      exportedAt: exportedAt || new Date().toISOString(),
      manifest: {
        kind: 'compiled-cards',
        records: list.length,
        bytes: list.reduce((n, e) => n + (e.bytes || byteLength(canonicalStringify(e.compiledCard))), 0),
        hash: await hashValue(list.map(e => ({ projectId: e.projectId, hash: e.hash }))),
        note: 'Physical storage for derived compiled cards. Slim backups carry only {hash, assembledAt?, bytes, storage:"physical"} references.',
      },
      compiledCards: list,
    };
  }

  // Tolerant: envelope, {compiledCards:[...]}, {entries:[...]}, bare
  // array, or JSON string. Entries may spell the body compiledCard/card.
  function parseCompiledCardsSidecar(input) {
    let data = input;
    if (typeof input === 'string') {
      try { data = JSON.parse(input); } catch (e) { return { ok: false, entries: [], skipped: 0, errors: ['Not valid JSON.'] }; }
    }
    let list = null;
    let manifest = null;
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === 'object') {
      manifest = data.manifest || null;
      if (Array.isArray(data.compiledCards)) list = data.compiledCards;
      else if (Array.isArray(data.entries)) list = data.entries;
      else if (Array.isArray(data.cards)) list = data.cards;
    }
    if (!list) return { ok: false, entries: [], skipped: 0, errors: ['No compiledCards list found — not a compiled-cards sidecar.'] };
    const entries = [];
    let skipped = 0;
    for (const e of list) {
      if (!e || typeof e !== 'object') { skipped++; continue; }
      const projectId = e.projectId || e.id;
      const card = e.compiledCard || e.card;
      if (typeof projectId !== 'string' || !projectId || /[<>"']/.test(projectId)
        || !hasCompiledCardBody(card)) {
        skipped++;
        continue;
      }
      entries.push({
        projectId,
        projectName: typeof e.projectName === 'string' ? e.projectName : (typeof e.name === 'string' ? e.name : null),
        hash: typeof e.hash === 'string' ? e.hash : null,
        bytes: typeof e.bytes === 'number' ? e.bytes : null,
        assembledAt: e.assembledAt || null,
        compiledCard: card,
      });
    }
    return { ok: true, entries, skipped, manifest, errors: [] };
  }

  function isCompiledCardsSidecar(data) {
    return !!(data && typeof data === 'object' && !Array.isArray(data)
      && (data.schema === COMPILED_CARDS_SCHEMA || Array.isArray(data.compiledCards)));
  }

  // Field-level diff summary between the stored card (what it was) and a
  // freshly regenerated one (what it is now). Compares spec fields and
  // data.* fields; string fields report character counts.
  function diffCompiledCards(storedCard, currentCard) {
    const fieldMap = (card) => {
      const map = {};
      if (!card || typeof card !== 'object') return map;
      for (const k of Object.keys(card)) {
        if (k === 'data') continue;
        map[k] = card[k];
      }
      if (card.data && typeof card.data === 'object') {
        for (const k of Object.keys(card.data)) map['data.' + k] = card.data[k];
      }
      return map;
    };
    const stored = fieldMap(storedCard);
    const current = fieldMap(currentCard);
    const changedFields = [];
    const addedFields = [];
    const removedFields = [];
    for (const k of Object.keys(current)) {
      if (!(k in stored)) { addedFields.push(k); continue; }
      if (canonicalStringify(stored[k]) !== canonicalStringify(current[k])) {
        const entry = { field: k };
        if (typeof stored[k] === 'string' || typeof current[k] === 'string') {
          entry.storedChars = typeof stored[k] === 'string' ? stored[k].length : null;
          entry.currentChars = typeof current[k] === 'string' ? current[k].length : null;
        }
        changedFields.push(entry);
      }
    }
    for (const k of Object.keys(stored)) {
      if (!(k in current)) removedFields.push(k);
    }
    const identical = changedFields.length === 0 && addedFields.length === 0 && removedFields.length === 0
      && hasCompiledCardBody(storedCard) && hasCompiledCardBody(currentCard);
    return {
      identical,
      changedFields,
      addedFields,
      removedFields,
      storedBytes: hasCompiledCardBody(storedCard) ? byteLength(canonicalStringify(storedCard)) : 0,
      currentBytes: hasCompiledCardBody(currentCard) ? byteLength(canonicalStringify(currentCard)) : 0,
      storedName: (storedCard && storedCard.data && storedCard.data.name) || null,
      currentName: (currentCard && currentCard.data && currentCard.data.name) || null,
    };
  }

  function diffSummaryText(diff) {
    if (!diff) return 'No comparison available.';
    if (diff.identical) return 'Stored card matches the regenerated card exactly.';
    const parts = [];
    if (diff.changedFields.length) {
      parts.push('changed: ' + diff.changedFields.map(f => {
        const base = f.field.replace(/^data\./, '');
        return (f.storedChars !== undefined && f.storedChars !== null && f.currentChars !== null)
          ? `${base} (${f.storedChars} → ${f.currentChars} chars)`
          : base;
      }).join(', '));
    }
    if (diff.addedFields.length) parts.push('new fields: ' + diff.addedFields.map(f => f.replace(/^data\./, '')).join(', '));
    if (diff.removedFields.length) parts.push('missing fields: ' + diff.removedFields.map(f => f.replace(/^data\./, '')).join(', '));
    parts.push(`size ${diff.storedBytes} → ${diff.currentBytes} bytes`);
    return parts.join('; ');
  }

  // The repopulate decision, pure: given what is stored on the project
  // (body, reference, or nothing), the sidecar/lookup card, and/or a
  // regenerated card, say what should happen. 'offer-update' means the
  // user decides — this function never silently overwrites.
  function decideRepopulate({ storedCard, sidecarCard, regeneratedCard } = {}) {
    const incoming = hasCompiledCardBody(sidecarCard) ? sidecarCard : null;
    const regenerated = hasCompiledCardBody(regeneratedCard) ? regeneratedCard : null;

    if (isCompiledCardReference(storedCard) || storedCard === null || storedCard === undefined) {
      if (incoming) {
        return {
          action: 'repopulate',
          reason: isCompiledCardReference(storedCard)
            ? 'Project holds only a physical-storage reference; restore the stored body.'
            : 'Project has no compiled card; restore the stored body.',
          diff: regenerated ? diffCompiledCards(incoming, regenerated) : null,
        };
      }
      if (regenerated) {
        return { action: 'repopulate', reason: 'No stored body; use the regenerated card.', diff: null };
      }
      return { action: 'no-stored', reason: 'No stored or regenerated card available.', diff: null };
    }

    if (hasCompiledCardBody(storedCard)) {
      const candidate = incoming || regenerated;
      if (!candidate) return { action: 'keep-current', reason: 'Stored body present; nothing to compare.', diff: null };
      const diff = diffCompiledCards(storedCard, candidate);
      if (diff.identical) return { action: 'identical', reason: 'Stored card already matches.', diff };
      return {
        action: 'offer-update',
        reason: incoming
          ? 'Stored sidecar card differs from the card on the project — user decides update or keep.'
          : 'Regenerated card differs from the stored card — user decides update or keep.',
        diff,
      };
    }

    return { action: 'no-stored', reason: 'Unrecognised compiledCard shape.', diff: null };
  }

  // Apply an explicit user decision. 'update'/'repopulate' installs the
  // incoming body; 'keep' returns the project untouched. Never mutates.
  function applyCompiledCardDecision(project, incomingCard, decision) {
    if (!project || typeof project !== 'object') return project;
    if ((decision === 'update' || decision === 'repopulate') && hasCompiledCardBody(incomingCard)) {
      return { ...project, compiledCard: incomingCard };
    }
    return { ...project };
  }

  function summarizeCompiledCards(projects) {
    const list = Array.isArray(projects) ? projects : [];
    let bodies = 0;
    let references = 0;
    let missing = 0;
    for (const p of list) {
      if (!p || typeof p !== 'object') continue;
      if (isCompiledCardReference(p.compiledCard)) references++;
      else if (hasCompiledCardBody(p.compiledCard)) bodies++;
      else missing++;
    }
    return { projects: list.length, bodies, references, missing };
  }

  // Product-extension filenames: *.forge.json still ends in .json, so
  // existing file pickers accept sidecars through the restore input.
  function exportFilenames(dateIso, slim) {
    const date = (dateIso || new Date().toISOString()).slice(0, 10);
    const base = `anansi-forge-backup-${date}${slim ? '-slim' : ''}`;
    return {
      bundle: `${base}.forge.json`,
      historySidecar: `${base}-history.forge.json`,
      compiledCardsSidecar: `${base}-compiled-cards.forge.json`,
    };
  }

  const api = {
    HISTORY_SCHEMA,
    COMPILED_CARDS_SCHEMA,
    SIDECAR_VERSION,
    DEFAULT_VERSION_CAP,
    DEFAULT_EXPORT_OPTIONS,
    FULL_EXPORT_OPTIONS,
    DISPOSABLE_STORES,
    STORE_CLASSIFICATION,
    normalizeExportOptions,
    isSlimExport,
    canonicalStringify,
    byteLength,
    hashText,
    hashValue,
    splitComponentVersions,
    buildHistorySidecar,
    parseHistorySidecar,
    isHistorySidecar,
    isCompiledCardReference,
    hasCompiledCardBody,
    compiledCardReference,
    stripCompiledCards,
    buildCompiledCardsSidecar,
    parseCompiledCardsSidecar,
    isCompiledCardsSidecar,
    diffCompiledCards,
    diffSummaryText,
    decideRepopulate,
    applyCompiledCardDecision,
    summarizeCompiledCards,
    exportFilenames,
  };

  if (typeof window !== 'undefined') window.SlimExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
