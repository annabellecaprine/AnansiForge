/**
 * app.js - Main orchestrator for Anansi Forge.
 */

(() => {
  // Global Toast System. durationMs defaults to 3000; pass 0 for a
  // sticky toast that stays until clicked. Any toast dismisses on click.
  function showToast(message, type = 'info', durationMs = 3000) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    toast.title = 'Click to dismiss';
    toast.style.cursor = 'pointer';
    container.appendChild(toast);

    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      toast.classList.add('toast-exit');
      toast.addEventListener('animationend', () => toast.remove(), { once: true });
      setTimeout(() => { if (toast.parentNode) toast.remove(); }, 600);
    };
    toast.addEventListener('click', dismiss);
    if (durationMs > 0) setTimeout(dismiss, durationMs);
  }
  window.showToast = showToast;

  // Active state
  let editingComponentId = null;
  let pendingStubId = null;
  let pendingStubTracker = null;
  let activeSidebarTab = 'vault'; // 'vault' or 'projects'
  let editorIsDirty = false;  // tracks unsaved editor changes
  let activeEditorTab = 'raw'; // 'raw' or 'form'

  // DOM References
  const mainCanvas = document.getElementById('main-canvas');
  const sidebarList = document.getElementById('vault-list');
  const searchInput = document.getElementById('vault-search');

  // Vault filters / actions rows
  const filterCat = document.getElementById('vault-category-filter');
  const filterLineage = document.getElementById('vault-lineage-filter');
  const filterScenario = document.getElementById('vault-scenario-filter');
  const btnTemplatesOnly = document.getElementById('btn-templates-only');
  const btnNotUpdatedOnly = document.getElementById('btn-not-updated-only');
  const filterSort = document.getElementById('vault-sort-select');
  const sidebarFiltersRow = document.querySelector('.sidebar-filters-grid');
  const sidebarActionsRow = document.querySelector('.sidebar-actions');

  let showTemplatesOnly = false;
  let showNotUpdatedOnly = false;

  // Sidebar Tab Buttons
  const tabVault = document.getElementById('tab-sidebar-vault');
  const tabProjects = document.getElementById('tab-sidebar-projects');

  // API Modal DOM
  const btnApiConfig = document.getElementById('btn-api-config');
  const modalOverlay = document.getElementById('modal-overlay');
  const btnCloseModal = document.getElementById('btn-close-modal');
  const btnSaveApi = document.getElementById('btn-save-api');
  const apiModelSelect = document.getElementById('api-model-select');
  const apiModelName = document.getElementById('api-model-name');
  const apiProvider = document.getElementById('api-provider');
  const apiModel = document.getElementById('api-model');
  const apiKey = document.getElementById('api-key');
  const apiUrl = document.getElementById('api-url');
  const apiUrlGroup = document.getElementById('api-url-group');
  const apiActiveModelSelect = document.getElementById('api-active-model-select');
  const apiDelphiModelSelect = document.getElementById('api-delphi-model-select');
  const btnAddApiModel = document.getElementById('btn-add-api-model');
  const btnDuplicateApiModel = document.getElementById('btn-duplicate-api-model');
  const btnDeleteApiModel = document.getElementById('btn-delete-api-model');
  // Working copy of the registry while the modal is open; saved on Save only.
  let apiEditingModels = [];
  let apiEditingId = null;

  // File Import Inputs
  const btnImportCard = document.getElementById('btn-import-card');
  const fileImportInput = document.getElementById('file-import-input');
  const dropZone = document.getElementById('drop-zone');
  const vaultRestoreInput = document.getElementById('vault-restore-input');

  // Editor Form DOM
  const editorView = document.getElementById('editor-view');
  const compNameInput = document.getElementById('comp-name');
  const compContentInput = document.getElementById('comp-content');
  const compCategorySelect = document.getElementById('comp-category');
  const compLineageInput = document.getElementById('comp-lineage');
  const compScenariosInput = document.getElementById('comp-scenarios');
  const compIsTemplateCheck = document.getElementById('comp-is-template');
  const btnCreateVariant = document.getElementById('btn-create-variant');
  const compTagsInput = document.getElementById('comp-tags');
  const compLorebookKeysInput = document.getElementById('comp-lorebook-keys');
  const compPriorityInput = document.getElementById('comp-priority');
  const compPipelineContainer = document.getElementById('comp-pipeline-steps');
  const editorTokenCount = document.getElementById('editor-token-count');
  const btnSaveComponent = document.getElementById('btn-save-component');
  const btnDeleteComponent = document.getElementById('btn-delete-component');

  // Editor Tabs & Panes DOM
  const editorTabsContainer = document.getElementById('editor-tabs-container');
  const tabEditorForm = document.getElementById('tab-editor-form');
  const tabEditorRaw = document.getElementById('tab-editor-raw');
  const editorRawPane = document.getElementById('editor-raw-pane');
  const editorFormPane = document.getElementById('editor-form-pane');

  // Character Profile Fields (Template V2 — Bradley's 12-field version)
  const charIdentity = document.getElementById('char-identity');
  const charVersion = document.getElementById('char-version');
  const charCorePsychology = document.getElementById('char-core-psychology');
  const charInterpretiveLens = document.getElementById('char-interpretive-lens');
  const charBehavior = document.getElementById('char-behavior');
  const charVoice = document.getElementById('char-voice');
  const charStrengthsFlaws = document.getElementById('char-strengths-flaws');
  const charRelationships = document.getElementById('char-relationships');
  const charAbilities = document.getElementById('char-abilities');
  const charHabits = document.getElementById('char-habits');
  const charAppearance = document.getElementById('char-appearance');
  const charGuardrails = document.getElementById('char-guardrails');
  const charNotes = document.getElementById('char-notes');

  // Scenario Profile Fields
  const scenarioSetting = document.getElementById('scenario-setting');
  const scenarioUserRole = document.getElementById('scenario-user-role');
  const scenarioSituation = document.getElementById('scenario-situation');
  const scenarioDynamics = document.getElementById('scenario-dynamics');
  const scenarioExpectations = document.getElementById('scenario-expectations');
  const scenarioRelationships = document.getElementById('scenario-relationships');
  const scenarioRules = document.getElementById('scenario-rules');
  const scenarioTone = document.getElementById('scenario-tone');

  // Companion Profile Fields (Bonded Companion category, spec §3.2)
  const compOverview = document.getElementById('comp-overview');
  const compPersonality = document.getElementById('comp-personality');
  const compPerception = document.getElementById('comp-perception');
  const compCommunication = document.getElementById('comp-communication');
  const compAgency = document.getElementById('comp-agency');
  const compManifestation = document.getElementById('comp-manifestation');
  const compCapabilities = document.getElementById('comp-capabilities');
  const compInitiative = document.getElementById('comp-initiative');
  const compCombinedIdentity = document.getElementById('comp-combined-identity');
  const compBondDefaults = document.getElementById('comp-bond-defaults');
  const compNotes = document.getElementById('comp-notes');

  // Organization / Location Profile Fields (Org Template V2)
  const orgIdentity = document.getElementById('org-identity');
  const orgRule = document.getElementById('org-rule');
  const orgTone = document.getElementById('org-tone');
  const orgWhatMatters = document.getElementById('org-what-matters');
  const orgRules = document.getElementById('org-rules');
  const orgGuardrail = document.getElementById('org-guardrail');
  const orgEntry = document.getElementById('org-entry');
  const orgPeople = document.getElementById('org-people');
  const orgCanon = document.getElementById('org-canon');
  const orgNotes = document.getElementById('org-notes');

  // Navigation Back Buttons
  const btnEditorBack = document.getElementById('btn-editor-back');
  const btnBreakoutBack = document.getElementById('btn-breakout-back');
  const btnAssemblerBack = document.getElementById('btn-assembler-back');
  const btnSandboxBack = document.getElementById('btn-sandbox-back');
  const btnParlorBack = document.getElementById('btn-parlor-back');

  // --- View Routing ---

  function showView(viewId) {
    document.querySelectorAll('.view').forEach(v => {
      v.classList.toggle('active', v.id === viewId);
      // Mission control uses display:none/block, not .active class
      if (v.id === 'mission-control-view') {
        v.style.display = v.id === viewId ? 'block' : 'none';
      }
    });
    window.scrollTo(0, 0);
    document.body.scrollTop = 0;
    document.documentElement.scrollTop = 0;
  }

  // --- Sidebar Tab Routing ---

  function switchSidebarTab(tabName) {
    activeSidebarTab = tabName;

    // Deactivate Mission Control if open
    const btnMC = document.getElementById('btn-mission-control');
    if (btnMC) btnMC.classList.remove('active');
    document.getElementById('btn-guide')?.classList.remove('active');
    const mcView = document.getElementById('mission-control-view');
    if (mcView) mcView.style.display = 'none';
    window.lastViewMC = false;

    // Toggle active classes on tab buttons
    tabVault.classList.toggle('active', tabName === 'vault');
    tabProjects.classList.toggle('active', tabName === 'projects');

    if (tabName === 'vault') {
      // Show filters and actions
      sidebarFiltersRow.style.display = 'grid';
      sidebarActionsRow.style.display = 'grid';
      searchInput.placeholder = 'Search Vault components...';
      refreshVaultList();
    } else {
      // Hide filters and actions (search box remains visible)
      sidebarFiltersRow.style.display = 'none';
      sidebarActionsRow.style.display = 'none';
      searchInput.placeholder = 'Search compiled projects...';
      refreshProjectsList();
    }
    showView('welcome-view');
  }

  // --- Render Vault Components List ---

  async function refreshVaultList() {
    if (activeSidebarTab !== 'vault') return;
    try {
      const components = await window.ForgeDB.getAllComponents();

      // Update Lineage Filter dropdown options
      const activeLineageFilter = filterLineage.value;
      const activeCat = filterCat.value;
      const filteredForLineages = activeCat === 'all'
        ? components
        : components.filter(c => c.category === activeCat);
      const lineages = [...new Set(filteredForLineages.map(c => c.lineage).filter(Boolean))].sort();
      filterLineage.innerHTML = '<option value="all">All</option>';
      lineages.forEach(l => {
        const option = document.createElement('option');
        option.value = l;
        option.textContent = l;
        if (l === activeLineageFilter) option.selected = true;
        filterLineage.appendChild(option);
      });

      // Update Scenario Filter dropdown options
      const activeScenarioFilter = filterScenario.value;
      const scenarios = [...new Set(components.flatMap(c => c.scenarios || []).filter(Boolean))].sort();
      filterScenario.innerHTML = '<option value="all">All</option>';
      scenarios.forEach(s => {
        const option = document.createElement('option');
        option.value = s;
        option.textContent = s;
        if (s === activeScenarioFilter) option.selected = true;
        filterScenario.appendChild(option);
      });

      // Update Lineage Datalist Suggestions in Editor
      const suggestions = document.getElementById('lineage-suggestions');
      if (suggestions) {
        suggestions.innerHTML = '';
        lineages.forEach(l => {
          const opt = document.createElement('option');
          opt.value = l;
          suggestions.appendChild(opt);
        });
      }

      // Filter
      const search = searchInput.value.toLowerCase().trim();
      const cat = filterCat.value;
      const lineageVal = filterLineage.value;
      const scenarioVal = filterScenario.value;

      const templateConversion = window.AnansiTemplateConversion;
      const savedShapeRaw = (() => {
        try {
          return templateConversion
            ? localStorage.getItem(templateConversion.SAVED_SHAPE_KEY) : null;
        } catch (e) { return null; }
      })();
      const filtered = components.filter(comp => {
        const searchable = templateConversion
          ? templateConversion.searchableText(comp, savedShapeRaw)
          : (comp.content || '');
        const matchesSearch = comp.name.toLowerCase().includes(search) ||
          searchable.toLowerCase().includes(search) ||
          (comp.tags || []).some(t => t.toLowerCase().includes(search));
        const matchesCat = cat === 'all' || comp.category === cat;
        const matchesLineage = lineageVal === 'all' || comp.lineage === lineageVal;
        const matchesScenario = scenarioVal === 'all' || (comp.scenarios || []).includes(scenarioVal);
        const matchesTemplate = !showTemplatesOnly || comp.isTemplate === true;
        // 1.8: "not yet updated" filter — records with no individual save
        // since the overhaul went live. Dormant (no go-live set) = all audited.
        const matchesNotUpdated = !showNotUpdatedOnly ||
          (window.ForgeDB?.isOverhaulAudited && !window.ForgeDB.isOverhaulAudited(comp));

        return matchesSearch && matchesCat && matchesLineage && matchesScenario && matchesTemplate && matchesNotUpdated;
      });

      // Apply Sorting (Pinned components first)
      const sortBy = filterSort.value;
      filtered.sort((a, b) => {
        const isAPinned = a.tracker?.pinned === true ? 1 : 0;
        const isBPinned = b.tracker?.pinned === true ? 1 : 0;
        if (isAPinned !== isBPinned) return isBPinned - isAPinned; // pinned items first

        if (sortBy === 'name-asc') {
          return a.name.localeCompare(b.name);
        } else if (sortBy === 'name-desc') {
          return b.name.localeCompare(a.name);
        } else { // modified-desc default
          return new Date(b.modifiedAt || 0) - new Date(a.modifiedAt || 0);
        }
      });

      // Expose current filtered list IDs for Vault Batch / Ensemble Delphi actions
      window._currentVaultFilteredIds = filtered.map(c => c.id);

      // Update Stats Banner
      const statsBanner = document.getElementById('sidebar-stats-banner');
      if (statsBanner) {
        if (search || cat !== 'all' || lineageVal !== 'all' || scenarioVal !== 'all' || showTemplatesOnly || showNotUpdatedOnly) {
          statsBanner.textContent = `Vault: ${filtered.length} of ${components.length} matched`;
        } else {
          statsBanner.textContent = `Vault: ${components.length} items`;
        }
      }

      // Render in chunks of 60 items for 500+ scale performance
      sidebarList.innerHTML = '';

      if (filtered.length === 0) {
        sidebarList.innerHTML = `
          <div style="text-align:center; padding:30px 10px; color:var(--text-muted); font-size:0.85rem;">
            No components found.
          </div>
        `;
        return;
      }

      const limit = window.vaultSidebarLimit || 60;
      const chunk = filtered.slice(0, limit);

      chunk.forEach(comp => {
        const item = document.createElement('div');
        const isPinned = comp.tracker?.pinned === true;
        item.className = `vault-item${isPinned ? ' vault-item--pinned' : ''}`;

        const templateBadge = comp.isTemplate
          ? `<span class="template-badge">⭐ Template</span>`
          : '';

        const pinIcon = isPinned ? `<span class="pin-badge" title="Pinned">📌</span>` : '';

        const lineageLabel = comp.lineage
          ? `<span class="vault-item-lineage">🔗 ${escapeHTML(comp.lineage)}</span>`
          : '<span></span>';

        const scenarioPills = (comp.scenarios && comp.scenarios.length > 0)
          ? `<div class="vault-item-scenarios">${comp.scenarios.map(s => `<span class="scenario-pill">${escapeHTML(s)}</span>`).join('')}</div>`
          : '';

        const isDelphiAuditable = ['character', 'scenario', 'organization', 'institution', 'ensemble', 'companion'].includes(comp.category);
        let delphiBtnHTML = '';
        if (isDelphiAuditable) {
          const dVerdict = comp.delphi?.verdict ? String(comp.delphi.verdict).toUpperCase() : '';
          let dColor = 'var(--text-muted)';
          let dLabel = '🔮';
          let dTitle = 'Run Delphi QA Diagnostic';
          if (dVerdict === 'READY') { dColor = '#4ade80'; dLabel = '🔮✓'; dTitle = 'Delphi: READY — Click to view report'; }
          else if (dVerdict === 'NEEDS WORK') { dColor = '#fbbf24'; dLabel = '🔮⚠'; dTitle = 'Delphi: NEEDS WORK — Click to view report'; }
          else if (dVerdict === 'FAIL') { dColor = '#f87171'; dLabel = '🔮✕'; dTitle = 'Delphi: FAIL — Click to view report'; }
          delphiBtnHTML = `<button class="btn btn-ghost btn-icon btn-sm btn-vault-delphi" title="${dTitle}" style="padding:2px 6px; color:${dColor}; font-size:0.75rem; font-weight:700;">${dLabel}</button>`;
        }

        item.innerHTML = `
          <div class="vault-item-header">
            <span class="vault-item-name" title="${escapeHTML(comp.name)}">${pinIcon}${escapeHTML(comp.name)}</span>
            <div style="display:flex; gap:4px; align-items:center;">
              ${templateBadge}
              <span class="vault-item-category ${comp.category}">${comp.category}</span>
            </div>
          </div>
          ${scenarioPills}
          <div class="vault-item-footer">
            ${lineageLabel}
            <div style="display:flex; gap:6px;">
              ${delphiBtnHTML}
              ${['character', 'companion'].includes(comp.category) ? `<button class="btn btn-ghost btn-icon btn-sm btn-interview" title="Character Voice Rapid Tester" style="padding:2px 6px;">🎙️</button>` : ''}
              <button class="btn btn-ghost btn-icon btn-sm btn-pin-toggle" title="${isPinned ? 'Unpin' : 'Pin'}" style="padding:2px 6px;">${isPinned ? '📌' : '☆'}</button>
              <button class="btn btn-ghost btn-icon btn-sm btn-edit" title="Edit Component" style="padding:2px 6px;">📝</button>
              <button class="btn btn-primary btn-icon btn-sm btn-stage" title="Stage for Assembly" style="padding:2px 6px;">＋</button>
            </div>
          </div>
        `;

        const delphiBtn = item.querySelector('.btn-vault-delphi');
        if (delphiBtn) {
          delphiBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.DelphiModal && window.DelphiModal.open) {
              window.DelphiModal.open(comp.id);
            }
          });
        }

        const interviewBtn = item.querySelector('.btn-interview');
        if (interviewBtn) {
          interviewBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.MissionControlInterviewModal) {
              window.MissionControlInterviewModal.openModal(comp.id, comp.name);
            }
          });
        }

        item.querySelector('.btn-pin-toggle').addEventListener('click', async (e) => {
          e.stopPropagation();
          const newVal = !isPinned;
          await window.ForgeDB.updateVaultTracker(comp.id, { pinned: newVal });
          refreshVaultList();
        });

        item.querySelector('.btn-edit').addEventListener('click', (e) => {
          e.stopPropagation();
          openComponentEditor(comp.id);
        });

        item.querySelector('.btn-stage').addEventListener('click', (e) => {
          e.stopPropagation();
          window.ProjectAssembler.stage(comp.id);
        });

        item.addEventListener('click', () => {
          openComponentEditor(comp.id);
        });

        sidebarList.appendChild(item);
      });

      if (filtered.length > limit) {
        const loadMore = document.createElement('button');
        loadMore.className = 'btn btn-secondary btn-sm';
        loadMore.style.cssText = 'width:100%; margin:12px 0 20px 0; border-radius:6px; font-size:0.8rem;';
        loadMore.textContent = `Load More (${filtered.length - limit} remaining)…`;
        loadMore.addEventListener('click', () => {
          window.vaultSidebarLimit = (window.vaultSidebarLimit || 60) + 60;
          refreshVaultList();
        });
        sidebarList.appendChild(loadMore);
      }

    } catch (err) {
      console.error('Failed to load components list:', err);
    }
  }
  window.refreshVaultList = refreshVaultList;

  // --- Render Compiled Projects List ---

  async function refreshProjectsList() {
    if (activeSidebarTab !== 'projects') return;
    try {
      const projects = await window.ForgeDB.getAllProjects();
      const search = searchInput.value.toLowerCase().trim();

      const filtered = projects.filter(proj => {
        return proj.name.toLowerCase().includes(search) ||
          proj.componentIds.some(id => id.toLowerCase().includes(search));
      });

      // Update Stats Banner
      const statsBanner = document.getElementById('sidebar-stats-banner');
      if (statsBanner) {
        if (search) {
          statsBanner.textContent = `Projects: ${filtered.length} of ${projects.length} matched`;
        } else {
          statsBanner.textContent = `Projects: ${projects.length} compiled`;
        }
      }

      sidebarList.innerHTML = '';

      if (filtered.length === 0) {
        sidebarList.innerHTML = `
          <div style="text-align:center; padding:30px 10px; color:var(--text-muted); font-size:0.85rem;">
            No compiled projects found.
          </div>
        `;
        return;
      }

      filtered.forEach(proj => {
        const item = document.createElement('div');
        item.className = 'vault-item';

        const count = proj.componentIds ? proj.componentIds.length : 0;
        const relCount = proj.relationships ? proj.relationships.length : 0;

        item.innerHTML = `
          <div class="vault-item-header">
            <span class="vault-item-name" style="max-width: 220px;" title="${escapeHTML(proj.name)}">🤖 ${escapeHTML(proj.name)}</span>
            <span class="vault-item-category" style="background:linear-gradient(135deg, #a855f7 0%, #6366f1 100%); color:#fff;">compiled</span>
          </div>
          <div class="vault-item-footer">
            <span style="font-size:0.75rem; color:var(--text-muted);">${count} staged, ${relCount} rels</span>
            <div style="display:flex; gap:6px;">
              <button class="btn btn-ghost btn-icon btn-sm btn-sandbox-play" title="Playtest Sandbox" style="padding:2px 6px;">💬</button>
              <button class="btn btn-ghost btn-icon btn-sm btn-edit-proj" title="Edit Assembler" style="padding:2px 6px;">📝</button>
              <button class="btn btn-danger btn-icon btn-sm btn-del-proj" title="Delete Project" style="padding:2px 6px;">&times;</button>
            </div>
          </div>
        `;

        item.querySelector('.btn-sandbox-play').addEventListener('click', (e) => {
          e.stopPropagation();
          window.SandboxPlaytest.start(proj.id);
        });

        item.querySelector('.btn-edit-proj').addEventListener('click', (e) => {
          e.stopPropagation();
          window.ProjectAssembler.open(proj.id);
        });

        item.querySelector('.btn-del-proj').addEventListener('click', async (e) => {
          e.stopPropagation();
          const confirmed = await showConfirmModal({
            title: '🗑️ Delete Project',
            message: `Delete compiled project <strong>"${escapeHTML(proj.name)}"</strong>? This cannot be undone.`,
            okText: 'Delete',
            cancelText: 'Cancel',
            danger: true
          });
          if (confirmed) {
            await window.ForgeDB.deleteProject(proj.id);
            await window.ForgeDB.clearChatHistory(proj.id);
            showToast('Project deleted', 'success');
            refreshProjectsList();
          }
        });

        item.addEventListener('click', () => {
          window.ProjectAssembler.open(proj.id);
        });

        sidebarList.appendChild(item);
      });
    } catch (err) {
      console.error('Failed to load projects list:', err);
    }
  }
  window.refreshProjectsList = refreshProjectsList;

  // --- Component Editor ---


  // --- Phase E dual-read template editor ---
  let editingComponentSnapshot = null;
  let templateSession = null;

  function setTemplateEditorStatus(message) {
    const el = document.getElementById('template-editor-status');
    if (!el) return;
    el.textContent = message || '';
    el.style.display = message ? 'block' : 'none';
  }

  function templateEditorMount() {
    return document.getElementById('template-editor-mount');
  }

  function syncTemplateMirror() {
    if (!templateSession || !templateSession.active) return compContentInput.value;
    const C = window.AnansiTemplateConversion;
    const mirror = C.generatedMirror(templateSession.state, templateSession.template);
    compContentInput.value = mirror;
    templateSession.lastMirror = mirror;
    templateSession.rawEdited = false;
    updateTokenCount();
    return mirror;
  }

  // Character list for the structured Members picker (UUID references,
  // never raw text). Loaded once, refreshed on each editor open; the
  // picker re-renders when the list first arrives.
  let templateCharacterList = null;
  function loadTemplateCharacters() {
    if (!window.ForgeDB || !window.ForgeDB.getAllComponents) return;
    window.ForgeDB.getAllComponents().then(comps => {
      const firstLoad = templateCharacterList === null;
      templateCharacterList = (comps || [])
        .filter(c => c && c.category === 'character')
        .map(c => ({ id: c.id, name: c.name }));
      if (firstLoad && templateSession && templateSession.active) renderTemplateSession();
    }).catch(() => { if (templateCharacterList === null) templateCharacterList = []; });
  }

  function renderTemplateSession() {
    if (!templateSession || !templateSession.active) return false;
    window.AnansiTemplateEditor.render(templateEditorMount(), {
      template: templateSession.template,
      state: templateSession.state,
      component: editingComponentSnapshot,
      characters: templateCharacterList || [],
      conversion: window.AnansiTemplateConversion,
      onChange: () => {
        editorIsDirty = true;
        syncTemplateMirror();
        setTemplateEditorStatus('● Unsaved template changes. Save to Vault writes template data and the generated content mirror.');
      }
    });
    return true;
  }

  function ensureTemplateSession(category, content, options = {}) {
    const C = window.AnansiTemplateConversion;
    const mount = templateEditorMount();
    try {
      if (!C || !window.AnansiTemplateEditor || !mount) throw new Error('Template editor module unavailable.');
      const snapshot = options.snapshot !== undefined ? options.snapshot : editingComponentSnapshot;
      const entryType = C.entryTypeForCategory(category, snapshot);
      const rawShape = (() => {
        try { return localStorage.getItem(C.SAVED_SHAPE_KEY); } catch (e) { return null; }
      })();
      const resolved = C.resolveShapeState(rawShape);
      const template = C.ENTRY_TYPES.includes(entryType) ? resolved.state.templates[entryType] : null;
      const prior = options.preservePrior && templateSession ? templateSession.state : null;
      const contentChanged = templateSession && content !== undefined && content !== templateSession.lastMirror;
      let state;
      if (options.forceSnapshot) {
        state = C.createEditorState(snapshot || { category, content: content || '' }, template);
      } else if (options.forceContent || !templateSession || templateSession.category !== category || contentChanged) {
        state = C.reparseRawState(snapshot, category, content || '', template, prior);
      } else {
        state = templateSession.state;
      }
      templateSession = {
        active: true, category, entryType, template, state,
        source: resolved.source, warnings: resolved.warnings,
        lastMirror: templateSession && !options.forceSnapshot && !options.forceContent && !contentChanged
          ? templateSession.lastMirror : C.generatedMirror(state, template),
        rawEdited: false
      };
      loadTemplateCharacters();
      renderTemplateSession();
      const notices = [...resolved.warnings];
      if (state.unknownFieldIds.length || state.unknownNoteIds.length) {
        notices.push('⚠ Unknown template fields preserved; see the form notice.');
      } else if (state.rawPopulated) {
        notices.push('⚠ Raw field populated; unmapped content is preserved verbatim.');
      }
      if (template && C.templateCompletenessNotice) {
        const completeness = C.delphiCompleteness(
          { category, content: content || '',
            templateData: C.buildTemplateData(state, template) },
          resolved.state);
        const notice = C.templateCompletenessNotice(completeness);
        if (notice) notices.push(notice);
      }
      setTemplateEditorStatus(notices.length
        ? notices.join(' ')
        : `✓ Template form ready (${resolved.source}). Opening does not write; Save writes template data plus the content mirror.`);
      return true;
    } catch (error) {
      console.error('Template editor unavailable; using static form fallback:', error);
      templateSession = { active: false, category };
      if (mount) mount.style.display = 'none';
      setTemplateEditorStatus(`⚠ Template editor unavailable (${error.message}). Static form fallback is active; no template data will be written by this fallback.`);
      return false;
    }
  }

  function reparseTemplateRawIfEdited() {
    if (!templateSession || !templateSession.active) return false;
    if (!templateSession.rawEdited) return false;
    const C = window.AnansiTemplateConversion;
    templateSession.state = C.reparseRawState(
      editingComponentSnapshot, compCategorySelect.value, compContentInput.value,
      templateSession.template, templateSession.state);
    templateSession.lastMirror = C.generatedMirror(templateSession.state, templateSession.template);
    templateSession.rawEdited = false;
    renderTemplateSession();
    return true;
  }

  compContentInput.addEventListener('input', () => {
    if (templateSession && templateSession.active && compContentInput.value !== templateSession.lastMirror) {
      templateSession.rawEdited = true;
    }
  });

  function toggleFormFields(category) {
    const charFields = document.getElementById('char-form-fields');
    const scenarioFields = document.getElementById('scenario-form-fields');
    const companionFields = document.getElementById('companion-form-fields');
    const orgFields = document.getElementById('org-form-fields');
    const templateMount = templateEditorMount();
    if (templateSession && templateSession.active) {
      [charFields, scenarioFields, companionFields, orgFields].forEach(el => { if (el) el.style.display = 'none'; });
      if (templateMount) templateMount.style.display = 'block';
      return;
    }
    if (templateMount) templateMount.style.display = 'none';
    if (category === 'character') {
      if (charFields) charFields.style.display = 'grid';
      if (scenarioFields) scenarioFields.style.display = 'none';
      if (companionFields) companionFields.style.display = 'none';
      if (orgFields) orgFields.style.display = 'none';
    } else if (category === 'scenario') {
      if (charFields) charFields.style.display = 'none';
      if (scenarioFields) scenarioFields.style.display = 'grid';
      if (companionFields) companionFields.style.display = 'none';
      if (orgFields) orgFields.style.display = 'none';
    } else if (category === 'companion') {
      if (charFields) charFields.style.display = 'none';
      if (scenarioFields) scenarioFields.style.display = 'none';
      if (companionFields) companionFields.style.display = 'grid';
      if (orgFields) orgFields.style.display = 'none';
    } else if (['organization','institution','ensemble'].includes(category)) {
      if (charFields) charFields.style.display = 'none';
      if (scenarioFields) scenarioFields.style.display = 'none';
      if (companionFields) companionFields.style.display = 'none';
      if (orgFields) orgFields.style.display = 'grid';
      const intro = document.getElementById('org-form-intro');
      if (intro) intro.textContent = category === 'ensemble'
        ? '👥 Ensemble — team + relationships. Members, one-way relationship boxes (activation: archive by default), collective identity vs individual fit.'
        : category === 'institution'
        ? '🏛 Institution / Location — setting, culture, rules, facilities, atmosphere. Gallery art + Composer soundtrack source.'
        : '🏢 Organization (legacy) — split into Institution or Ensemble when ready.';
    } else {
      if (charFields) charFields.style.display = 'none';
      if (scenarioFields) scenarioFields.style.display = 'none';
      if (companionFields) companionFields.style.display = 'none';
      if (orgFields) orgFields.style.display = 'none';
    }
  }

  function populateStructuredFormFromRaw(category, content) {
    if (ensureTemplateSession(category, content, { forceContent: true, preservePrior: true })) {
      toggleFormFields(category);
      return;
    }
    if (category === 'character') {
      const parsed = parseCharacterMarkdown(content);
      charIdentity.value = parsed.identity || '';
      charVersion.value = parsed.version || '';
      charCorePsychology.value = parsed.corePsychology || '';
      charInterpretiveLens.value = parsed.interpretiveLens || '';
      charBehavior.value = parsed.behavior || '';
      charVoice.value = parsed.voice || '';
      charStrengthsFlaws.value = parsed.strengthsFlaws || '';
      charRelationships.value = parsed.relationships || '';
      charAbilities.value = parsed.abilities || '';
      charHabits.value = parsed.habits || '';
      charAppearance.value = parsed.appearance || '';
      charGuardrails.value = parsed.guardrails || '';
      charNotes.value = parsed.notes || '';
    } else if (category === 'companion') {
      const parsed = parseCompanionMarkdown(content);
      compOverview.value = parsed.overview || '';
      compPersonality.value = parsed.personality || '';
      compPerception.value = parsed.perception || '';
      compCommunication.value = parsed.communication || '';
      compAgency.value = parsed.agency || '';
      compManifestation.value = parsed.manifestation || '';
      compCapabilities.value = parsed.capabilities || '';
      compInitiative.value = parsed.initiative || '';
      compCombinedIdentity.value = parsed.combinedIdentity || '';
      compBondDefaults.value = parsed.bondDefaults || '';
      compNotes.value = parsed.notes || '';
    } else if (category === 'scenario') {
      const parsed = parseScenarioMarkdown(content);
      scenarioSetting.value = parsed.setting || '';
      scenarioUserRole.value = parsed.userRole || '';
      scenarioSituation.value = parsed.situation || '';
      scenarioDynamics.value = parsed.dynamics || '';
      scenarioExpectations.value = parsed.expectations || '';
      scenarioRelationships.value = parsed.relationships || '';
      scenarioRules.value = parsed.rules || '';
      scenarioTone.value = parsed.tone || '';
    } else if (['organization','institution','ensemble'].includes(category)) {
      const parsed = parseOrganizationMarkdown(content);
      orgIdentity.value = parsed.identity || '';
      orgRule.value = parsed.rule || '';
      orgTone.value = parsed.tone || '';
      orgWhatMatters.value = parsed.whatMatters || '';
      orgRules.value = parsed.rules || '';
      orgGuardrail.value = parsed.guardrail || '';
      orgEntry.value = parsed.entry || '';
      orgPeople.value = parsed.people || '';
      orgCanon.value = parsed.canon || '';
      orgNotes.value = parsed.notes || '';
    }
  }

  // Helper to switch editor panes
  function switchEditorTab(tabName) {
    const category = compCategorySelect.value;
    if (tabName === 'form') {
      if (templateSession && templateSession.active && templateSession.category === category) {
        reparseTemplateRawIfEdited();
        renderTemplateSession();
      } else {
        ensureTemplateSession(category, compContentInput.value, { preservePrior: true });
      }
      toggleFormFields(category);
      if (!templateSession || !templateSession.active) {
        populateStructuredFormFromRaw(category, compContentInput.value);
      }

      tabEditorRaw.classList.remove('active');
      tabEditorForm.classList.add('active');
      editorRawPane.style.display = 'none';
      editorFormPane.style.display = 'block';
      activeEditorTab = 'form';
    } else {
      toggleFormFields(category);
      if (templateSession && templateSession.active) {
        syncTemplateMirror();
      } else if (category === 'character') {
        const sections = {
          identity: charIdentity.value,
          version: charVersion.value,
          corePsychology: charCorePsychology.value,
          interpretiveLens: charInterpretiveLens.value,
          behavior: charBehavior.value,
          voice: charVoice.value,
          strengthsFlaws: charStrengthsFlaws.value,
          relationships: charRelationships.value,
          abilities: charAbilities.value,
          habits: charHabits.value,
          appearance: charAppearance.value,
          guardrails: charGuardrails.value,
          notes: charNotes.value
        };
        const hasFormContent = Object.values(sections).some(v => v.trim());
        if (hasFormContent) {
          compContentInput.value = stitchCharacterMarkdown(sections);
          updateTokenCount();
        }
      } else if (category === 'companion') {
        const sections = {
          overview: compOverview.value,
          personality: compPersonality.value,
          perception: compPerception.value,
          communication: compCommunication.value,
          agency: compAgency.value,
          manifestation: compManifestation.value,
          capabilities: compCapabilities.value,
          initiative: compInitiative.value,
          combinedIdentity: compCombinedIdentity.value,
          bondDefaults: compBondDefaults.value,
          notes: compNotes.value
        };
        const hasFormContent = Object.values(sections).some(v => v.trim());
        if (hasFormContent) {
          compContentInput.value = stitchCompanionMarkdown(sections);
          updateTokenCount();
        }
      } else if (category === 'scenario') {
        const sections = {
          setting: scenarioSetting.value,
          userRole: scenarioUserRole.value,
          situation: scenarioSituation.value,
          dynamics: scenarioDynamics.value,
          expectations: scenarioExpectations.value,
          relationships: scenarioRelationships.value,
          rules: scenarioRules.value,
          tone: scenarioTone.value
        };
        const hasFormContent = Object.values(sections).some(v => v.trim());
        if (hasFormContent) {
          compContentInput.value = stitchScenarioMarkdown(sections);
          updateTokenCount();
        }
      } else if (['organization','institution','ensemble'].includes(category)) {
        const sections = {
          identity: orgIdentity.value,
          rule: orgRule.value,
          tone: orgTone.value,
          whatMatters: orgWhatMatters.value,
          rules: orgRules.value,
          guardrail: orgGuardrail.value,
          entry: orgEntry.value,
          people: orgPeople.value,
          canon: orgCanon.value,
          notes: orgNotes.value
        };
        const hasFormContent = Object.values(sections).some(v => v.trim());
        if (hasFormContent) {
          compContentInput.value = stitchOrganizationMarkdown(sections);
          updateTokenCount();
        }
      }

      tabEditorForm.classList.remove('active');
      tabEditorRaw.classList.add('active');
      editorFormPane.style.display = 'none';
      editorRawPane.style.display = 'block';
      activeEditorTab = 'raw';
    }
  }

  // 1.6: priority and pipeline are settable from the item, writing to the
  // same tracker fields Mission Control reads (comp.tracker.priority /
  // comp.tracker.pipeline). The pipeline steps come from Mission Control's
  // registry so the editor and MC never disagree about the step list.
  const FALLBACK_PIPELINE_STEPS = ['generated', 'goldenTemplate', 'test1', 'trimmed', 'test2', 'complete', 'published'];
  const FALLBACK_STEP_LABELS = { generated: 'Generated', goldenTemplate: '⭐ Template', test1: 'Test 1', trimmed: 'Trimmed', test2: 'Test 2', complete: 'Complete', published: 'Published' };

  function getEditorPipelineSteps(category) {
    const S = window.MissionControlState;
    return (S?.PIPELINE_STEPS?.[category]) || FALLBACK_PIPELINE_STEPS;
  }

  function getEditorStepLabel(step) {
    const S = window.MissionControlState;
    return (S?.STEP_LABELS?.[step]) || FALLBACK_STEP_LABELS[step] || step;
  }

  function readEditorPipeline() {
    const out = {};
    if (!compPipelineContainer) return out;
    compPipelineContainer.querySelectorAll('input[type="checkbox"][data-step]').forEach(cb => {
      out[cb.dataset.step] = cb.checked === true;
    });
    return out;
  }

  function renderEditorPipeline(category, pipeline) {
    if (!compPipelineContainer) return;
    const steps = getEditorPipelineSteps(category);
    const current = pipeline || readEditorPipeline();
    compPipelineContainer.innerHTML = steps.map(step => {
      const checked = current[step] === true;
      return `<label class="checkbox-label" style="font-size:0.8rem; white-space:nowrap;">
      <input type="checkbox" data-step="${escapeHTML(step)}" ${checked ? 'checked' : ''}>
      <span>${escapeHTML(getEditorStepLabel(step))}</span>
    </label>`;
    }).join('');
  }

  async function openComponentEditor(id = null) {
    editingComponentId = id;
    editingComponentSnapshot = null;
    templateSession = null;
    // A stub is consumed only by the editor session opened for it. Any
    // later direct editor open starts clean, so an abandoned stub build
    // cannot delete the stub or stamp its metadata onto another component.
    pendingStubId = null;
    pendingStubTracker = null;

    compNameInput.value = '';
    compContentInput.value = '';
    compCategorySelect.value = 'character';
    compLineageInput.value = '';
    compScenariosInput.value = '';
    compIsTemplateCheck.checked = false;
    btnCreateVariant.style.display = 'none';
    compTagsInput.value = '';
    compLorebookKeysInput.value = '';
    if (compPriorityInput) compPriorityInput.value = '';
    renderEditorPipeline('character', {});
    editorTokenCount.textContent = '0';
    btnDeleteComponent.style.display = id ? 'inline-flex' : 'none';
    document.getElementById('editor-title').textContent = id ? 'Edit Vault Component' : 'Create Vault Component';

    // Reset pane visibility
    activeEditorTab = 'raw';
    tabEditorForm.classList.remove('active');
    tabEditorRaw.classList.add('active');
    editorFormPane.style.display = 'none';
    editorRawPane.style.display = 'block';
    editorTabsContainer.style.display = 'none';

    // Clear form inputs
    const formFields = [
      charIdentity, charVersion, charCorePsychology, charInterpretiveLens, charBehavior, charVoice, charStrengthsFlaws, charRelationships, charAbilities, charHabits, charAppearance, charGuardrails, charNotes,
      scenarioSetting, scenarioUserRole, scenarioSituation, scenarioDynamics, scenarioExpectations, scenarioRelationships, scenarioRules, scenarioTone,
      compOverview, compPersonality, compPerception, compCommunication, compAgency, compManifestation,
      compCapabilities, compInitiative, compCombinedIdentity, compBondDefaults, compNotes,
      orgIdentity, orgRule, orgTone, orgWhatMatters, orgRules, orgGuardrail, orgEntry, orgPeople, orgCanon, orgNotes
    ];
    formFields.forEach(field => { if (field) field.value = ''; });

    if (id) {
      const comp = await window.ForgeDB.getComponent(id);
      if (comp) {
        editingComponentSnapshot = comp;
        compNameInput.value = comp.name;
        compContentInput.value = comp.content;
        compCategorySelect.value = comp.category;
        compLineageInput.value = comp.lineage || '';
        compScenariosInput.value = (comp.scenarios || []).join(', ');
        compIsTemplateCheck.checked = comp.isTemplate === true;
        btnCreateVariant.style.display = comp.isTemplate ? 'inline-flex' : 'none';
        compTagsInput.value = (comp.tags || []).join(', ');
        compLorebookKeysInput.value = (comp.lorebookKeys || []).join(', ');

        const roleEl = document.getElementById('comp-role');
        if (roleEl) roleEl.value = comp.tracker?.role || '';
        const factionEl = document.getElementById('comp-faction');
        if (factionEl) factionEl.value = comp.tracker?.faction || '';
        // 1.6: priority + pipeline load from the same tracker MC reads.
        if (compPriorityInput) compPriorityInput.value = comp.tracker?.priority || '';
        renderEditorPipeline(comp.category, comp.tracker?.pipeline || {});

        updateTokenCount();

        const timestampsCard = document.getElementById('editor-timestamps-card');
        const createdEl = document.getElementById('comp-created-at');
        const modifiedEl = document.getElementById('comp-modified-at');
        if (timestampsCard) {
          timestampsCard.style.display = 'block';
          const fmt = (str) => {
            if (!str) return '—';
            const d = new Date(str);
            if (isNaN(d.getTime())) return '—';
            return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' +
              d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
          };
          if (createdEl) createdEl.textContent = fmt(comp.createdAt);
          if (modifiedEl) modifiedEl.textContent = fmt(comp.modifiedAt || comp.updatedAt || comp.createdAt);
        }

        // Load Dependency Map (projects referencing this component)
        await loadComponentDependencies(id);

        // Update Delphi QA Diagnostic UI
        updateEditorDelphiUI(comp);
      }
    } else {
      const timestampsCard = document.getElementById('editor-timestamps-card');
      if (timestampsCard) timestampsCard.style.display = 'none';
      const depContainer = document.getElementById('editor-dep-container');
      if (depContainer) depContainer.innerHTML = '';
      updateEditorDelphiUI(null);
    }

    // Toggle Version History button visibility
    const btnHistory = document.getElementById('btn-version-history');
    if (btnHistory) btnHistory.style.display = id ? 'inline-flex' : 'none';

    ensureTemplateSession(compCategorySelect.value, compContentInput.value, {
      snapshot: editingComponentSnapshot, forceSnapshot: true
    });
    editorTabsContainer.style.display = 'flex';
    switchEditorTab('form');

    showView('editor-view');
    editorIsDirty = false;  // fresh open — nothing changed yet
  }

  // Load projects using this component for Dependency Map
  async function loadComponentDependencies(compTargetId) {
    const depContainer = document.getElementById('editor-dep-container');
    if (!depContainer) return;

    try {
      const allProjects = await window.ForgeDB.getAllProjects();
      const matchingProjects = allProjects.filter(p => (p.componentIds || []).includes(compTargetId));

      if (matchingProjects.length === 0) {
        depContainer.innerHTML = `<div class="dep-panel-empty">📦 Used in 0 Projects</div>`;
        return;
      }

      depContainer.innerHTML = `
        <div class="dep-panel">
          <div class="dep-panel-header">📦 Used in ${matchingProjects.length} Project${matchingProjects.length > 1 ? 's' : ''}</div>
          <div class="dep-panel-list">
            ${matchingProjects.map(p => `
              <div class="dep-item">
                <span class="dep-item-name">🤖 ${esc(p.name)}</span>
                <button class="btn btn-ghost btn-sm dep-open-btn" data-project-id="${esc(p.id)}">Open ↗</button>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    } catch (e) {
      console.error(e);
    }
  }

  function updateEditorDelphiUI(comp) {
    const btnDelphi = document.getElementById('btn-delphi-editor-qa');
    const delphiCard = document.getElementById('editor-delphi-card');
    const delphiBadge = document.getElementById('editor-delphi-badge');
    const delphiMeta = document.getElementById('editor-delphi-meta');
    const delphiOpenBtn = document.getElementById('btn-editor-open-delphi');

    if (!comp || !editingComponentId) {
      if (btnDelphi) btnDelphi.style.display = 'none';
      if (delphiCard) delphiCard.style.display = 'none';
      return;
    }

    const cat = comp.category || compCategorySelect.value || 'character';
    const isApplicable = cat === 'character' || cat === 'scenario' || ['organization','institution','ensemble'].includes(cat) || cat === 'companion';

    if (btnDelphi) btnDelphi.style.display = isApplicable ? 'inline-flex' : 'none';
    if (delphiCard) delphiCard.style.display = isApplicable ? 'block' : 'none';

    if (!isApplicable) return;

    const delphi = comp.delphi || null;
    if (delphi && delphi.verdict) {
      const v = String(delphi.verdict).toUpperCase();
      let cls = 'mc-delphi-none';
      let color = 'var(--text-primary)';
      if (v === 'READY') { cls = 'mc-delphi-ready'; color = '#4ade80'; }
      else if (v === 'NEEDS WORK') { cls = 'mc-delphi-warn'; color = '#fbbf24'; }
      else if (v === 'FAIL') { cls = 'mc-delphi-fail'; color = '#f87171'; }

      let flagSuffix = '';
      if (delphi.dimensions) {
        let flags = 0;
        ['coherence', 'dominance', 'triggers', 'crossModel'].forEach(k => {
          if (delphi.dimensions[k] === 'flag' || delphi.dimensions[k] === 'fail') flags++;
        });
        if (flags > 0 && v !== 'READY') flagSuffix = ` · ${flags}⚑`;
      }

      if (btnDelphi) {
        btnDelphi.innerHTML = `🔮 Delphi: <span style="color:${color}; font-weight:600; margin-left:3px;">${escapeHTML(v)}${flagSuffix}</span>`;
        btnDelphi.title = `Delphi QA: ${v} — Click to view diagnostic report, evidence highlights & version history`;
      }

      if (delphiBadge) {
        delphiBadge.className = `mc-delphi-badge ${cls}`;
        delphiBadge.textContent = `${v}${flagSuffix}`;
        delphiBadge.title = `Delphi QA: ${v} — Click to view report`;
      }

      if (delphiMeta) {
        const dateStr = delphi.timestamp ? new Date(delphi.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Previous run';
        const findingsCount = Array.isArray(delphi.findings) ? delphi.findings.length : 0;
        const historyCount = 1 + (Array.isArray(delphi.history) ? delphi.history.length : 0);
        const hasPinned = Boolean(delphi.pinned || (Array.isArray(delphi.history) && delphi.history.some(h => h && h.pinned)));
        const v2Sub = delphi.contentSnapshot
          ? `<div style="margin-top:3px; color:#c084fc;">${findingsCount} risk hypothesis${findingsCount === 1 ? '' : 'es'} · ${historyCount} snapshot${historyCount === 1 ? '' : 's'}${hasPinned ? ' · 📌 Baseline' : ''}</div>`
          : `<div style="margin-top:3px; color:#fbbf24;">Legacy v1 report · Re-run for v2 evidence &amp; failure modes</div>`;
        delphiMeta.innerHTML = `Audited ${dateStr} via <strong>${escapeHTML(delphi.model || 'model')}</strong>${v2Sub}`;
      }

      if (delphiOpenBtn) {
        delphiOpenBtn.textContent = '🔮 View Report / Compare';
        delphiOpenBtn.className = 'btn btn-secondary btn-sm';
      }
    } else {
      if (btnDelphi) {
        btnDelphi.innerHTML = '🔮 Delphi QA';
        btnDelphi.title = 'Run Delphi QA Diagnostic';
      }

      if (delphiBadge) {
        delphiBadge.className = 'mc-delphi-badge mc-delphi-none';
        delphiBadge.textContent = 'Not Run';
        delphiBadge.title = 'No diagnostic run yet — click to run';
      }

      if (delphiMeta) {
        delphiMeta.textContent = '9 Failure Modes · Verified Evidence · Version Diffs';
      }

      if (delphiOpenBtn) {
        delphiOpenBtn.textContent = '▶ Run Diagnostic';
        delphiOpenBtn.className = 'btn btn-primary btn-sm';
      }
    }
  }

  async function saveComponentForm() {
    if (templateSession && templateSession.active) {
      if (activeEditorTab === 'raw') reparseTemplateRawIfEdited();
      syncTemplateMirror();
    } else if (activeEditorTab === 'form') {
      if (compCategorySelect.value === 'character') {
        const sections = {
          identity: charIdentity.value,
          version: charVersion.value,
          corePsychology: charCorePsychology.value,
          interpretiveLens: charInterpretiveLens.value,
          behavior: charBehavior.value,
          voice: charVoice.value,
          strengthsFlaws: charStrengthsFlaws.value,
          relationships: charRelationships.value,
          abilities: charAbilities.value,
          habits: charHabits.value,
          appearance: charAppearance.value,
          guardrails: charGuardrails.value,
          notes: charNotes.value
        };
        const stitched = stitchCharacterMarkdown(sections);
        if (stitched.trim()) {
          compContentInput.value = stitched;
        }
      } else if (compCategorySelect.value === 'companion') {
        const sections = {
          overview: compOverview.value,
          personality: compPersonality.value,
          perception: compPerception.value,
          communication: compCommunication.value,
          agency: compAgency.value,
          manifestation: compManifestation.value,
          capabilities: compCapabilities.value,
          initiative: compInitiative.value,
          combinedIdentity: compCombinedIdentity.value,
          bondDefaults: compBondDefaults.value,
          notes: compNotes.value
        };
        const stitched = stitchCompanionMarkdown(sections);
        if (stitched.trim()) {
          compContentInput.value = stitched;
        }
      } else if (compCategorySelect.value === 'scenario') {
        const sections = {
          setting: scenarioSetting.value,
          userRole: scenarioUserRole.value,
          situation: scenarioSituation.value,
          dynamics: scenarioDynamics.value,
          expectations: scenarioExpectations.value,
          relationships: scenarioRelationships.value,
          rules: scenarioRules.value,
          tone: scenarioTone.value
        };
        const stitched = stitchScenarioMarkdown(sections);
        if (stitched.trim()) {
          compContentInput.value = stitched;
        }
      } else if (['organization','institution','ensemble'].includes(compCategorySelect.value)) {
        const sections = {
          identity: orgIdentity.value,
          rule: orgRule.value,
          tone: orgTone.value,
          whatMatters: orgWhatMatters.value,
          rules: orgRules.value,
          guardrail: orgGuardrail.value,
          entry: orgEntry.value,
          people: orgPeople.value,
          canon: orgCanon.value,
          notes: orgNotes.value
        };
        const stitched = stitchOrganizationMarkdown(sections);
        if (stitched.trim()) {
          compContentInput.value = stitched;
        }
      }
    }

    const name = compNameInput.value.trim();
    const content = compContentInput.value.trim();
    if (!name || !content) {
      setTemplateEditorStatus('✗ Save refused: Name and generated Content are required. Notes alone do not compile into Content.');
      showToast('Name and Content are required fields.', 'error');
      return;
    }

    // Duplicate / Similarity Detection check for new components
    if (!editingComponentId && window.ForgeDB?.findSimilarComponents) {
      try {
        const allComps = await window.ForgeDB.getAllComponents();
        const similars = window.ForgeDB.findSimilarComponents(name, allComps, 0.85);
        if (similars.length > 0) {
          const matchNames = similars.map(s => s.name).join(', ');
          const confirmProceed = await showConfirmModal({
            title: '⚠️ Similar Component Detected',
            message: `Highly similar component(s) already exist in your Vault: <strong>"${escapeHTML(matchNames)}"</strong>.<br><br>Save anyway?`,
            okText: 'Save Anyway',
            cancelText: 'Cancel'
          });
          if (!confirmProceed) return;
        }
      } catch (e) {
        console.error(e);
      }
    }

    const tags = compTagsInput.value.split(',')
      .map(t => t.trim())
      .filter(Boolean);

    // #6: editable lorebook keys override the name+aliases default at export.
    // Blank means "use the default" (resolveLorebookKeys falls back).
    const lorebookKeys = compLorebookKeysInput.value.split(',')
      .map(k => k.trim())
      .filter(Boolean);

    const scenarios = compScenariosInput.value.split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const roleVal = document.getElementById('comp-role')?.value || '';
    const factionVal = document.getElementById('comp-faction')?.value || '';
    // 1.6: priority + pipeline save to the same tracker fields MC reads.
    // Pipeline is only included when the editor rendered steps for it; an
    // empty read means the container never rendered, and omitting it lets
    // the save merge preserve the existing pipeline instead of wiping it.
    const trackerPatch = {
      ...(pendingStubTracker || {}),
      role: roleVal,
      faction: factionVal,
      priority: compPriorityInput?.value || pendingStubTracker?.priority || null
    };
    const pipelineFromForm = readEditorPipeline();
    if (Object.keys(pipelineFromForm).length > 0) trackerPatch.pipeline = pipelineFromForm;

    let record = {
      id: editingComponentId,
      name,
      content,
      category: compCategorySelect.value,
      lineage: compLineageInput.value.trim(),
      scenarios,
      isTemplate: compIsTemplateCheck.checked,
      tags,
      lorebookKeys,
      tracker: trackerPatch
    };
    if (templateSession && templateSession.active) {
      // Re-read before writing so structured members/relationships or
      // Phase C fields edited in their own surfaces are never clobbered
      // by the editor-open snapshot.
      const freshExisting = editingComponentId
        ? await window.ForgeDB.getComponent(editingComponentId)
        : editingComponentSnapshot;
      record = window.AnansiTemplateConversion.buildSavePayload(
        freshExisting || editingComponentSnapshot, templateSession.state, templateSession.template, record);
      record.id = editingComponentId;
    }

    try {
      const saved = await window.ForgeDB.saveComponent(record);
      // Bind the editor to the saved UUID before closing the stub loop.
      // If closure bookkeeping fails, saving again updates this component
      // and retries closure instead of creating a duplicate.
      editingComponentId = saved.id;

      if (pendingStubId) {
        try {
          const stub = await window.ForgeDB.getTrackerRecord(pendingStubId);
          if (stub) {
            await window.ForgeDB.saveTrackerRecord({
              ...stub,
              status: 'Built',
              promotedToVaultId: saved.id,
              promotedAt: new Date().toISOString()
            });
          }

          const originStoryId = pendingStubTracker?.originStoryId || stub?.originStoryId || null;
          if (originStoryId) {
            const story = await window.ForgeDB.getTrackerRecord(originStoryId);
            if (story?.assetType === 'story') {
              const linkedVaultIds = Array.from(new Set([...(story.linkedVaultIds || []), saved.id]));
              await window.ForgeDB.saveTrackerRecord({ ...story, linkedVaultIds });
            }
          }

          pendingStubId = null;
          pendingStubTracker = null;
          if (window.MissionControl) await window.MissionControl.loadAll();
        } catch (closureErr) {
          console.error('Component saved, but stub closure bookkeeping failed:', closureErr);
          showToast(`Component "${name}" saved, but its stub/story link did not close. Save again to retry.`, 'warning', 0);
          return;
        }
      }
      editingComponentSnapshot = saved;
      if (templateSession && templateSession.active) {
        ensureTemplateSession(saved.category, saved.content, { snapshot: saved, forceSnapshot: true });
        setTemplateEditorStatus(`✓ Saved "${name}" with template data and generated content mirror.`);
      }
      editorIsDirty = false;  // saved — clear dirty flag
      showToast(`Component "${name}" saved!`, 'success');
      showView('welcome-view');
      refreshVaultList();
    } catch (err) {
      console.error(err);
      setTemplateEditorStatus(`✗ Save failed: ${err.message || err}. Your editor changes remain unsaved.`);
      showToast('Failed to save component', 'error');
    }
  }

  async function createComponentVariant() {
    if (!editingComponentId) return;

    // Get current template state from editor form
    const originalName = compNameInput.value.trim();
    let originalLineage = compLineageInput.value.trim();

    // #7: the variant inherits the source's tracker — a variant is the same
    // character in another season / universe, not a blank record.
    const sourceComp = await window.ForgeDB.getComponent(editingComponentId);
    const sourceTracker = sourceComp?.tracker || {};

    // Auto-fallback lineage to template name if blank
    if (!originalLineage) {
      originalLineage = originalName;
      compLineageInput.value = originalLineage;
      // Auto-save the template's lineage change silently
      if (sourceComp) {
        sourceComp.lineage = originalLineage;
        await window.ForgeDB.saveComponent(sourceComp);
      }
    }

    // Prompts
    let variantName;
    if (typeof showPromptModal === 'function') {
      variantName = await showPromptModal({
        title: '✨ Create Variant Component',
        message: 'Enter Variant Name:',
        defaultValue: `${originalName} (Scenario Variant)`,
        okText: 'Next',
        cancelText: 'Cancel'
      });
    } else {
      variantName = prompt('Enter Variant Name:', `${originalName} (Scenario Variant)`);
    }
    if (!variantName) return; // User cancelled

    const defaultScenarios = compScenariosInput.value.trim();
    let variantScenariosStr;
    if (typeof showPromptModal === 'function') {
      variantScenariosStr = await showPromptModal({
        title: '🎬 Variant Scenarios',
        message: 'Enter Scenarios (comma-separated):',
        defaultValue: defaultScenarios,
        okText: 'Next',
        cancelText: 'Cancel'
      });
    } else {
      variantScenariosStr = prompt('Enter Scenarios (comma-separated):', defaultScenarios);
    }
    if (variantScenariosStr === null) return; // User cancelled

    // #7: ask which universe at creation — the alternate-universe use case
    // is the point of a variant. Defaults to the source's universe.
    let variantUniverse = sourceTracker.universe || '';
    if (typeof showPromptModal === 'function') {
      const universeAnswer = await showPromptModal({
        title: '🌐 Variant Universe',
        message: 'Which universe does this variant belong to? (Leave blank to keep the source universe.)',
        defaultValue: variantUniverse,
        okText: 'Create Variant',
        cancelText: 'Cancel'
      });
      if (universeAnswer === null) return; // User cancelled
      variantUniverse = (universeAnswer || '').trim();
    } else {
      const universeAnswer = prompt('Variant Universe (blank keeps the source universe):', variantUniverse);
      if (universeAnswer === null) return; // User cancelled
      variantUniverse = (universeAnswer || '').trim();
    }

    // Sync form content first
    const category = compCategorySelect.value;
    if (templateSession && templateSession.active) {
      if (activeEditorTab === 'raw') reparseTemplateRawIfEdited();
      syncTemplateMirror();
    } else if (activeEditorTab === 'form') {
      if (category === 'character') {
        const sections = {
          identity: charIdentity.value,
          version: charVersion.value,
          corePsychology: charCorePsychology.value,
          interpretiveLens: charInterpretiveLens.value,
          behavior: charBehavior.value,
          voice: charVoice.value,
          strengthsFlaws: charStrengthsFlaws.value,
          relationships: charRelationships.value,
          abilities: charAbilities.value,
          habits: charHabits.value,
          appearance: charAppearance.value,
          guardrails: charGuardrails.value,
          notes: charNotes.value
        };
        compContentInput.value = stitchCharacterMarkdown(sections);
      } else if (category === 'companion') {
        const sections = {
          overview: compOverview.value,
          personality: compPersonality.value,
          perception: compPerception.value,
          communication: compCommunication.value,
          agency: compAgency.value,
          manifestation: compManifestation.value,
          capabilities: compCapabilities.value,
          initiative: compInitiative.value,
          combinedIdentity: compCombinedIdentity.value,
          bondDefaults: compBondDefaults.value,
          notes: compNotes.value
        };
        compContentInput.value = stitchCompanionMarkdown(sections);
      } else if (category === 'scenario') {
        const sections = {
          setting: scenarioSetting.value,
          userRole: scenarioUserRole.value,
          situation: scenarioSituation.value,
          dynamics: scenarioDynamics.value,
          expectations: scenarioExpectations.value,
          relationships: scenarioRelationships.value,
          rules: scenarioRules.value,
          tone: scenarioTone.value
        };
        compContentInput.value = stitchScenarioMarkdown(sections);
      } else if (['organization','institution','ensemble'].includes(category)) {
        const sections = {
          identity: orgIdentity.value,
          rule: orgRule.value,
          tone: orgTone.value,
          whatMatters: orgWhatMatters.value,
          rules: orgRules.value,
          guardrail: orgGuardrail.value,
          entry: orgEntry.value,
          people: orgPeople.value,
          canon: orgCanon.value,
          notes: orgNotes.value
        };
        compContentInput.value = stitchOrganizationMarkdown(sections);
      }
    }

    const content = compContentInput.value.trim();
    const tags = compTagsInput.value.split(',').map(t => t.trim()).filter(Boolean);
    const scenarios = variantScenariosStr.split(',').map(s => s.trim()).filter(Boolean);

    const variantRecord = {
      name: variantName.trim(),
      content,
      ...(templateSession && templateSession.active ? {
        templateData: window.AnansiTemplateConversion.buildTemplateData(
          templateSession.state, templateSession.template)
      } : {}),
      category,
      lineage: originalLineage,
      scenarios,
      isTemplate: false,
      tags,
      // #7: inherit the source tracker (role / faction / universe / priority).
      // Pipeline is deliberately NOT copied — a new variant has not been
      // through the pipeline yet, so it starts fresh.
      tracker: {
        role: sourceTracker.role || '',
        faction: sourceTracker.faction || '',
        universe: variantUniverse,
        priority: sourceTracker.priority ?? null
      }
    };

    try {
      const savedVariant = await window.ForgeDB.saveComponent(variantRecord);
      showToast(`Variant "${variantName}" created!`, 'success');

      // Open the new variant in editor
      await openComponentEditor(savedVariant.id);

      // Focus target field
      if (category === 'character') {
        if (charNotes) {
          charNotes.focus({ preventScroll: true });
          const grid = charNotes.closest('.form-grid');
          if (grid) grid.scrollTop = grid.scrollHeight;
        }
      } else if (category === 'companion') {
        // Land on Bond & Host Relationship: the field the author fills in when
        // varianting an agnostic template for a specific host.
        if (compBondDefaults) {
          compBondDefaults.focus({ preventScroll: true });
          const grid = compBondDefaults.closest('.form-grid');
          if (grid) grid.scrollTop = grid.scrollHeight;
        }
      } else if (category === 'scenario') {
        if (scenarioTone) {
          scenarioTone.focus({ preventScroll: true });
          const grid = scenarioTone.closest('.form-grid');
          if (grid) grid.scrollTop = grid.scrollHeight;
        }
      } else if (['organization','institution','ensemble'].includes(category)) {
        if (orgNotes) {
          orgNotes.focus({ preventScroll: true });
          const grid = orgNotes.closest('.form-grid');
          if (grid) grid.scrollTop = grid.scrollHeight;
        }
      }
    } catch (err) {
      console.error(err);
      showToast('Failed to create variant component.', 'error');
    }
  }

  async function deleteComponentForm() {
    if (!editingComponentId) return;
    const confirmed = await showConfirmModal({
      title: '🗑️ Delete Component',
      message: 'Are you sure you want to delete this component from the Vault?',
      okText: 'Delete',
      cancelText: 'Cancel',
      danger: true
    });
    if (!confirmed) return;

    try {
      await window.ForgeDB.deleteComponent(editingComponentId);
      showToast('Component deleted', 'success');
      showView('welcome-view');
      refreshVaultList();
    } catch (err) {
      console.error(err);
      showToast('Deletion failed', 'error');
    }
  }

  function updateTokenCount() {
    const text = compContentInput.value;
    const tokens = Math.round(text.length / 4);
    editorTokenCount.textContent = tokens;
  }

  // --- Drag & Drop Card Imports ---

  function initDragAndDrop() {
    const preventDefaults = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(evt => {
      mainCanvas.addEventListener(evt, preventDefaults, false);
      dropZone.addEventListener(evt, preventDefaults, false);
    });

    ['dragenter', 'dragover'].forEach(evt => {
      mainCanvas.addEventListener(evt, () => dropZone.classList.add('drag-over'), false);
    });
    ['dragleave', 'drop'].forEach(evt => {
      mainCanvas.addEventListener(evt, () => dropZone.classList.remove('drag-over'), false);
    });

    mainCanvas.addEventListener('drop', handleFileDrop, false);
  }

  function handleFileDrop(e) {
    const dt = e.dataTransfer;
    const files = dt.files;
    handleImportFiles(files);
  }

  async function handleImportFiles(files) {
    if (!files || files.length === 0) return;

    const file = files[0];
    const extension = file.name.split('.').pop().toLowerCase();

    if (!['json', 'png'].includes(extension)) {
      showToast('Unsupported file type. Please upload a .json or .png card.', 'error');
      return;
    }

    showToast(`Parsing card: ${file.name}...`, 'info');

    try {
      let cardJSON = null;

      if (extension === 'json') {
        const text = await file.text();
        cardJSON = JSON.parse(text);
      } else {
        cardJSON = await window.PNGHandler.extract(file);
      }

      if (!cardJSON) {
        showToast('Failed to find character metadata in file. Is this a valid SillyTavern PNG Card?', 'error');
        return;
      }

      const data = cardJSON.data || cardJSON;
      if (!data.name && !data.description) {
        showToast('Card lacks standard character fields (name or description).', 'error');
        return;
      }

      // Start breakout wizard!
      window.BreakoutWizard.start(cardJSON, file.name, file);

    } catch (err) {
      console.error(err);
      showToast(`Parse failed: ${err.message}`, 'error');
    }
  }

  // --- API Configuration ---

  // --- API Configuration (model registry) ---

  function apiEditingProfile() {
    return apiEditingModels.find(m => m.id === apiEditingId) || apiEditingModels[0] || null;
  }

  function syncFormToEditing() {
    const prof = apiEditingProfile();
    if (!prof) return;
    if (apiModelName) prof.name = apiModelName.value.trim();
    if (apiProvider) prof.provider = apiProvider.value;
    if (apiModel) prof.model = apiModel.value.trim();
    if (apiKey) prof.apiKey = apiKey.value.trim();
    if (apiUrl) prof.baseUrl = apiUrl.value.trim();
  }

  function fillModelForm(prof) {
    if (!prof) return;
    if (apiModelName) apiModelName.value = prof.name || '';
    if (apiProvider) apiProvider.value = prof.provider || 'gemini';
    if (apiModel) apiModel.value = prof.model || '';
    if (apiKey) apiKey.value = prof.apiKey || '';
    if (apiUrl) apiUrl.value = prof.baseUrl || '';
    toggleApiUrlGroup();
  }

  function renderModelSelects() {
    const forge = window.ForgeLLM || {};
    const savedActive = forge.getActiveModelId ? forge.getActiveModelId() : null;
    const savedDelphi = forge.getDelphiModelId ? forge.getDelphiModelId() : null;
    const editHadOptions = apiModelSelect && apiModelSelect.options.length > 0;
    const activeHadOptions = apiActiveModelSelect && apiActiveModelSelect.options.length > 0;
    const delphiHadOptions = apiDelphiModelSelect && apiDelphiModelSelect.options.length > 0;
    const prevActive = activeHadOptions ? apiActiveModelSelect.value : null;
    const prevDelphi = delphiHadOptions ? apiDelphiModelSelect.value : null;
    const editing = apiEditingProfile();
    const editSel = (editing && apiEditingModels.find(m => m.id === editing.id)) ? editing.id : (apiEditingModels[0] ? apiEditingModels[0].id : '');
    const activeSel = (prevActive !== null && apiEditingModels.find(m => m.id === prevActive))
      ? prevActive
      : (apiEditingModels.find(m => m.id === savedActive) ? savedActive : (apiEditingModels[0] ? apiEditingModels[0].id : ''));
    const delphiSel = (prevDelphi !== null)
      ? (apiEditingModels.find(m => m.id === prevDelphi) ? prevDelphi : '')
      : (apiEditingModels.find(m => m.id === savedDelphi) ? savedDelphi : '');
    const label = m => m.name || ((m.provider || '') + ' / ' + (m.model || ''));
    if (apiModelSelect) {
      apiModelSelect.innerHTML = '';
      apiEditingModels.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = label(m);
        apiModelSelect.appendChild(opt);
      });
      if (editSel) apiModelSelect.value = editSel;
    }
    if (apiActiveModelSelect) {
      apiActiveModelSelect.innerHTML = '';
      apiEditingModels.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = label(m);
        apiActiveModelSelect.appendChild(opt);
      });
      if (activeSel) apiActiveModelSelect.value = activeSel;
    }
    if (apiDelphiModelSelect) {
      apiDelphiModelSelect.innerHTML = '';
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = '— Disabled (single-model audits only) —';
      apiDelphiModelSelect.appendChild(noneOpt);
      apiEditingModels.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = label(m);
        apiDelphiModelSelect.appendChild(opt);
      });
      apiDelphiModelSelect.value = delphiSel;
    }
    if (btnDeleteApiModel) btnDeleteApiModel.disabled = apiEditingModels.length <= 1;
  }

  function openApiModal() {
    const forge = window.ForgeLLM || {};
    apiEditingModels = (forge.getModels ? forge.getModels() : []).map(m => ({ ...m }));
    if (!apiEditingModels.length) {
      apiEditingModels = [{ id: 'm_default', name: 'Gemini / gemini-1.5-flash', provider: 'gemini', model: 'gemini-1.5-flash', apiKey: '', baseUrl: '', maxTokens: 2048 }];
    }
    const savedActive = forge.getActiveModelId ? forge.getActiveModelId() : null;
    apiEditingId = apiEditingModels.find(m => m.id === savedActive) ? savedActive : apiEditingModels[0].id;
    renderModelSelects();
    fillModelForm(apiEditingProfile());
    modalOverlay.classList.remove('hidden');
  }

  function onApiModelSelectChange() {
    syncFormToEditing();
    if (apiModelSelect) apiEditingId = apiModelSelect.value;
    fillModelForm(apiEditingProfile());
  }

  function toggleApiUrlGroup() {
    const provider = apiProvider ? apiProvider.value : '';
    if (['chutes', 'lmstudio', 'ollama', 'custom'].includes(provider)) {
      if (apiUrlGroup) apiUrlGroup.style.display = 'block';
      if (provider === 'chutes' && apiUrl && !apiUrl.value.trim()) {
        apiUrl.value = 'https://llm.chutes.ai/v1';
      }
      if (provider === 'ollama' && apiUrl && !apiUrl.value.trim()) {
        apiUrl.value = 'http://localhost:11434/v1';
      }
    } else if (apiUrlGroup) {
      apiUrlGroup.style.display = 'none';
    }
  }

  function newApiModelId() {
    return 'm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function addApiModel() {
    syncFormToEditing();
    const prof = { id: newApiModelId(), name: 'New model', provider: 'gemini', model: '', apiKey: '', baseUrl: '', maxTokens: 2048 };
    apiEditingModels.push(prof);
    apiEditingId = prof.id;
    renderModelSelects();
    fillModelForm(prof);
  }

  function duplicateApiModel() {
    syncFormToEditing();
    const srcProf = apiEditingProfile();
    if (!srcProf) return;
    const prof = { ...srcProf, id: newApiModelId(), name: (srcProf.name || 'Model') + ' (copy)' };
    apiEditingModels.push(prof);
    apiEditingId = prof.id;
    renderModelSelects();
    fillModelForm(prof);
  }

  async function deleteApiModel() {
    if (apiEditingModels.length <= 1) {
      showToast('Cannot delete the last model.', 'info');
      return;
    }
    const prof = apiEditingProfile();
    if (!prof) return;
    const confirmed = await showConfirmModal({
      title: 'Delete Model',
      message: `Delete model <strong>"${escapeHTML(prof.name || prof.model)}"</strong>?`,
      okText: 'Delete',
      cancelText: 'Cancel',
      danger: true
    });
    if (!confirmed) return;
    apiEditingModels = apiEditingModels.filter(m => m.id !== prof.id);
    if (apiEditingId === prof.id) apiEditingId = apiEditingModels[0].id;
    renderModelSelects();
    fillModelForm(apiEditingProfile());
  }

  function saveApiConfig() {
    syncFormToEditing();
    const forge = window.ForgeLLM || {};
    if (forge.saveModels) forge.saveModels(apiEditingModels);
    const activeId = apiActiveModelSelect ? apiActiveModelSelect.value : (apiEditingModels[0] ? apiEditingModels[0].id : null);
    const delphiId = apiDelphiModelSelect ? apiDelphiModelSelect.value : '';
    if (forge.setActiveModelId && activeId) forge.setActiveModelId(activeId);
    if (forge.setDelphiModelId) forge.setDelphiModelId(delphiId || null);
    showToast('API Configuration saved!', 'success');
    modalOverlay.classList.add('hidden');
  }

  // --- Vault Backup & Restore ---

  function formatBytes(b) {
    if (b > 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
    if (b > 1048576) return (b / 1048576).toFixed(1) + ' MB';
    if (b > 1024) return (b / 1024).toFixed(1) + ' KB';
    return b + ' B';
  }

  // Promise-based export options dialog. Resolves to an options object for
  // exportVault(), or null when the user cancels. Follows the omni-overlay
  // pattern used by the confirm modal.
  function showExportOptionsDialog(sections) {
    return new Promise((resolve) => {
      let done = false;
      const overlay = document.createElement('div');
      overlay.className = 'omni-overlay';
      overlay.style.zIndex = '10000';
      const finish = (val) => { if (!done) { done = true; overlay.remove(); resolve(val); } };

      const byKey = Object.fromEntries(sections.map(s => [s.key, s]));
      const sizeNote = (key) => {
        const s = byKey[key] || (key === 'compiled_cards' ? byKey.compiled_cards : null);
        return s ? ` — ${formatBytes(s.bytes)} (${(s.items || 0).toLocaleString()} items)` : '';
      };
      const optRow = (key, label, note, checked = true) => `
        <label style="display:flex;align-items:flex-start;gap:10px;padding:8px 0;cursor:pointer;font-size:.9rem;">
          <input type="checkbox" data-opt="${key}" ${checked ? 'checked' : ''} style="margin-top:3px;">
          <span><strong>${label}</strong><span style="color:var(--text-secondary);">${sizeNote(key)}</span><br>
          <span style="color:var(--text-secondary);font-size:.8rem;">${note}</span></span>
        </label>`;

      const disposable = (window.SlimExport && window.SlimExport.DISPOSABLE_STORES) || [
        { store: 'chat_history' }, { store: 'snapshots' }, { store: 'auto_backups' },
        { store: 'ensemble_runs' }, { store: 'bio_assistant_sessions' },
      ];
      const disposableList = disposable.map(d =>
        `<li><code>${escapeHTML(d.store)}</code>${d.label ? ' — ' + escapeHTML(d.label) : ''}</li>`).join('');

      overlay.innerHTML = `
      <div class="omni-backdrop"></div>
      <div class="omni-panel" style="max-width: 560px; padding: 24px; text-align: left; max-height: 88vh; overflow: auto;">
        <h3 style="margin-top:0;margin-bottom:6px;font-size:1.1rem;">💾 Export Vault Backup</h3>
        <p style="margin:0 0 8px;font-size:.85rem;color:var(--text-secondary);">Slim by default: no embedded covers, version history capped at 3 per component, compiled cards in physical storage. Components, projects, personas, universes, tracker records and cover references are always included. A full export is explicit — tick embedded covers, set the cap to 0, and untick the compiled-cards sidecar to retain everything in one file.</p>
        <div>
          ${optRow('covers', 'Embedded covers (full export)', 'Base64 images — usually the dominant file size. Slim is the default: cover references are always included, so Gallery still knows where every cover lives. Tick only for a full, self-contained backup.', false)}
          ${optRow('activity_log', 'Activity log', 'Diagnostic log (evidence). Not needed to restore production state.')}
          <label style="display:flex;align-items:center;gap:10px;padding:8px 0;font-size:.9rem;">
            <span><strong>Max versions per component</strong>${sizeNote('component_versions')}<br>
            <span style="color:var(--text-secondary);font-size:.8rem;">Slim default 3. 0 = no limit (full). The database already keeps at most 10 per component.</span></span>
            <input type="number" id="export-version-cap" min="0" value="3" style="width:70px;margin-left:auto;" class="mc-modal-input">
          </label>
          ${optRow('history_sidecar', 'History sidecar download', 'Separate .forge.json file with every version beyond the cap plus all orphan versions of deleted components (manifest with counts + hash). History moves, never deletes. Import it through the same Restore button.', true)}
          ${optRow('compiled_cards', 'Compiled cards to physical storage', 'Derived card bodies leave the slim backup (a {hash, bytes, storage:"physical"} reference stays) and download as a separate compiled-cards .forge.json, like cover images. Untick to retain bodies in the backup (full export).', true)}
        </div>
        <div style="margin:10px 0;padding:10px;border:1px solid var(--border-color, #444);border-radius:8px;font-size:.85rem;">
          <strong>Disposable stores — named, not exported:</strong>
          <ul style="margin:6px 0 0;padding-left:18px;color:var(--text-secondary);">${disposableList}</ul>
          <p style="margin:6px 0 0;color:var(--text-secondary);font-size:.8rem;">Tracker metric snapshots are classified evidence; rollup/sidecar is a later slice, so tracker records ride as-is for now. API keys and secret URLs never enter an export.</p>
        </div>
        <div style="margin:12px 0;font-size:.9rem;">Estimated backup size: <strong id="export-est-size">…</strong></div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button id="export-opts-cancel" class="btn btn-ghost" style="padding:8px 16px;">Cancel</button>
          <button id="export-opts-ok" class="btn btn-primary" style="padding:8px 16px;">Download Backup</button>
        </div>
      </div>`;
      document.body.appendChild(overlay);

      const updateEst = () => {
        let bytes = 0;
        const slimCards = overlay.querySelector('[data-opt="compiled_cards"]').checked;
        for (const s of sections) {
          if (s.key === 'compiled_cards') continue; // already inside projects
          if (s.key === 'covers' && !overlay.querySelector('[data-opt="covers"]').checked) continue;
          if (s.key === 'activity_log' && !overlay.querySelector('[data-opt="activity_log"]').checked) continue;
          bytes += s.bytes;
        }
        if (slimCards && byKey.compiled_cards) bytes -= byKey.compiled_cards.bytes;
        overlay.querySelector('#export-est-size').textContent =
          '≈ ' + formatBytes(Math.max(0, bytes)) + ' (versions capped at export; sidecars download separately)';
      };
      overlay.querySelectorAll('[data-opt]').forEach(cb => cb.addEventListener('change', updateEst));
      overlay.querySelector('#export-version-cap').addEventListener('input', updateEst);
      overlay.querySelector('#export-opts-cancel').addEventListener('click', () => finish(null));
      overlay.querySelector('.omni-backdrop').addEventListener('click', () => finish(null));
      overlay.querySelector('#export-opts-ok').addEventListener('click', () => {
        const capRaw = overlay.querySelector('#export-version-cap').value;
        const cap = parseInt(capRaw, 10);
        finish({
          includeCovers: overlay.querySelector('[data-opt="covers"]').checked,
          includeActivityLog: overlay.querySelector('[data-opt="activity_log"]').checked,
          versionCap: Number.isFinite(cap) ? Math.max(0, cap) : 3,
          includeHistorySidecar: overlay.querySelector('[data-opt="history_sidecar"]').checked,
          slimCompiledCards: overlay.querySelector('[data-opt="compiled_cards"]').checked,
          includeCompiledCardsSidecar: overlay.querySelector('[data-opt="compiled_cards"]').checked,
        });
      });
      updateEst();
    });
  }

  function downloadJsonFile(payload, filename) {
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return json.length;
  }

  async function downloadVaultBundle(bundle, slim) {
    const names = window.SlimExport
      ? window.SlimExport.exportFilenames(bundle._exportedAt, slim)
      : { bundle: `anansi-forge-backup-${new Date().toISOString().slice(0, 10)}${slim ? '-slim' : ''}.forge.json` };
    return downloadJsonFile(bundle, names.bundle);
  }

  // Explicit FULL export options: self-contained rollback. Covers in,
  // no version cap, compiledCard bodies retained, no sidecars needed.
  const FULL_EXPORT_OPTIONS = Object.freeze({
    includeCovers: true,
    includeActivityLog: true,
    versionCap: 0,
    includeHistorySidecar: false,
    slimCompiledCards: false,
    includeCompiledCardsSidecar: false,
  });

  async function handleExportVault({ showDialog = true, options: presetOptions = null } = {}) {
    try {
      // Slim default (cap 3, compiled cards physical, sidecars on). A
      // full export is always an explicit choice — dialog controls or
      // FULL_EXPORT_OPTIONS from a caller that needs a self-contained
      // rollback (restore / purge gates).
      let options = window.SlimExport
        ? { ...window.SlimExport.DEFAULT_EXPORT_OPTIONS }
        : (window.CoverReferences
          ? { ...window.CoverReferences.DEFAULT_EXPORT_OPTIONS }
          : { includeCovers: false, includeActivityLog: true, versionCap: 3, includeHistorySidecar: true, slimCompiledCards: true, includeCompiledCardsSidecar: true });
      if (presetOptions) options = { ...options, ...presetOptions };
      if (showDialog) {
        const sections = await window.ForgeDB.getExportSectionSizes();
        const chosen = await showExportOptionsDialog(sections);
        if (!chosen) return; // user cancelled
        options = chosen;
      }
      const pkg = window.ForgeDB.exportVaultPackage
        ? await window.ForgeDB.exportVaultPackage(options)
        : { bundle: await window.ForgeDB.exportVault(options), historySidecar: null, compiledCardsSidecar: null };
      const bundle = pkg.bundle;
      const slim = window.SlimExport
        ? window.SlimExport.isSlimExport(options)
        : (!options.includeCovers || !options.includeActivityLog || options.versionCap > 0);
      const names = window.SlimExport
        ? window.SlimExport.exportFilenames(bundle._exportedAt, slim)
        : { bundle: 'anansi-forge-backup.forge.json', historySidecar: 'anansi-forge-backup-history.forge.json', compiledCardsSidecar: 'anansi-forge-backup-compiled-cards.forge.json' };
      const bytes = downloadJsonFile(bundle, names.bundle);
      const extras = [];
      // Stagger sidecar downloads so browsers do not swallow multiples.
      if (pkg.historySidecar) {
        await new Promise(r => setTimeout(r, 350));
        downloadJsonFile(pkg.historySidecar, names.historySidecar);
        extras.push(`history sidecar (${pkg.historySidecar.manifest.records} versions)`);
      }
      if (pkg.compiledCardsSidecar) {
        await new Promise(r => setTimeout(r, 350));
        downloadJsonFile(pkg.compiledCardsSidecar, names.compiledCardsSidecar);
        extras.push(`compiled-cards sidecar (${pkg.compiledCardsSidecar.manifest.records} cards)`);
      }
      const total = (bundle.components?.length || 0) + (bundle.projects?.length || 0) + (bundle.personas?.length || 0);
      showToast(`Vault exported — ${total} records, ${formatBytes(bytes)}${extras.length ? ' + ' + extras.join(' + ') : ''}.`, 'success');
    } catch (err) {
      console.error(err);
      showToast('Export failed: ' + err.message, 'error');
    }
  }

  // Compiled-cards sidecar import preview: stored card (what it was) vs
  // the card on the project now. User decides update vs keep for
  // differing bodies; reference-only projects repopulate either way.
  // Resolves 'update-all' | 'keep' | null (cancel).
  function showCompiledCardsImportDialog(preview) {
    return new Promise((resolve) => {
      let done = false;
      const overlay = document.createElement('div');
      overlay.className = 'omni-overlay';
      overlay.style.zIndex = '10000';
      const finish = (val) => { if (!done) { done = true; overlay.remove(); resolve(val); } };
      const rows = preview.rows.slice(0, 40).map(r => `
        <li style="margin:4px 0;"><strong>${escapeHTML(r.projectName || r.projectId)}</strong>
          — ${escapeHTML(r.status)}: <span style="color:var(--text-secondary);">${escapeHTML(r.diffText || r.reason || '')}</span></li>`).join('');
      const more = preview.rows.length > 40 ? `<p style="font-size:.85rem;color:var(--text-secondary);">…and ${preview.rows.length - 40} more.</p>` : '';
      const differs = preview.rows.filter(r => r.status === 'offer-update').length;
      const repopulate = preview.rows.filter(r => r.status === 'repopulate').length;
      overlay.innerHTML = `
      <div class="omni-backdrop"></div>
      <div class="omni-panel" style="max-width: 600px; padding: 24px; text-align: left; max-height: 88vh; overflow: auto;">
        <h3 style="margin-top:0;margin-bottom:6px;font-size:1.1rem;">🗂️ Compiled Cards (physical storage)</h3>
        <p style="margin:0 0 8px;font-size:.85rem;color:var(--text-secondary);">
          ${repopulate} project(s) hold only a reference and will repopulate from the stored card.
          ${differs} project(s) already have a card that differs from the stored one — your call below.
          Nothing is overwritten until you choose.</p>
        <ul style="margin:8px 0;padding-left:18px;font-size:.85rem;">${rows}</ul>
        ${more}
        <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
          <button id="cc-import-cancel" class="btn btn-ghost" style="padding:8px 16px;">Cancel</button>
          <button id="cc-import-keep" class="btn btn-secondary" style="padding:8px 16px;">Keep current (fill references only)</button>
          <button id="cc-import-update" class="btn btn-primary" style="padding:8px 16px;">Update to stored cards</button>
        </div>
      </div>`;
      document.body.appendChild(overlay);
      overlay.querySelector('.omni-backdrop').addEventListener('click', () => finish(null));
      overlay.querySelector('#cc-import-cancel').addEventListener('click', () => finish(null));
      overlay.querySelector('#cc-import-keep').addEventListener('click', () => finish('keep'));
      overlay.querySelector('#cc-import-update').addEventListener('click', () => finish('update-all'));
    });
  }

  // showConfirmModal is now global via js/modals/confirm_modal.js

  async function handleRestoreVault(file) {
    try {
      // Reject oversized files before parsing (db.js importVault enforces
      // the same 50 MB cap on the parsed payload).
      if (file.size > 50 * 1024 * 1024) {
        throw new Error(`Backup file exceeds the 50 MB import limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`);
      }
      const text = await file.text();
      const bundle = JSON.parse(text);

      // Sidecars import through this same Restore button. History
      // sidecar: version records upsert back (orphans included).
      if (window.SlimExport && window.SlimExport.isHistorySidecar(bundle)) {
        const parsed = window.SlimExport.parseHistorySidecar(bundle);
        const confirmHistory = await showConfirmModal({
          title: '🕘 Import History Sidecar',
          message: `Import <strong>${parsed.versions.length} component version(s)</strong> from <em>"${escapeHTML(file.name)}"</em> back into version history? Existing versions with the same id are overwritten; nothing is deleted.`,
          okText: 'Import History',
          cancelText: 'Cancel'
        });
        if (!confirmHistory) return;
        const result = await window.ForgeDB.importHistorySidecar(bundle);
        showToast(`History sidecar imported — ${result.imported} versions restored.${result.skipped ? ` ${result.skipped} skipped (invalid).` : ''}`, 'success');
        return;
      }

      // Compiled-cards physical-storage sidecar: preview stored vs
      // current, user decides update/keep before any overwrite.
      if (window.SlimExport && window.SlimExport.isCompiledCardsSidecar(bundle)) {
        const preview = await window.ForgeDB.previewCompiledCardsSidecar(bundle);
        const choice = await showCompiledCardsImportDialog(preview);
        if (!choice) return;
        const result = await window.ForgeDB.importCompiledCardsSidecar(bundle, choice);
        showToast(`Compiled cards — ${result.repopulated} repopulated, ${result.updated} updated, ${result.kept} kept, ${result.identical} already identical${result.missingProject ? `, ${result.missingProject} missing project(s)` : ''}.`, 'success');
        refreshProjectsList();
        return;
      }

      const total = (bundle.components?.length || 0) + (bundle.projects?.length || 0) + (bundle.personas?.length || 0);
      const cardRefs = window.SlimExport && Array.isArray(bundle.projects)
        ? window.SlimExport.summarizeCompiledCards(bundle.projects).references : 0;

      const wantBackup = await showConfirmModal({
        title: '⚠️ Vault Restore Backup Recommendation',
        message: `This import will merge or overwrite <strong>${total} Vault records</strong>.<br><br><strong>Recommended:</strong> Download a backup of your current Vault before continuing?`,
        okText: 'Download Backup',
        cancelText: 'Skip Backup'
      });

      if (wantBackup) {
        // Explicit FULL backup: this is the rollback for the restore, so it
        // must be self-contained even though slim is the export default.
        await handleExportVault({ showDialog: false, options: { ...FULL_EXPORT_OPTIONS } });
      }

      const confirmProceed = await showConfirmModal({
        title: '📥 Confirm Vault Import',
        message: `Proceed with importing <strong>${total} records</strong> from <em>"${escapeHTML(file.name)}"</em> into your Vault?${cardRefs ? `<br><br>${cardRefs} project(s) carry compiled-card references (physical storage) — import the compiled-cards sidecar afterwards to repopulate the card bodies, or open a project in the Assembler to regenerate.` : ''}`,
        okText: 'Proceed Import',
        cancelText: 'Cancel'
      });

      if (!confirmProceed) return;

      // importVault returns the validated count — the toast reports only
      // records that actually passed validation and were imported.
      const result = await window.ForgeDB.importVault(bundle);
      const imported = result?.imported ?? total;
      const skipped = result?.skipped ?? 0;
      const refNote = result?.compiledCardReferences
        ? ` ${result.compiledCardReferences} compiled-card reference(s) await their physical-storage sidecar.` : '';
      const shapes = result?.templateShapes;
      const shapeNote = !shapes ? ''
        : !shapes.present ? ' Legacy backup: current template shapes left untouched.'
        : shapes.saved === 'restore' ? ' Template shapes restored.'
        : shapes.saved === 'invalid' ? ' Template shapes in backup were invalid — current shapes kept.'
        : ' No saved template shape in backup — current shapes left untouched.';
      showToast(`Vault restored — ${imported} records imported.${skipped > 0 ? ` ${skipped} skipped (invalid).` : ''}${refNote}${shapeNote}`, 'success');
      refreshVaultList();
      refreshProjectsList();
    } catch (err) {
      console.error(err);
      showToast('Restore failed: ' + err.message, 'error');
    }
  }

  // --- Cover References (Gallery) ---
  // Import references.json emitted by Gallery's cover steal, preview the
  // match/hash state, store references apart from embedded covers, and
  // purge embedded covers only where a stored reference hash-verifies.
  // Both writes are typed-confirm gates (IMPORT / PURGE); purge also
  // requires a full backup download in this dialog session first.

  const COVER_REFS_STATUS_KEY = 'anansi_cover_references_status';

  function readCoverRefsStatus() {
    try { return JSON.parse(localStorage.getItem(COVER_REFS_STATUS_KEY) || 'null'); }
    catch (e) { return null; }
  }
  function writeCoverRefsStatus(patch) {
    try {
      const next = { ...(readCoverRefsStatus() || {}), ...patch };
      localStorage.setItem(COVER_REFS_STATUS_KEY, JSON.stringify(next));
      return next;
    } catch (e) { return patch; }
  }

  async function showCoverReferencesDialog() {
    const CR = window.CoverReferences;
    if (!CR || !window.ForgeDB?.getAllCoverReferences) {
      showToast('Cover references module failed to load — reload Forge and try again.', 'error');
      return;
    }
    const overlay = document.createElement('div');
    overlay.className = 'omni-overlay';
    overlay.style.zIndex = '10000';
    overlay.innerHTML = `
      <div class="omni-backdrop"></div>
      <div class="omni-panel" style="max-width: 640px; padding: 24px; text-align: left; max-height: 88vh; overflow: auto;">
        <h3 style="margin-top:0;margin-bottom:6px;font-size:1.1rem;">🖼️ Cover References (Gallery)</h3>
        <p style="margin:0 0 8px;font-size:.85rem;color:var(--text-secondary);">
          Gallery holds the cover images; Forge keeps a small reference per cover
          (asset id, path, SHA-256). Covers resolve Gallery reference → embedded
          cover → none. Embedded covers are only purged where a reference
          hash-verifies against them.</p>
        <p id="cover-refs-status" style="margin:0 0 14px;font-size:.85rem;">Loading status…</p>

        <h4 style="margin:0 0 6px;">1 · Import references.json</h4>
        <p style="margin:0 0 8px;font-size:.85rem;color:var(--text-secondary);">
          Preview first — nothing is written until you type IMPORT.</p>
        <input type="file" id="cover-refs-file" accept=".json,application/json" style="display:none;">
        <button id="cover-refs-pick" class="btn btn-secondary" style="padding:8px 16px;">Choose references.json…</button>
        <div id="cover-refs-preview" style="margin-top:10px;font-size:.9rem;"></div>
        <div id="cover-refs-import-gate" style="display:none;margin-top:10px;">
          <label style="font-size:.85rem;">Type <strong>IMPORT</strong> to store these references
            (embedded covers are not touched):
            <input type="text" id="cover-refs-import-word" class="mc-modal-input" autocomplete="off"
              style="display:block;margin-top:6px;width:200px;" placeholder="IMPORT">
          </label>
          <button id="cover-refs-import-btn" class="btn btn-primary" style="padding:8px 16px;margin-top:8px;" disabled>Import references</button>
        </div>

        <h4 style="margin:20px 0 6px;">2 · Backup gate (both purge modes)</h4>
        <p style="margin:0 0 8px;font-size:.85rem;color:var(--text-secondary);">
          ⚠️ Download a <strong>full</strong> backup (embedded covers included) before any
          purge — it is the rollback. Both purges below stay locked until that
          download happens in this dialog.</p>
        <button id="cover-refs-backup-btn" class="btn btn-secondary" style="padding:8px 16px;">Download full backup first</button>

        <h4 style="margin:20px 0 6px;">3 · Verified-reference purge</h4>
        <p style="margin:0 0 8px;font-size:.85rem;color:var(--text-secondary);">
          Deletes only embedded covers whose stored Gallery reference hash-verifies
          against them. The safe, automatic set.</p>
        <div id="cover-refs-purge-preview" style="font-size:.9rem;">Loading purge preview…</div>
        <div style="margin-top:10px;">
          <label style="font-size:.85rem;">Type <strong>PURGE</strong> to delete only the verified embedded covers above:
            <input type="text" id="cover-refs-purge-word" class="mc-modal-input" autocomplete="off"
              style="display:block;margin-top:6px;width:200px;" placeholder="PURGE" disabled>
          </label>
          <button id="cover-refs-purge-btn" class="btn btn-primary" style="padding:8px 16px;margin-top:8px;" disabled>Purge verified covers</button>
        </div>

        <h4 style="margin:24px 0 6px;">4 · 🗑️ Trash purge (judged trash, no reference needed)</h4>
        <p style="margin:0 0 8px;font-size:.85rem;color:var(--text-secondary);">
          Separate from the verified purge above: for covers you have judged trash,
          reference or no reference, hash or no hash. Select covers (or all), then
          type <strong>PURGE TRASH</strong>. Trashing a cover also removes its stored
          reference, so nothing dangles. This cannot be undone except from the
          full backup.</p>
        <div id="cover-refs-trash-preview" style="font-size:.9rem;">Loading embedded covers…</div>
        <div style="display:flex;gap:10px;margin-top:8px;">
          <button id="cover-refs-trash-all" class="btn btn-ghost" style="padding:6px 12px;">Select all</button>
          <button id="cover-refs-trash-none" class="btn btn-ghost" style="padding:6px 12px;">Select none</button>
          <span id="cover-refs-trash-summary" style="align-self:center;font-size:.85rem;"></span>
        </div>
        <div style="margin-top:10px;">
          <label style="font-size:.85rem;">Type <strong>PURGE TRASH</strong> to permanently delete the selected embedded covers:
            <input type="text" id="cover-refs-trash-word" class="mc-modal-input" autocomplete="off"
              style="display:block;margin-top:6px;width:220px;" placeholder="PURGE TRASH" disabled>
          </label>
          <button id="cover-refs-trash-btn" class="btn btn-primary" style="padding:8px 16px;margin-top:8px;" disabled>Trash selected covers</button>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;">
          <button id="cover-refs-close" class="btn btn-ghost" style="padding:8px 16px;">Close</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const $ = (sel) => overlay.querySelector(sel);
    const close = () => overlay.remove();
    $('#cover-refs-close').addEventListener('click', close);
    overlay.querySelector('.omni-backdrop').addEventListener('click', close);

    let pendingPreview = null;
    let backupDownloaded = false;
    let trashPlan = null;

    async function refreshStatusAndPurge() {
      const [refs, covers] = await Promise.all([
        window.ForgeDB.getAllCoverReferences(),
        window.ForgeDB.getAllCovers(),
      ]);
      $('#cover-refs-status').textContent =
        '📍 ' + CR.statusText(readCoverRefsStatus(), refs.length, covers.length);
      const plan = await CR.buildPurgePlan(refs, covers);
      $('#cover-refs-purge-preview').innerHTML = CR.renderPurgePlanHtml(plan);
      trashPlan = CR.buildTrashPurgePlan(covers, refs);
      renderTrashList();
      return plan;
    }

    function selectedTrashIds() {
      return [...overlay.querySelectorAll('[data-trash-cover]:checked')].map(el => el.getAttribute('data-trash-cover'));
    }
    function updateTrashGate() {
      if (!trashPlan) return;
      const sel = CR.trashSelectionSummary(trashPlan, selectedTrashIds());
      $('#cover-refs-trash-summary').textContent = sel.count
        ? `${sel.count} selected · ≈ ${formatBytes(sel.bytes)} · ${sel.referencesRemoved} reference(s) will also be removed`
        : 'none selected';
      $('#cover-refs-trash-btn').disabled = !(
        backupDownloaded && sel.count > 0 &&
        $('#cover-refs-trash-word').value.trim() === 'PURGE TRASH');
    }
    function renderTrashList() {
      const box = $('#cover-refs-trash-preview');
      if (!trashPlan || trashPlan.total === 0) {
        box.innerHTML = '<p>No embedded covers in Forge — nothing to trash.</p>';
        updateTrashGate();
        return;
      }
      const rows = trashPlan.rows.map(r => `
        <label style="display:flex;align-items:flex-start;gap:8px;padding:4px 0;cursor:pointer;font-size:.85rem;">
          <input type="checkbox" data-trash-cover="${escapeHTML(r.coverId)}" style="margin-top:3px;">
          <span><strong>${escapeHTML(r.ownerName || r.coverId)}</strong>
          <span style="color:var(--text-secondary);">— ${escapeHTML(formatBytes(r.bytes))}${r.hasReference ? ' · has Gallery reference (removed too)' : ' · no reference'}</span></span>
        </label>`).join('');
      box.innerHTML = `<p style="margin:0 0 6px;">${trashPlan.total} embedded cover(s), ≈ ${escapeHTML(formatBytes(trashPlan.totalBytes))} total, ${trashPlan.withReference} with a stored reference.</p>`
        + `<div style="max-height:240px;overflow:auto;">${rows}</div>`;
      box.querySelectorAll('[data-trash-cover]').forEach(cb => cb.addEventListener('change', updateTrashGate));
      updateTrashGate();
    }
    $('#cover-refs-trash-all').addEventListener('click', () => {
      overlay.querySelectorAll('[data-trash-cover]').forEach(cb => { cb.checked = true; });
      updateTrashGate();
    });
    $('#cover-refs-trash-none').addEventListener('click', () => {
      overlay.querySelectorAll('[data-trash-cover]').forEach(cb => { cb.checked = false; });
      updateTrashGate();
    });
    $('#cover-refs-trash-word').addEventListener('input', updateTrashGate);
    $('#cover-refs-trash-btn').addEventListener('click', async () => {
      if (!backupDownloaded || $('#cover-refs-trash-word').value.trim() !== 'PURGE TRASH') return;
      const ids = selectedTrashIds();
      if (!ids.length) return;
      try {
        // Fresh byte accounting from current state, then the trash delete
        // (embedded cover + its reference, no dangling leftovers).
        const [refs, covers] = await Promise.all([
          window.ForgeDB.getAllCoverReferences(),
          window.ForgeDB.getAllCovers(),
        ]);
        const fresh = CR.trashSelectionSummary(CR.buildTrashPurgePlan(covers, refs), ids);
        const result = await window.ForgeDB.trashPurgeEmbeddedCovers(fresh.coverIds);
        writeCoverRefsStatus({
          lastTrashPurgeAt: new Date().toISOString(),
          lastTrashPurgeCount: result.deleted.length,
          lastTrashPurgeBytes: fresh.bytes,
          lastTrashPurgeRefsRemoved: result.referencesRemoved.length,
        });
        showToast(
          `🗑️ Trash-purged ${result.deleted.length} embedded cover(s), ≈ ${formatBytes(fresh.bytes)} freed` +
          (result.referencesRemoved.length ? `, ${result.referencesRemoved.length} reference(s) removed.` : '.'),
          'success');
        $('#cover-refs-trash-word').value = '';
        await refreshStatusAndPurge();
      } catch (err) {
        console.error(err);
        showToast('Trash purge failed: ' + err.message, 'error');
      }
    });

    $('#cover-refs-pick').addEventListener('click', () => {
      const input = $('#cover-refs-file');
      input.value = '';
      input.click();
    });

    $('#cover-refs-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      pendingPreview = null;
      $('#cover-refs-import-gate').style.display = 'none';
      try {
        if (file.size > 5 * 1024 * 1024) {
          throw new Error(`References file exceeds the 5 MB limit (${formatBytes(file.size)}). References are small text records — is this the right file?`);
        }
        const parsed = CR.parseReferencesFile(await file.text());
        if (!parsed.ok) {
          $('#cover-refs-preview').innerHTML =
            '<p style="color:var(--danger, #f87171);">⛔ ' + parsed.errors.map(escapeHTML).join('<br>⛔ ') + '</p>';
          return;
        }
        const [projects, components, covers, existingRefs] = await Promise.all([
          window.ForgeDB.getAllProjects(),
          window.ForgeDB.getAllComponents(),
          window.ForgeDB.getAllCovers(),
          window.ForgeDB.getAllCoverReferences(),
        ]);
        pendingPreview = await CR.buildPreview(parsed.references, { projects, components, covers, existingRefs });
        const warnings = parsed.warnings.length
          ? '<p style="color:var(--text-secondary);font-size:.85rem;">⚠️ ' + parsed.warnings.map(escapeHTML).join('<br>⚠️ ') + '</p>'
          : '';
        $('#cover-refs-preview').innerHTML = warnings + CR.renderPreviewHtml(pendingPreview);
        $('#cover-refs-import-word').value = '';
        $('#cover-refs-import-btn').disabled = true;
        $('#cover-refs-import-gate').style.display = 'block';
      } catch (err) {
        console.error(err);
        $('#cover-refs-preview').innerHTML =
          '<p style="color:var(--danger, #f87171);">⛔ ' + escapeHTML(String(err.message || err)) + '</p>';
      }
    });

    $('#cover-refs-import-word').addEventListener('input', (e) => {
      $('#cover-refs-import-btn').disabled = !(pendingPreview && e.target.value.trim() === 'IMPORT');
    });

    $('#cover-refs-import-btn').addEventListener('click', async () => {
      if (!pendingPreview || $('#cover-refs-import-word').value.trim() !== 'IMPORT') return;
      try {
        const toStore = CR.importableReferences(pendingPreview);
        const stored = await window.ForgeDB.saveCoverReferences(toStore);
        writeCoverRefsStatus({
          lastImportAt: new Date().toISOString(),
          lastImportCount: stored,
          lastImportSummary: CR.previewSummaryText(pendingPreview.summary),
        });
        showToast(`Cover references imported — ${stored} stored. Embedded covers untouched.`, 'success');
        pendingPreview = null;
        $('#cover-refs-import-gate').style.display = 'none';
        $('#cover-refs-preview').innerHTML =
          '<p>✅ Imported. Status and purge preview below are refreshed.</p>';
        await refreshStatusAndPurge();
      } catch (err) {
        console.error(err);
        showToast('Reference import failed: ' + err.message, 'error');
      }
    });

    $('#cover-refs-backup-btn').addEventListener('click', async () => {
      // Explicit FULL export — the purge rollback. Only unlock PURGE after
      // the download actually ran.
      await handleExportVault({ showDialog: false, options: { ...FULL_EXPORT_OPTIONS } });
      backupDownloaded = true;
      $('#cover-refs-purge-word').disabled = false;
      $('#cover-refs-trash-word').disabled = false;
      updateTrashGate();
      $('#cover-refs-backup-btn').textContent = '✅ Full backup downloaded';
      showToast('Full backup downloaded — both purge gates unlocked (PURGE / PURGE TRASH).', 'success');
    });

    $('#cover-refs-purge-word').addEventListener('input', (e) => {
      $('#cover-refs-purge-btn').disabled = !(backupDownloaded && e.target.value.trim() === 'PURGE');
    });

    $('#cover-refs-purge-btn').addEventListener('click', async () => {
      if (!backupDownloaded || $('#cover-refs-purge-word').value.trim() !== 'PURGE') return;
      try {
        // Recompute from fresh state at purge time — eligibility is never
        // taken from a stale preview.
        const [refs, covers] = await Promise.all([
          window.ForgeDB.getAllCoverReferences(),
          window.ForgeDB.getAllCovers(),
        ]);
        const plan = await CR.buildPurgePlan(refs, covers);
        if (plan.eligible.length === 0) {
          showToast('Nothing purge-eligible — no embedded cover hash-verifies against a stored reference.', 'info');
          await refreshStatusAndPurge();
          return;
        }
        const result = await window.ForgeDB.purgeEmbeddedCovers(plan.eligible.map(r => r.coverId));
        const freed = plan.eligible
          .filter(r => result.deleted.includes(r.coverId))
          .reduce((n, r) => n + r.bytes, 0);
        writeCoverRefsStatus({
          lastPurgeAt: new Date().toISOString(),
          lastPurgeCount: result.deleted.length,
          lastPurgeBytes: freed,
        });
        showToast(
          `Purged ${result.deleted.length} verified embedded cover(s), ≈ ${formatBytes(freed)} freed.` +
          (result.skipped.length ? ` ${result.skipped.length} skipped (no stored Gallery reference).` : ''),
          'success');
        $('#cover-refs-purge-word').value = '';
        $('#cover-refs-purge-btn').disabled = true;
        await refreshStatusAndPurge();
      } catch (err) {
        console.error(err);
        showToast('Purge failed: ' + err.message, 'error');
      }
    });

    try {
      await refreshStatusAndPurge();
    } catch (err) {
      console.error(err);
      $('#cover-refs-status').textContent = '⛔ Could not read cover references: ' + err.message;
      $('#cover-refs-purge-preview').textContent = '';
      $('#cover-refs-trash-preview').textContent = '';
    }
  }

  // --- API Test Connection ---

  async function testApiConnection() {
    const btn = document.getElementById('btn-test-api');
    const origText = btn.textContent;
    btn.textContent = 'Testing…';
    btn.disabled = true;

    const config = {
      provider: apiProvider ? apiProvider.value : '',
      model: apiModel ? apiModel.value.trim() : '',
      apiKey: apiKey ? apiKey.value.trim() : '',
      baseUrl: apiUrl ? apiUrl.value.trim() : '',
      maxTokens: 16
    };

    try {
      const reply = await window.ForgeLLM.generate(
        'You are a test assistant.',
        [{ role: 'user', content: 'Reply with exactly the word "OK".' }],
        config
      );
      showToast(`✅ Connection OK — replied: "${reply.substring(0, 60)}"`, 'success');
    } catch (err) {
      showToast(`❌ Connection failed: ${err.message}`, 'error');
    } finally {
      btn.textContent = origText;
      btn.disabled = false;
    }
  }

  // --- Character Profile Parse / Stitch Helpers ---

  // Character Template V2 (Bradley's 12-field version, 2026-11-16).
  // The parser is a behavior spec, not a biography form: old headings are
  // kept as aliases during transition, so old-format profiles still parse.
  // #8: 'relationships' maps to its own section now — the structured matrix
  // is the home for relationships, and Notes stops swallowing them.
  function parseCharacterMarkdown(markdown) {
    const sections = {
      identity: '',
      corePsychology: '',
      interpretiveLens: '',
      behavior: '',
      voice: '',
      strengthsFlaws: '',
      relationships: '',
      abilities: '',
      habits: '',
      appearance: '',
      guardrails: '',
      notes: '',
      version: ''
    };

    if (!markdown) return sections;

    const lines = markdown.split('\n');
    let currentKey = 'identity';
    let buffer = [];

    const headerMap = {
      // V2 headings
      'identity': 'identity',
      'identity & background': 'identity',
      'identity and background': 'identity',
      'core psychology': 'corePsychology',
      'interpretive lens': 'interpretiveLens',
      'interpretation': 'interpretiveLens',
      'behavior': 'behavior',
      'behavior & decision-making': 'behavior',
      'behavior and decision-making': 'behavior',
      'behavior & decision making': 'behavior',
      'decision-making': 'behavior',
      'decision making': 'behavior',
      'voice': 'voice',
      'voice & expression': 'voice',
      'voice and expression': 'voice',
      'expression': 'voice',
      'strengths, flaws & friction': 'strengthsFlaws',
      'strengths, flaws and friction': 'strengthsFlaws',
      'strengths flaws & friction': 'strengthsFlaws',
      'strengths': 'strengthsFlaws',
      'weaknesses': 'strengthsFlaws',
      'flaws': 'strengthsFlaws',
      'friction': 'strengthsFlaws',
      'relationships': 'relationships',
      'abilities & limitations': 'abilities',
      'abilities and limitations': 'abilities',
      'abilities': 'abilities',
      'limitations': 'abilities',
      'habits, interests & preferences': 'habits',
      'habits, interests and preferences': 'habits',
      'habits & preferences': 'habits',
      'habits': 'habits',
      'interests': 'habits',
      'preferences': 'habits',
      'appearance': 'appearance',
      'portrayal guardrails': 'guardrails',
      'guardrails': 'guardrails',
      'notes': 'notes',
      // Old-template aliases (transition)
      'overview': 'identity',
      'overview / introduction': 'identity',
      'introduction': 'identity',
      'background': 'identity',
      'background / history': 'identity',
      'biography': 'identity',
      'history': 'identity',
      'personality': 'corePsychology',
      'personality & behavior': 'corePsychology',
      'personality and behavior': 'corePsychology',
      'core personality': 'corePsychology',
      'interaction style': 'corePsychology',
      'emotional core': 'corePsychology',
      'normal behavior': 'corePsychology',
      'abilities / equipment': 'abilities',
      'abilities & equipment': 'abilities',
      'equipment': 'abilities',
      'fighting style': 'abilities',
      'likes': 'habits',
      'dislikes': 'habits',
      'notes / system instructions': 'notes',
      'scenario notes': 'notes'
    };

    const sectionWords = ['identity', 'overview', 'background', 'personality', 'core psychology', 'interpretive lens', 'behavior', 'voice', 'strengths', 'weaknesses', 'relationships', 'abilities', 'habits', 'appearance', 'guardrails', 'notes', 'likes', 'dislikes'];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      const headerMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
      const boldMatch = trimmed.match(/^\*\*([^*:]+):?\*\*$/);
      const isPlainHeader = sectionWords.includes(trimmed.toLowerCase());

      let foundKey = null;

      if (headerMatch) {
        const title = headerMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (boldMatch) {
        const title = boldMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (isPlainHeader) {
        foundKey = trimmed.toLowerCase();
      }

      if (foundKey) {
        if (buffer.length > 0) {
          sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
          buffer = [];
        }
        // foundKey may already be a section key (exact hit returns the
        // mapped value) or a heading title (fuzzy/plain hit returns the
        // map key) — resolve either way.
        currentKey = headerMap[foundKey] || foundKey;
      } else {
        buffer.push(line);
      }
    }

    if (buffer.length > 0) {
      sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
    }

    // Version tag gets its own slot under Identity (#1): a leading
    // "Version: <tag>" line in the Identity section round-trips into
    // sections.version instead of staying in the prose.
    if (sections.identity) {
      const versionLine = sections.identity.match(/^Version:.*$/m);
      if (versionLine) {
        sections.version = versionLine[0].replace(/^Version:[ \t]*/, '').trim();
        sections.identity = sections.identity.replace(versionLine[0], '').replace(/^\n+/, '').trim();
      }
    }

    return sections;
  }

  function stitchCharacterMarkdown(sections) {
    const parts = [];

    // Version tag gets its own slot under Identity (#1): stitched as the
    // first line of the Identity section, parsed back out on load.
    const identityText = [
      sections.version?.trim() ? `Version: ${sections.version.trim()}` : '',
      sections.identity?.trim() || ''
    ].filter(Boolean).join('\n\n');

    const fields = [
      { key: '__identity__', label: 'Identity & Background', value: identityText },
      { key: 'corePsychology', label: 'Core Psychology' },
      { key: 'interpretiveLens', label: 'Interpretive Lens' },
      { key: 'behavior', label: 'Behavior & Decision-Making' },
      { key: 'voice', label: 'Voice & Expression' },
      { key: 'strengthsFlaws', label: 'Strengths, Flaws & Friction' },
      { key: 'relationships', label: 'Relationships' },
      { key: 'abilities', label: 'Abilities & Limitations' },
      { key: 'habits', label: 'Habits, Interests & Preferences' },
      { key: 'appearance', label: 'Appearance' },
      { key: 'guardrails', label: 'Portrayal Guardrails' },
      { key: 'notes', label: 'Notes' }
    ];

    fields.forEach(f => {
      const val = (f.value !== undefined ? f.value : sections[f.key])?.trim();
      if (val) {
        parts.push(`## ${f.label}\n\n${val}`);
      }
    });

    return parts.join('\n\n');
  }

  // Org / Location Template V2 (approved 2026-11-16). Same spine for groups
  // and featured locations: Rule/Tone/Guardrail, plus the location fields.
  // Old org headings are kept as aliases during transition; sections with
  // no v2 home (Strengths/Weaknesses) fall through into the current section
  // as prose, so nothing is silently dropped.
  function parseOrganizationMarkdown(markdown) {
    const sections = {
      identity: '',
      rule: '',
      tone: '',
      whatMatters: '',
      rules: '',
      guardrail: '',
      entry: '',
      people: '',
      canon: '',
      notes: ''
    };

    if (!markdown) return sections;

    const lines = markdown.split('\n');
    let currentKey = 'identity';
    let buffer = [];

    const headerMap = {
      'identity': 'identity',
      'the rule': 'rule',
      'rule': 'rule',
      'tone': 'tone',
      'what matters here': 'whatMatters',
      'rules of the place': 'rules',
      'rules': 'rules',
      'guardrail': 'guardrail',
      'entry': 'entry',
      'entry / consequences': 'entry',
      'entry/consequences': 'entry',
      'consequences': 'entry',
      'people here': 'people',
      'people': 'people',
      'canon facts': 'canon',
      'canon': 'canon',
      'notes': 'notes',
      // Old-template aliases (transition)
      'overview': 'identity',
      'mission': 'rule',
      'structure': 'people',
      'environment': 'whatMatters',
      'relationships': 'people'
    };

    const sectionWords = ['identity', 'the rule', 'tone', 'what matters here', 'rules of the place', 'guardrail', 'entry', 'people here', 'canon facts', 'notes', 'overview', 'mission', 'structure', 'environment', 'relationships'];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      const headerMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
      const boldMatch = trimmed.match(/^\*\*([^*:]+):?\*\*$/);
      const isPlainHeader = sectionWords.includes(trimmed.toLowerCase());

      let foundKey = null;

      if (headerMatch) {
        const title = headerMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (boldMatch) {
        const title = boldMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (isPlainHeader) {
        foundKey = trimmed.toLowerCase();
      }

      if (foundKey) {
        if (buffer.length > 0) {
          sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
          buffer = [];
        }
        currentKey = headerMap[foundKey] || foundKey;
      } else {
        buffer.push(line);
      }
    }

    if (buffer.length > 0) {
      sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
    }

    return sections;
  }

  function stitchOrganizationMarkdown(sections) {
    const parts = [];

    const fields = [
      { key: 'identity', label: 'Identity' },
      { key: 'rule', label: 'The Rule' },
      { key: 'tone', label: 'Tone' },
      { key: 'whatMatters', label: 'What Matters Here' },
      { key: 'rules', label: 'Rules of the Place' },
      { key: 'guardrail', label: 'Guardrail' },
      { key: 'entry', label: 'Entry / Consequences' },
      { key: 'people', label: 'People Here' },
      { key: 'canon', label: 'Canon Facts' },
      { key: 'notes', label: 'Notes' }
    ];

    fields.forEach(f => {
      const val = sections[f.key]?.trim();
      if (val) {
        parts.push(`## ${f.label}\n\n${val}`);
      }
    });

    return parts.join('\n\n');
  }

  function parseScenarioMarkdown(markdown) {
    const sections = {
      setting: '',
      userRole: '',
      situation: '',
      dynamics: '',
      expectations: '',
      relationships: '',
      rules: '',
      tone: ''
    };

    if (!markdown) return sections;

    const lines = markdown.split('\n');
    let currentKey = 'setting';
    let buffer = [];

    const headerMap = {
      'setting': 'setting',
      'the world': 'setting',
      'user role': 'userRole',
      '{{user}} role': 'userRole',
      'player role': 'userRole',
      'opening situation': 'situation',
      'situation': 'situation',
      'group dynamic': 'dynamics',
      'group dynamics': 'dynamics',
      'team dynamics': 'dynamics',
      'story expectations': 'expectations',
      'expectations': 'expectations',
      'relationship progression': 'relationships',
      'relationships': 'relationships',
      'scenario rules': 'rules',
      'rules': 'rules',
      'tone': 'tone',
      'atmosphere': 'tone'
    };

    const sectionWords = ['setting', 'userRole', 'situation', 'dynamics', 'expectations', 'relationships', 'rules', 'tone'];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      const headerMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
      const boldMatch = trimmed.match(/^\*\*([^*:]+):?\*\*$/);
      const isPlainHeader = sectionWords.includes(trimmed.toLowerCase());

      let foundKey = null;

      if (headerMatch) {
        const title = headerMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (boldMatch) {
        const title = boldMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (isPlainHeader) {
        foundKey = trimmed.toLowerCase();
      }

      if (foundKey) {
        if (buffer.length > 0) {
          sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
          buffer = [];
        }
        currentKey = headerMap[foundKey] || foundKey;
      } else {
        buffer.push(line);
      }
    }

    if (buffer.length > 0) {
      sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
    }

    return sections;
  }

  function stitchScenarioMarkdown(sections) {
    const parts = [];
    const fields = [
      { key: 'setting', label: 'Setting' },
      { key: 'userRole', label: '{{User}} Role' },
      { key: 'situation', label: 'Opening Situation' },
      { key: 'dynamics', label: 'Group Dynamic' },
      { key: 'expectations', label: 'Story Expectations' },
      { key: 'relationships', label: 'Relationship Progression' },
      { key: 'rules', label: 'Scenario Rules' },
      { key: 'tone', label: 'Tone' }
    ];

    fields.forEach(f => {
      const val = sections[f.key]?.trim();
      if (val) {
        parts.push(`## ${f.label}\n\n${val}`);
      }
    });

    return parts.join('\n\n');
  }

  // --- Companion Parse / Stitch Helpers (Bonded Companion category, spec §3.2) ---
  // Mirror parseCharacterMarkdown / stitchCharacterMarkdown exactly:
  // the form is a generic overlay over the same free-text `content` field.
  // Unknown headings are swallowed into their parent section on round-trip,
  // exactly as the character parser does. Blank sections are omitted on stitch.

  function parseCompanionMarkdown(markdown) {
    const sections = {
      overview: '',
      personality: '',
      perception: '',
      communication: '',
      agency: '',
      manifestation: '',
      capabilities: '',
      initiative: '',
      combinedIdentity: '',
      bondDefaults: '',
      notes: ''
    };

    if (!markdown) return sections;

    const lines = markdown.split('\n');
    let currentKey = 'overview';
    let buffer = [];

    const headerMap = {
      'overview': 'overview',
      'personality': 'personality',
      'perception': 'perception',
      'communication': 'communication',
      'communication & voice': 'communication',
      'voice': 'communication',
      'agency': 'agency',
      'agency & control': 'agency',
      'control': 'agency',
      'manifestation': 'manifestation',
      'manifestation & expression': 'manifestation',
      'expression': 'manifestation',
      'capabilities': 'capabilities',
      'capabilities & limitations': 'capabilities',
      'limitations': 'capabilities',
      'initiative': 'initiative',
      'initiative & restraint': 'initiative',
      'behaviour': 'initiative',
      'behavior': 'initiative',
      'combined identity': 'combinedIdentity',
      'bond defaults': 'bondDefaults',
      'bond & host relationship': 'bondDefaults',
      'bond': 'bondDefaults',
      'bonding': 'bondDefaults',
      'default bond': 'bondDefaults',
      'notes': 'notes'
    };

    const sectionWords = ['overview', 'personality', 'perception', 'communication', 'agency', 'manifestation', 'capabilities', 'initiative', 'combinedIdentity', 'bondDefaults', 'notes'];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      const headerMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
      const boldMatch = trimmed.match(/^\*\*([^*:]+):?\*\*$/);
      const isPlainHeader = sectionWords.includes(trimmed.toLowerCase());

      let foundKey = null;

      if (headerMatch) {
        const title = headerMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (boldMatch) {
        const title = boldMatch[1].toLowerCase().trim();
        foundKey = headerMap[title] || Object.keys(headerMap).find(k => title.includes(k) && headerMap[k]);
      } else if (isPlainHeader) {
        foundKey = trimmed.toLowerCase();
      }

      if (foundKey) {
        if (buffer.length > 0) {
          sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
          buffer = [];
        }
        // Same resolve-either-way fix as the character parser: an exact hit
        // returns a section key ('combinedIdentity'), a fuzzy/plain hit
        // returns a heading title — both must resolve to a section.
        currentKey = headerMap[foundKey] || foundKey;
      } else {
        buffer.push(line);
      }
    }

    if (buffer.length > 0) {
      sections[currentKey] = (sections[currentKey] ? sections[currentKey] + '\n' : '') + buffer.join('\n').trim();
    }

    return sections;
  }

  function stitchCompanionMarkdown(sections) {
    const parts = [];
    const fields = [
      { key: 'overview', label: 'Overview' },
      { key: 'personality', label: 'Personality' },
      { key: 'perception', label: 'Perception' },
      { key: 'communication', label: 'Communication & Voice' },
      { key: 'agency', label: 'Agency & Control' },
      { key: 'manifestation', label: 'Manifestation & Expression' },
      { key: 'capabilities', label: 'Capabilities & Limitations' },
      { key: 'initiative', label: 'Initiative & Restraint' },
      { key: 'combinedIdentity', label: 'Combined Identity' },
      { key: 'bondDefaults', label: 'Bond & Host Relationship' },
      { key: 'notes', label: 'Notes' }
    ];

    fields.forEach(f => {
      const val = sections[f.key]?.trim();
      if (val) {
        parts.push(`## ${f.label}\n\n${val}`);
      }
    });

    return parts.join('\n\n');
  }

  function escapeHTML(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  const esc = escapeHTML;

  // --- Boot ---

  async function init() {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    window.scrollTo(0, 0);
    document.body.scrollTop = 0;
    document.documentElement.scrollTop = 0;

    await window.ForgeDB.initDB();

    window.BreakoutWizard.init();
    window.ProjectAssembler.init();
    window.ParlorWizard.init();
    window.SandboxPlaytest.init();
    if (window.OmniSearch) window.OmniSearch.init();

    // Main UI Events
    document.getElementById('btn-new-component').addEventListener('click', () => openComponentEditor(null));
    document.getElementById('btn-welcome-new').addEventListener('click', () => openComponentEditor(null));
    btnSaveComponent.addEventListener('click', saveComponentForm);
    btnDeleteComponent.addEventListener('click', deleteComponentForm);
    btnCreateVariant.addEventListener('click', createComponentVariant);
    compIsTemplateCheck.addEventListener('change', () => {
      btnCreateVariant.style.display = (compIsTemplateCheck.checked && editingComponentId) ? 'inline-flex' : 'none';
    });
    compContentInput.addEventListener('input', updateTokenCount);

    // Editor Tab Buttons events
    tabEditorForm.addEventListener('click', () => switchEditorTab('form'));
    tabEditorRaw.addEventListener('click', () => switchEditorTab('raw'));

    // Dynamic tabs toggle on Category dropdown change
    compCategorySelect.addEventListener('change', () => {
      editorIsDirty = true;
      const cat = compCategorySelect.value;
      // Re-render the pipeline steps for the new category, preserving
      // whatever is already ticked where the steps overlap.
      renderEditorPipeline(cat, readEditorPipeline());
      if (templateSession && templateSession.active && activeEditorTab === 'form') syncTemplateMirror();
      ensureTemplateSession(cat, compContentInput.value, { forceContent: true, preservePrior: true });
      editorTabsContainer.style.display = 'flex';
      switchEditorTab('form');
      if (editingComponentId) {
        window.ForgeDB.getComponent(editingComponentId).then(c => {
          if (c) {
            c.category = cat;
            updateEditorDelphiUI(c);
          }
        });
      }
    });

    // Mark editor dirty on any field change
    const editorInputs = [
      compNameInput, compContentInput, compCategorySelect, compLineageInput, compScenariosInput, compIsTemplateCheck, compTagsInput, compLorebookKeysInput, compPriorityInput,
      charIdentity, charVersion, charCorePsychology, charInterpretiveLens, charBehavior, charVoice, charStrengthsFlaws, charRelationships, charAbilities, charHabits, charAppearance, charGuardrails, charNotes,
      scenarioSetting, scenarioUserRole, scenarioSituation, scenarioDynamics, scenarioExpectations, scenarioRelationships, scenarioRules, scenarioTone,
      orgIdentity, orgRule, orgTone, orgWhatMatters, orgRules, orgGuardrail, orgEntry, orgPeople, orgCanon, orgNotes
    ];
    editorInputs.forEach(el => {
      if (el) {
        el.addEventListener('input', () => { editorIsDirty = true; });
        el.addEventListener('change', () => { editorIsDirty = true; });
      }
    });

    // Pipeline checkboxes are re-rendered per category — delegate from the
    // container so the dirty flag survives re-renders.
    if (compPipelineContainer) {
      compPipelineContainer.addEventListener('change', () => { editorIsDirty = true; });
    }

    // Sidebar tabs triggers
    tabVault.addEventListener('click', () => switchSidebarTab('vault'));
    tabProjects.addEventListener('click', () => switchSidebarTab('projects'));

    // Sidebar search and filters
    searchInput.addEventListener('input', () => {
      if (activeSidebarTab === 'vault') refreshVaultList();
      else refreshProjectsList();
    });
    filterCat.addEventListener('change', refreshVaultList);
    filterLineage.addEventListener('change', refreshVaultList);
    filterScenario.addEventListener('change', refreshVaultList);
    filterSort.addEventListener('change', refreshVaultList);
    btnTemplatesOnly.addEventListener('click', () => {
      showTemplatesOnly = !showTemplatesOnly;
      btnTemplatesOnly.classList.toggle('active', showTemplatesOnly);
      refreshVaultList();
    });
    // 1.8: "not yet updated" filter toggle. Hidden while the overhaul
    // go-live is unset (dormant) — there is nothing to filter on yet.
    if (btnNotUpdatedOnly) {
      if (!window.ForgeDB?.getOverhaulGoLive?.()) btnNotUpdatedOnly.style.display = 'none';
      btnNotUpdatedOnly.addEventListener('click', () => {
        showNotUpdatedOnly = !showNotUpdatedOnly;
        btnNotUpdatedOnly.classList.toggle('active', showNotUpdatedOnly);
        refreshVaultList();
      });
    }

    // API Config events
    btnApiConfig.addEventListener('click', openApiModal);
    btnCloseModal.addEventListener('click', () => modalOverlay.classList.add('hidden'));
    if (apiModelSelect) apiModelSelect.addEventListener('change', onApiModelSelectChange);
    apiProvider.addEventListener('change', toggleApiUrlGroup);
    if (btnAddApiModel) btnAddApiModel.addEventListener('click', addApiModel);
    if (btnDuplicateApiModel) btnDuplicateApiModel.addEventListener('click', duplicateApiModel);
    if (btnDeleteApiModel) btnDeleteApiModel.addEventListener('click', deleteApiModel);
    btnSaveApi.addEventListener('click', saveApiConfig);
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) modalOverlay.classList.add('hidden');
    });

    // Vault Backup / Restore
    document.getElementById('btn-export-vault').addEventListener('click', handleExportVault);
    document.getElementById('btn-import-vault').addEventListener('click', () => {
      vaultRestoreInput.value = '';
      vaultRestoreInput.click();
    });
    vaultRestoreInput.addEventListener('change', (e) => {
      if (e.target.files[0]) handleRestoreVault(e.target.files[0]);
    });
    document.getElementById('btn-cover-references')?.addEventListener('click', showCoverReferencesDialog);
    document.getElementById('btn-ensembles')?.addEventListener('click', async () => {
      const comps = await window.ForgeDB.getAllComponents();
      const esc = x => String(x ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
      let panel = document.getElementById('ensembles-panel');
      if (!panel) { panel = document.createElement('div'); panel.id = 'ensembles-panel';
        panel.style.cssText = 'position:fixed;inset:4% 6%;z-index:9999;overflow:auto;background:var(--bg-secondary,#221d30);color:var(--text-primary,#f2eef8);border:1px solid var(--border-color,#3d3552);border-radius:14px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.5)';
        document.body.appendChild(panel); }
      let tab = 'ensemble', selectedId = null, query = '', notice = '';
      const items = () => comps.filter(c => c.category === tab && c.name.toLowerCase().includes(query));
      function render() {
        const list = items(); const sel = comps.find(c => c.id === selectedId);
        panel.innerHTML = '<button id="ens-close" style="float:right">✕ Close</button><h2>👥 Ensembles &amp; Institutions</h2>' +
          (notice ? '<p>✓ ' + esc(notice) + '</p>' : '') +
          '<div style="display:flex;gap:8px;margin:10px 0">' +
          ['ensemble','institution'].map(t => '<button data-tab="' + t + '" class="btn ' + (tab===t?'btn-primary':'btn-ghost') + '">' + (t==='ensemble'?'👥 Ensembles':'🏛 Institutions') + ' (' + comps.filter(c=>c.category===t).length + ')</button>').join('') + '</div>' +
          '<input id="ens-search" placeholder="Search…" value="' + esc(query) + '" style="width:100%;padding:8px;margin-bottom:12px">' +
          '<div style="display:grid;grid-template-columns:1fr 1.4fr;gap:14px"><div>' +
          list.map(c => '<div data-card="' + c.id + '" style="padding:10px;margin:8px 0;border:1px solid var(--border-color,#3d3552);border-radius:10px;cursor:pointer;' + (c.id===selectedId?'outline:2px solid var(--accent,#8b7cf6)':'') + '"><strong>' + (tab==='ensemble'?'👥 ':'🏛 ') + esc(c.name) + '</strong><br><span>activation: ' + esc(c.activation || 'archive') + '</span></div>').join('') +
          '</div><div>' + (sel ?
            '<label>Name</label><input id="ens-name" value="' + esc(sel.name) + '" style="width:100%;padding:8px">' +
            '<label>Activation</label><select id="ens-activation" style="width:100%;padding:8px">' +
            ['archive','always','mention'].map(a => '<option value="' + a + '"' + ((sel.activation||'archive')===a?' selected':'') + '>' + a + (a==='archive'?' (default)':'') + '</option>').join('') + '</select>' +
            '<label>Members / associated (by reference)</label>' +
            (sel.members || []).map((m,i)=>{const mc=comps.find(c=>c.id===(m.componentId||m.id));return '<div style="display:flex;gap:6px;margin:4px 0"><span style="flex:1">'+esc(mc?mc.name:(m.componentId||m.id))+'</span><input data-member-role="'+i+'" value="'+esc(m.role||'')+'" placeholder="role" style="flex:1"><button data-member-remove="'+i+'">Remove</button></div>';}).join('') +
            '<div style="display:flex;gap:6px;margin:6px 0"><select id="ens-add-member" style="flex:1">'+comps.filter(c=>c.category==='character').map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('')+'</select><button id="ens-add-btn">+ Add member</button></div>' +
            '<label>One-way relationship boxes</label><p>Empty boxes acceptable. Never invent every pairing.</p>' +
            (sel.relationshipBoxes || []).map((b,i)=>{const from=comps.find(c=>c.id===b.fromId),to=comps.find(c=>c.id===b.toId);return '<div style="margin:6px 0"><strong>'+esc(from?from.name:b.fromId)+' → '+esc(to?to.name:b.toId)+'</strong> <button data-box-remove="'+i+'">Remove</button><textarea data-box-text="'+i+'" rows="2" style="width:100%">'+esc(b.text||'')+'</textarea></div>';}).join('') +
            '<div style="display:flex;gap:6px;margin:6px 0"><select id="ens-box-from" style="flex:1">'+(sel.members||[]).map(m=>{const mc=comps.find(c=>c.id===(m.componentId||m.id));return '<option value="'+(m.componentId||m.id)+'">'+esc(mc?mc.name:m.componentId)+'</option>';}).join('')+'</select><span>→</span><select id="ens-box-to" style="flex:1">'+(sel.members||[]).map(m=>{const mc=comps.find(c=>c.id===(m.componentId||m.id));return '<option value="'+(m.componentId||m.id)+'">'+esc(mc?mc.name:m.componentId)+'</option>';}).join('')+'</select><button id="ens-box-add">+ Add box</button></div>' +
            (tab==='institution' ? ['setting','culture','rules','facilities','atmosphere'].map(f=>'<label>'+f+'</label><textarea data-inst-field="'+f+'" rows="2" style="width:100%">'+esc(sel[f]||'')+'</textarea>').join('') : '') +
            '<label>Notes</label><textarea id="ens-notes" rows="4" style="width:100%">' + esc(sel.notes || '') + '</textarea>' +
            '<label>Content</label><textarea id="ens-content" rows="10" style="width:100%">' + esc(sel.content || '') + '</textarea>' +
            '<p><button id="ens-save" class="btn btn-primary">Save</button></p>'
            : '<p>Select a card to edit.</p>') + '</div></div>';
        panel.querySelector('#ens-close').onclick = () => panel.style.display = 'none';
        panel.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; selectedId = null; render(); });
        const search = panel.querySelector('#ens-search');
        search.oninput = () => { query = search.value.toLowerCase(); const pos = search.selectionStart; render(); const s2 = panel.querySelector('#ens-search'); s2.focus(); s2.setSelectionRange(pos, pos); };
        panel.querySelectorAll('[data-card]').forEach(card => card.onclick = () => { selectedId = card.dataset.card; render(); });
        panel.querySelectorAll('[data-member-remove]').forEach(b=>b.onclick=()=>{const c=comps.find(x=>x.id===selectedId);c.members.splice(Number(b.dataset.memberRemove),1);render();});
        const addBtn=panel.querySelector('#ens-add-btn');
        if(addBtn)addBtn.onclick=()=>{const c=comps.find(x=>x.id===selectedId);c.members=c.members||[];const id=panel.querySelector('#ens-add-member').value;if(!c.members.some(m=>(m.componentId||m.id)===id))c.members.push({componentId:id,role:''});render();};
        panel.querySelectorAll('[data-box-remove]').forEach(b=>b.onclick=()=>{const c=comps.find(x=>x.id===selectedId);c.relationshipBoxes.splice(Number(b.dataset.boxRemove),1);render();});
        const boxAdd=panel.querySelector('#ens-box-add');
        if(boxAdd)boxAdd.onclick=()=>{const c=comps.find(x=>x.id===selectedId);c.relationshipBoxes=c.relationshipBoxes||[];c.relationshipBoxes.push({fromId:panel.querySelector('#ens-box-from').value,toId:panel.querySelector('#ens-box-to').value,text:''});render();};
        const save = panel.querySelector('#ens-save');
        if (save) save.onclick = async () => { const c = comps.find(x => x.id === selectedId); if (!c) return;
          c.name = panel.querySelector('#ens-name').value.trim() || c.name;
          c.activation = panel.querySelector('#ens-activation').value;
          c.notes = panel.querySelector('#ens-notes').value;
          c.content = panel.querySelector('#ens-content').value;
          panel.querySelectorAll('[data-member-role]').forEach(inp=>{if(c.members[Number(inp.dataset.memberRole)])c.members[Number(inp.dataset.memberRole)].role=inp.value;});
          c.memberIds=(c.members||[]).map(m=>m.componentId||m.id);
          panel.querySelectorAll('[data-inst-field]').forEach(inp=>{c[inp.dataset.instField]=inp.value;});
          panel.querySelectorAll('[data-box-text]').forEach(inp=>{if(c.relationshipBoxes[Number(inp.dataset.boxText)])c.relationshipBoxes[Number(inp.dataset.boxText)].text=inp.value;});
          await window.ForgeDB.saveComponent(c); notice = 'Saved ' + c.name; render(); };
      }
      panel.style.display = 'block'; render();
    });
    document.getElementById('btn-identity-registry')?.addEventListener('click', async () => {
      const comps = await window.ForgeDB.getAllComponents();
      const identities = await window.ForgeDB.getAllIdentities();
      const tracker = await window.ForgeDB.getAllTrackerRecords().catch(()=>[]);
      let galleryLinks=[];try{galleryLinks=(JSON.parse(localStorage.getItem('anansi-gallery-identity-links')||'{}').links)||[];}catch(e){}
      const universeOf = id => { const t = tracker.find(r => r.componentId === id || r.id === id); const c = comps.find(x=>x.id===id); return (c&&c.tracker&&c.tracker.universe)||(t&&t.universe)||(c&&c.universe)||''; };
      const chars = comps.filter(c => c.category === 'character');
      const dupGroups = window.AnansiIdentityRegistry.duplicateGroups(comps);
      const esc = x => String(x ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
      let panel = document.getElementById('registry-panel');
      if (!panel) { panel = document.createElement('div'); panel.id = 'registry-panel';
        panel.style.cssText = 'position:fixed;inset:4% 6%;z-index:9999;overflow:auto;background:var(--bg-secondary,#221d30);color:var(--text-primary,#f2eef8);border:1px solid var(--border-color,#3d3552);border-radius:14px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.5)';
        document.body.appendChild(panel); }
      let tab = 'identities', selectedId = null, query = '', notice = '';
      const linkedIds = () => new Set(identities.flatMap(i => i.componentIds || []));
      const noMatch = () => chars.filter(c => !linkedIds().has(c.id));
      function render() {
        const list = identities.filter(i => i.name.toLowerCase().includes(query));
        const sel = identities.find(i => i.uuid === selectedId);
        panel.innerHTML = '<button id="reg-close" style="float:right">✕ Close</button><h2>🪪 Identity Registry</h2>' +
          (notice ? '<p>✓ ' + esc(notice) + '</p>' : '') +
          '<p>' + identities.length + ' identities · ' + chars.length + ' characters · ' + dupGroups.length + ' duplicate groups · ' + noMatch().length + ' characters with no identity yet · Gallery linked '+galleryLinks.filter(l=>l.forgeUuid).length+'/'+galleryLinks.length+'</p>' +
          '<div style="display:flex;gap:8px;margin:10px 0;flex-wrap:wrap">' +
          [['identities','People'],['duplicates','Clone groups ('+dupGroups.length+')'],['nomatch','No identity yet ('+noMatch().length+')'],['gallery','Gallery unlinked ('+galleryLinks.filter(l=>!l.forgeUuid).length+')']].map(([t,label])=>'<button data-tab="'+t+'" class="btn '+(tab===t?'btn-primary':'btn-ghost')+'">'+label+'</button>').join('') +
          '<button id="reg-create" class="btn btn-ghost">Give everyone an identity</button> <button id="reg-consolidate" class="btn btn-ghost">Consolidate Gallery links (one-time)</button></div>' +
          '<input id="reg-search" placeholder="Search people…" value="' + esc(query) + '" style="width:100%;padding:8px;margin-bottom:12px">' +
          (tab === 'duplicates' ? dupGroups.map(g=>'<div style="padding:10px;margin:8px 0;border:1px solid var(--border-color,#3d3552);border-radius:10px"><strong>'+esc(g.name)+'</strong> ['+esc(g.slug)+']'+g.members.map((m,mi)=>'<div>• '+esc(m.name)+' — '+(mi===0?'reference copy':esc(m.diff.replace('literal duplicate (checked fields identical)','identical to reference')))+'</div>').join('')+'<p><button data-keep-reps="'+esc(g.slug)+'">Keep all as representations</button> <input data-merge-word="'+esc(g.slug)+'" placeholder="Type MERGE" style="width:110px"> <button data-merge-clones="'+esc(g.slug)+'">Merge clones (keep first)</button></p></div>').join('') || '<p>✓ No duplicate groups.</p>'
          : tab === 'gallery' ? galleryLinks.filter(l=>!l.forgeUuid).slice(0,150).map(l=>{const norm=n=>String(n).toLowerCase().replace(/\([^)]*\)/g,'').replace(/["“”]/g,'').replace(/\b[a-z]\./g,'').replace(/\s+/g,' ').trim();
          const parts=n=>String(n).split('/').map(norm).filter(Boolean);
          const cand=identities.filter(i=>parts(i.name).some(p=>parts(l.name).includes(p)));return '<div style="padding:8px;margin:6px 0;border:1px solid var(--border-color,#3d3552);border-radius:10px">🕸️ '+esc(l.name)+(l.universe?' · '+esc(l.universe):'')+' — '+(cand.length?cand.map(c=>'<button data-link-gallery="'+esc(l.name)+'|'+esc(l.universe||'')+'|'+c.uuid+'">Link: '+esc(c.name)+'</button>').join(' '):'no exact candidate')+'</div>';}).join('')
          : tab === 'nomatch' ? noMatch().slice(0,100).map(c=>'<div style="padding:8px;margin:6px 0;border:1px solid var(--border-color,#3d3552);border-radius:10px">🕸️ '+esc(c.name)+'</div>').join('')
          : '<div style="display:grid;grid-template-columns:1fr 1.4fr;gap:14px"><div>' +
            list.slice(0,100).map(i=>'<div data-card="'+i.uuid+'" style="padding:10px;margin:8px 0;border:1px solid var(--border-color,#3d3552);border-radius:10px;cursor:pointer;'+(i.uuid===selectedId?'outline:2px solid var(--accent,#8b7cf6)':'')+'">'+(i.galleryProfileId?'🖼 ':'🕸️ ')+'<strong>'+esc(i.name)+'</strong><br><span>'+esc(i.slug)+' · '+(i.componentIds||[]).length+' linked'+((i.componentIds||[]).map(universeOf).filter(Boolean).length?' · '+esc([...new Set((i.componentIds||[]).map(universeOf).filter(Boolean))].join(', ')):'')+'</span></div>').join('') +
            '</div><div>' + (sel ? '<strong>'+esc(sel.name)+'</strong><p>UUID: '+esc(sel.uuid)+'<br>Slug: '+esc(sel.slug)+'</p><p>Linked components: '+(sel.componentIds||[]).map(id=>{const c=comps.find(x=>x.id===id);return esc(c?c.name+(universeOf(id)?' ['+universeOf(id)+']':''):id);}).join(', ')+'</p><p>Representations: '+esc((sel.representations||[]).length)+'</p>'+(function(){const gl=galleryLinks.find(l=>l.forgeUuid===sel.uuid);return gl&&(gl.coverUrl||gl.coverPath)?'<p><img id="reg-profile-pic" '+(gl.coverUrl?'src="'+esc(gl.coverUrl)+'" ':'')+'data-cover-path="'+esc(gl.coverPath||'')+'" alt="Profile picture" style="max-width:160px;border-radius:10px"></p>':'<p>Profile picture: 🕸️ none yet</p>';})()+'<p><input id="reg-delete-word" placeholder="Type DELETE" style="width:110px"> <button id="reg-delete">Delete identity</button></p><p>Deleting identity keeps character components.</p>' : '<p>Select a person.</p>') + '</div></div>');
        panel.querySelector('#reg-close').onclick = () => panel.style.display = 'none';
        panel.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
        const search = panel.querySelector('#reg-search');
        search.oninput = () => { query = search.value.toLowerCase(); const pos = search.selectionStart; render(); const s2 = panel.querySelector('#reg-search'); s2.focus(); s2.setSelectionRange(pos, pos); };
        panel.querySelectorAll('[data-card]').forEach(card => card.onclick = () => { selectedId = card.dataset.card; render(); });
        panel.querySelectorAll('[data-keep-reps]').forEach(b=>b.onclick=async()=>{const g=dupGroups.find(x=>x.slug===b.dataset.keepReps);if(!g)return;
          let idn=identities.find(i=>i.slug===g.slug)||identities.find(i=>(i.componentIds||[]).includes(g.members[0].id));
          if(!idn){idn=window.AnansiIdentityRegistry.newIdentity(g.name);identities.push(idn);}
          idn.componentIds=[...new Set([...(idn.componentIds||[]),...g.members.map(m=>m.id)])];
          idn.representations=g.members.map(m=>({componentId:m.id,label:m.name}));
          await window.ForgeDB.saveIdentity(idn);notice=g.name+': kept '+g.members.length+' as representations of one person.';render();});
        panel.querySelectorAll('[data-merge-clones]').forEach(b=>b.onclick=async()=>{const g=dupGroups.find(x=>x.slug===b.dataset.mergeClones);if(!g)return;
          const word=panel.querySelector('[data-merge-word="'+g.slug+'"]').value.trim();
          if(word!=='MERGE'){notice='Type MERGE to merge '+g.name+' clones.';render();return;}
          if(!confirm('Merge '+g.name+': keep first, delete '+(g.members.length-1)+' clone(s)? Backup first recommended.'))return;
          for(const m of g.members.slice(1))await window.ForgeDB.deleteComponent(m.id);
          notice=g.name+' merged. Reload panel for fresh counts.';render();});
        (async()=>{const img=panel.querySelector('#reg-profile-pic');if(!img||img.getAttribute('src')||!img.dataset.coverPath)return;try{const root=await new Promise((res,rej)=>{const r=indexedDB.open('anansi-studio',1);r.onupgradeneeded=()=>r.result.createObjectStore('handles');r.onsuccess=()=>{const q=r.result.transaction('handles','readonly').objectStore('handles').get('documentRoot');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);};r.onerror=()=>rej(r.error);});if(!root)return;let dir=await root.getDirectoryHandle('AnansiGallery');const parts=img.dataset.coverPath.split('/');for(let i=0;i<parts.length-1;i++)dir=await dir.getDirectoryHandle(parts[i]);const fh=await dir.getFileHandle(parts[parts.length-1]);img.src=URL.createObjectURL(await fh.getFile());}catch(e){}})();
        const delBtn=panel.querySelector('#reg-delete');
        if(delBtn)delBtn.onclick=async()=>{if(panel.querySelector('#reg-delete-word').value.trim()!=='DELETE'){notice='Type DELETE to delete identity.';render();return;}
          await window.ForgeDB.deleteIdentity(selectedId);
          const idx=identities.findIndex(i=>i.uuid===selectedId);if(idx>=0)identities.splice(idx,1);
          selectedId=null;notice='Identity deleted. Components kept.';render();};
        panel.querySelectorAll('[data-link-gallery]').forEach(b=>b.onclick=()=>{const [galleryName,universe,forgeUuid]=b.dataset.linkGallery.split('|');
          let inbox=[];try{inbox=JSON.parse(localStorage.getItem('anansi-identity-link-inbox')||'[]');}catch(e){}
          inbox.push({galleryName,universe,forgeUuid});localStorage.setItem('anansi-identity-link-inbox',JSON.stringify(inbox));
          notice='Link queued for '+galleryName+' — save in Gallery to apply.';render();});
        panel.querySelector('#reg-consolidate').onclick = () => {
          const norm=n=>String(n).toLowerCase().replace(/\([^)]*\)/g,'').replace(/["“”]/g,'').replace(/\b[a-z]\./g,'').replace(/\s+/g,' ').trim();
          const parts=n=>String(n).split('/').map(norm).filter(Boolean);
          let inbox=[];try{inbox=JSON.parse(localStorage.getItem('anansi-identity-link-inbox')||'[]');}catch(e){}
          const ambiguous=[];
          galleryLinks.filter(l=>!l.forgeUuid).forEach(l=>{
            const cand=identities.filter(i=>parts(i.name).some(p=>parts(l.name).includes(p)));
            const first=norm(String(l.name).split('/')[0]);
            const firstCand=cand.filter(c=>norm(String(c.name).split('/')[0])===first);
            const uniq=[...new Map((firstCand.length?firstCand:cand).map(c=>[norm(c.name),c])).values()];
            if(uniq.length===1) inbox.push({galleryName:l.name,universe:l.universe||'',forgeUuid:uniq[0].uuid});
            else ambiguous.push(l.name+(l.universe?' ('+l.universe+')':'')+': '+(cand.length?cand.map(c=>c.name).join(' | '):'no candidate'));
          });
          localStorage.setItem('anansi-identity-link-inbox',JSON.stringify(inbox));
          notice='Queued '+inbox.length+' clear links. Ambiguous ('+ambiguous.length+'): '+ambiguous.join('; ');
          render(); };
        panel.querySelector('#reg-create').onclick = async () => {
          const missing = chars.filter(c => !linkedIds().has(c.id));
          if (!missing.length) { notice = 'No missing identities.'; render(); return; }
          if (!confirm('Create ' + missing.length + ' missing identity record(s)? Additive, no auto-merge.')) return;
          for (const c of missing) { const idn = window.AnansiIdentityRegistry.newIdentity(c.name); idn.componentIds = [c.id]; await window.ForgeDB.saveIdentity(idn); identities.push(idn);  }
          notice = 'Created ' + missing.length + ' identity record(s).'; render(); };
      }
      panel.style.display = 'block'; render();
    });
    // API Test Connection
    document.getElementById('btn-test-api').addEventListener('click', testApiConnection);

    // Import click browse
    btnImportCard.addEventListener('click', () => {
      fileImportInput.value = '';
      fileImportInput.click();
    });
    fileImportInput.addEventListener('change', (e) => {
      handleImportFiles(e.target.files);
    });

    // Drag-and-drop
    initDragAndDrop();

    // Welcome Parlor
    document.getElementById('btn-welcome-parlor').addEventListener('click', () => window.ParlorWizard.start());
    document.getElementById('btn-parlor-start').addEventListener('click', () => window.ParlorWizard.start());

    // Navigation Back buttons
    btnEditorBack.addEventListener('click', async () => {
      if (editorIsDirty) {
        const leave = await showConfirmModal({
          title: '⚠️ Unsaved Changes',
          message: 'You have unsaved changes. Leave without saving?',
          okText: 'Leave',
          cancelText: 'Stay'
        });
        if (!leave) return;
      }
      editorIsDirty = false;
      if (window.lastViewMC) {
        window.lastViewMC = false;
        const btnMC = document.getElementById('btn-mission-control');
        btnMC?.classList.add('active');
        const mcView = document.getElementById('mission-control-view');
        if (mcView) {
          mcView.style.display = 'block';
          window.MissionControl.renderCurrentTab();
        }
      } else {
        showView('welcome-view');
      }
    });
    btnBreakoutBack.addEventListener('click', () => showView('welcome-view'));
    btnAssemblerBack.addEventListener('click', () => showView('welcome-view'));
    btnSandboxBack.addEventListener('click', () => {
      if (activeSidebarTab === 'projects') {
        showView('welcome-view');
        switchSidebarTab('projects');
      } else {
        showView('assembler-view');
      }
    });
    btnParlorBack.addEventListener('click', () => showView('welcome-view'));

    // Mission Control Nav
    const btnMC = document.getElementById('btn-mission-control');
    if (btnMC) {
      btnMC.addEventListener('click', async () => {
        btnMC.classList.add('active');
        document.getElementById('btn-guide')?.classList.remove('active');
        // Hide all normal views, show MC
        document.querySelectorAll('#main-canvas .view').forEach(v => v.classList.remove('active'));
        const mcView = document.getElementById('mission-control-view');
        if (mcView) {
          mcView.style.display = 'block';
          if (window.MissionControl) {
            if (!document.getElementById('mc-content')) {
              await window.MissionControl.init();
            } else {
              await window.MissionControl.loadAll();
              await window.MissionControl.renderCurrentTab();
            }
          }
        }
      });
    }

    // Guide Nav (Phase 1 showcase; mounted once, lazily)
    let guideMounted = false;
    const openGuide = () => {
      document.getElementById('btn-mission-control')?.classList.remove('active');
      document.getElementById('btn-guide')?.classList.add('active');
      const mcView = document.getElementById('mission-control-view');
      if (mcView) mcView.style.display = 'none';
      window.lastViewMC = false;
      if (!guideMounted && window.AnansiGuide) {
        window.AnansiGuide.mountGuide(document.getElementById('guide-root'));
        guideMounted = true;
      }
      showView('guide-view');
    };
    document.getElementById('btn-guide')?.addEventListener('click', openGuide);
    document.getElementById('btn-welcome-guide')?.addEventListener('click', openGuide);
    document.getElementById('btn-guide-back')?.addEventListener('click', () => {
      document.getElementById('btn-guide')?.classList.remove('active');
      showView('welcome-view');
    });

    // Version History Drawer Handler
    const applyRestoreToEditorAndSave = async (ver) => {
      if (!ver || !editingComponentId) return;
      const targetCategory = ver.category || compCategorySelect.value || 'character';
      const targetName = (ver.name || compNameInput.value || '').trim();
      const targetContent = ver.content !== undefined ? ver.content : compContentInput.value;

      compNameInput.value = targetName;
      compContentInput.value = targetContent;
      compCategorySelect.value = targetCategory;

      // Sync both the Structured Form inputs AND Raw Markdown textarea so whichever tab is active updates immediately
      populateStructuredFormFromRaw(targetCategory, targetContent);
      editorTabsContainer.style.display = 'flex';
      switchEditorTab('form');
      updateTokenCount();

      // Persist the restored version immediately to IndexedDB
      const existingComp = await window.ForgeDB.getComponent(editingComponentId);
      if (existingComp) {
        const restorePatch = {
          id: editingComponentId,
          name: targetName,
          content: targetContent,
          category: targetCategory
        };
        const restoreRecord = templateSession && templateSession.active
          ? window.AnansiTemplateConversion.buildSavePayload(
              existingComp, templateSession.state, templateSession.template, restorePatch)
          : { ...existingComp, ...restorePatch };
        const saved = await window.ForgeDB.saveComponent(restoreRecord);
        editingComponentSnapshot = saved;
        setTemplateEditorStatus(`✓ Restored version saved for "${targetName}" with template data reparsed from restored content.`);
        editorIsDirty = false;
        const modifiedEl = document.getElementById('comp-modified-at');
        if (modifiedEl && saved.modifiedAt) {
          const d = new Date(saved.modifiedAt);
          modifiedEl.textContent = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' +
            d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        }
        updateEditorDelphiUI(saved);
        await refreshVaultList();
      } else {
        editorIsDirty = true;
      }
    };

    const btnVersionHistory = document.getElementById('btn-version-history');
    if (btnVersionHistory) {
      btnVersionHistory.addEventListener('click', async () => {
        if (!editingComponentId) return;
        const modal = document.getElementById('version-history-modal');
        const list = document.getElementById('version-history-list');
        if (!modal || !list) return;

        list.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted);">Loading version history…</div>';
        modal.classList.remove('hidden');

        try {
          const [dbVersions, comp] = await Promise.all([
            window.ForgeDB.getComponentVersions(editingComponentId),
            window.ForgeDB.getComponent(editingComponentId)
          ]);

          const versions = Array.isArray(dbVersions) ? [...dbVersions] : [];

          // Also surface any Delphi immutable snapshots whose content isn't already in versions
          if (comp && comp.delphi && window.Delphi?.normalizeDelphiRecord) {
            const norm = window.Delphi.normalizeDelphiRecord(comp.delphi, comp);
            const allRuns = [norm, ...(norm.history || [])];
            allRuns.forEach(run => {
              if (run && run.contentSnapshot && window.Delphi.extractRawContentFromSnapshot) {
                const rawBody = window.Delphi.extractRawContentFromSnapshot(run.contentSnapshot);
                if (rawBody && !versions.some(v => (v.content || '').trim() === rawBody.trim())) {
                  versions.push({
                    id: `delphi_${run.runId}`,
                    componentId: comp.id,
                    name: comp.name,
                    category: comp.category,
                    content: rawBody,
                    timestamp: run.timestamp || new Date().toISOString(),
                    sourceLabel: run.pinned ? `📌 Delphi Baseline (${run.verdict || 'Snapshot'})` : `🔮 Delphi Snapshot (${run.verdict || 'Snapshot'})`
                  });
                }
              }
            });
            versions.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
          }

          if (versions.length === 0) {
            list.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted);">No prior versions recorded for this component yet.</div>';
            return;
          }

          list.innerHTML = versions.map((v, idx) => `
            <div class="version-card">
              <div class="version-card-header">
                <div>
                  <strong>Version #${versions.length - idx}</strong> — ${new Date(v.timestamp).toLocaleString()}
                  ${v.sourceLabel ? `<span style="margin-left:6px; font-size:0.72rem; padding:1px 6px; border-radius:4px; background:rgba(168,85,247,0.18); color:#d8b4fe;">${esc(v.sourceLabel)}</span>` : ''}
                </div>
                <button type="button" class="btn btn-accent btn-sm btn-restore-version" data-version-id="${esc(String(v.id))}">Restore</button>
              </div>
              <div class="version-card-meta">Category: ${esc(v.category || '')} | Name: ${esc(v.name || '')} | ${(v.content || '').length.toLocaleString()} chars</div>
              <pre class="version-card-content">${esc((v.content || '').substring(0, 240))}${v.content?.length > 240 ? '…' : ''}</pre>
            </div>
          `).join('');

          list.querySelectorAll('.btn-restore-version').forEach(btn => {
            btn.addEventListener('click', async () => {
              const ver = versions.find(v => String(v.id) === String(btn.dataset.versionId));
              if (ver) {
                btn.disabled = true;
                btn.textContent = 'Restoring…';
                await applyRestoreToEditorAndSave(ver);
                showToast(`Restored & saved version from ${new Date(ver.timestamp).toLocaleTimeString()}`, 'success');
                modal.classList.add('hidden');
              }
            });
          });
        } catch (err) {
          console.error(err);
          list.innerHTML = '<div style="color:var(--danger); padding:10px;">Failed to load versions.</div>';
        }
      });
    }

    // Delphi QA In-Editor & Vault Sidebar Actions
    const btnDelphiEditor = document.getElementById('btn-delphi-editor-qa');
    const btnEditorOpenDelphi = document.getElementById('btn-editor-open-delphi');
    const btnEditorBatchDelphi = document.getElementById('btn-editor-batch-delphi');
    const badgeEditorDelphi = document.getElementById('editor-delphi-badge');

    const openDelphiForCurrent = () => {
      if (!editingComponentId) return;
      if (window.DelphiModal && window.DelphiModal.open) {
        window.DelphiModal.open(editingComponentId);
      }
    };

    btnDelphiEditor?.addEventListener('click', openDelphiForCurrent);
    btnEditorOpenDelphi?.addEventListener('click', openDelphiForCurrent);
    badgeEditorDelphi?.addEventListener('click', openDelphiForCurrent);
    btnEditorBatchDelphi?.addEventListener('click', () => {
      if (window.DelphiModal && window.DelphiModal.openBatchPicker) {
        window.DelphiModal.openBatchPicker();
      }
    });

    // Vault Sidebar Batch Delphi & Ensemble Button (opens the Batch & Ensemble QA Hub modal directly).
    // NOTE: the click handler lives in js/modals/delphi_modal.js (single handler);
    // an earlier duplicate here called openBatchPicker() a second time per click.
    document.getElementById('vault-batch-delphi-menu')?.remove();

    window.addEventListener('delphi:verdict-saved', async (e) => {
      if (editingComponentId && e.detail && e.detail.id === editingComponentId) {
        const comp = await window.ForgeDB.getComponent(editingComponentId);
        if (comp) updateEditorDelphiUI(comp);
      }
      if (activeSidebarTab === 'vault') {
        refreshVaultList();
      }
    });

    // Auto-Backup Timer (IndexedDB target as requested)
    async function initAutoBackupTimer() {
      // Purge any excess backlog backups on startup so we strictly keep <= 3
      if (window.ForgeDB && window.ForgeDB.pruneAutoBackups) {
        window.ForgeDB.pruneAutoBackups(3).catch(e => console.warn('[Auto-Backup] Startup prune error:', e));
      }

      // If no backups exist yet, mark dirty so the first scheduled backup will create one
      try {
        if (window.ForgeDB && window.ForgeDB.getAutoBackupSummaries) {
          const summaries = await window.ForgeDB.getAutoBackupSummaries();
          if (summaries.length === 0 && window.ForgeDB.markVaultDirty) {
            window.ForgeDB.markVaultDirty();
          }
        }
      } catch (e) {
        console.warn('[Auto-Backup] Check summaries error:', e);
      }

      const intervalMs = 30 * 60 * 1000; // 30 minutes
      setInterval(async () => {
        try {
          if (window.ForgeDB && window.ForgeDB.isVaultDirty && !window.ForgeDB.isVaultDirty()) {
            console.log('[Auto-Backup] Vault unchanged since last backup. Skipping silent cycle.');
            return;
          }
          // Slim auto-backups: covers are presentation-only and dominate file
          // size, so they are excluded from the silent 30-minute snapshots.
          // Exclude activity log and cap versions to 1 to keep background memory minimal.
          const bundle = await window.ForgeDB.exportVault({ includeCovers: false, includeActivityLog: false, versionCap: 1, includeHistorySidecar: false, slimCompiledCards: true, includeCompiledCardsSidecar: false });
          await window.ForgeDB.saveAutoBackup(JSON.stringify(bundle));
          console.log('[Auto-Backup] Saved silent IndexedDB vault backup.');
        } catch (e) {
          console.error('[Auto-Backup] Error during silent backup:', e);
        }
      }, intervalMs);
    }
    initAutoBackupTimer();

    // Keyboard Shortcuts Help Modal Toggle (?)
    document.addEventListener('keydown', (e) => {
      const activeEl = document.activeElement;
      const isInput = activeEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName);
      if (!isInput && e.key === '?') {
        const kbdModal = document.getElementById('kbd-shortcuts-modal');
        if (kbdModal) kbdModal.classList.toggle('hidden');
      }
    });

    // Expose bridge so MissionControl and DelphiModal can open/reload the Vault editor
    window.ForgeAppBridge = {
      openEditor: (id) => {
        window.lastViewMC = true;
        btnMC?.classList.remove('active');
        document.getElementById('mission-control-view').style.display = 'none';
        openComponentEditor(id);
      },
      reloadOpenComponent: async (id) => {
        await refreshVaultList();
        const currentId = compIdInput?.value;
        if (currentId && (!id || currentId === id) && editorComponent.style.display === 'block') {
          const fresh = await window.ForgeDB.getComponent(currentId);
          if (fresh) {
            compNameInput.value = fresh.name || '';
            compContentInput.value = fresh.content || '';
            populateStructuredFormFromRaw(fresh.category, fresh.content || '');
            updateTokenCount();
            renderEditorDelphiSection(fresh);
            const tsEl = document.getElementById('editor-timestamps');
            if (tsEl) {
              const created = fresh.createdAt ? new Date(fresh.createdAt).toLocaleString() : 'Unknown';
              const updated = fresh.updatedAt ? new Date(fresh.updatedAt).toLocaleString() : 'Unknown';
              tsEl.textContent = `Created: ${created}  ·  Modified: ${updated}`;
            }
          }
        }
      },
      openEditorNew: (prefill) => {
        window.lastViewMC = true;
        btnMC?.classList.remove('active');
        document.getElementById('mission-control-view').style.display = 'none';
        // Open first (which clears any abandoned stub state), then bind
        // this stub to the new editor session.
        openComponentEditor(null);
        pendingStubId = prefill?._stubId || null;
        pendingStubTracker = prefill?._stubTracker || null;
        if (prefill) {
          setTimeout(() => {
            // Apply the whole prefill. Stub universe/Task/origin travel
            // in tracker metadata and in the visible Notes context, so
            // building a stub never silently nukes why it existed.
            if (prefill.name) { const el = document.getElementById('comp-name'); if (el) el.value = prefill.name; }
            if (prefill.lineage) { const el = document.getElementById('comp-lineage'); if (el) el.value = prefill.lineage; }
            if (prefill.tags?.length) { const el = document.getElementById('comp-tags'); if (el) el.value = prefill.tags.join(', '); }
            if (prefill.priority && compPriorityInput) compPriorityInput.value = prefill.priority;
            if (prefill.role) {
              const el = document.getElementById('comp-role');
              if (el && [...el.options].some(o => o.value === prefill.role)) el.value = prefill.role;
            }
            if (prefill.content) { compContentInput.value = prefill.content; updateTokenCount(); }
            if (prefill.category) {
              const el = document.getElementById('comp-category');
              if (el) {
                el.value = prefill.category;
                if (prefill.templateData) {
                  // E7 AI Forge draft: field-ID templateData wins over
                  // re-parsing the mirror, so Notes/custom fields survive.
                  ensureTemplateSession(prefill.category, compContentInput.value, {
                    forceSnapshot: true,
                    snapshot: { category: prefill.category, name: prefill.name || '',
                      content: compContentInput.value, templateData: prefill.templateData }
                  });
                } else {
                  ensureTemplateSession(prefill.category, compContentInput.value, {
                    forceContent: true, preservePrior: true
                  });
                }
                // Sync the form/raw panes to the prefilled category and
                // parse the draft content into the structured fields.
                if (prefill.category) {
                  editorTabsContainer.style.display = 'flex';
                  switchEditorTab('form');
                } else {
                  editorTabsContainer.style.display = 'none';
                  switchEditorTab('raw');
                }
              }
            }
            renderEditorPipeline(compCategorySelect.value, pendingStubTracker?.pipeline || {});
            // The draft is unsaved content — guard it like any other edit.
            editorIsDirty = true;
          }, 100);
        }
      }
    };

    // Initial List Load
    await refreshVaultList();

    // Init Mission Control (lazy — only renders when opened)
    if (window.MissionControl) await window.MissionControl.init();

    // Init Omni-Search module
    if (window.OmniSearch) window.OmniSearch.init();

    console.log('Anansi Forge fully initialized.');
  }

  window.addEventListener('DOMContentLoaded', init);
})();
