/**
 * js/cover_references.js
 * AnansiForge cover references — the Forge half of "covers out of Forge".
 *
 * Gallery steals embedded covers into its own library and emits a
 * references.json (schema "anansi-cover-references", version 1). Forge
 * imports that file, stores the references in their own IndexedDB store
 * ("cover_refs", separate from the embedded "covers" store), resolves a
 * cover as Gallery reference -> legacy embedded cover -> none, and only
 * purges an embedded cover when a stored reference verifies against it
 * by SHA-256.
 *
 * Pure logic only: validation, matching, hashing, purge eligibility,
 * resolution, export defaults, preview/status rendering. No DOM writes,
 * no IndexedDB — db.js and app.js own storage and UI. Loadable in Node
 * for tests (module.exports).
 */
(() => {
  'use strict';

  const SCHEMA = 'anansi-cover-references';
  const SCHEMA_VERSION = 1;
  const MAX_REFERENCES = 5000;
  const MAX_FIELD_LEN = 500;

  // Slim by default: embedded covers are presentation-only base64 and the
  // dominant backup size. A full export is an explicit opt-in
  // (includeCovers: true), never the default. Version history caps at 3
  // per component in slim (remainder + orphans go to the history
  // sidecar) and compiledCard bodies move to physical storage — see
  // js/slim_export.js, which owns the canonical defaults.
  const DEFAULT_EXPORT_OPTIONS = Object.freeze({
    includeCovers: false,
    includeActivityLog: true,
    versionCap: 3,
    includeHistorySidecar: true,
    slimCompiledCards: true,
    includeCompiledCardsSidecar: true,
  });

  function normalizeExportOptions(options) {
    const o = options && typeof options === 'object' ? options : {};
    const bool = (v, dflt) => (v === undefined || v === null ? dflt : v === true);
    let versionCap = 3;
    if (o.versionCap !== undefined && o.versionCap !== null && o.versionCap !== '') {
      const n = parseInt(o.versionCap, 10);
      versionCap = Number.isFinite(n) ? Math.max(0, n) : 3;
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

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function formatBytes(b) {
    const n = Number(b) || 0;
    if (n > 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    if (n > 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n > 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }

  // --- Tolerant field access -------------------------------------------------
  // The Gallery half may emit spelling variations; accept the known aliases
  // and normalize to one canonical record shape.
  const ALIASES = {
    coverId: ['coverId', 'id', 'forgeCoverId', 'sourceCoverId', 'sourceId'],
    galleryAssetId: ['galleryAssetId', 'assetId', 'galleryId', 'gallery_asset_id'],
    path: ['path', 'galleryRelativePath', 'relativePath', 'galleryPath', 'filePath', 'url'],
    sha256: ['sha256', 'hash', 'contentHash', 'sha', 'sha_256'],
    suggestedMatch: ['suggestedMatch', 'suggested', 'match', 'suggestion'],
    ownerKind: ['ownerKind', 'kind', 'ownerType', 'type'],
    ownerName: ['ownerName', 'name', 'owner'],
    assigned: ['assigned', 'isAssigned'],
    stolenAt: ['stolenAt', 'importedAt', 'createdAt', 'exportedAt'],
    status: ['status', 'state', 'disposition'],
  };

  function pick(rec, field) {
    for (const key of ALIASES[field]) {
      if (rec[key] !== undefined && rec[key] !== null && rec[key] !== '') return rec[key];
    }
    return null;
  }

  function cleanString(v, maxLen) {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    if (!s) return null;
    return s.slice(0, maxLen || MAX_FIELD_LEN);
  }

  function normalizeOwnerKind(v) {
    const s = String(v || '').trim().toLowerCase();
    if (s === 'project') return 'project';
    if (s === 'character' || s === 'character-name' || s === 'character_name' || s === 'lineage') return 'character-name';
    if (s === 'orphan') return 'orphan';
    return s ? 'unknown' : 'unknown';
  }

  function normalizeAssigned(v) {
    if (v === true || v === 'true' || v === 1) return true;
    if (v === false || v === 'false' || v === 0) return false;
    return null; // not stated
  }

  // suggestedMatch may be a name string, an object ({name|id|...}), or an
  // array of either (multiple suggestions = ambiguous by construction).
  function normalizeSuggested(v) {
    if (v === null || v === undefined || v === '') return [];
    const list = Array.isArray(v) ? v : [v];
    const names = [];
    for (const item of list) {
      if (typeof item === 'string' && item.trim()) names.push(item.trim().slice(0, MAX_FIELD_LEN));
      else if (item && typeof item === 'object') {
        const n = cleanString(item.name || item.ownerName || item.id || item.characterId || item.projectId);
        if (n) names.push(n);
      }
    }
    return [...new Set(names)];
  }

  const SHA256_RE = /^[0-9a-f]{64}$/i;
  // A path we may hand to an <img src>. Anything with another scheme
  // (javascript:, file:, vbscript:, ...) is stored as inert text only.
  function isUsableImageSrc(path) {
    if (!path || typeof path !== 'string') return false;
    const s = path.trim();
    if (/^https?:\/\//i.test(s)) return true;
    if (/^data:image\//i.test(s)) return true;
    if (/^blob:/i.test(s)) return true;
    if (/^\.\.?\//.test(s) || /^\//.test(s)) return true;
    return false;
  }
  function hasUnsafeScheme(path) {
    if (!path || typeof path !== 'string') return false;
    const m = path.trim().match(/^([a-z][a-z0-9+.-]*):/i);
    if (!m) return false;
    return !['http', 'https', 'data', 'blob'].includes(m[1].toLowerCase());
  }

  /**
   * Normalize one raw reference record. Returns { reference } or { error }.
   * Canonical shape:
   * { coverId, galleryAssetId, path, sha256, suggestedMatch: [names],
   *   ownerKind, ownerName, assigned, stolenAt }
   */
  function normalizeReference(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { error: 'reference is not an object' };
    }
    const coverId = cleanString(pick(raw, 'coverId'), 200);
    if (!coverId) return { error: 'missing coverId' };
    if (/[<>"']/.test(coverId) || /[\u0000-\u001F]/.test(coverId)) {
      return { error: `coverId has unsafe characters: ${coverId}` };
    }
    let sha256 = cleanString(pick(raw, 'sha256'), 128);
    if (sha256) {
      sha256 = sha256.toLowerCase().replace(/^sha256:/, '');
      if (!SHA256_RE.test(sha256)) return { error: `invalid sha256 for ${coverId}` };
    }
    const path = cleanString(pick(raw, 'path'), 1000);
    if (path && hasUnsafeScheme(path)) {
      return { error: `unsafe path scheme for ${coverId}` };
    }
    return {
      reference: {
        coverId,
        galleryAssetId: cleanString(pick(raw, 'galleryAssetId'), 200),
        path,
        sha256: sha256 || null,
        suggestedMatch: normalizeSuggested(pick(raw, 'suggestedMatch')),
        ownerKind: normalizeOwnerKind(pick(raw, 'ownerKind')),
        ownerName: cleanString(pick(raw, 'ownerName')),
        assigned: normalizeAssigned(pick(raw, 'assigned')),
        stolenAt: cleanString(pick(raw, 'stolenAt'), 64),
        // Gallery may mark a stolen cover deleted/trashed (Bradley judged
        // the stolen set trash) — carried through so import can drop it
        // gracefully instead of storing a dangling reference.
        status: cleanString(pick(raw, 'status'), 64)?.toLowerCase() || null,
        deleted: raw.deleted === true || raw.trashed === true || raw.isDeleted === true || raw.isTrash === true,
      },
    };
  }

  // A reference is trash/deleted when Gallery says so explicitly, or when
  // it points nowhere (no Gallery asset id and no path — e.g. the stolen
  // asset was deleted). Such references are previewed and skipped on
  // import, never stored: Forge keeps no dangling references.
  function isTrashReference(reference) {
    if (!reference) return true;
    if (reference.deleted === true) return true;
    if (reference.status && /trash|delet|discard|reject|purg/.test(reference.status)) return true;
    return false;
  }
  function hasGalleryTarget(reference) {
    return !!(reference && (reference.galleryAssetId || reference.path));
  }
  function isDanglingReference(reference) {
    return isTrashReference(reference) || !hasGalleryTarget(reference);
  }

  /**
   * Parse + validate a references.json payload (object or JSON string).
   * Tolerant of envelope variations:
   *   { schema: 'anansi-cover-references', version: 1, references: [...] }
   *   { referenceVersion: 1, references: [...] }   (spec draft shape)
   *   { references: [...] } / { refs: [...] } / [ ... ]  (bare)
   * Returns { ok, references, errors, warnings } — never throws.
   */
  function parseReferencesFile(input) {
    const errors = [];
    const warnings = [];
    let data = input;
    if (typeof input === 'string') {
      try { data = JSON.parse(input); }
      catch (e) { return { ok: false, references: [], errors: ['File is not valid JSON.'], warnings }; }
    }
    if (!data || typeof data !== 'object') {
      return { ok: false, references: [], errors: ['References file is empty or not an object.'], warnings };
    }

    let list = null;
    if (Array.isArray(data)) {
      list = data;
      warnings.push('Bare array — no schema/version envelope.');
    } else {
      const schemaName = cleanString(data.schema || data.format || data.kind || data.type, 100);
      if (schemaName && !/cover[-_ ]?references?/i.test(schemaName)) {
        errors.push(`Unrecognised schema "${schemaName}" — expected "${SCHEMA}".`);
      }
      const rawVersion = data.version ?? data.referenceVersion ?? data.schemaVersion ?? null;
      if (rawVersion === null || rawVersion === undefined) {
        warnings.push('No version field — assuming version 1.');
      } else {
        const version = parseInt(String(rawVersion).replace(/^v/i, ''), 10);
        if (!Number.isFinite(version) || version < 1) {
          errors.push(`Unrecognised references version "${rawVersion}".`);
        } else if (version > SCHEMA_VERSION) {
          errors.push(`References version ${version} is newer than this Forge understands (${SCHEMA_VERSION}). Update Forge first.`);
        }
      }
      list = data.references || data.refs || data.items || data.covers || null;
      if (!Array.isArray(list)) {
        errors.push('No references array found in file.');
        list = [];
      }
    }
    if (list.length > MAX_REFERENCES) {
      errors.push(`Too many references (${list.length} > ${MAX_REFERENCES}).`);
      list = list.slice(0, MAX_REFERENCES);
    }

    const references = [];
    list.forEach((raw, i) => {
      const { reference, error } = normalizeReference(raw);
      if (error) errors.push(`Reference ${i + 1}: ${error}`);
      else references.push(reference);
    });
    if (references.length === 0 && errors.length === 0) {
      errors.push('References file contains no references.');
    }
    return { ok: errors.length === 0, references, errors, warnings };
  }

  // --- Hashing ----------------------------------------------------------------

  function dataUrlToBytes(dataUrl) {
    if (typeof dataUrl !== 'string') return null;
    const m = dataUrl.match(/^data:([^,]*),([\s\S]*)$/);
    if (!m) return null;
    const meta = m[1];
    const payload = m[2];
    try {
      if (/;base64$/i.test(meta) || /;base64;/i.test(meta)) {
        const bin = typeof atob === 'function'
          ? atob(payload.replace(/\s/g, ''))
          : Buffer.from(payload, 'base64').toString('binary');
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
      }
      return new TextEncoder().encode(decodeURIComponent(payload));
    } catch (e) {
      return null;
    }
  }

  async function sha256Hex(bytes) {
    const subtle = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto.subtle : null;
    if (!subtle) throw new Error('SHA-256 (crypto.subtle) is not available in this context.');
    const digest = await subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function sha256DataUrl(dataUrl) {
    const bytes = dataUrlToBytes(dataUrl);
    if (!bytes) return null;
    return sha256Hex(bytes);
  }

  // 'match' | 'mismatch' | 'none' (no embedded cover, no reference hash,
  // or the embedded dataUrl cannot be decoded).
  async function verifyHash(reference, embeddedDataUrl) {
    if (!reference || !reference.sha256 || !embeddedDataUrl) return 'none';
    const actual = await sha256DataUrl(embeddedDataUrl);
    if (!actual) return 'none';
    return actual === reference.sha256.toLowerCase() ? 'match' : 'mismatch';
  }

  // --- Matching / preview -------------------------------------------------------

  function baseName(name) {
    return String(name || '').split(' - ')[0].trim();
  }
  const normKey = (s) => String(s || '').trim().toLowerCase();

  /**
   * Classify one reference against the current Vault.
   * context: { projects: [{id,name}], components: [{id,name,lineage}] }
   * Returns { status: 'matched'|'unmatched'|'ambiguous', candidates: [labels] }
   * An exact project-id coverId match is unambiguous by construction.
   * Name-based matches (ownerName / character-name coverId / suggestedMatch)
   * with more than one distinct owner are ambiguous — never guessed.
   */
  function classifyMatch(reference, context) {
    const projects = (context && context.projects) || [];
    const components = (context && context.components) || [];

    const byId = projects.find(p => p && p.id === reference.coverId);
    if (byId) return { status: 'matched', candidates: [`project "${byId.name || byId.id}"`] };

    const names = new Set();
    if (reference.ownerName) names.add(normKey(reference.ownerName));
    if (reference.ownerKind === 'character-name' || reference.ownerKind === 'unknown' || reference.ownerKind === 'orphan') {
      names.add(normKey(reference.coverId));
    }
    for (const s of reference.suggestedMatch || []) names.add(normKey(s));
    names.delete('');

    const candidates = [];
    const seen = new Set();
    const add = (label, key) => { if (!seen.has(key)) { seen.add(key); candidates.push(label); } };
    for (const p of projects) {
      if (p && names.has(normKey(p.name))) add(`project "${p.name}"`, 'project:' + p.id);
    }
    for (const c of components) {
      if (!c) continue;
      if (names.has(normKey(c.name)) || names.has(normKey(baseName(c.name))) || names.has(normKey(c.lineage))) {
        add(`component "${c.name}"`, 'component:' + c.id);
      }
    }
    if (candidates.length === 1) return { status: 'matched', candidates };
    if (candidates.length > 1) return { status: 'ambiguous', candidates };
    return { status: 'unmatched', candidates: [] };
  }

  /**
   * Build the import preview: one row per reference with match status,
   * duplicate flags, and hash verification against the embedded cover.
   * context: { projects, components, covers: [{id, dataUrl}], existingRefs }
   * Duplicate coverIds: first occurrence wins on import, later ones are
   * flagged duplicate and skipped. Duplicate hashes across different
   * coverIds are flagged (same image, several owners) but still import.
   */
  async function buildPreview(references, context) {
    const covers = (context && context.covers) || [];
    const coverById = new Map(covers.filter(c => c && c.id).map(c => [c.id, c]));
    const existingIds = new Set(((context && context.existingRefs) || []).map(r => r && r.coverId));

    const coverIdCounts = new Map();
    const hashCounts = new Map();
    for (const ref of references) {
      coverIdCounts.set(ref.coverId, (coverIdCounts.get(ref.coverId) || 0) + 1);
      if (ref.sha256) hashCounts.set(ref.sha256, (hashCounts.get(ref.sha256) || 0) + 1);
    }

    const seenCoverIds = new Set();
    const rows = [];
    for (const ref of references) {
      const match = classifyMatch(ref, context);
      const embedded = coverById.get(ref.coverId) || null;
      const hashStatus = await verifyHash(ref, embedded ? embedded.dataUrl : null);
      const duplicateCoverId = coverIdCounts.get(ref.coverId) > 1;
      const duplicateHash = !!(ref.sha256 && hashCounts.get(ref.sha256) > 1);
      const trash = isTrashReference(ref);
      const dangling = isDanglingReference(ref);
      const skipOnImport = seenCoverIds.has(ref.coverId) || dangling;
      seenCoverIds.add(ref.coverId);
      rows.push({
        reference: ref,
        matchStatus: match.status,
        candidates: match.candidates,
        hashStatus,
        hasEmbedded: !!embedded,
        embeddedBytes: embedded ? (dataUrlToBytes(embedded.dataUrl)?.length || 0) : 0,
        duplicateCoverId,
        duplicateHash,
        duplicate: duplicateCoverId || duplicateHash,
        alreadyStored: existingIds.has(ref.coverId),
        trash,
        dangling,
        skipOnImport,
        purgeEligible: isPurgeEligible(ref, hashStatus),
      });
    }

    const count = (fn) => rows.filter(fn).length;
    return {
      rows,
      summary: {
        total: rows.length,
        matched: count(r => r.matchStatus === 'matched'),
        unmatched: count(r => r.matchStatus === 'unmatched'),
        ambiguous: count(r => r.matchStatus === 'ambiguous'),
        duplicate: count(r => r.duplicate),
        duplicateCoverId: count(r => r.duplicateCoverId),
        duplicateHash: count(r => r.duplicateHash),
        hashMatch: count(r => r.hashStatus === 'match'),
        hashMismatch: count(r => r.hashStatus === 'mismatch'),
        hashNone: count(r => r.hashStatus === 'none'),
        alreadyStored: count(r => r.alreadyStored),
        trash: count(r => r.trash),
        dangling: count(r => r.dangling),
        importable: count(r => !r.skipOnImport),
        purgeEligible: count(r => r.purgeEligible && !r.skipOnImport),
      },
    };
  }

  // References that will actually be written on IMPORT: first per coverId,
  // and never trash/deleted or target-less (dangling) references.
  function importableReferences(preview) {
    return preview.rows.filter(r => !r.skipOnImport).map(r => r.reference);
  }

  // --- Purge eligibility ---------------------------------------------------------
  // An embedded cover may be purged only when a reference verifiably points
  // at the same image in Gallery: a Gallery asset id or path is present AND
  // the embedded bytes hash-match the reference sha256. Anything else —
  // mismatch, no embedded cover, no hash, no Gallery target — keeps the
  // embedded copy. This is the whole safety contract; do not loosen it.
  function isPurgeEligible(reference, hashStatus) {
    if (!reference) return false;
    if (hashStatus !== 'match') return false;
    if (!reference.sha256 || !SHA256_RE.test(reference.sha256)) return false;
    if (isTrashReference(reference)) return false;
    return hasGalleryTarget(reference);
  }

  /**
   * Purge plan from stored references + current embedded covers.
   * Returns { eligible: [{coverId, bytes, reference}], kept: [...rows],
   *           eligibleBytes, embeddedTotal, embeddedBytes }
   */
  async function buildPurgePlan(references, covers) {
    const coverById = new Map((covers || []).filter(c => c && c.id).map(c => [c.id, c]));
    const refById = new Map();
    for (const ref of references || []) {
      if (ref && ref.coverId && !refById.has(ref.coverId)) refById.set(ref.coverId, ref);
    }
    const eligible = [];
    const kept = [];
    let embeddedBytes = 0;
    for (const cover of covers || []) {
      if (!cover || !cover.id) continue;
      const bytes = dataUrlToBytes(cover.dataUrl)?.length || 0;
      embeddedBytes += bytes;
      const ref = refById.get(cover.id) || null;
      const hashStatus = ref ? await verifyHash(ref, cover.dataUrl) : 'none';
      const row = { coverId: cover.id, bytes, reference: ref, hashStatus };
      if (ref && isPurgeEligible(ref, hashStatus)) eligible.push(row);
      else kept.push({ ...row, reason: !ref ? 'no reference' : hashStatus !== 'match' ? `hash ${hashStatus}` : 'no Gallery asset/path' });
    }
    return {
      eligible,
      kept,
      eligibleBytes: eligible.reduce((n, r) => n + r.bytes, 0),
      embeddedTotal: (covers || []).filter(c => c && c.id).length,
      embeddedBytes,
    };
  }

  /**
   * Trash purge plan — the SEPARATE, deliberate delete-everything-judged-
   * trash path. Unlike verified-reference purge it needs no reference and
   * no hash match: Bradley judged these covers trash, so any embedded
   * cover is selectable. Rows carry reference presence so the UI can warn
   * that trashing also removes that cover's stored reference (no dangling
   * reference left pointing at a deleted cover). Selection itself is UI
   * state; this returns every candidate with its byte size.
   */
  function buildTrashPurgePlan(covers, references) {
    const refById = new Map();
    for (const ref of references || []) {
      if (ref && ref.coverId && !refById.has(ref.coverId)) refById.set(ref.coverId, ref);
    }
    const rows = [];
    for (const cover of covers || []) {
      if (!cover || !cover.id) continue;
      const ref = refById.get(cover.id) || null;
      rows.push({
        coverId: cover.id,
        bytes: dataUrlToBytes(cover.dataUrl)?.length || 0,
        reference: ref,
        hasReference: !!ref,
        ownerName: (ref && ref.ownerName) || null,
      });
    }
    rows.sort((a, b) => b.bytes - a.bytes);
    return {
      rows,
      total: rows.length,
      totalBytes: rows.reduce((n, r) => n + r.bytes, 0),
      withReference: rows.filter(r => r.hasReference).length,
    };
  }

  function trashSelectionSummary(plan, selectedIds) {
    const selected = new Set(selectedIds || []);
    const rows = plan.rows.filter(r => selected.has(r.coverId));
    return {
      count: rows.length,
      bytes: rows.reduce((n, r) => n + r.bytes, 0),
      referencesRemoved: rows.filter(r => r.hasReference).length,
      coverIds: rows.map(r => r.coverId),
    };
  }

  // --- Resolution ------------------------------------------------------------------
  // Gallery reference -> legacy embedded cover -> none. A reference whose
  // path is a Gallery filesystem-relative path cannot be loaded by Forge
  // (the file lives in Gallery's local catalogue, not on the web), so it
  // resolves to a labelled placeholder carrying the path — the cover is
  // known and located, just not displayable here. A URL path displays
  // directly.
  function placeholderDataUrl(label, detail) {
    const title = esc(String(label || 'Cover in Gallery').slice(0, 48));
    const sub = esc(String(detail || '').slice(0, 72));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">`
      + `<rect width="400" height="300" fill="#1f2937"/>`
      + `<rect x="14" y="14" width="372" height="272" fill="none" stroke="#4b5563" stroke-dasharray="6 6"/>`
      + `<text x="200" y="138" fill="#e5e7eb" font-family="sans-serif" font-size="19" text-anchor="middle">🖼 ${title}</text>`
      + (sub ? `<text x="200" y="168" fill="#9ca3af" font-family="monospace" font-size="12" text-anchor="middle">${sub}</text>` : '')
      + `</svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function resolveCover(reference, embeddedDataUrl) {
    if (reference && hasGalleryTarget(reference) && !isTrashReference(reference)) {
      if (isUsableImageSrc(reference.path)) {
        return {
          kind: 'gallery', src: reference.path, displaySrc: reference.path,
          placeholder: false, reference, embedded: embeddedDataUrl || null,
          label: `Gallery cover${reference.path ? ' — ' + reference.path : ''}`,
        };
      }
      return {
        kind: 'gallery', src: null,
        displaySrc: placeholderDataUrl('Cover in Gallery', reference.path || reference.galleryAssetId),
        placeholder: true, reference, embedded: embeddedDataUrl || null,
        label: `Cover stored in Gallery${reference.path ? ' at ' + reference.path : ''} (not displayable in Forge)`,
      };
    }
    if (embeddedDataUrl) {
      return {
        kind: 'embedded', src: embeddedDataUrl, displaySrc: embeddedDataUrl,
        placeholder: false, reference: reference || null, embedded: embeddedDataUrl, label: 'Embedded cover',
      };
    }
    return {
      kind: 'none', src: null,
      displaySrc: placeholderDataUrl('No cover', reference ? reference.coverId : ''),
      placeholder: true, reference: reference || null, embedded: null, label: 'No cover',
    };
  }

  // --- Preview / status rendering (pure HTML strings, escaped) ---------------------

  const MATCH_ICON = { matched: '✅ matched', unmatched: '⚠️ unmatched', ambiguous: '❓ ambiguous' };
  const HASH_ICON = { match: '🔐 hash match', mismatch: '⛔ hash mismatch', none: '➖ no hash check' };

  function previewSummaryText(summary) {
    return `${summary.total} reference(s): ${summary.matched} matched, `
      + `${summary.unmatched} unmatched, ${summary.ambiguous} ambiguous, `
      + `${summary.duplicate} duplicate, ${summary.trash} trash/deleted, `
      + `${summary.dangling} dangling (skipped, never stored), hash ${summary.hashMatch} match / `
      + `${summary.hashMismatch} mismatch / ${summary.hashNone} unchecked, `
      + `${summary.purgeEligible} purge-eligible after import.`;
  }

  function renderPreviewHtml(preview) {
    const rows = preview.rows.map(r => {
      const ref = r.reference;
      const flags = [
        MATCH_ICON[r.matchStatus],
        HASH_ICON[r.hashStatus],
        r.duplicateCoverId ? '♻️ duplicate coverId' : '',
        r.duplicateHash ? '♻️ duplicate image' : '',
        r.alreadyStored ? '↻ already stored (will update)' : '',
        r.skipOnImport ? '⏭ skipped on import' : '',
        ref.assigned === false ? '📌 unassigned in Gallery' : '',
        r.trash ? '🗑️ trash/deleted in Gallery — skipped' : '',
        (!r.trash && r.dangling) ? '🕳️ no Gallery target — dangling, skipped' : '',
        r.purgeEligible ? '🧹 purge-eligible' : '',
      ].filter(Boolean).join(' · ');
      const owner = ref.ownerName || ref.coverId;
      const target = ref.path || ref.galleryAssetId || '(no Gallery target)';
      const candidates = r.candidates.length ? `<br><span style="color:var(--text-secondary);">↳ ${esc(r.candidates.join('; '))}</span>` : '';
      return `<li style="margin:0 0 8px;"><strong>${esc(owner)}</strong> `
        + `<span style="color:var(--text-secondary);">(${esc(ref.ownerKind)}, coverId ${esc(ref.coverId)})</span><br>`
        + `<span style="font-size:.82rem;">${esc(flags)}</span><br>`
        + `<span style="font-size:.82rem;color:var(--text-secondary);">Gallery: ${esc(target)}</span>${candidates}</li>`;
    }).join('');
    return `<p style="margin:8px 0;font-size:.9rem;">${esc(previewSummaryText(preview.summary))}</p>`
      + `<ul style="margin:0;padding-left:18px;max-height:300px;overflow:auto;">${rows}</ul>`;
  }

  function renderPurgePlanHtml(plan) {
    const eligibleRows = plan.eligible.map(r =>
      `<li><strong>${esc(r.reference.ownerName || r.coverId)}</strong> — ${esc(formatBytes(r.bytes))} `
      + `<span style="color:var(--text-secondary);">(${esc(r.reference.path || r.reference.galleryAssetId || '')})</span></li>`).join('');
    return `<p style="margin:8px 0;font-size:.9rem;">${plan.eligible.length} of ${plan.embeddedTotal} embedded cover(s) `
      + `are verified against a Gallery reference and purge-eligible, freeing ≈ ${esc(formatBytes(plan.eligibleBytes))} `
      + `of ${esc(formatBytes(plan.embeddedBytes))} embedded. ${plan.kept.length} cover(s) stay `
      + `(no reference, hash mismatch/unchecked, or no Gallery target).</p>`
      + (plan.eligible.length ? `<ul style="margin:0;padding-left:18px;max-height:220px;overflow:auto;">${eligibleRows}</ul>` : '');
  }

  // Durable status line (persisted by app.js in localStorage).
  function statusText(status, storedCount, embeddedCount) {
    const parts = [`${storedCount} cover reference(s) stored`, `${embeddedCount} embedded cover(s) in Forge`];
    if (status && status.lastImportAt) {
      parts.push(`last import ${status.lastImportAt} (${status.lastImportCount ?? '?'} references)`);
    }
    if (status && status.lastPurgeAt) {
      parts.push(`last purge ${status.lastPurgeAt} (${status.lastPurgeCount ?? '?'} covers, ≈ ${formatBytes(status.lastPurgeBytes || 0)} freed)`);
    }
    if (status && status.lastTrashPurgeAt) {
      parts.push(`last TRASH purge ${status.lastTrashPurgeAt} (${status.lastTrashPurgeCount ?? '?'} covers, ≈ ${formatBytes(status.lastTrashPurgeBytes || 0)} freed, ${status.lastTrashPurgeRefsRemoved ?? 0} reference(s) removed)`);
    }
    if (!status || (!status.lastImportAt && !status.lastPurgeAt && !status.lastTrashPurgeAt)) {
      parts.push('no references imported yet');
    }
    return parts.join(' · ') + '.';
  }

  const api = {
    SCHEMA, SCHEMA_VERSION, MAX_REFERENCES,
    DEFAULT_EXPORT_OPTIONS, normalizeExportOptions,
    normalizeReference, parseReferencesFile,
    dataUrlToBytes, sha256Hex, sha256DataUrl, verifyHash,
    classifyMatch, buildPreview, importableReferences,
    isPurgeEligible, buildPurgePlan, buildTrashPurgePlan, trashSelectionSummary,
    isTrashReference, hasGalleryTarget, isDanglingReference,
    isUsableImageSrc, placeholderDataUrl, resolveCover,
    previewSummaryText, renderPreviewHtml, renderPurgePlanHtml,
    statusText, formatBytes, esc,
  };

  if (typeof window !== 'undefined') window.CoverReferences = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
