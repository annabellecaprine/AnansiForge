/**
 * lorebook_receipts.js — pure helpers for lorebook export receipts.
 * The exported lorebook body is not saved; the receipt proves what was
 * exported, from which Project, with which cast/keys/fingerprints.
 */
(() => {
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).sort().forEach(k => { if (value[k] !== undefined) out[k] = canonical(value[k]); });
      return out;
    }
    return value;
  }

  function fingerprint(value) {
    const text = typeof value === 'string' ? value : JSON.stringify(canonical(value));
    let hash = 14695981039346656037n;
    const prime = 1099511628211n;
    for (let i = 0; i < text.length; i++) {
      hash ^= BigInt(text.charCodeAt(i));
      hash = BigInt.asUintN(64, hash * prime);
    }
    return hash.toString(16).padStart(16, '0');
  }

  function shortName(name) {
    return String(name || '').split(' - ')[0].split('/')[0].trim();
  }

  function buildJanitorNote({ name, exportedAt, entries, payloadHash, maxLength = 480 }) {
    const date = new Date(exportedAt);
    const stamp = Number.isNaN(date.getTime()) ? String(exportedAt) : date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    const header = `${name} — ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} — Updated ${stamp} — #${String(payloadHash).slice(0, 8)}`;
    const names = entries.map(e => shortName(e.name)).filter(Boolean);
    let cast = '';
    let included = 0;
    for (const n of names) {
      const next = cast ? `${cast}, ${n}` : n;
      const remaining = names.length - included - 1;
      const suffix = remaining > 0 ? ` +${remaining} more — full manifest in Anansi Studio` : '';
      if ((header + '\n' + next + suffix).length > maxLength) break;
      cast = next;
      included++;
    }
    const remaining = names.length - included;
    if (remaining > 0) cast += `${cast ? ' ' : ''}+${remaining} more — full manifest in Anansi Studio`;
    return cast ? `${header}\n${cast}` : header;
  }

  function compareManifest(receipt, currentEntries) {
    if (!receipt) return { state: 'unknown-legacy', added: [], removed: [], changed: [], keysChanged: [] };
    const before = new Map((receipt.entries || []).map(e => [e.componentId, e]));
    const now = new Map((currentEntries || []).map(e => [e.componentId, e]));
    const added = [...now.keys()].filter(id => !before.has(id));
    const removed = [...before.keys()].filter(id => !now.has(id));
    const changed = [];
    const keysChanged = [];
    for (const [id, entry] of now) {
      const old = before.get(id);
      if (!old) continue;
      if (old.contentHash !== entry.contentHash) changed.push(id);
      if (old.keysHash !== entry.keysHash) keysChanged.push(id);
    }
    const state = added.length || removed.length || changed.length || keysChanged.length
      ? 'stale'
      : (receipt.appliedAt ? 'current-applied' : 'exported-not-applied');
    return { state, added, removed, changed, keysChanged };
  }

  const api = { canonical, fingerprint, shortName, buildJanitorNote, compareManifest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.LorebookReceipts = api;
})();
