/**
 * Project-record preservation helpers.
 *
 * A Project is the assembled recipe. Callers often save only the part
 * they changed — an exported card, Bio link, Delphi result, or notes.
 * Saving that partial object must never erase the rest of the recipe.
 */
(function (root) {
  function definedEntries(record) {
    const out = {};
    for (const [key, value] of Object.entries(record || {})) {
      if (value !== undefined) out[key] = value;
    }
    return out;
  }

  function mergeProjectRecord(existing, incoming, options = {}) {
    const now = options.now || new Date().toISOString();
    const prior = existing || {};
    const next = definedEntries(incoming);
    const merged = { ...prior, ...next };

    const rawName = next.name !== undefined ? next.name : prior.name;
    const componentIds = next.componentIds !== undefined ? next.componentIds : prior.componentIds;
    const mappings = next.mappings !== undefined ? next.mappings : prior.mappings;
    const relationships = next.relationships !== undefined ? next.relationships : prior.relationships;
    const compiledCard = next.compiledCard !== undefined ? next.compiledCard : prior.compiledCard;

    return {
      ...merged,
      id: prior.id || next.id || options.id,
      name: String(rawName || 'Unnamed Project').trim() || 'Unnamed Project',
      componentIds: Array.isArray(componentIds) ? componentIds : [],
      mappings: mappings && typeof mappings === 'object' && !Array.isArray(mappings) ? mappings : {},
      relationships: Array.isArray(relationships) ? relationships : [],
      compiledCard: compiledCard || null,
      createdAt: prior.createdAt || next.createdAt || now,
      modifiedAt: now,
      savedAt: now
    };
  }

  const api = { mergeProjectRecord };
  root.AnansiProjectRecord = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
