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

  const api = { stubTask, stubOriginKind, stubOriginLabel, buildStubVaultPrefill };
  root.AnansiStubCarryover = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
