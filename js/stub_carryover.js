/**
 * Concept-stub carryover helpers.
 *
 * A stub is a promise that the reason it was created will still be there
 * when it is built. These helpers keep that metadata intact between
 * Mission Control, Stories, and the Vault editor.
 */
(function (root) {
  const ORIGIN_LABELS = {
    forge: 'Forge',
    story: 'Story',
    writer: 'Writer',
    gallery: 'Gallery',
    composer: 'Composer'
  };

  function stubTask(stub) {
    return String(stub?.task || stub?.project || '').trim();
  }

  function stubOriginKind(stub) {
    const kind = String(stub?.originKind || 'forge').trim().toLowerCase();
    return ORIGIN_LABELS[kind] ? kind : 'forge';
  }

  function stubOriginLabel(stub) {
    const explicit = String(stub?.originLabel || '').trim();
    if (explicit) return explicit;
    return ORIGIN_LABELS[stubOriginKind(stub)];
  }

  function buildStubVaultPrefill(stub) {
    const task = stubTask(stub);
    const originKind = stubOriginKind(stub);
    const originLabel = stubOriginLabel(stub);
    const context = [
      `Origin: ${originLabel}`,
      task ? `Task: ${task}` : '',
      stub?.universe ? `Universe: ${stub.universe}` : '',
      stub?.priority ? `Priority: ${stub.priority}` : ''
    ].filter(Boolean);
    const notes = String(stub?.notes || '').trim();
    const content = [
      '## Notes',
      '',
      notes,
      notes ? '' : null,
      'Stub context:',
      ...context
    ].filter(line => line !== null).join('\n').trim();

    return {
      name: stub?.name || '',
      category: stub?.intendedCategory || 'character',
      tags: Array.isArray(stub?.tags) ? [...stub.tags] : [],
      priority: stub?.priority || null,
      content,
      _stubId: stub?.id || null,
      _stubTracker: {
        universe: stub?.universe || '',
        project: task,
        task,
        priority: stub?.priority || null,
        originKind,
        originLabel,
        originStoryId: stub?.originStoryId || null,
        sourceStubId: stub?.id || null
      }
    };
  }

  /**
   * A Story-created stub is a listed Story asset, not a loose note.
   * Its UUID remains the thread through the transition: open stub ->
   * Vault object. Retained stub records carry promotedToVaultId; older
   * builds that deleted the stub can still be reconstructed from the
   * component tracker's sourceStubId + originStoryId provenance.
   */
  function storyStubAssets(records, components, storyId) {
    const byStubId = new Map();
    const componentById = new Map((components || []).map(c => [c.id, c]));

    for (const stub of records || []) {
      if (stub?.assetType !== 'concept_stub' || stub.originStoryId !== storyId) continue;
      const component = stub.promotedToVaultId ? componentById.get(stub.promotedToVaultId) : null;
      byStubId.set(stub.id, {
        id: stub.id,
        name: stub.name || component?.name || 'Unnamed stub',
        intendedCategory: stub.intendedCategory || component?.category || 'character',
        task: stubTask(stub),
        priority: stub.priority || null,
        notes: stub.notes || '',
        status: stub.promotedToVaultId ? 'built' : 'open',
        promotedToVaultId: stub.promotedToVaultId || null,
        promotedAt: stub.promotedAt || null,
        componentName: component?.name || '',
        componentCategory: component?.category || ''
      });
    }

    for (const component of components || []) {
      const tracker = component?.tracker || {};
      if (tracker.originStoryId !== storyId || !tracker.sourceStubId) continue;
      const existing = byStubId.get(tracker.sourceStubId);
      byStubId.set(tracker.sourceStubId, {
        id: tracker.sourceStubId,
        name: existing?.name || component.name || 'Unnamed stub',
        intendedCategory: existing?.intendedCategory || component.category || 'character',
        task: existing?.task || tracker.task || tracker.project || '',
        priority: existing?.priority || tracker.priority || null,
        notes: existing?.notes || '',
        status: 'built',
        promotedToVaultId: component.id,
        promotedAt: existing?.promotedAt || null,
        componentName: component.name || '',
        componentCategory: component.category || ''
      });
    }

    return [...byStubId.values()].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }

  const api = { stubTask, stubOriginKind, stubOriginLabel, buildStubVaultPrefill, storyStubAssets };
  root.AnansiStubCarryover = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
