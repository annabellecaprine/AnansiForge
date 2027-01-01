/**
 * assembler.js - Stage, map, and compile Vault components into a unified SillyTavern card.
 */

(() => {
  // Staged component IDs
  let stagedIds = [];

  // Custom mappings: componentId -> cardField Key
  let mappings = {};

  // Custom content overrides: componentId -> customText
  let contentOverrides = {};

  // Relationships: array of { sourceId, targetId, dynamic }
  let relationships = [];

  // Active project ID (if loading/editing an existing project)
  let activeProjectId = null;

  // Active cover image data URL — only ever a data: URL (embedded cover
  // or a file the user just picked), so PNG export and saveCover never
  // receive a Gallery path/placeholder by mistake.
  let coverDataUrl = null;
  // Last Gallery-reference resolution for display: gallery reference ->
  // legacy embedded cover -> none (see js/cover_references.js). A Gallery
  // filesystem path resolves to a labelled placeholder, not a loadable src.
  let coverResolution = null;

  // Selected Universe ID for export merge
  let selectedUniverseId = null;

  // Delphi assembled card coherence cache
  let assembledDelphiResult = null;
  let isRunningAssembledDelphi = false;
  let projectDirty = false;
  let projectSaving = false;
  let lastProjectSavedAt = null;
  let projectEditRevision = 0;
  let selectedLinkTarget = '';
  let projectEnsembleRefs = [];
  // E6 ensemble assembly settings (UI next slice; compile reads these).
  let projectEnsembleEndpointMode = 'both';
  let projectRelationshipPriority = ['character', 'institution', 'ensemble'];
  let projectEnsembleOverrides = {};
  // E6 slices 3+4 UI state: latest plan for health counts, frozen
  // conflict order (never live re-sort under Bradley), merge drafts.
  let latestEnsemblePlan = null;
  let latestEnsembleNameById = {};
  let frozenConflictKeys = [];
  let ensembleMergeDrafts = {};
  let projectCastMode = 'baked';
  let projectDeliberateExclusions = [];
  let latestLorebookReceipt = null;
  let latestBotReceipt = null;
  let latestBotKeepStored = null;

  // Consumer parity: model-facing component content comes from templateData
  // when present (Notes/Version Tag excluded), legacy content otherwise.
  // Project contentOverrides still win exactly. Universe content is not a
  // component and is never routed through here.
  let _shapeCacheRaw;
  let _shapeCacheState;
  function consumerContent(comp) {
    const C = window.AnansiTemplateConversion;
    if (!C || !comp) return (comp && comp.content) || '';
    let raw = null;
    try { raw = localStorage.getItem(C.SAVED_SHAPE_KEY); } catch (e) { raw = null; }
    if (raw !== _shapeCacheRaw) {
      _shapeCacheRaw = raw;
      _shapeCacheState = C.resolveShapeState(raw).state;
    }
    return C.consumerContent(comp, _shapeCacheState);
  }
  function finalContentFor(id, comp) {
    return contentOverrides[id] !== undefined ? contentOverrides[id] : consumerContent(comp);
  }

  // E6: normalized ensemble settings from a project record (defaults
  // both-endpoints, character/institution/ensemble, no overrides).
  function ensembleSettingsFrom(project) {
    const E = window.AnansiEnsembleAssembly;
    if (E && E.projectEnsembleSettings) return E.projectEnsembleSettings(project || {});
    return { ensembleEndpointMode: 'both', relationshipPriority: ['character', 'institution', 'ensemble'], ensembleOverrides: {} };
  }
  function applyEnsembleSettings(project) {
    const settings = ensembleSettingsFrom(project);
    projectEnsembleEndpointMode = settings.ensembleEndpointMode;
    projectRelationshipPriority = settings.relationshipPriority;
    projectEnsembleOverrides = settings.ensembleOverrides;
    frozenConflictKeys = [];
    ensembleMergeDrafts = {};
  }
  function resetEnsembleSettings() { applyEnsembleSettings(null); }

  // Renamed Relationships heading label from the saved shape, if any.
  function relationshipHeadingLabel() {
    try {
      const templates = _shapeCacheState && _shapeCacheState.templates;
      const character = templates && templates.character;
      const el = character && Array.isArray(character.elements)
        ? character.elements.find(e => e && e.id === 'ACS-CHAR-RELATIONSHIPS') : null;
      return (el && el.label) || 'Relationships';
    } catch (e) { return 'Relationships'; }
  }

  // E6 plan for the current staged cast + attached ensembleRefs.
  // stagedComps: resolved staged records; attachedComps: resolved refs.
  // nameById: id -> display name for block targets.
  function buildEnsemblePlan(stagedComps, attachedComps, nameById) {
    const E = window.AnansiEnsembleAssembly;
    if (!E) return null;
    // Explicit staged Ignore suppresses the same id arriving via refs.
    // A staged ensemble content override wins for its section body while
    // structured members/boxes still drive distribution.
    const ignoredIds = new Set(stagedComps.filter(c => mappings[c.id] === 'ignore').map(c => c.id));
    const stagedInputs = stagedComps
      .filter(c => mappings[c.id] !== 'ignore')
      .map(c => {
        if (!E.isEnsembleCategory(c.category) || contentOverrides[c.id] === undefined) return c;
        const fields = { ...((c.templateData && c.templateData.fields) || {}) };
        Object.keys(fields).forEach(k => {
          if (!/MEMBERS|ASSOCIATED|RELATIONSHIPS/.test(k)) delete fields[k];
        });
        return { ...c, content: contentOverrides[c.id],
          templateData: { ...(c.templateData || {}), fields } };
      });
    const inputs = E.collectEnsembleInputs({
      stagedComponents: stagedInputs,
      attachedComponents: attachedComps.filter(c => !ignoredIds.has(c.id))
    });
    if (!inputs.ensembles.length && !inputs.institutions.length) return null;
    const headingLabel = relationshipHeadingLabel();
    const hasRelationships = {};
    stagedComps.forEach(c => {
      const fields = c.templateData && c.templateData.fields;
      const fieldText = fields && typeof fields['ACS-CHAR-RELATIONSHIPS'] === 'string'
        ? fields['ACS-CHAR-RELATIONSHIPS'].trim() : '';
      hasRelationships[c.id] = Boolean(fieldText) ||
        E.hasRelationshipsSection(finalContentFor(c.id, c), headingLabel);
    });
    const plan = E.planDistribution({
      ensembles: inputs.ensembles,
      institutions: inputs.institutions,
      stagedIds: [...stagedIds],
      endpointMode: projectEnsembleEndpointMode,
      priorityOrder: [...projectRelationshipPriority],
      overrides: projectEnsembleOverrides,
      hasRelationships
    });
    plan._inputs = inputs;
    plan._headingLabel = headingLabel;
    plan._nameForId = id => (nameById && nameById[id]) || id;
    return plan;
  }

  // --- E6 slices 3+4: Ensemble Assembly toggle/priority + Checker ---
  // Approved mockup Dec 31: toggle On = both endpoints, live inject /
  // held-back counts, reorderable relationship order; Checker warn-only
  // with A/B side-by-side, merge-and-edit, project-only resolutions.
  function ensembleInputCount(plan) {
    if (!plan || !plan._inputs) return 0;
    return plan._inputs.ensembles.length + plan._inputs.institutions.length;
  }

  function renderEnsembleAssembly(plan, nameById) {
    const E = window.AnansiEnsembleAssembly;
    const card = document.getElementById('assembler-ensemble-assembly');
    const checker = document.getElementById('assembler-ensemble-checker');
    if (!E || !card || !checker) return;
    latestEnsemblePlan = plan || null;
    latestEnsembleNameById = nameById || {};
    const hasInputs = ensembleInputCount(plan) > 0;
    const summary = E.planSummary(plan);
    const bothOn = projectEnsembleEndpointMode !== 'either';

    const priorityRows = projectRelationshipPriority.map((kind, i) => `
      <div class="e6-priority-row">
        <span>${i + 1} · ${escapeHTML(E.PRIORITY_LABELS[kind] || kind)}</span>
        <span class="e6-priority-arrows">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-e6-priority="${kind}" data-e6-dir="-1"
            aria-label="Move ${escapeHTML(E.PRIORITY_LABELS[kind] || kind)} up" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-e6-priority="${kind}" data-e6-dir="1"
            aria-label="Move ${escapeHTML(E.PRIORITY_LABELS[kind] || kind)} down" ${i === projectRelationshipPriority.length - 1 ? 'disabled' : ''}>↓</button>
        </span>
      </div>`).join('');

    card.innerHTML = `
      <h3>Ensemble Assembly</h3>
      ${hasInputs ? '' : '<p class="card-desc">No ensembles or institutions staged or attached.</p>'}
      <div class="e6-toggle-row">
        <label class="e6-toggle-label" for="e6-endpoint-toggle">
          <input type="checkbox" id="e6-endpoint-toggle" ${bothOn ? 'checked' : ''}>
          <span>Require both members present<br>
          <small style="color:var(--text-secondary);">Off = inject when either endpoint is staged</small></span>
        </label>
        <span class="e6-toggle-state" aria-live="polite">${bothOn ? '● On' : '○ Off'}</span>
      </div>
      <p class="e6-counts" aria-live="polite">${escapeHTML(summary.text)}</p>
      <strong style="font-size:0.92rem;">Relationship order</strong>
      <div class="e6-priority-rows">${priorityRows}</div>`;

    // Never rebuild the Checker under an active merge edit: drafts and
    // frozen order carry it, counts above still update in place.
    const active = document.activeElement;
    if (active && checker.contains(active) && active.classList.contains('e6-merge-text')) return;

    if (!hasInputs) {
      frozenConflictKeys = [];
      checker.innerHTML = `
        <h3>Ensemble Checker</h3>
        <p class="card-desc">No ensembles or institutions staged or attached — nothing to check.</p>`;
      return;
    }

    const ordered = E.orderConflicts(plan.conflicts || [], frozenConflictKeys);
    frozenConflictKeys = ordered.keys;
    const unresolved = ordered.conflicts.filter(c => !c.resolved).length;

    if (!ordered.conflicts.length) {
      checker.innerHTML = `
        <h3>✓ Ensemble Checker</h3>
        <p class="card-desc">✓ No conflicts — no pair appears in two attached ensembles with different text.</p>`;
      return;
    }

    const nameFor = id => latestEnsembleNameById[id] || id;
    const conflictHtml = ordered.conflicts.map(conflict => {
      const key = E.conflictKey(conflict);
      const sources = conflict.sources.map((s, i) => {
        const letter = String.fromCharCode(65 + i);
        const chosen = conflict.resolved && conflict.resolution &&
          (conflict.resolution.choice === s.ensembleId || conflict.resolution.ensembleId === s.ensembleId ||
           conflict.resolution.choice === letter);
        return `
          <div class="e6-conflict-source">
            <strong>${letter} · ${escapeHTML(s.ensembleName)}</strong>
            <p>${escapeHTML(s.text)}</p>
            <button type="button" class="btn btn-secondary btn-sm" data-e6-use="${escapeHTML(s.ensembleId)}"
              data-e6-conflict="${escapeHTML(key)}" aria-pressed="${chosen ? 'true' : 'false'}">Use ${letter}${chosen ? ' ✓' : ''}</button>
          </div>`;
      }).join('');
      const draft = ensembleMergeDrafts[key] !== undefined
        ? ensembleMergeDrafts[key]
        : (conflict.resolved && conflict.resolution && conflict.resolution.choice === 'merged'
          ? conflict.resolution.text : E.mergePrefill(conflict));
      const status = conflict.resolved
        ? `<span>✓ Resolved — using ${escapeHTML(E.resolutionLabel(conflict))}</span>
           <button type="button" class="btn btn-ghost btn-sm" data-e6-clear="${escapeHTML(key)}">Clear resolution</button>`
        : '<span>⚠ Unresolved — neither box injects until you choose</span>';
      return `
        <div class="e6-conflict${conflict.resolved ? ' e6-conflict-resolved' : ''}" data-e6-conflict-row="${escapeHTML(key)}">
          <p style="margin:0;"><strong>${escapeHTML(nameFor(conflict.fromId))} → ${escapeHTML(nameFor(conflict.toId))}</strong>
            appears in ${conflict.sources.length} attached ensembles.</p>
          <p style="margin:6px 0 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">${status}</p>
          <div class="e6-conflict-sources">${sources}</div>
          <div class="e6-merge">
            <label for="e6-merge-${escapeHTML(key)}">Merge and edit</label>
            <textarea id="e6-merge-${escapeHTML(key)}" class="mc-modal-input e6-merge-text" rows="2"
              data-e6-merge="${escapeHTML(key)}">${escapeHTML(draft)}</textarea>
            <button type="button" class="btn btn-secondary btn-sm" data-e6-save-merge="${escapeHTML(key)}">Save merge</button>
          </div>
        </div>`;
    }).join('');

    checker.innerHTML = `
      <h3>${unresolved ? '⚠' : '✓'} Ensemble Checker</h3>
      <p class="card-desc">${unresolved} conflict${unresolved === 1 ? '' : 's'} · warn only, export never blocked</p>
      ${conflictHtml}
      <p class="e6-checker-note">Choice applies to this Project only. Source ensembles are never changed.</p>`;
  }

  function ensembleConflictByKey(key) {
    const E = window.AnansiEnsembleAssembly;
    if (!E || !latestEnsemblePlan) return null;
    return (latestEnsemblePlan.conflicts || []).find(c => E.conflictKey(c) === key) || null;
  }

  function wireEnsembleAssembly() {
    const card = document.getElementById('assembler-ensemble-assembly');
    const checker = document.getElementById('assembler-ensemble-checker');
    const E = window.AnansiEnsembleAssembly;
    if (!E || !card || !checker || card.dataset.e6Wired) return;
    card.dataset.e6Wired = '1';

    card.addEventListener('change', (e) => {
      if (e.target.id !== 'e6-endpoint-toggle') return;
      projectEnsembleEndpointMode = e.target.checked ? 'both' : 'either';
      markProjectDirty();
      updateTokensEstimate();
    });
    card.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-e6-priority]');
      if (!btn || btn.disabled) return;
      projectRelationshipPriority = E.movePriority(
        projectRelationshipPriority, btn.dataset.e6Priority, Number(btn.dataset.e6Dir));
      markProjectDirty();
      updateTokensEstimate();
    });
    checker.addEventListener('input', (e) => {
      if (e.target.classList.contains('e6-merge-text')) {
        ensembleMergeDrafts[e.target.dataset.e6Merge] = e.target.value;
      }
    });
    checker.addEventListener('click', (e) => {
      const useBtn = e.target.closest('[data-e6-use]');
      const mergeBtn = e.target.closest('[data-e6-save-merge]');
      const clearBtn = e.target.closest('[data-e6-clear]');
      if (useBtn) {
        const conflict = ensembleConflictByKey(useBtn.dataset.e6Conflict);
        if (!conflict) return;
        projectEnsembleOverrides = E.applyOverride(
          projectEnsembleOverrides, conflict, { choice: useBtn.dataset.e6Use });
      } else if (mergeBtn) {
        const key = mergeBtn.dataset.e6SaveMerge;
        const conflict = ensembleConflictByKey(key);
        if (!conflict) return;
        const area = checker.querySelector(`[data-e6-merge="${CSS.escape(key)}"]`);
        const textValue = area ? area.value.trim() : '';
        if (!textValue) {
          if (window.showToast) window.showToast('Merged text is empty — nothing saved.', 'error');
          return;
        }
        ensembleMergeDrafts[key] = textValue;
        projectEnsembleOverrides = E.applyOverride(
          projectEnsembleOverrides, conflict, { choice: 'merged', text: textValue });
      } else if (clearBtn) {
        const conflict = ensembleConflictByKey(clearBtn.dataset.e6Clear);
        if (!conflict) return;
        projectEnsembleOverrides = E.applyOverride(projectEnsembleOverrides, conflict, null);
      } else {
        return;
      }
      // Persist via the existing project patch/autosave path; export is
      // never blocked by a Checker state.
      markProjectDirty();
      updateTokensEstimate();
    });
  }

  // Tweak Modal elements
  let tweakModalOverlay;
  let tweakModalTitle;
  let tweakContentArea;
  let btnCloseTweakModal;
  let btnRevertTweak;
  let btnSaveTweak;
  let btnPromoteTweak;
  let currentTweakId = null;

  // DOM Elements
  const assemblerView = document.getElementById('assembler-view');
  const projNameInput = document.getElementById('proj-name');
  const stagedListCanvas = document.getElementById('assembler-staged-list');
  const mappingsContainer = document.getElementById('assembler-mappings-list');
  const relationsContainer = document.getElementById('assembler-relations-list');
  const btnAddRelation = document.getElementById('btn-assembler-add-relation');
  const stagedCountBadge = document.getElementById('assembler-staged-count');
  const totalTokensBadge = document.getElementById('assembler-total-tokens');
  const warningThresholdInput = document.getElementById('warning-threshold-input');

  // Cover Image DOM
  const coverEmpty = document.getElementById('assembler-cover-empty');
  const coverImage = document.getElementById('assembler-cover-image');
  const coverNote = document.getElementById('assembler-cover-note');
  const coverFileInput = document.getElementById('assembler-cover-file-input');

  // Drawer Elements
  const drawerCount = document.getElementById('drawer-count');
  const drawerItemsContainer = document.getElementById('drawer-items');
  const btnStageAssemble = document.getElementById('btn-stage-assemble');

  const TARGET_FIELDS = [
    { key: 'personality', label: 'Personality (Traits / W++)' },
    { key: 'scenario', label: 'Scenario Context (Starting setting)' },
    { key: 'description', label: 'Character Bio' },
    { key: 'first_mes', label: 'Initial Message' },
    { key: 'ignore', label: '❌ Ignore (Do not compile)' }
  ];

  function setProjectSaveStatus(state) {
    const el = document.getElementById('assembler-save-status');
    if (!el) return;
    if (state === 'saving') el.textContent = '● Saving…';
    else if (state === 'dirty') el.textContent = activeProjectId ? '● Unsaved changes' : '● Unsaved Project';
    else if (state === 'error') el.textContent = '⚠ Save failed';
    else {
      const when = lastProjectSavedAt ? new Date(lastProjectSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
      el.textContent = activeProjectId ? `✓ Saved${when ? ' ' + when : ''}` : '○ Not saved yet';
    }
  }

  function currentProjectPatch(compiledCard) {
    const patch = {
      name: projNameInput.value.trim() || 'New Assembled Bot',
      componentIds: [...stagedIds],
      mappings: { ...mappings },
      relationships: relationships.map(r => ({ ...r })),
      contentOverrides: { ...contentOverrides },
      universeId: selectedUniverseId,
      assembledDelphi: assembledDelphiResult,
      originStoryId: selectedLinkTarget.startsWith('story:') ? selectedLinkTarget.slice(6) : null,
      linkedReleaseId: selectedLinkTarget.startsWith('release:') ? selectedLinkTarget.slice(8) : null,
      ensembleRefs: [...projectEnsembleRefs],
      ensembleEndpointMode: projectEnsembleEndpointMode,
      relationshipPriority: [...projectRelationshipPriority],
      ensembleOverrides: JSON.parse(JSON.stringify(projectEnsembleOverrides || {})),
      castMode: projectCastMode,
      deliberateExclusions: [...projectDeliberateExclusions]
    };
    if (compiledCard !== undefined) patch.compiledCard = compiledCard;
    return patch;
  }

  async function syncProjectLinkTarget(projectId, previousTarget = '') {
    await window.ForgeDB.updateProject(projectId, {
      originStoryId: selectedLinkTarget.startsWith('story:') ? selectedLinkTarget.slice(6) : null,
      linkedReleaseId: selectedLinkTarget.startsWith('release:') ? selectedLinkTarget.slice(8) : null
    });
    const targets = new Set([previousTarget, selectedLinkTarget].filter(Boolean));
    for (const target of targets) {
      const [type, id] = target.split(':');
      const rec = await window.ForgeDB.getTrackerRecord(id);
      if (!rec) continue;
      if (target === selectedLinkTarget) {
        if (rec.projectId !== projectId) {
          rec.projectId = projectId;
          await window.ForgeDB.saveTrackerRecord(rec);
        }
      } else if (rec.projectId === projectId) {
        rec.projectId = null;
        await window.ForgeDB.saveTrackerRecord(rec);
      }
    }
  }

  async function saveProjectFromAssembler({ compile = true, quiet = false } = {}) {
    const name = projNameInput.value.trim();
    if (!name) {
      if (window.showToast) window.showToast('Name the Project before saving.', 'error');
      return null;
    }
    if (stagedIds.length === 0) {
      if (window.showToast) window.showToast('Stage at least one component before saving the Project.', 'error');
      return null;
    }
    const savingRevision = projectEditRevision;
    let previousLinkTarget = '';
    if (activeProjectId) {
      const existing = await window.ForgeDB.getProject(activeProjectId);
      if (existing?.originStoryId) previousLinkTarget = `story:${existing.originStoryId}`;
      else if (existing?.linkedReleaseId) previousLinkTarget = `release:${existing.linkedReleaseId}`;
    }
    projectSaving = true;
    setProjectSaveStatus('saving');
    try {
      const card = compile ? await compileCardData() : undefined;
      const patch = currentProjectPatch(card);
      const saved = activeProjectId
        ? await window.ForgeDB.updateProject(activeProjectId, patch)
        : await window.ForgeDB.saveProject(patch);
      activeProjectId = saved.id;
      await syncProjectLinkTarget(saved.id, previousLinkTarget);
      projectDirty = projectEditRevision !== savingRevision;
      lastProjectSavedAt = saved.savedAt || saved.modifiedAt || Date.now();
      setProjectSaveStatus(projectDirty ? 'dirty' : 'saved');
      if (projectDirty) autoSaveProjectRecord();
      if (window.refreshProjectsList) window.refreshProjectsList();
      if (!quiet && window.showToast) window.showToast(`Project "${saved.name}" saved.`, 'success');
      return saved;
    } catch (err) {
      projectDirty = true;
      setProjectSaveStatus('error');
      console.error('Failed to save Project:', err);
      if (window.showToast) window.showToast('Project save failed: ' + err.message, 'error');
      return null;
    } finally {
      projectSaving = false;
    }
  }

  function markProjectDirty() {
    projectEditRevision += 1;
    projectDirty = true;
    setProjectSaveStatus('dirty');
    if (activeProjectId) autoSaveProjectRecord();
  }

  async function duplicateProjectFromAssembler() {
    const source = await saveProjectFromAssembler({ quiet: true });
    if (!source) return;
    try {
      const copy = { ...source };
      delete copy.id;
      delete copy.createdAt;
      delete copy.modifiedAt;
      delete copy.savedAt;
      copy.name = `${source.name} (Copy)`;
      copy.origin = 'duplicate';
      copy.duplicatedFromProjectId = source.id;
      copy.assembledDelphi = null;
      copy.notes = '';
      copy.originStoryId = null;
      copy.linkedReleaseId = null;
      const saved = await window.ForgeDB.saveProject(copy);
      if (coverDataUrl) await window.ForgeDB.saveCover(saved.id, coverDataUrl);
      await openAssemblerScreen(saved.id);
      if (window.refreshProjectsList) window.refreshProjectsList();
      if (window.showToast) window.showToast(`Duplicated as "${saved.name}".`, 'success');
    } catch (err) {
      console.error('Failed to duplicate Project:', err);
      if (window.showToast) window.showToast('Duplicate failed: ' + err.message, 'error');
    }
  }

  function initAssembler() {
    wireEnsembleAssembly();
    btnAddRelation.addEventListener('click', addRelationRow);
    document.getElementById('btn-assembler-bio-builder')?.addEventListener('click', async () => {
      // Save first if this is an unsaved project so the builder has a bot.
      let projectId = activeProjectId;
      if (!projectId) {
        const name = (projNameInput.value || '').trim();
        if (!name) {
          if (typeof showToast === 'function') showToast('Name the project first, or make a new bot in the Bio Builder.', 'error');
          return;
        }
        const saved = await saveProjectFromAssembler({ quiet: true });
        if (!saved) return;
        projectId = saved.id;
      }
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      const mcView = document.getElementById('mission-control-view');
      if (mcView) mcView.style.display = 'block';
      document.getElementById('btn-mission-control')?.classList.add('active');
      await window.MissionControl.openBioBuilder(projectId);
    });

    // Load warning threshold preference from localStorage (default: 4000)
    const storedThreshold = localStorage.getItem('anansi_warning_threshold');
    if (storedThreshold) {
      warningThresholdInput.value = storedThreshold;
    }
    warningThresholdInput.addEventListener('input', () => {
      localStorage.setItem('anansi_warning_threshold', warningThresholdInput.value);
      updateTokensEstimate();
    });

    // Wire assembly exports
    document.getElementById('btn-assembler-export-json').addEventListener('click', exportAsJSON);
    document.getElementById('btn-assembler-export-png').addEventListener('click', exportAsPNG);
    document.getElementById('btn-assembler-export-lorebook').addEventListener('click', exportAsLorebook);
    document.getElementById('btn-assembler-playtest').addEventListener('click', launchSandbox);
    document.getElementById('btn-assembler-schedule-release')?.addEventListener('click', scheduleReleaseFromAssembler);
    document.getElementById('btn-assembler-save-project')?.addEventListener('click', () => saveProjectFromAssembler());
    document.getElementById('btn-assembler-duplicate-project')?.addEventListener('click', duplicateProjectFromAssembler);
    document.getElementById('btn-copy-lorebook-note')?.addEventListener('click', copyLatestLorebookNote);
    document.getElementById('btn-mark-lorebook-applied')?.addEventListener('click', markLatestLorebookApplied);
    document.getElementById('btn-freeze-bot')?.addEventListener('click', freezeBotFromAssembler);
    document.getElementById('btn-keep-bot-stored')?.addEventListener('click', keepBotStored);
    document.getElementById('btn-mark-bot-applied')?.addEventListener('click', markLatestBotApplied);
    document.getElementById('btn-save-after-action')?.addEventListener('click', saveAfterAction);
    projNameInput.addEventListener('input', markProjectDirty);
    document.getElementById('assembler-link-target')?.addEventListener('change', (e) => { selectedLinkTarget = e.target.value || ''; markProjectDirty(); });

    // Sidebar staged count click triggers drawer toggle
    document.getElementById('project-drawer-header').addEventListener('click', toggleDrawer);
    document.getElementById('btn-clear-drawer').addEventListener('click', clearDrawer);
    btnStageAssemble.addEventListener('click', () => openAssemblerScreen(null));
    document.getElementById('btn-drawer-batch-delphi')?.addEventListener('click', () => {
      if (stagedIds.length > 0 && window.DelphiModal?.openBatch) {
        window.DelphiModal.openBatch([...stagedIds], `Staged Components Batch (${stagedIds.length})`);
      }
    });
    document.getElementById('btn-drawer-ensemble-delphi')?.addEventListener('click', () => {
      if (stagedIds.length > 0 && window.DelphiModal?.openEnsemble) {
        // Ensemble rebuild: the drawer path now threads the same real
        // mappings / contentOverrides / mode as the health-check path, so
        // both go through the same correct pre-run instead of the drawer
        // silently dropping them (old code passed no mappings and the
        // pre-run hardcoded mode 'faction').
        window.DelphiModal.openEnsemble({
          componentIds: [...stagedIds],
          mappings: mappings || {},
          relationships: relationships || [],
          contentOverrides: contentOverrides || {},
          mode: 'assembled',
          ensembleName: (projNameInput && projNameInput.value.trim()) || 'Staged Ensemble',
          universeName: selectedUniverseId || '',
          title: `Staged Ensemble (${stagedIds.length} items)`,
          scopeLabel: 'Staged Ensemble',
          projectId: activeProjectId || null,
          setSource: 'assembler'
        });
      }
    });

    // Cover Image selector events
    document.getElementById('btn-assembler-change-cover').addEventListener('click', () => coverFileInput.click());
    coverFileInput.addEventListener('change', handleCoverFileSelect);

    // Universe selector
    const uniSelect = document.getElementById('assembler-universe-select');
    if (uniSelect) {
      uniSelect.addEventListener('change', async (e) => {
        selectedUniverseId = e.target.value || null;
        updateTokensEstimate();
        markProjectDirty();
      });
    }
    document.getElementById('btn-assembler-edit-universe')?.addEventListener('click', () => {
      if (window.MissionControlUniverseModal?.openModal) {
        window.MissionControlUniverseModal.openModal();
      }
    });
    window.addEventListener('universeChanged', () => {
      populateUniverseSelect();
    });

    document.getElementById('assembler-health-status')?.addEventListener('click', async (e) => {
      if (e.target.closest('#btn-delphi-assembled-run')) {
        await handleRunAssembledDelphi();
      } else if (e.target.closest('#btn-delphi-assembled-view')) {
        if (assembledDelphiResult && window.DelphiModal?.openEnsemble) {
          window.DelphiModal.openEnsemble(assembledDelphiResult, handleRunAssembledDelphi);
        }
      }
    });

    // Tweak Modal DOM references
    tweakModalOverlay = document.getElementById('tweak-modal-overlay');
    tweakModalTitle = document.getElementById('tweak-modal-title');
    tweakContentArea = document.getElementById('tweak-content');
    btnCloseTweakModal = document.getElementById('btn-close-tweak-modal');
    btnRevertTweak = document.getElementById('btn-revert-tweak');
    btnSaveTweak = document.getElementById('btn-save-tweak');
    btnPromoteTweak = document.getElementById('btn-promote-tweak');

    // Tweak Modal events
    btnCloseTweakModal.addEventListener('click', closeTweakModal);
    tweakModalOverlay.addEventListener('click', (e) => {
      if (e.target === tweakModalOverlay) closeTweakModal();
    });

    btnSaveTweak.addEventListener('click', async () => {
      if (!currentTweakId) return;
      const text = tweakContentArea.value.trim();
      contentOverrides[currentTweakId] = text;

      closeTweakModal();
      renderAssemblerScreen();
      updateTokensEstimate();
      if (window.showToast) window.showToast('Project tweak saved!', 'success');

      markProjectDirty();
    });

    btnRevertTweak.addEventListener('click', async () => {
      if (!currentTweakId) return;
      delete contentOverrides[currentTweakId];

      closeTweakModal();
      renderAssemblerScreen();
      updateTokensEstimate();
      if (window.showToast) window.showToast('Reverted to default component content.', 'info');

      markProjectDirty();
    });

    btnPromoteTweak.addEventListener('click', async () => {
      if (!currentTweakId) return;
      const text = tweakContentArea.value.trim();
      if (!text) return;

      try {
        const comp = await window.ForgeDB.getComponent(currentTweakId);
        const defaultName = comp ? `${comp.name.split(' - ')[0]} (Scenario Tweak)` : 'Tweaked Component';

        let newName;
        if (typeof showPromptModal === 'function') {
          newName = await showPromptModal({
            title: '📝 Save Tweaked Component',
            message: 'Enter a name to save this tweaked version to your Vault:',
            defaultValue: defaultName,
            okText: 'Save to Vault',
            cancelText: 'Cancel'
          });
        } else {
          newName = prompt('Enter a name to save this tweaked version to your Vault:', defaultName);
        }
        if (!newName || !newName.trim()) return;

        const newComp = {
          name: newName.trim(),
          content: text,
          category: comp ? comp.category : 'character',
          lineage: comp ? comp.lineage : '',
          scenarios: comp ? [...(comp.scenarios || [])] : [],
          tags: comp ? [...comp.tags] : []
        };

        const savedComp = await window.ForgeDB.saveComponent(newComp);
        if (window.refreshVaultList) window.refreshVaultList();
        if (window.showToast) window.showToast(`Saved "${newComp.name}" to Vault!`, 'success');

        const swap = await showConfirmModal({
          title: '🔄 Stage New Component',
          message: `Would you like to stage the new Vault component <strong>"${escapeHTML(newComp.name)}"</strong> in this project, replacing the tweaked version?`,
          okText: 'Stage It',
          cancelText: 'No Thanks'
        });
        if (swap) {
          // Store old mapping value
          const oldMapValue = mappings[currentTweakId];

          // Unstage old
          unstageComponent(currentTweakId);

          // Stage new
          stageComponent(savedComp.id);

          // Apply mapping to new
          mappings[savedComp.id] = oldMapValue || 'personality';

          // Clean up the override
          delete contentOverrides[currentTweakId];

          closeTweakModal();
          renderAssemblerScreen();
          updateTokensEstimate();
          markProjectDirty();
          if (window.showToast) window.showToast(`Staged "${newComp.name}" in place of the tweak!`, 'success');
        } else {
          closeTweakModal();
        }
      } catch (err) {
        console.error(err);
        if (window.showToast) window.showToast('Failed to save component to Vault: ' + err.message, 'error');
      }
    });

    projNameInput.addEventListener('blur', async () => {
      if (activeProjectId && projectDirty) await saveProjectFromAssembler({ quiet: true });
    });

    renderDrawer();
  }

  // --- Staging Area / Drawer Functions ---

  function stageComponent(id) {
    if (stagedIds.includes(id)) {
      if (window.showToast) window.showToast('Item is already staged.', 'info');
      return;
    }
    stagedIds.push(id);

    // Auto-map based on category
    window.ForgeDB.getComponent(id).then(comp => {
      if (comp) {
        if (comp.category === 'character') mappings[id] = 'personality';
        else if (comp.category === 'companion') mappings[id] = 'personality';
        else if (['organization','institution','ensemble'].includes(comp.category)) mappings[id] = 'personality';
        else if (comp.category === 'scenario') mappings[id] = 'scenario';
        else if (comp.category === 'bio') mappings[id] = 'description';
        else if (comp.category === 'initial_message') mappings[id] = 'first_mes';
        else if (comp.category === 'setting' || comp.category === 'rules') mappings[id] = 'scenario';
        else mappings[id] = 'personality';

        renderDrawer();
        if (assemblerView.classList.contains('active')) renderAssemblerScreen();
        markProjectDirty();
        if (window.showToast) window.showToast(`Staged "${comp.name}"`, 'success');
      }
    });
  }

  function unstageComponent(id) {
    stagedIds = stagedIds.filter(x => x !== id);
    delete mappings[id];
    delete contentOverrides[id];
    relationships = relationships.filter(r => r.sourceId !== id && r.targetId !== id);

    renderDrawer();
    markProjectDirty();
    if (assemblerView.classList.contains('active')) {
      renderAssemblerScreen();
    }
  }

  function clearDrawer() {
    stagedIds = [];
    mappings = {};
    contentOverrides = {};
    relationships = [];
    activeProjectId = null;
    assembledDelphiResult = null;
    selectedUniverseId = null;
    selectedLinkTarget = '';
    projectEnsembleRefs = [];
    resetEnsembleSettings();
    projectCastMode = 'baked';
    projectDeliberateExclusions = [];
    projectDirty = false;
    lastProjectSavedAt = null;
    coverDataUrl = null;
    coverResolution = null;
    setProjectSaveStatus('saved');
    renderDrawer();
    if (assemblerView.classList.contains('active')) {
      renderAssemblerScreen();
    }
  }

  function toggleDrawer() {
    const drawer = document.getElementById('project-drawer');
    drawer.classList.toggle('collapsed');
    drawer.classList.toggle('expanded');
  }

  async function renderDrawer() {
    drawerCount.textContent = stagedIds.length;
    drawerItemsContainer.innerHTML = '';

    const btnDrawerBatch = document.getElementById('btn-drawer-batch-delphi');
    const btnDrawerEnsemble = document.getElementById('btn-drawer-ensemble-delphi');

    if (stagedIds.length === 0) {
      btnStageAssemble.disabled = true;
      if (btnDrawerBatch) btnDrawerBatch.disabled = true;
      if (btnDrawerEnsemble) btnDrawerEnsemble.disabled = true;
      return;
    }

    btnStageAssemble.disabled = false;
    if (btnDrawerBatch) btnDrawerBatch.disabled = false;
    if (btnDrawerEnsemble) btnDrawerEnsemble.disabled = false;

    // Batch all component reads in parallel instead of serial awaits
    const components = await Promise.all(stagedIds.map(id => window.ForgeDB.getComponent(id)));

    components.forEach((comp, i) => {
      if (!comp) return;
      const id = stagedIds[i];

      const pill = document.createElement('div');
      pill.className = 'drawer-item-pill';

      const categoryIcon = getCategoryIcon(comp.category);
      pill.innerHTML = `
        <span>${categoryIcon} ${escapeHTML(comp.name)}</span>
        <button class="btn-remove-drawer-item" title="Unstage">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width: 12px; height: 12px;">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      `;

      pill.querySelector('.btn-remove-drawer-item').addEventListener('click', (e) => {
        e.stopPropagation();
        unstageComponent(id);
      });

      drawerItemsContainer.appendChild(pill);
    });
  }

  // --- Cover Image Handlers ---

  function handleCoverFileSelect(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      coverDataUrl = event.target.result;
      coverResolution = null; // explicit user pick wins over any reference
      updateCoverPreview();

      const saved = await saveProjectFromAssembler({ quiet: true });
      if (!saved) {
        if (window.showToast) window.showToast('Cover not saved until the Project can be saved.', 'error');
        return;
      }
      await window.ForgeDB.saveCover(saved.id, coverDataUrl);
      if (window.showToast) window.showToast('Cover saved to Project.', 'success');
    };
    reader.readAsDataURL(file);
  }

  // Apply a ForgeDB.resolveCover result: embedded covers feed coverDataUrl
  // (PNG export/save); Gallery references display (URL) or placeholder
  // (filesystem path) and never overwrite the embedded data.
  function applyCoverResolution(resolution) {
    coverResolution = resolution || null;
    // Display follows resolution order; PNG embed keeps using the legacy
    // embedded copy while it still exists (until verified/trash purge).
    coverDataUrl = (resolution && resolution.embedded) ? resolution.embedded : null;
  }

  function updateCoverPreview() {
    const displaySrc = coverDataUrl || (coverResolution && coverResolution.displaySrc) || null;
    if (displaySrc) {
      coverEmpty.style.display = 'none';
      coverImage.src = displaySrc;
      coverImage.style.display = 'block';
      coverImage.alt = coverResolution ? coverResolution.label : 'Card cover';
      coverImage.title = coverResolution ? coverResolution.label : '';
    } else {
      coverEmpty.style.display = 'flex';
      coverImage.style.display = 'none';
      coverImage.src = '';
    }
    if (coverNote) {
      const showNote = coverResolution && coverResolution.kind === 'gallery';
      coverNote.style.display = showNote ? 'block' : 'none';
      coverNote.textContent = showNote
        ? '🖼️ ' + coverResolution.label + (coverResolution.placeholder
          ? ' — PNG export will use the default grid unless you pick an image.'
          : '')
        : '';
    }
  }

  // --- Staged Component Overrides (Tweaks) ---

  function openTweakModal(id, name, defaultContent) {
    currentTweakId = id;
    tweakModalTitle.textContent = `Tweak "${name.split(' - ')[0]}" for Project`;

    if (contentOverrides[id] !== undefined) {
      tweakContentArea.value = contentOverrides[id];
      btnRevertTweak.style.display = 'inline-flex';
    } else {
      tweakContentArea.value = defaultContent;
      btnRevertTweak.style.display = 'none';
    }

    tweakModalOverlay.classList.remove('hidden');
  }

  function closeTweakModal() {
    tweakModalOverlay.classList.add('hidden');
    currentTweakId = null;
  }

  let _autoSaveTimer = null;
  function autoSaveProjectRecord() {
    if (!activeProjectId) return;
    clearTimeout(_autoSaveTimer);
    _autoSaveTimer = setTimeout(async () => {
      if (!activeProjectId || !projectDirty) return;
      if (projectSaving) { autoSaveProjectRecord(); return; }
      await saveProjectFromAssembler({ quiet: true });
    }, 600);
  }

  // --- Assembler Workspace View ---

  // Compiled-card lookup check (slim/physical-storage ruling): on
  // project open, compare what the stored card was against a freshly
  // regenerated card. Reference-only projects (body in the physical
  // sidecar) offer regeneration; differing bodies are the user's call
  // — update to regenerated or keep stored. The same stored/regenerated
  // pair is only asked about once (decision remembered by hash pair).
  async function checkCompiledCardOnLookup(project) {
    const SE = window.SlimExport;
    if (!SE || !project || !Array.isArray(project.componentIds) || project.componentIds.length === 0) return;
    try {
      const regenerated = await compileCardData();
      const stored = project.compiledCard;
      if (SE.isCompiledCardReference(stored)) {
        const regenHash = await SE.hashValue(regenerated);
        const matches = regenHash === stored.hash;
        const update = await showConfirmModal({
          title: '🗂️ Compiled Card in Physical Storage',
          message: `This project's compiled card body lives in the physical-storage sidecar (reference <code>${escapeHTML(String(stored.hash).slice(0, 19))}…</code>, ${stored.bytes || '?'} bytes).<br><br>` +
            (matches
              ? 'The regenerated card <strong>matches</strong> the stored reference hash. Repopulate the project with the regenerated card?'
              : 'The regenerated card <strong>differs</strong> from the stored reference — components changed since it was assembled, or the sidecar holds a different card. Import the compiled-cards sidecar to see/restore what it was, or repopulate with the regenerated card now?'),
          okText: 'Repopulate (regenerated)',
          cancelText: 'Keep reference'
        });
        if (update) {
          const fresh = await window.ForgeDB.getProject(project.id);
          if (fresh) {
            fresh.compiledCard = regenerated;
            await window.ForgeDB.saveProject(fresh);
            if (window.showToast) window.showToast('Compiled card repopulated from regenerated card.', 'success');
          }
        }
        return;
      }
      const decision = SE.decideRepopulate({ storedCard: stored, regeneratedCard: regenerated });
      if (decision.action !== 'offer-update') return;
      const pairKey = 'anansi_cc_lookup_' + project.id;
      const pairHash = (await SE.hashValue(stored)) + '|' + (await SE.hashValue(regenerated));
      try {
        if (localStorage.getItem(pairKey) === pairHash) return; // already decided for this pair
      } catch (e) { /* storage unavailable; ask anyway */ }
      const update = await showConfirmModal({
        title: '🗂️ Stored Card vs Regenerated',
        message: `The stored compiled card differs from what the components assemble now:<br><br><strong>${escapeHTML(SE.diffSummaryText(decision.diff))}</strong><br><br>Update the stored card to the regenerated one, or keep what it was?`,
        okText: 'Update to regenerated',
        cancelText: 'Keep stored'
      });
      try { localStorage.setItem(pairKey, pairHash); } catch (e) { /* ignore */ }
      if (update) {
        const fresh = await window.ForgeDB.getProject(project.id);
        if (fresh) {
          fresh.compiledCard = regenerated;
          await window.ForgeDB.saveProject(fresh);
          if (window.showToast) window.showToast('Stored compiled card updated to regenerated card.', 'success');
        }
      }
    } catch (err) {
      console.warn('Compiled-card lookup check skipped:', err);
    }
  }

  async function openAssemblerScreen(projectId = null) {
    coverDataUrl = null; // Reset state
    coverResolution = null;
    contentOverrides = {}; // Reset overrides

    if (projectId && typeof projectId === 'string') {
      const project = await window.ForgeDB.getProject(projectId);
      if (project) {
        activeProjectId = project.id;
        stagedIds = [...project.componentIds];
        mappings = { ...project.mappings };
        relationships = [...project.relationships];
        contentOverrides = { ...(project.contentOverrides || {}) };
        selectedUniverseId = project.universeId || null;
        assembledDelphiResult = project.assembledDelphi || null;
        projectEnsembleRefs = [...(project.ensembleRefs || [])];
        applyEnsembleSettings(project);
        projectCastMode = project.castMode || 'baked';
        projectDeliberateExclusions = [...(project.deliberateExclusions || [])];
        selectedLinkTarget = project.originStoryId ? `story:${project.originStoryId}` : (project.linkedReleaseId ? `release:${project.linkedReleaseId}` : '');
        if (!selectedLinkTarget && window.ForgeDB.getAllTrackerRecords) {
          const linked = (await window.ForgeDB.getAllTrackerRecords()).find(r => r.projectId === project.id && ['story','release'].includes(r.assetType));
          if (linked) selectedLinkTarget = `${linked.assetType}:${linked.id}`;
        }
        projectDirty = false;
        lastProjectSavedAt = project.savedAt || project.modifiedAt || null;
        projNameInput.value = project.name;
        setProjectSaveStatus('saved');

        // Resolve cover under project ID: Gallery reference -> embedded -> none
        applyCoverResolution(await window.ForgeDB.resolveCover(project.id));

        await renderAssemblerScreen();
        updateCoverPreview();
        renderDrawer();

        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        assemblerView.classList.add('active');
        // Lookup hook: stored card vs regenerated — user decides.
        checkCompiledCardOnLookup(project);
        return;
      }
    }

    // Default open from Bottom Drawer staging
    activeProjectId = null;
    assembledDelphiResult = null;
    selectedLinkTarget = '';
    projectEnsembleRefs = [];
    resetEnsembleSettings();
    projectCastMode = 'baked';
    projectDeliberateExclusions = [];
    projectDirty = true;
    lastProjectSavedAt = null;
    setProjectSaveStatus('dirty');
    if (stagedIds.length === 0) {
      if (typeof showToast === 'function') {
        showToast('Please stage at least 1 component before assembling.', 'info');
      }
      return;
    }

    // Default project name based on character components
    const characterNames = [];
    let matchedLineage = null;
    for (const id of stagedIds) {
      const comp = await window.ForgeDB.getComponent(id);
      if (comp) {
        if (comp.lineage) matchedLineage = comp.lineage;
        if (comp.category === 'character') {
          const cleanName = comp.name.split(' - ')[0];
          if (!characterNames.includes(cleanName)) {
            characterNames.push(cleanName);
          }
        }
      }
    }

    projNameInput.value = characterNames.length > 0 ? characterNames.join(' & ') : 'New Assembled Bot';

    // Auto-resolve original cover artwork under matched lineage:
    // Gallery reference -> embedded -> none.
    if (matchedLineage) {
      const resolution = await window.ForgeDB.resolveCover(matchedLineage);
      if (resolution && resolution.kind !== 'none') applyCoverResolution(resolution);
    }

    await renderAssemblerScreen();
    updateCoverPreview();

    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    assemblerView.classList.add('active');
  }

  async function populateLinkTargets() {
    const select = document.getElementById('assembler-link-target');
    if (!select || !window.ForgeDB?.getAllTrackerRecords) return;
    try {
      const records = await window.ForgeDB.getAllTrackerRecords();
      const stories = records.filter(r => r.assetType === 'story');
      const releases = records.filter(r => r.assetType === 'release');

      let html = '<option value="">— Link to Story / Release —</option>';
      if (stories.length > 0) {
        html += '<optgroup label="📖 Link to Story">';
        stories.forEach(s => { html += `<option value="story:${escapeHTML(s.id)}">📖 ${escapeHTML(s.name)}</option>`; });
        html += '</optgroup>';
      }
      if (releases.length > 0) {
        html += '<optgroup label="🚀 Link to Release">';
        releases.forEach(r => { html += `<option value="release:${escapeHTML(r.id)}">🚀 ${escapeHTML(r.name)}</option>`; });
        html += '</optgroup>';
      }
      select.innerHTML = html;
      select.value = selectedLinkTarget || '';
    } catch (e) { console.error('Failed to populate Assembler link targets:', e); }
  }

  async function linkProjectToTargetRecord(projectId) {
    const select = document.getElementById('assembler-link-target');
    if (select) selectedLinkTarget = select.value || selectedLinkTarget;
    await syncProjectLinkTarget(projectId);
  }

  async function populateUniverseSelect() {
    const uniSelect = document.getElementById('assembler-universe-select');
    if (!uniSelect || !window.ForgeDB?.getAllUniverses) return;
    try {
      const universes = await window.ForgeDB.getAllUniverses();

      // Auto-detect universe from staged components if none selected
      if (!selectedUniverseId && stagedIds.length > 0) {
        const detectedUnis = new Set();
        for (const id of stagedIds) {
          const comp = await window.ForgeDB.getComponent(id);
          const uVal = comp?.universe || comp?.tracker?.universe;
          if (typeof uVal === 'string' && uVal.trim()) {
            detectedUnis.add(uVal.trim());
          } else if (Array.isArray(uVal)) {
            uVal.forEach(v => { if (typeof v === 'string' && v.trim()) detectedUnis.add(v.trim()); });
          }
        }
        if (detectedUnis.size === 1) {
          selectedUniverseId = Array.from(detectedUnis)[0];
        } else if (detectedUnis.size > 1) {
          // Crossover detected! Default to Mixed if available
          const mixedUni = universes.find(u => u.id === 'mixed' || (u.name || '').toLowerCase() === 'mixed');
          if (mixedUni) selectedUniverseId = mixedUni.id;
        }
      }

      let html = '<option value="">— No Universe —</option>';
      const grouped = {};
      universes.forEach(u => {
        const g = u.genre || 'General';
        if (!grouped[g]) grouped[g] = [];
        grouped[g].push(u);
      });

      Object.keys(grouped).sort().forEach(g => {
        html += `<optgroup label="${escapeHTML(g)}">`;
        grouped[g].forEach(u => {
          const sel = u.id === selectedUniverseId ? 'selected' : '';
          const hasRules = u.content && u.content.trim().length > 0 ? ' 📄' : '';
          html += `<option value="${escapeHTML(u.id)}" ${sel}>${escapeHTML(u.name)}${hasRules}</option>`;
        });
        html += `</optgroup>`;
      });

      uniSelect.innerHTML = html;
    } catch (err) {
      console.error('Failed to populate Universe select:', err);
    }
  }

  async function renderAssemblerScreen() {
    await populateLinkTargets();
    await populateUniverseSelect();
    stagedCountBadge.textContent = stagedIds.length;
    stagedListCanvas.innerHTML = '';
    mappingsContainer.innerHTML = '';

    let totalLength = 0;

    for (const id of stagedIds) {
      const comp = await window.ForgeDB.getComponent(id);
      if (!comp) continue;

      const finalContent = finalContentFor(id, comp);
      totalLength += finalContent.length;

      const sideItem = document.createElement('div');
      sideItem.className = 'assembler-staged-item';
      sideItem.innerHTML = `
        <span>${getCategoryIcon(comp.category)} ${escapeHTML(comp.name)}</span>
        <button class="btn btn-ghost btn-icon btn-sm" title="Remove">&times;</button>
      `;
      sideItem.querySelector('button').addEventListener('click', () => unstageComponent(id));
      stagedListCanvas.appendChild(sideItem);

      const mapRow = document.createElement('div');
      mapRow.className = 'assembler-mapping-row';

      let optionsHtml = '';
      TARGET_FIELDS.forEach(field => {
        const isSelected = mappings[id] === field.key;
        optionsHtml += `<option value="${field.key}" ${isSelected ? 'selected' : ''}>${field.label}</option>`;
      });

      const isCustomized = contentOverrides[id] !== undefined;
      const badgeHtml = isCustomized ? `<span class="badge badge-tweak" style="margin-left: 8px; font-size: 0.65rem; background: var(--accent); color: white; padding: 2px 6px; border-radius: var(--radius-sm);">tweaked</span>` : '';

      mapRow.innerHTML = `
        <div class="assembler-mapping-name">
          <div style="display:flex; align-items:center;">
            ${getCategoryIcon(comp.category)} <strong style="margin-left:4px;">${escapeHTML(comp.name)}</strong>
            ${badgeHtml}
          </div>
          <div style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">
            Size: ${Math.round(finalContent.length / 4)} tokens
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <button class="btn btn-ghost btn-icon btn-sm btn-tweak-comp" title="Tweak text for project">📝</button>
          <select class="assembler-mapping-select">
            ${optionsHtml}
          </select>
        </div>
      `;

      mapRow.querySelector('.btn-tweak-comp').addEventListener('click', () => {
        openTweakModal(id, comp.name, consumerContent(comp));
      });

      mapRow.querySelector('select').addEventListener('change', (e) => {
        mappings[id] = e.target.value;
        updateTokensEstimate();
        markProjectDirty();
      });

      mappingsContainer.appendChild(mapRow);
    }

    totalTokensBadge.textContent = `${Math.round(totalLength / 4)} tokens`;
    refreshLorebookReceiptStatus();
    refreshBotReceiptStatus();
    refreshAfterActionHistory();
    renderRelationships();
    updateTokensEstimate();
  }

  function renderRelationships() {
    relationsContainer.innerHTML = '';

    relationships.forEach((rel, idx) => {
      const row = document.createElement('div');
      row.className = 'relation-row';

      let sourceOptions = '';
      let targetOptions = '';

      stagedIds.forEach(id => {
        window.ForgeDB.getComponent(id).then(comp => {
          if (comp && ['character', 'organization', 'companion'].includes(comp.category)) {
            const cleanName = comp.name.split(' - ')[0];
            const isSrcSelected = rel.sourceId === id;
            const isTgtSelected = rel.targetId === id;

            const srcOpt = `<option value="${id}" ${isSrcSelected ? 'selected' : ''}>${escapeHTML(cleanName)}</option>`;
            const tgtOpt = `<option value="${id}" ${isTgtSelected ? 'selected' : ''}>${escapeHTML(cleanName)}</option>`;

            row.querySelector('.src-select').innerHTML += srcOpt;
            row.querySelector('.tgt-select').innerHTML += tgtOpt;
          }
        });
      });

      row.innerHTML = `
        <div class="relation-row-inner">
          <div class="relation-who-group">
            <label class="relation-label">Who</label>
            <select class="relation-select src-select">
              <option value="">-- character --</option>
            </select>
          </div>
          <span class="relation-arrow">feels/acts toward</span>
          <div class="relation-who-group">
            <label class="relation-label">Whom</label>
            <select class="relation-select tgt-select">
              <option value="">-- character --</option>
              <option value="{{User}}" ${rel.targetId === '{{User}}' ? 'selected' : ''}>{{User}}</option>
            </select>
          </div>
          <div class="relation-dynamic-group">
            <label class="relation-label">Dynamic</label>
            <input type="text" class="relation-text" placeholder='e.g. "rivals but secretly respects", "protective older sister"' value="${escapeHTML(rel.dynamic || '')}">
          </div>
          <button class="btn btn-danger btn-icon btn-sm btn-del-rel" title="Remove">&times;</button>
        </div>
      `;

      row.querySelector('.src-select').addEventListener('change', (e) => {
        rel.sourceId = e.target.value;
        updateTokensEstimate();
        markProjectDirty();
      });
      row.querySelector('.tgt-select').addEventListener('change', (e) => {
        rel.targetId = e.target.value;
        updateTokensEstimate();
        markProjectDirty();
      });
      row.querySelector('.relation-text').addEventListener('input', (e) => {
        rel.dynamic = e.target.value;
        updateTokensEstimate();
        markProjectDirty();
      });
      row.querySelector('.btn-del-rel').addEventListener('click', () => {
        relationships = relationships.filter((_, i) => i !== idx);
        renderRelationships();
        updateTokensEstimate();
        markProjectDirty();
      });

      relationsContainer.appendChild(row);
    });
  }

  function addRelationRow() {
    relationships.push({ sourceId: '', targetId: '', dynamic: '' });
    renderRelationships();
    updateTokensEstimate();
    markProjectDirty();
  }

  function getCategoryIcon(cat) {
    if (cat === 'character') return '🎭';
    if (cat === 'companion') return '🔗';
    if (cat === 'bio') return '📝';
    if (cat === 'initial_message') return '💬';
    if (cat === 'organization') return '🤝';
    if (cat === 'scenario') return '🎬';
    if (cat === 'setting') return '🌍';
    if (cat === 'rules') return '📜';
    return '📦';
  }

  function runHealthCheck(allComponents) {
    const healthContainer = document.getElementById('assembler-health-status');
    if (!healthContainer) return;
    healthContainer.innerHTML = '';

    const checks = [];

    // Count mappings
    const counts = {
      description: 0,
      personality: 0,
      scenario: 0,
      first_mes: 0,
      system_prompt: 0,
      post_history_instructions: 0,
      mes_example: 0
    };

    let totalLength = 0;
    stagedIds.forEach(id => {
      const comp = allComponents.find(c => c.id === id);
      if (comp) {
        const mapVal = mappings[id];
        if (mapVal && mapVal !== 'ignore') {
          counts[mapVal]++;
          const finalContent = finalContentFor(id, comp);
          totalLength += finalContent.length;
        }
      }
    });

    const estTokens = Math.round(totalLength / 4);

    // 1. Critical Check: No Description/Personality (missing character core)
    if (counts.description === 0 && counts.personality === 0) {
      checks.push({
        type: 'critical',
        icon: '⚠️',
        text: 'No component is mapped to Description or Personality. Your bot will compile empty traits.'
      });
    }

    // 2. Warning Check: Missing greeting
    if (counts.first_mes === 0) {
      checks.push({
        type: 'warning',
        icon: '💬',
        text: 'Missing Initial Message. The bot will have no greeting when a new chat starts.'
      });
    }

    // 3. Warning Check: Multiple greetings
    if (counts.first_mes > 1) {
      checks.push({
        type: 'warning',
        icon: '💡',
        text: `${counts.first_mes} components mapped to Initial Message. They will concatenate, creating a disjointed double-greeting.`
      });
    }

    // 4. Warning Check: Multiple Post-History instructions
    if (counts.post_history_instructions > 1) {
      checks.push({
        type: 'warning',
        icon: '💡',
        text: `${counts.post_history_instructions} components mapped to Post-History. This may lead to conflicting LLM guidelines.`
      });
    }

    // 5. Warning Check: Broken Relationship links
    let brokenRelsCount = 0;
    relationships.forEach(rel => {
      const sourceStaged = stagedIds.includes(rel.sourceId);
      const targetStaged = rel.targetId === '{{User}}' || stagedIds.includes(rel.targetId);
      if (rel.dynamic && (!sourceStaged || !targetStaged)) {
        brokenRelsCount++;
      }
    });
    if (brokenRelsCount > 0) {
      checks.push({
        type: 'warning',
        icon: '🔗',
        text: `${brokenRelsCount} relationship links refer to components that are no longer staged in this project.`
      });
    }

    // 5a. Ensemble Checker conflicts — warn only, export never blocked.
    const unresolvedConflicts = latestEnsemblePlan
      ? (latestEnsemblePlan.conflicts || []).filter(c => !c.resolved).length : 0;
    if (unresolvedConflicts > 0) {
      checks.push({
        type: 'warning',
        icon: '⚠️',
        text: `Ensemble Checker: ${unresolvedConflicts} unresolved relationship conflict${unresolvedConflicts === 1 ? '' : 's'} — neither box injects until resolved in the Ensemble Checker card. Export is not blocked.`
      });
    }

    // 5b. Companion checks (Bonded Companion category, spec §3.5) — warnings only.
    // A companion is a Vault component with category 'companion', compiled to
    // Personality like a character. These checks only flag setups the author
    // may not have intended; a deliberately odd setup is never blocked.
    const stagedCompanions = stagedIds
      .map(id => allComponents.find(c => c.id === id))
      .filter(c => c && c.category === 'companion');
    const hostsByCompanion = {};
    stagedCompanions.forEach(comp => {
      // Host indicated by the variant label: "Khaji-Var - Sally" -> host "Sally".
      // A relationship row with this companion as source also indicates a host.
      const labelHost = comp.name.includes(' - ') ? comp.name.split(' - ').slice(1).join(' - ').trim() : '';
      const rel = relationships.find(r => r.sourceId === comp.id);
      const host = labelHost || (rel ? (rel.targetId === '{{User}}' ? '{{User}}' : (allComponents.find(c => c.id === rel.targetId)?.name?.split(' - ')[0] || rel.targetId)) : '');
      hostsByCompanion[comp.id] = host;

      if (!host) {
        checks.push({
          type: 'warning',
          icon: '🔗',
          text: `Companion "${comp.name}" is staged with no host indicated. It will compile as a standalone character.`
        });
      }

      const mapValComp = mappings[comp.id];
      if (mapValComp && mapValComp !== 'personality' && mapValComp !== 'ignore') {
        checks.push({
          type: 'warning',
          icon: '🔗',
          text: `Companion "${comp.name}" is mapped to ${mapValComp}. Companions normally compile to Personality.`
        });
      }

      // A variant (labelled "<Companion> - <Host>") whose Bond & Host
      // Relationship section is missing or empty: the model will have to invent the
      // relationship. An agnostic template (no host in its label) is
      // expected to have blank bonding fields, so it is not flagged.
      if (labelHost) {
        const content = finalContentFor(comp.id, comp);
        const bondMatch = content.match(/##\s*(?:Bond & Host Relationship|Bond Defaults)\s*\n([\s\S]*?)(?=\n##\s|\s*$)/i);
        if (!bondMatch || !bondMatch[1].trim()) {
          checks.push({
            type: 'warning',
            icon: '🔗',
            text: `Companion "${comp.name}" has blank bonding fields. The model will have to invent the relationship.`
          });
        }
      }
    });
    // Multiple companions on the same host — informational only.
    const hostCounts = {};
    Object.values(hostsByCompanion).forEach(h => { if (h) hostCounts[h] = (hostCounts[h] || 0) + 1; });
    Object.entries(hostCounts).forEach(([host, n]) => {
      if (n > 1) {
        checks.push({
          type: 'info',
          icon: '🔗',
          text: `Host "${host}" has ${n} bonded companions.`
        });
      }
    });

    // 6. Warning Check: Crossover Conflict (staged components belong to multiple universes)
    const stagedComps = stagedIds.map(id => allComponents.find(c => c.id === id)).filter(Boolean);
    const stagedUniverses = new Set();
    stagedComps.forEach(comp => {
      const uVal = comp?.universe || comp?.tracker?.universe;
      if (typeof uVal === 'string' && uVal.trim()) {
        stagedUniverses.add(uVal.trim());
      } else if (Array.isArray(uVal)) {
        uVal.forEach(v => { if (typeof v === 'string' && v.trim()) stagedUniverses.add(v.trim()); });
      }
    });
    if (stagedUniverses.size > 1) {
      const uniListStr = Array.from(stagedUniverses).join(', ');
      let activeUniName = selectedUniverseId || 'None';
      if (selectedUniverseId && window.MissionControlUniverseModal?.getUniversesList) {
        const uList = window.MissionControlUniverseModal.getUniversesList();
        const foundU = (uList || []).find(u => u.id === selectedUniverseId || u.name?.toLowerCase() === selectedUniverseId.toLowerCase());
        if (foundU) activeUniName = foundU.name;
      }
      checks.push({
        type: 'warning',
        icon: '🌐',
        text: `Crossover Conflict: Staged components span multiple universes (${escapeHTML(uniListStr)}). Prompt is compiling under rules of "${escapeHTML(activeUniName)}".`
      });
    }

    // 6. Token Budget warning
    const thresholdVal = parseInt(warningThresholdInput.value, 10) || 4000;
    if (estTokens > thresholdVal) {
      checks.push({
        type: 'info',
        icon: '⚡',
        text: `Compiled card size is ${estTokens} tokens (exceeds warning threshold of ${thresholdVal} tokens).`
      });
    }

    // Render checks
    if (checks.length === 0) {
      const successDiv = document.createElement('div');
      successDiv.className = 'health-item success';
      successDiv.innerHTML = `
        <span class="health-item-icon">✅</span>
        <span class="health-item-text">All checks passed! Bot compiles successfully.</span>
      `;
      healthContainer.appendChild(successDiv);
    } else {
      checks.forEach(chk => {
        const div = document.createElement('div');
        div.className = `health-item ${chk.type}`;
        div.innerHTML = `
          <span class="health-item-icon">${chk.icon}</span>
          <span class="health-item-text">${chk.text}</span>
        `;
        healthContainer.appendChild(div);
      });
    }

    // --- Delphi: Assembled Coherence Block ---
    const delphiSection = document.createElement('div');
    delphiSection.className = 'assembler-delphi-block';
    delphiSection.style.cssText = 'margin-top: 14px; padding-top: 12px; border-top: 1px dashed var(--border-color);';

    // Header row
    const headerRow = document.createElement('div');
    headerRow.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:10px;';
    const hasEnsembleReport = !!(assembledDelphiResult && !assembledDelphiResult.error && (assembledDelphiResult.report || assembledDelphiResult.flags));
    headerRow.innerHTML = `
      <div style="font-size:0.85rem; font-weight:700; color:var(--text-primary); display:flex; align-items:center; gap:6px;">
        <span>🔮</span> Delphi — Ensemble &amp; Assembled Coherence
      </div>
      <div style="display:flex; gap:6px; align-items:center;">
        ${hasEnsembleReport ? `
          <button class="btn btn-secondary btn-sm" id="btn-delphi-assembled-view" style="font-size:0.75rem; padding:4px 10px; border-color:rgba(168,85,247,0.45); color:#d8b4fe;">
            🔮 View Full Report
          </button>` : ''}
        <button class="btn btn-secondary btn-sm" id="btn-delphi-assembled-run" ${stagedIds.length === 0 || isRunningAssembledDelphi ? 'disabled' : ''} style="font-size:0.75rem; padding:4px 10px;">
          ${isRunningAssembledDelphi ? 'Running…' : '▶ Run on assembled card'}
        </button>
      </div>
    `;
    delphiSection.appendChild(headerRow);

    // Staged Component Status Chips
    const chipsRow = document.createElement('div');
    chipsRow.className = 'assembler-delphi-chips';
    chipsRow.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;';

    stagedIds.forEach(id => {
      const comp = allComponents.find(c => c.id === id);
      if (comp) {
        const v = comp.delphi?.verdict;
        let dotColor = '#6b7280';
        let vText = 'not run';
        if (v === 'READY') { dotColor = '#22c55e'; vText = 'READY'; }
        else if (v === 'NEEDS WORK') { dotColor = '#f59e0b'; vText = 'NEEDS WORK'; }
        else if (v === 'FAIL') { dotColor = '#ef4444'; vText = 'FAIL'; }

        const chip = document.createElement('span');
        chip.className = 'delphi-staged-chip';
        chip.style.cssText = 'display:inline-flex; align-items:center; gap:5px; font-size:0.72rem; padding:2px 8px; border-radius:12px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:var(--text-secondary);';
        chip.innerHTML = `<span style="width:6px; height:6px; border-radius:50%; background:${dotColor}; display:inline-block;"></span><span style="font-weight:500; color:var(--text-primary);">${escapeHTML(comp.name)}</span> <span style="font-size:0.68rem; opacity:0.8;">· ${vText}</span>`;
        chipsRow.appendChild(chip);
      }
    });

    if (stagedIds.length === 0) {
      chipsRow.innerHTML = '<span style="font-size:0.75rem; color:var(--text-muted); font-style:italic;">No components staged yet.</span>';
    }
    delphiSection.appendChild(chipsRow);

    // Render Assembled Delphi Flags & Coverage Status (if available)
    if (assembledDelphiResult) {
      if (assembledDelphiResult.error) {
        const errDiv = document.createElement('div');
        errDiv.className = 'health-item warning';
        errDiv.innerHTML = `
          <span class="health-item-icon">⚠️</span>
          <span class="health-item-text">Delphi run failed: ${escapeHTML(assembledDelphiResult.error)}</span>
        `;
        delphiSection.appendChild(errDiv);
      } else {
        // Coverage status pill if coverage manifest exists
        if (assembledDelphiResult.coverage) {
          const cov = assembledDelphiResult.coverage;
          const covDiv = document.createElement('div');
          covDiv.style.cssText = 'font-size:0.74rem; margin-bottom:8px; padding:4px 8px; border-radius:4px; ' +
            (cov.status === 'partial'
              ? 'background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#fbbf24;'
              : 'background:rgba(34,197,94,0.08); border:1px solid rgba(34,197,94,0.25); color:#86efac;');
          covDiv.innerHTML = cov.status === 'partial'
            ? `⚠️ <strong>Partial Ensemble Coverage:</strong> ${(cov.included || []).length} full, ${(cov.truncated || []).length} truncated, ${(cov.omitted || []).length} omitted (context budget limit)`
            : `✓ <strong>Full Ensemble Coverage:</strong> All ${(cov.included || []).length} active components examined`;
          delphiSection.appendChild(covDiv);
        }

        const flags = Array.isArray(assembledDelphiResult.flags) ? assembledDelphiResult.flags : [];
        const spotCount = Array.isArray(assembledDelphiResult.spotlightRisks) ? assembledDelphiResult.spotlightRisks.length : 0;
        const voiceCount = Array.isArray(assembledDelphiResult.voiceOverlaps) ? assembledDelphiResult.voiceOverlaps.length : 0;

        if (flags.length > 0 || spotCount > 0 || voiceCount > 0) {
          flags.forEach(flag => {
            const div = document.createElement('div');
            const isCrit = flag.severity === 'critical';
            div.className = `health-item ${isCrit ? 'critical' : 'warning'}`;
            const compsStr = flag.components && flag.components.length > 0 ? ` [${flag.components.map(c => escapeHTML(c)).join(', ')}]` : '';
            div.innerHTML = `
              <span class="health-item-icon">${isCrit ? '🛑' : '⚠️'}</span>
              <span class="health-item-text"><strong>${escapeHTML(flag.summary)}</strong>${compsStr} — ${escapeHTML(flag.suggestion)}</span>
            `;
            delphiSection.appendChild(div);
          });
          if (spotCount > 0 || voiceCount > 0) {
            const metaDiv = document.createElement('div');
            metaDiv.className = 'health-item info';
            metaDiv.innerHTML = `
              <span class="health-item-icon">🎭</span>
              <span class="health-item-text">${spotCount} Spotlight Competition Risk${spotCount === 1 ? '' : 's'} · ${voiceCount} Voice Overlap${voiceCount === 1 ? '' : 's'} identified — click <strong>View Full Report</strong> for details.</span>
            `;
            delphiSection.appendChild(metaDiv);
          }
        } else {
          const passDiv = document.createElement('div');
          passDiv.className = 'health-item success';
          passDiv.innerHTML = `
            <span class="health-item-icon">🔮</span>
            <span class="health-item-text">Assembled coherence passed! No cross-component contradictions detected.</span>
          `;
          delphiSection.appendChild(passDiv);
        }
      }
    }

    healthContainer.appendChild(delphiSection);
  }

  async function handleRunAssembledDelphi() {
    if (isRunningAssembledDelphi) return null;
    if (stagedIds.length === 0) {
      if (window.showToast) window.showToast('Please stage components before running Delphi.', 'info');
      return null;
    }

    isRunningAssembledDelphi = true;
    updateTokensEstimate();

    try {
      const allComponents = await window.ForgeDB.getAllComponents();
      const stagedComponents = stagedIds.map(id => allComponents.find(c => c.id === id)).filter(Boolean);

      const payload = {
        stagedComponents,
        mappings,
        relationships,
        contentOverrides,
        mode: 'assembled',
        ensembleName: (projNameInput && projNameInput.value.trim()) || 'Assembled Card',
        universeName: selectedUniverseId || ''
      };

      if (!window.Delphi || !window.Delphi.diagnoseAssembled) {
        throw new Error('Delphi service is not loaded.');
      }

      const res = await window.Delphi.diagnoseAssembled(payload);
      assembledDelphiResult = {
        schemaVersion: 2,
        runId: res.runId,
        mode: res.mode || 'assembled',
        ensembleName: res.ensembleName,
        universeName: res.universeName,
        report: res.report,
        flags: res.flags,
        spotlightRisks: res.spotlightRisks || [],
        voiceOverlaps: res.voiceOverlaps || [],
        convergenceRisks: res.convergenceRisks || [],
        resolvedByContext: res.resolvedByContext || [],
        coverage: res.coverage || null,
        perComponent: res.perComponent || [],
        timestamp: res.timestamp,
        model: res.model,
        provider: res.provider
      };

      // D3: record the run in the lightweight Ensemble store (never on
      // comp.delphi). The p.assembledDelphi save above is unchanged.
      if (window.DelphiModal && typeof window.DelphiModal.saveEnsembleRunRecord === 'function') {
        await window.DelphiModal.saveEnsembleRunRecord(res, {
          setSource: 'assembler',
          projectId: activeProjectId || null,
          extraIds: [],
          componentIds: stagedComponents.map(c => c.id),
          gateChoice: null,
          mode: res.mode || 'assembled',
          title: res.ensembleName || 'Assembled Card'
        });
      }

      if (activeProjectId) {
        try {
          await window.ForgeDB.updateProject(activeProjectId, {
            assembledDelphi: assembledDelphiResult,
            universeId: selectedUniverseId
          });
          projectDirty = false;
          lastProjectSavedAt = Date.now();
          setProjectSaveStatus('saved');
        } catch (saveErr) {
          console.warn('Could not persist assembledDelphi to project:', saveErr);
          if (window.showToast) window.showToast('Delphi finished, but saving its notes to the Project failed.', 'error');
        }
      }

      if (window.showToast) {
        const flagCount = res.flags ? res.flags.length : 0;
        window.showToast(`Delphi ensemble audit complete (${flagCount} flag${flagCount === 1 ? '' : 's'})`, flagCount > 0 ? 'warning' : 'success');
      }
      return assembledDelphiResult;
    } catch (err) {
      console.error('Delphi assembled diagnostic failed:', err);
      assembledDelphiResult = {
        error: err.message || 'Diagnostic failed',
        flags: []
      };
      if (window.showToast) window.showToast(`Delphi run failed: ${err.message}`, 'error');
      return null;
    } finally {
      isRunningAssembledDelphi = false;
      const all = await window.ForgeDB.getAllComponents();
      runHealthCheck(all);
    }
  }

  function updateTokensEstimate() {
    window.ForgeDB.getAllComponents().then(all => {
      const E = window.AnansiEnsembleAssembly;
      let totalLength = 0;
      const stagedComps = stagedIds.map(id => all.find(x => x.id === id)).filter(Boolean);
      stagedIds.forEach(id => {
        if (mappings[id] !== 'ignore') {
          const comp = all.find(x => x.id === id);
          // Staged ensembles/institutions compile as planner sections +
          // distributed blocks, not whole consumer content (counted below).
          if (comp && !(E && E.isEnsembleCategory(comp.category))) {
            const finalContent = finalContentFor(id, comp);
            totalLength += finalContent.length;
          }
        }
      });
      // E6: planned injection + wrapped sections count toward tokens,
      // including attached-but-unstaged ensembles/institutions.
      if (E) {
        const attachedComps = projectEnsembleRefs
          .map(id => all.find(x => x.id === id)).filter(Boolean);
        const nameById = {};
        all.forEach(c => { nameById[c.id] = c.name.split(' - ')[0]; });
        const plan = buildEnsemblePlan(stagedComps, attachedComps, nameById);
        if (plan) totalLength += E.plannedTextLength(plan, plan._nameForId);
        // E6 UI refresh rides this existing stage/attach/settings path.
        renderEnsembleAssembly(plan, nameById);
      }
      totalTokensBadge.textContent = `${Math.round(totalLength / 4)} tokens`;
      runHealthCheck(all);
    });
  }

  // --- Stitched Card Compilation ---

  function injectComponentRelationships(comp, rels) {
    // comp.content here is already consumer-resolved by compileCardData
    // (override > templateData generated > legacy); do not re-resolve, or
    // a project override would be overwritten by templateData.
    if (!rels || rels.length === 0) return (comp.content || '').trim();
    let rawText = (comp.content || '').trim();
    const hasW22 = /\[character\(/i.test(rawText);
    const isW22 = hasW22 || rawText.startsWith('[') || rawText.includes('(');

    if (isW22) {
      const relationsLines = rels.map(r => `Relationship("${r.target}"="${r.description}")`).join('\n');
      if (rawText.endsWith('}]')) {
        return rawText.slice(0, -2).trim() + '\n' + relationsLines + '\n}]';
      } else if (rawText.endsWith(']')) {
        return rawText.slice(0, -1).trim() + '\n' + relationsLines + '\n]';
      } else {
        return rawText + '\n' + relationsLines;
      }
    } else {
      const relationsText = '\n\nRelationships:\n' + rels.map(r => `- Toward ${r.target}: ${r.description}`).join('\n');
      return rawText + relationsText;
    }
  }

  async function compileCardData() {
    const projName = projNameInput.value.trim() || 'Compiled Bot';

    const fields = {
      description: [],
      personality: [],
      scenario: [],
      first_mes: [],
      system_prompt: [],
      post_history_instructions: [],
      mes_example: []
    };

    const tagsSet = new Set();
    const E = window.AnansiEnsembleAssembly;
    const stagedComps = [];
    const nameById = {};

    for (const id of stagedIds) {
      const comp = await window.ForgeDB.getComponent(id);
      if (!comp) continue;
      stagedComps.push(comp);
      nameById[comp.id] = comp.name.split(' - ')[0];

      const finalComp = { ...comp };
      // Override wins exactly; otherwise consumer content (templateData
      // generated, legacy fallback). Relationship injection below reads
      // finalComp.content, so it inherits this resolution.
      finalComp.content = finalContentFor(id, comp);

      const targetField = mappings[id];
      // E6: staged ensembles/institutions no longer compile whole consumer
      // content; the planner emits their wrapped section + distribution.
      const isEnsemble = E && E.isEnsembleCategory(comp.category);
      if (targetField && targetField !== 'ignore' && !isEnsemble) {
        fields[targetField].push(finalComp);
      }

      if (Array.isArray(comp.tags)) {
        comp.tags.forEach(t => tagsSet.add(t));
      }
    }

    // E6: attached ensembleRefs resolve even when unstaged; staged +
    // attached dedupe by id inside collectEnsembleInputs. Unresolved
    // conflict pairs inject nothing; export is never blocked.
    const attachedComps = [];
    for (const refId of projectEnsembleRefs) {
      const comp = await window.ForgeDB.getComponent(refId);
      if (comp) {
        attachedComps.push(comp);
        nameById[comp.id] = comp.name.split(' - ')[0];
        if (Array.isArray(comp.tags)) comp.tags.forEach(t => tagsSet.add(t));
      }
    }
    const ensemblePlan = buildEnsemblePlan(stagedComps, attachedComps, nameById);
    if (ensemblePlan) {
      // Block targets may be unstaged (either-endpoint mode): resolve names.
      const missing = new Set();
      Object.values(ensemblePlan.perMember).forEach(entry => {
        entry.blocks.forEach(b => { if (b.toId && !nameById[b.toId]) missing.add(b.toId); });
      });
      for (const targetId of missing) {
        const comp = await window.ForgeDB.getComponent(targetId);
        if (comp) nameById[targetId] = comp.name.split(' - ')[0];
      }
    }

    // Process relationships
    const relsBySource = {};
    for (const rel of relationships) {
      if (rel.sourceId && rel.targetId && rel.dynamic.trim()) {
        let tgtName = '';
        if (rel.targetId === '{{User}}') {
          tgtName = '{{User}}';
        } else {
          const tgtComp = await window.ForgeDB.getComponent(rel.targetId);
          if (tgtComp) {
            tgtName = tgtComp.name.split(' - ')[0];
          }
        }

        if (tgtName) {
          if (!relsBySource[rel.sourceId]) {
            relsBySource[rel.sourceId] = [];
          }
          relsBySource[rel.sourceId].push({ target: tgtName, description: rel.dynamic.trim() });
        }
      }
    }

    const descriptionText = fields.description.map(c => {
      return `### ${c.name.split(' - ')[0]}\n${(c.content || '').trim()}`;
    }).join('\n\n');

    const personalityParts = fields.personality.map(c => {
      // E6 distributed blocks first (inside Relationships section, Raw
      // fallback at end); manual Cast Relationships rows after them.
      let distributed = (c.content || '').trim();
      if (E && ensemblePlan && ensemblePlan.perMember[c.id]) {
        distributed = E.appendDistributedBlocks(distributed, ensemblePlan.perMember[c.id].blocks, {
          headingLabel: ensemblePlan._headingLabel,
          nameForId: ensemblePlan._nameForId
        });
      }
      const cleanContent = injectComponentRelationships({ ...c, content: distributed }, relsBySource[c.id]);
      const hasW22 = /\[character\(/i.test(cleanContent);
      const cleanName = c.name.split(' - ')[0];
      if (hasW22) {
        return cleanContent;
      } else {
        return `[character("${cleanName}")\n{\n${cleanContent}\n}]`;
      }
    });
    // E6 wrapped ensemble/institution sections join personality after cast.
    if (ensemblePlan) {
      ensemblePlan.ensembleSections.forEach(section => personalityParts.push(section.wrapped));
    }
    const personalityText = personalityParts.join('\n\n');

    const scenarioText = fields.scenario.map(c => (c.content || '').trim()).join('\n\n');
    let finalScenarioText = scenarioText;
    if (selectedUniverseId && window.ForgeDB?.getUniverse) {
      const uni = await window.ForgeDB.getUniverse(selectedUniverseId);
      if (uni && uni.content && uni.content.trim()) {
        let uniRules = uni.content.trim();
        // #3: drop a leftover template placeholder line ("Universe Name: ...")
        // from briefs written before the template fix, so it never reaches
        // a live card. Only the first line is stripped.
        const uniLines = uniRules.split('\n');
        if (/^Universe Name:/i.test((uniLines[0] || '').trim())) uniLines.shift();
        uniRules = uniLines.join('\n').trim();
        if (uniRules) {
          finalScenarioText = scenarioText
            ? `${uniRules}\n\n${scenarioText}`
            : uniRules;
        }
      }
    }

    const firstMesText = fields.first_mes.map(c => (c.content || '').trim()).join('\n\n');

    return {
      spec: 'chara_card_v2',
      spec_version: '2.0',
      data: {
        name: projName,
        description: descriptionText,
        personality: personalityText,
        scenario: finalScenarioText,
        first_mes: firstMesText,
        mes_example: '',
        creator_notes: 'Assembled inside Anansi Forge',
        system_prompt: '',
        post_history_instructions: '',
        alternate_greetings: [],
        tags: Array.from(tagsSet),
        creator: 'Anansi Forge',
        character_version: '1.0',
        extensions: {
          anansi_forge: {
            stagedComponentIds: stagedIds,
            mappings: mappings,
            relationships: relationships,
            universeId: selectedUniverseId,
            ensembleRefs: [...projectEnsembleRefs],
            ensembleEndpointMode: projectEnsembleEndpointMode,
            relationshipPriority: [...projectRelationshipPriority],
            ensembleOverrides: JSON.parse(JSON.stringify(projectEnsembleOverrides || {})),
            ensembleAssembly: ensemblePlan ? {
              counts: ensemblePlan.counts,
              conflicts: ensemblePlan.conflicts,
              heldBack: ensemblePlan.heldBack
            } : null
          }
        }
      }
    };
  }

  // --- Actions / Exports ---

  async function exportAsJSON() {
    try {
      const card = await compileCardData();

      const projectRecord = {
        id: activeProjectId || window.ForgeDB.generateId(),
        name: card.data.name,
        componentIds: stagedIds,
        mappings: mappings,
        relationships: relationships,
        contentOverrides: contentOverrides,
        universeId: selectedUniverseId,
        ensembleRefs: [...projectEnsembleRefs],
        ensembleEndpointMode: projectEnsembleEndpointMode,
        relationshipPriority: [...projectRelationshipPriority],
        ensembleOverrides: JSON.parse(JSON.stringify(projectEnsembleOverrides || {})),
        assembledDelphi: assembledDelphiResult,
        compiledCard: card
      };
      const savedProj = await window.ForgeDB.saveProject(projectRecord);
      activeProjectId = savedProj.id;
      await linkProjectToTargetRecord(savedProj.id);

      // Save cover to library if available
      if (coverDataUrl) {
        await window.ForgeDB.saveCover(projectRecord.id, coverDataUrl);
      }

      if (window.refreshProjectsList) window.refreshProjectsList();

      const blob = new Blob([JSON.stringify(card, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = `${card.data.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_card.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      if (window.showToast) window.showToast('JSON character card downloaded and project saved.', 'success');
    } catch (err) {
      console.error(err);
      if (window.showToast) window.showToast('Failed to compile card JSON', 'error');
    }
  }

  async function exportAsPNG() {
    try {
      const card = await compileCardData();

      const projectRecord = {
        id: activeProjectId || window.ForgeDB.generateId(),
        name: card.data.name,
        componentIds: stagedIds,
        mappings: mappings,
        relationships: relationships,
        contentOverrides: contentOverrides,
        universeId: selectedUniverseId,
        assembledDelphi: assembledDelphiResult,
        compiledCard: card
      };
      const savedProj = await window.ForgeDB.saveProject(projectRecord);
      activeProjectId = savedProj.id;
      await linkProjectToTargetRecord(savedProj.id);

      // Save cover to library if available
      if (coverDataUrl) {
        await window.ForgeDB.saveCover(projectRecord.id, coverDataUrl);
      }

      if (window.refreshProjectsList) window.refreshProjectsList();

      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 600;
      const ctx = canvas.getContext('2d');

      const drawCanvasContent = (ctx, callback) => {
        if (coverDataUrl) {
          const img = new Image();
          img.onload = () => {
            // Draw custom cover scaled to cover canvas (object-fit: cover)
            const scale = Math.max(400 / img.width, 600 / img.height);
            const x = (400 - img.width * scale) / 2;
            const y = (600 - img.height * scale) / 2;
            ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
            callback();
          };
          img.onerror = () => {
            drawFallbackGrid(ctx);
            callback();
          };
          img.src = coverDataUrl;
        } else {
          drawFallbackGrid(ctx);
          callback();
        }
      };

      const drawFallbackGrid = (ctx) => {
        const grad = ctx.createLinearGradient(0, 0, 0, 600);
        grad.addColorStop(0, '#111827');
        grad.addColorStop(0.5, '#4f46e5');
        grad.addColorStop(1, '#030712');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 400, 600);

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 400; i += 40) {
          ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 600); ctx.stroke();
        }
        for (let j = 0; j < 600; j += 40) {
          ctx.beginPath(); ctx.moveTo(0, j); ctx.lineTo(400, j); ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(168, 85, 247, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const angle = (k * Math.PI) / 4;
          ctx.moveTo(200, 240);
          ctx.lineTo(200 + Math.cos(angle) * 160, 240 + Math.sin(angle) * 160);
        }
        ctx.stroke();

        for (let r = 30; r <= 150; r += 30) {
          ctx.beginPath(); ctx.arc(200, 240, r, 0, Math.PI * 2); ctx.stroke();
        }

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 24px "Outfit", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(card.data.name, 200, 470);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.font = '14px "Outfit", sans-serif';
        ctx.fillText('ANANSI FORGE CHARACTER CARD', 200, 500);
      };

      drawCanvasContent(ctx, () => {
        canvas.toBlob(async (blob) => {
          try {
            const embeddedPngBlob = await window.PNGHandler.embed(blob, card);
            const url = URL.createObjectURL(embeddedPngBlob);

            const a = document.createElement('a');
            a.href = url;
            a.download = `${card.data.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_card.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            if (window.showToast) window.showToast('PNG Character Card exported and project saved.', 'success');
          } catch (embedErr) {
            // The outer try/catch cannot catch rejections from this async
            // toBlob callback, so surface the readable embed error here.
            console.error(embedErr);
            if (window.showToast) window.showToast('PNG export failed: ' + embedErr.message, 'error');
          }
        }, 'image/png');
      });

    } catch (err) {
      console.error(err);
      if (window.showToast) window.showToast('PNG export failed', 'error');
    }
  }

  async function launchSandbox() {
    try {
      const card = await compileCardData();

      const projectRecord = {
        id: activeProjectId || window.ForgeDB.generateId(),
        name: card.data.name,
        componentIds: stagedIds,
        mappings: mappings,
        relationships: relationships,
        contentOverrides: contentOverrides,
        universeId: selectedUniverseId,
        assembledDelphi: assembledDelphiResult,
        compiledCard: card
      };

      const savedProj = await window.ForgeDB.saveProject(projectRecord);
      activeProjectId = savedProj.id;
      await linkProjectToTargetRecord(savedProj.id);

      if (coverDataUrl) {
        await window.ForgeDB.saveCover(projectRecord.id, coverDataUrl);
      }

      if (window.refreshProjectsList) window.refreshProjectsList();

      if (window.showToast) window.showToast(`Project compiled! Launching sandbox...`, 'info');

      if (window.SandboxPlaytest) {
        window.SandboxPlaytest.start(savedProj.id);
      }
    } catch (err) {
      console.error(err);
      if (window.showToast) window.showToast('Playtest launch failed', 'error');
    }
  }

  async function scheduleReleaseFromAssembler() {
    try {
      const wasUnsaved = !activeProjectId;
      const proj = await saveProjectFromAssembler({ quiet: true });
      if (!proj) return;
      if (wasUnsaved) await linkProjectToTargetRecord(proj.id);
      if (coverDataUrl) await window.ForgeDB.saveCover(proj.id, coverDataUrl);
      if (window.refreshProjectsList) window.refreshProjectsList();

      const btnMC = document.getElementById('btn-mission-control');
      if (btnMC) btnMC.click();

      if (window.MissionControl?.openNewReleaseForProject) {
        await window.MissionControl.openNewReleaseForProject(proj);
      }
    } catch (err) {
      console.error('Failed to schedule release from assembler:', err);
      if (window.showToast) window.showToast('Schedule release failed: ' + err.message, 'error');
    }
  }

  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // #6: default lorebook keys — name + aliases/lineage only, NEVER tags.
  // Tags are a search/organization axis, not trigger words: a tag like
  // "hero" would fire the entry on any mention of the word. Slash-separated
  // name parts ("Carol Danvers / Captain Marvel") and lineage parts are
  // aliases and do belong as keys. A per-component `lorebookKeys` override
  // (editable in the Vault editor) wins over the default when set.
  function defaultLorebookKeys(comp) {
    const keys = [];
    const add = (v) => {
      const t = (v || '').trim();
      if (t && !keys.some(k => k.toLowerCase() === t.toLowerCase())) keys.push(t);
    };
    const nameClean = (comp.name || '').split(' - ')[0].trim();
    add(nameClean);
    nameClean.split('/').forEach(p => add(p));
    const lineage = (comp.lineage || '').trim();
    if (lineage && lineage.toLowerCase() !== nameClean.toLowerCase()) {
      add(lineage);
      lineage.split('/').forEach(p => add(p));
    }
    return keys;
  }

  function resolveLorebookKeys(comp) {
    if (Array.isArray(comp.lorebookKeys)) {
      const custom = comp.lorebookKeys.map(k => (k || '').trim()).filter(Boolean);
      if (custom.length > 0) return custom;
    }
    return defaultLorebookKeys(comp);
  }

  async function linkedReleaseForProject(project) {
    if (!project) return null;
    if (project.linkedReleaseId) {
      const rec = await window.ForgeDB.getTrackerRecord(project.linkedReleaseId);
      if (rec) return rec;
    }
    const records = await window.ForgeDB.getAllTrackerRecords();
    return records.find(r => r.assetType === 'release' && r.projectId === project.id) || null;
  }

  async function buildAssetManifest(project) {
    const assets = [];
    if (coverResolution) {
      assets.push({
        role: 'cover',
        kind: coverResolution.kind || null,
        label: coverResolution.label || '',
        galleryAssetId: coverResolution.galleryAssetId || coverResolution.assetId || null,
        coverId: coverResolution.coverId || null,
        url: coverResolution.url || coverResolution.src || null,
        path: coverResolution.path || null,
        placeholder: !!coverResolution.placeholder
      });
    }
    if (coverDataUrl) {
      assets.push({
        role: 'cover-embedded',
        mime: coverDataUrl.slice(5, coverDataUrl.indexOf(';')) || null,
        bytes: coverDataUrl.length,
        hash: window.LorebookReceipts.fingerprint(coverDataUrl)
      });
    }
    const bioRecord = await window.ForgeDB.getBioBuilderRecord(project.id).catch(() => null);
    if (bioRecord) assets.push(...window.BotReceipts.collectBioAssets(bioRecord.blocks || bioRecord));
    return { assets, bioRecord };
  }

  async function refreshBotReceiptStatus() {
    const el = document.getElementById('bot-receipt-status');
    const freezeBtn = document.getElementById('btn-freeze-bot');
    const keepBtn = document.getElementById('btn-keep-bot-stored');
    const appliedBtn = document.getElementById('btn-mark-bot-applied');
    if (!el) return;
    if (!activeProjectId) {
      latestBotReceipt = null;
      el.textContent = '🤖 Bot receipt: Project only — no frozen Bot snapshot yet.';
      if (freezeBtn) freezeBtn.disabled = false;
      if (keepBtn) keepBtn.disabled = true;
      if (appliedBtn) appliedBtn.disabled = true;
      return;
    }
    const project = await window.ForgeDB.getProject(activeProjectId);
    const release = await linkedReleaseForProject(project);
    const receipts = await window.ForgeDB.getProjectReceipts(activeProjectId, 'bot-freeze');
    const keeps = await window.ForgeDB.getProjectReceipts(activeProjectId, 'bot-keep-stored');
    latestBotReceipt = receipts[0] || null;
    latestBotKeepStored = keeps[0] || null;
    const phase = window.BotReceipts.phaseFor(release, latestBotReceipt);
    const phaseLabel = {
      'project': 'Project only',
      'snapshot-only': 'Bot snapshot saved · no linked Release',
      'private-testing': 'In Private Testing · no freeze yet',
      'private-testing-frozen': 'In Private Testing · snapshot frozen',
      'pre-release-bot': 'Pre-Release Bot',
      'released-bot': 'Released Bot',
      'unlisted-bot': 'Unlisted Bot',
      'legacy-bot-unknown': 'Legacy Bot · snapshot unknown'
    }[phase] || phase;
    if (!latestBotReceipt) {
      el.textContent = `🤖 Bot receipt: ${phaseLabel}. Freeze saves the exact Character Card + asset manifest.`;
      if (freezeBtn) freezeBtn.disabled = false;
      if (keepBtn) keepBtn.disabled = true;
      if (appliedBtn) appliedBtn.disabled = true;
      return;
    }
    const current = await compileCardData();
    const currentHash = window.LorebookReceipts.fingerprint(current);
    const stale = currentHash !== latestBotReceipt.cardHash;
    const acknowledged = stale && latestBotKeepStored?.frozenHash === latestBotReceipt.cardHash && latestBotKeepStored?.currentHash === currentHash;
    const diff = stale && window.SlimExport ? window.SlimExport.diffSummaryText(window.SlimExport.diffCompiledCards(latestBotReceipt.characterCard, current)) : '';
    const when = new Date(latestBotReceipt.frozenAt || latestBotReceipt.exportedAt).toLocaleString();
    el.textContent = `🤖 Bot receipt: ${phaseLabel} · v${latestBotReceipt.version} · ${when} · #${String(latestBotReceipt.cardHash).slice(0, 8)} · ${stale ? (acknowledged ? 'update available · Keep Stored acknowledged' : 'update available') : 'current'}${diff ? ' · ' + diff : ''}${latestBotReceipt.appliedAt ? ' · applied' : ' · not marked applied'}`;
    if (freezeBtn) freezeBtn.disabled = false;
    if (keepBtn) keepBtn.disabled = !stale || acknowledged;
    if (appliedBtn) appliedBtn.disabled = !!latestBotReceipt.appliedAt;
  }

  async function freezeBotFromAssembler() {
    try {
      const project = await saveProjectFromAssembler({ quiet: true });
      if (!project) return;
      const release = await linkedReleaseForProject(project);
      const visibility = release?.visibility || null;
      const action = visibility === 'Private'
        ? 'Freeze this exact Character Card and move the linked Release to Pre-Release?'
        : visibility
          ? `Freeze this exact Character Card as a new Bot version for the ${visibility} Release?`
          : 'Freeze this exact Character Card as a Bot snapshot? No Release is linked yet.';
      const confirmed = await showConfirmModal({
        title: '🤖 Freeze Bot Snapshot',
        message: `${escapeHTML(action)}<br><br>The receipt saves the exact card, asset manifest, lorebook/Bio/Delphi references, and JanitorAI identity when linked. The live Project can keep changing afterward.`,
        okText: 'Freeze Bot',
        cancelText: 'Cancel'
      });
      if (!confirmed) return;
      const card = await compileCardData();
      const cardHash = window.LorebookReceipts.fingerprint(card);
      const prior = await window.ForgeDB.getProjectReceipts(project.id, 'bot-freeze');
      const lorebooks = await window.ForgeDB.getProjectReceipts(project.id, 'lorebook-export');
      const { assets, bioRecord } = await buildAssetManifest(project);
      const frozenAt = new Date().toISOString();
      const visibilityAfter = visibility === 'Private' ? 'Pre-Release' : visibility;
      const receipt = await window.ForgeDB.saveProjectReceipt({
        kind: 'bot-freeze',
        projectId: project.id,
        projectName: project.name,
        originStoryId: project.originStoryId || null,
        linkedReleaseId: release?.id || project.linkedReleaseId || null,
        version: window.BotReceipts.nextVersion(prior),
        previousReceiptId: prior[0]?.id || null,
        frozenAt,
        exportedAt: frozenAt,
        phase: window.BotReceipts.phaseFor(release ? { ...release, visibility: visibilityAfter } : null, {}),
        visibilityBefore: visibility,
        visibilityAfter,
        janitorUrl: release?.janitorUrl || null,
        characterCard: card,
        cardHash,
        cardBytes: new TextEncoder().encode(JSON.stringify(card)).length,
        assetManifest: assets,
        lorebookReceiptId: lorebooks[0]?.id || null,
        lorebookPayloadHash: lorebooks[0]?.payloadHash || null,
        bioComponentId: bioRecord?.bioComponentId || null,
        bioRecordHash: bioRecord ? window.LorebookReceipts.fingerprint(bioRecord.blocks || bioRecord) : null,
        delphiHash: project.assembledDelphi ? window.LorebookReceipts.fingerprint(project.assembledDelphi) : null,
        destination: 'JanitorAI',
        appliedAt: null
      });
      latestBotReceipt = receipt;
      if (release && visibility === 'Private') {
        await window.ForgeDB.saveTrackerRecord({ ...release, visibility: 'Pre-Release' });
      }
      await refreshBotReceiptStatus();
      if (window.showToast) window.showToast(`Bot v${receipt.version} frozen. Exact Character Card receipt saved.`, 'success');
    } catch (err) {
      console.error(err);
      if (window.showToast) window.showToast('Bot freeze failed: ' + err.message, 'error');
    }
  }

  async function keepBotStored() {
    if (!latestBotReceipt || !activeProjectId) return;
    const current = await compileCardData();
    latestBotKeepStored = await window.ForgeDB.saveProjectReceipt({
      kind: 'bot-keep-stored',
      projectId: activeProjectId,
      botReceiptId: latestBotReceipt.id,
      frozenHash: latestBotReceipt.cardHash,
      currentHash: window.LorebookReceipts.fingerprint(current),
      exportedAt: new Date().toISOString(),
      decision: 'keep-stored'
    });
    await refreshBotReceiptStatus();
    if (window.showToast) window.showToast('Keep Stored acknowledged for this exact Bot/Project pair.', 'success');
  }

  async function markLatestBotApplied() {
    if (!latestBotReceipt) return;
    latestBotReceipt = await window.ForgeDB.updateProjectReceipt(latestBotReceipt.id, {
      appliedAt: new Date().toISOString(),
      destination: 'JanitorAI'
    });
    await refreshBotReceiptStatus();
    if (window.showToast) window.showToast(`Bot v${latestBotReceipt.version} marked applied on JanitorAI.`, 'success');
  }

  async function refreshAfterActionHistory() {
    const status = document.getElementById('after-action-status');
    const history = document.getElementById('after-action-history');
    if (!status || !history) return;
    if (!activeProjectId) {
      status.textContent = 'Save the Project first; findings attach to its receipts.';
      history.innerHTML = '';
      return;
    }
    const notes = await window.ForgeDB.getProjectReceipts(activeProjectId, 'after-action');
    status.textContent = notes.length ? `${notes.length} after-action finding${notes.length === 1 ? '' : 's'} saved.` : 'No after-action findings yet.';
    history.innerHTML = notes.slice(0, 3).map(note => {
      const when = new Date(note.exportedAt || note.createdAt).toLocaleString();
      return `<div style="padding:8px 0;border-top:1px solid var(--border-color, rgba(127,127,127,.25));"><strong>${escapeHTML(when)} · ${escapeHTML(note.environment || '')}${note.model ? ' · ' + escapeHTML(note.model) : ''}</strong><br>${escapeHTML(window.AfterAction.summarize(note))}${note.nextChange ? '<br>Next: ' + escapeHTML(note.nextChange) : ''}</div>`;
    }).join('');
  }

  async function saveAfterAction() {
    try {
      const project = await saveProjectFromAssembler({ quiet: true });
      if (!project) return;
      const value = id => document.getElementById(id)?.value || '';
      const note = window.AfterAction.normalize({
        environment: value('after-action-environment'),
        model: value('after-action-model'),
        workedWell: value('after-action-worked'),
        couldBeBetter: value('after-action-better'),
        performance: value('after-action-performance'),
        nextChange: value('after-action-next'),
        traction: {
          friction: value('after-action-friction'),
          momentum: value('after-action-momentum'),
          cast: value('after-action-cast'),
          lorebook: value('after-action-lorebook'),
          agency: value('after-action-agency')
        }
      });
      if (!window.AfterAction.hasFinding(note)) {
        if (window.showToast) window.showToast('Add at least one finding or Traction pill first.', 'warning');
        return;
      }
      const card = await compileCardData();
      await window.ForgeDB.saveProjectReceipt({
        kind: 'after-action',
        projectId: project.id,
        projectName: project.name,
        originStoryId: project.originStoryId || null,
        linkedReleaseId: project.linkedReleaseId || null,
        botReceiptId: latestBotReceipt?.id || null,
        botVersion: latestBotReceipt?.version || null,
        botCardHash: latestBotReceipt?.cardHash || null,
        currentCardHash: window.LorebookReceipts.fingerprint(card),
        lorebookReceiptId: latestLorebookReceipt?.id || null,
        lorebookPayloadHash: latestLorebookReceipt?.payloadHash || null,
        exportedAt: new Date().toISOString(),
        ...note
      });
      ['after-action-worked','after-action-better','after-action-performance','after-action-next'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      await refreshAfterActionHistory();
      if (window.showToast) window.showToast('After-action finding saved.', 'success');
    } catch (err) {
      console.error(err);
      if (window.showToast) window.showToast('After-action save failed: ' + err.message, 'error');
    }
  }

  async function compileLoreBookData() {
    const projName = projNameInput.value.trim() || 'Compiled Lorebook';
    const entries = [];
    const manifestEntries = [];
    const exclusions = [];
    let uidCounter = 1;

    for (const id of stagedIds) {
      const comp = await window.ForgeDB.getComponent(id);
      if (!comp) {
        exclusions.push({ componentId: id, name: '(missing component)', reason: 'missing' });
        continue;
      }
      if (mappings[id] === 'ignore') {
        exclusions.push({ componentId: id, name: comp.name, category: comp.category, reason: 'mapping-ignore' });
        continue;
      }
      const catLower = (comp.category || '').toLowerCase();
      if (catLower !== 'character' && catLower !== 'companion' && catLower !== 'organization') {
        exclusions.push({ componentId: id, name: comp.name, category: comp.category, reason: 'unsupported-category' });
        continue;
      }
      const rawContent = finalContentFor(id, comp);
      const contentText = rawContent.trim();
      if (!contentText) {
        exclusions.push({ componentId: id, name: comp.name, category: comp.category, reason: 'empty-content' });
        continue;
      }
      const keyWords = resolveLorebookKeys(comp);
      entries.push({
        id: uidCounter,
        keys: keyWords,
        key: keyWords,
        secondary_keys: [],
        comment: `${comp.category}: ${comp.name}`,
        content: contentText,
        constant: false,
        selective: false,
        selectiveLogic: 0,
        addMemo: true,
        order: 100,
        position: 1,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: false,
        probability: 100,
        useProbability: true,
        depth: 4
      });
      manifestEntries.push({
        componentId: id,
        name: comp.name,
        category: comp.category,
        role: 'cast',
        keys: keyWords,
        contentHash: window.LorebookReceipts.fingerprint(contentText),
        keysHash: window.LorebookReceipts.fingerprint(keyWords),
        override: contentOverrides[id] !== undefined
      });
      uidCounter++;
    }

    return {
      lorebook: {
        name: projName,
        description: `Lorebook generated by Anansi Forge for ${projName}`,
        scan_depth: 4,
        token_budget: 2048,
        recursive_scanning: false,
        extensions: {},
        entries
      },
      manifestEntries,
      exclusions
    };
  }

  function downloadTextFile(filename, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function refreshLorebookReceiptStatus() {
    const el = document.getElementById('lorebook-receipt-status');
    const copyBtn = document.getElementById('btn-copy-lorebook-note');
    const appliedBtn = document.getElementById('btn-mark-lorebook-applied');
    if (!el) return;
    if (!activeProjectId) {
      latestLorebookReceipt = null;
      el.textContent = '📚 Lorebook receipt: none yet — export saves the Project and records a receipt.';
      if (copyBtn) copyBtn.disabled = true;
      if (appliedBtn) appliedBtn.disabled = true;
      return;
    }
    const receipts = await window.ForgeDB.getProjectReceipts(activeProjectId, 'lorebook-export');
    latestLorebookReceipt = receipts[0] || null;
    if (!latestLorebookReceipt) {
      el.textContent = '📚 Lorebook receipt: unknown legacy — no export receipt recorded for this Project yet.';
      if (copyBtn) copyBtn.disabled = true;
      if (appliedBtn) appliedBtn.disabled = true;
      return;
    }
    const current = await compileLoreBookData();
    const cmp = window.LorebookReceipts.compareManifest(latestLorebookReceipt, current.manifestEntries);
    const when = new Date(latestLorebookReceipt.exportedAt).toLocaleString();
    const label = cmp.state === 'stale'
      ? `stale (${cmp.added.length} added, ${cmp.removed.length} removed, ${cmp.changed.length} changed, ${cmp.keysChanged.length} key changes)`
      : cmp.state === 'current-applied' ? 'current · applied on JanitorAI' : 'exported · not marked applied';
    el.textContent = `📚 Lorebook receipt: ${latestLorebookReceipt.entryCount} entries · ${when} · #${String(latestLorebookReceipt.payloadHash).slice(0, 8)} · ${label}`;
    if (copyBtn) copyBtn.disabled = false;
    if (appliedBtn) appliedBtn.disabled = !!latestLorebookReceipt.appliedAt;
  }

  async function copyLatestLorebookNote() {
    if (!latestLorebookReceipt?.janitorNote) return;
    try {
      await navigator.clipboard.writeText(latestLorebookReceipt.janitorNote);
      if (window.showToast) window.showToast(`Lorebook note copied (${latestLorebookReceipt.janitorNote.length} chars).`, 'success');
    } catch (err) {
      if (window.showToast) window.showToast('Copy failed — use the downloaded lorebook-notes.txt.', 'error');
    }
  }

  async function markLatestLorebookApplied() {
    if (!latestLorebookReceipt) return;
    latestLorebookReceipt = await window.ForgeDB.updateProjectReceipt(latestLorebookReceipt.id, {
      appliedAt: new Date().toISOString(),
      destination: 'JanitorAI'
    });
    await refreshLorebookReceiptStatus();
    if (window.showToast) window.showToast('Lorebook receipt marked applied on JanitorAI.', 'success');
  }

  async function exportAsLorebook() {
    try {
      const savedProject = await saveProjectFromAssembler({ quiet: true });
      if (!savedProject) return;
      const { lorebook, manifestEntries, exclusions } = await compileLoreBookData();
      if (!lorebook.entries || lorebook.entries.length === 0) {
        if (window.showToast) window.showToast('No staged Characters, Companions, or Organizations found to export as Lorebook.', 'warning');
        return;
      }
      const exportedAt = new Date().toISOString();
      const payloadHash = window.LorebookReceipts.fingerprint(lorebook);
      const janitorNote = window.LorebookReceipts.buildJanitorNote({
        name: lorebook.name,
        exportedAt,
        entries: manifestEntries,
        payloadHash
      });
      const base = lorebook.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const filename = `${base}_lorebook.json`;
      const noteFilename = `${base}_lorebook-notes.txt`;
      const receipt = await window.ForgeDB.saveProjectReceipt({
        kind: 'lorebook-export',
        projectId: savedProject.id,
        projectName: savedProject.name,
        originStoryId: savedProject.originStoryId || null,
        linkedReleaseId: savedProject.linkedReleaseId || null,
        ensembleRefs: savedProject.ensembleRefs || [],
        castMode: savedProject.castMode || 'baked',
        exportedAt,
        entryCount: lorebook.entries.length,
        entries: manifestEntries,
        exclusions,
        deliberateExclusions: savedProject.deliberateExclusions || [],
        payloadHash,
        janitorNote,
        filename,
        noteFilename,
        destination: 'JanitorAI',
        appliedAt: null
      });
      latestLorebookReceipt = receipt;
      downloadTextFile(filename, JSON.stringify(lorebook, null, 2), 'application/json');
      downloadTextFile(noteFilename, janitorNote + '\n', 'text/plain');
      try { await navigator.clipboard.writeText(janitorNote); } catch (e) { /* note file still downloaded */ }
      await refreshLorebookReceiptStatus();
      if (window.showToast) window.showToast(`Lorebook exported with ${lorebook.entries.length} entries. Receipt saved; note copied (${janitorNote.length} chars).`, 'success');
    } catch (err) {
      console.error(err);
      if (window.showToast) window.showToast('Lorebook export failed: ' + err.message, 'error');
    }
  }

  // Shared category → character-card field mapping used when auto-staging
  // components (story builds and ad-hoc selection builds).
  function mappingForCategory(category) {
    if (category === 'character' || category === 'companion' || category === 'organization') return 'personality';
    if (category === 'scenario') return 'scenario';
    if (category === 'bio') return 'description';
    if (category === 'initial_message') return 'first_mes';
    if (category === 'setting' || category === 'rules') return 'scenario';
    return 'personality';
  }

  const CATEGORY_RANK = ['character', 'organization', 'scenario', 'bio', 'initial_message', 'setting', 'rules'];

  // Deterministic ordering for ad-hoc project casts: category rank, then name.
  // Unknown categories go last, alphabetical by category then name. Dedupes by id.
  function orderComponentsForProject(comps) {
    const seen = new Set();
    const unique = [];
    for (const c of comps || []) {
      if (!c || seen.has(c.id)) continue;
      seen.add(c.id);
      unique.push(c);
    }
    const rankOf = (c) => {
      const i = CATEGORY_RANK.indexOf(c.category);
      return i === -1 ? CATEGORY_RANK.length : i;
    };
    return unique.sort((a, b) => {
      const ra = rankOf(a), rb = rankOf(b);
      if (ra !== rb) return ra - rb;
      if (ra === CATEGORY_RANK.length) {
        const cc = String(a.category || '').localeCompare(String(b.category || ''));
        if (cc !== 0) return cc;
      }
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  }

  // Build a project ad hoc from a set of component ids. Eagerly saves the
  // project record, then opens it in the Assembler. Returns the saved record
  // (or null when no selected component could be resolved).
  async function createFromSelection(ids, name) {
    const resolved = [];
    for (const id of ids || []) {
      const comp = await window.ForgeDB.getComponent(id);
      if (comp) resolved.push(comp);
    }
    const ordered = orderComponentsForProject(resolved);
    if (ordered.length === 0) {
      if (typeof showToast === 'function') showToast('None of the selected components could be found.', 'error');
      return null;
    }

    const componentIds = ordered.map(c => c.id);
    const detectedUniverses = new Set();
    for (const comp of ordered) {
      const value = comp.universe || comp.tracker?.universe;
      if (typeof value === 'string' && value.trim()) detectedUniverses.add(value.trim());
      else if (Array.isArray(value)) value.forEach(v => { if (typeof v === 'string' && v.trim()) detectedUniverses.add(v.trim()); });
    }
    const projMappings = {};
    for (const c of ordered) projMappings[c.id] = mappingForCategory(c.category);

    const record = await window.ForgeDB.saveProject({
      name: (name || '').trim(),
      componentIds,
      mappings: projMappings,
      relationships: [],
      universeId: detectedUniverses.size === 1 ? Array.from(detectedUniverses)[0] : null,
      origin: 'ad-hoc',
      originStoryId: null,
      linkedReleaseId: null,
      ensembleRefs: [],
      ensembleEndpointMode: 'both',
      relationshipPriority: ['character', 'institution', 'ensemble'],
      ensembleOverrides: {},
      castMode: 'baked',
      deliberateExclusions: []
    });

    // openAssemblerScreen only deactivates .view elements; Mission Control is
    // shown via inline display, so hide it explicitly (same as createFromStory).
    const mcModal = document.getElementById('mc-modal-overlay');
    if (mcModal) mcModal.classList.add('hidden');
    const mcView = document.getElementById('mission-control-view');
    if (mcView) mcView.style.display = 'none';
    const btnMC = document.getElementById('btn-mission-control');
    if (btnMC) btnMC.classList.remove('active');

    await openAssemblerScreen(record.id);

    if (typeof showToast === 'function') {
      showToast(`Project "${record.name}" created with ${componentIds.length} component(s)`, 'success');
    }
    return record;
  }

  async function createFromStory(storyOrId) {
    let story = storyOrId;
    if (typeof storyOrId === 'string') {
      story = await window.ForgeDB.getTrackerRecord(storyOrId);
    }
    if (!story) {
      if (typeof showToast === 'function') showToast('Story record not found', 'error');
      return;
    }

    activeProjectId = null;
    coverDataUrl = null;
    coverResolution = null;
    contentOverrides = {};
    relationships = [];

    const linkedIds = story.linkedVaultIds || [];
    stagedIds = [];
    mappings = {};

    const allComponents = await window.ForgeDB.getAllComponents();
    for (const compId of linkedIds) {
      const comp = allComponents.find(c => c.id === compId);
      if (comp) {
        if (!stagedIds.includes(compId)) {
          stagedIds.push(compId);
          mappings[compId] = mappingForCategory(comp.category);
        }
      }
    }

    selectedUniverseId = story.universe || null;
    assembledDelphiResult = null;
    selectedLinkTarget = `story:${story.id}`;
    projectEnsembleRefs = [];
    resetEnsembleSettings();
    projectCastMode = 'baked';
    projectDeliberateExclusions = [];

    const record = await window.ForgeDB.saveProject({
      name: story.name || 'New Story Project',
      componentIds: [...stagedIds],
      mappings: { ...mappings },
      relationships: [],
      contentOverrides: {},
      universeId: selectedUniverseId,
      assembledDelphi: null,
      origin: 'story',
      originStoryId: story.id,
      linkedReleaseId: null,
      ensembleRefs: [],
      ensembleEndpointMode: 'both',
      relationshipPriority: ['character', 'institution', 'ensemble'],
      ensembleOverrides: {},
      castMode: 'baked',
      deliberateExclusions: []
    });
    await syncProjectLinkTarget(record.id);

    const mcModal = document.getElementById('mc-modal-overlay');
    if (mcModal) mcModal.classList.add('hidden');
    const mcView = document.getElementById('mission-control-view');
    if (mcView) mcView.style.display = 'none';
    const btnMC = document.getElementById('btn-mission-control');
    if (btnMC) btnMC.classList.remove('active');

    await openAssemblerScreen(record.id);
    if (window.refreshProjectsList) window.refreshProjectsList();

    if (typeof showToast === 'function') {
      showToast(stagedIds.length > 0
        ? `Draft Project created for "${story.name}" with ${stagedIds.length} component(s) staged.`
        : `Draft Project created for "${story.name}". No components linked to this story yet.`, 'success');
    }
    return record;
  }

  // Expose APIs
  window.ProjectAssembler = {
    init: initAssembler,
    stage: stageComponent,
    unstage: unstageComponent,
    clear: clearDrawer,
    compile: compileCardData,
    exportLorebook: exportAsLorebook,
    defaultLorebookKeys: defaultLorebookKeys,
    resolveLorebookKeys: resolveLorebookKeys,
    open: openAssemblerScreen,
    createFromStory: createFromStory,
    createFromSelection: createFromSelection,
    mappingForCategory: mappingForCategory,
    getActiveProjectId: () => activeProjectId,
    save: saveProjectFromAssembler,
    duplicate: duplicateProjectFromAssembler,
    orderComponentsForProject: orderComponentsForProject
  };
})();
