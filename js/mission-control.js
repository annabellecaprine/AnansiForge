/**
 * mission-control.js - Anansi Forge Mission Control Dashboard
 *
 * Lightweight orchestrator delegating state, charts, modals, and tab rendering
 * to specialized sub-modules in js/mission_control/.
 */

(() => {
  const getS = () => window.MissionControlState;
  const getModals = () => window.MissionControlModals;
  const getTabs = () => window.MissionControlTabs;

  // Ensemble Hub rebuild: field mapping for piecemeal sets launched from
  // Mission Control (mirrors ProjectAssembler.mappingForCategory).
  function mcEnsembleMappingForCategory(category) {
    if (window.ProjectAssembler && typeof window.ProjectAssembler.mappingForCategory === 'function') {
      return window.ProjectAssembler.mappingForCategory(category);
    }
    switch (String(category || 'character').toLowerCase()) {
      case 'scenario': return 'scenario';
      case 'bio': return 'description';
      case 'initial_message': return 'first_mes';
      default: return 'personality';
    }
  }

  // ─── Data Loaders ─────────────────────────────────────────────────────────────

  async function loadAll() {
    if (getS()) {
      await getS().loadAll();
    }
  }

  // ─── Event Delegation ─────────────────────────────────────────────────────────

  let lastClickedCheck = null;

  function updateBulkSelectionUI(store) {
    const S = getS();
    if (!S) return;
    const state = S.state;
    if (!store) {
      store = state.activeSubTab === 'stories' ? 'record-story' : (state.activeSubTab === 'launchpad' ? 'record-release' : 'vault');
    }

    // 1. Update bulk action bar container without destroying table
    const bulkContainer = document.getElementById('mc-bulk-bar-container');
    if (bulkContainer && S.bulkActionBarHTML) {
      const hasSelection = state.selectedIds && state.selectedIds.size > 0;
      if (hasSelection) {
        bulkContainer.style.display = 'block';
        bulkContainer.innerHTML = S.bulkActionBarHTML(store);
      } else {
        bulkContainer.style.display = 'none';
        bulkContainer.innerHTML = '';
      }
    }

    // 2. Synchronize header select-all checkboxes (checked & indeterminate states)
    const selectAllElements = document.querySelectorAll('#mc-bulk-select-all, .mc-bulk-select-all');
    selectAllElements.forEach(selectAll => {
      const table = selectAll.closest('table') || document.getElementById('mc-content');
      if (!table) return;
      const checks = Array.from(table.querySelectorAll('.mc-bulk-check'));
      if (!checks.length) {
        selectAll.checked = false;
        selectAll.indeterminate = false;
        return;
      }
      const checkedCount = checks.filter(c => c.checked).length;
      if (checkedCount === 0) {
        selectAll.checked = false;
        selectAll.indeterminate = false;
      } else if (checkedCount === checks.length) {
        selectAll.checked = true;
        selectAll.indeterminate = false;
      } else {
        selectAll.checked = false;
        selectAll.indeterminate = true;
      }
    });
  }

  function bindEvents(container) {
    if (container._mcEventsBound) return;
    container._mcEventsBound = true;

    container.addEventListener('click', async (e) => {
      const t = e.target;
      const S = getS();
      const M = getModals();
      const state = S ? S.state : {};

      // Manage Universes
      if (t.id === 'btn-mc-manage-universes' || t.closest('#btn-mc-manage-universes')) {
        M?.openUniverseManagerModal();
        return;
      }

      // Edit Universe Rules button on card
      const editUniBtn = t.closest('.btn-edit-universe');
      if (editUniBtn) {
        const uniName = editUniBtn.dataset.name;
        if (window.MissionControlUniverseModal?.openModal) {
          window.MissionControlUniverseModal.openModal(uniName);
        }
        return;
      }

      // Story Status filter pill
      const statusPill = t.closest('.mc-story-status-pill');
      if (statusPill) {
        state.storyStatusFilter = statusPill.dataset.status;
        await renderCurrentTab();
        return;
      }

      // Sort toggle button
      if (t.closest('#mc-sort-toggle')) {
        state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        await renderCurrentTab();
        return;
      }

      // Group by priority toggle button
      if (t.closest('#mc-group-priority-toggle')) {
        state.groupByPriority = !state.groupByPriority;
        await renderCurrentTab();
        return;
      }

      // Show / hide concept stubs toggle
      if (t.closest('#mc-stub-toggle')) {
        state.showStubs = !state.showStubs;
        try { localStorage.setItem('mc_showStubs', String(state.showStubs)); } catch (e) { }
        await renderCurrentTab();
        return;
      }

      // Clear tag filter button
      if (t.id === 'mc-clear-tag' || t.closest('#mc-clear-tag')) {
        state.activeTagFilter = '';
        await renderCurrentTab();
        return;
      }


      // Spawn release from story
      const spawnBtn = t.closest('.mc-spawn-release');
      if (spawnBtn) {
        const storyId = spawnBtn.dataset.storyId;
        await M?.spawnReleaseFromStory(storyId);
        return;
      }

      // Create Project from story
      const createProjBtn = t.closest('.mc-create-project-from-story');
      if (createProjBtn) {
        const storyId = createProjBtn.dataset.storyId;
        if (storyId && window.ProjectAssembler?.createFromStory) {
          window.ProjectAssembler.createFromStory(storyId);
        }
        return;
      }

      // Ensemble: this Story's linked assets (Ensemble Hub rebuild, step 5)
      const ensembleStoryBtn = t.closest('.mc-ensemble-story');
      if (ensembleStoryBtn) {
        const storyId = ensembleStoryBtn.dataset.storyId;
        const story = state.allTrackerRecords.find(r => r.id === storyId);
        const linkedIds = story ? (story.linkedVaultIds || []) : [];
        if (linkedIds.length === 0 || !window.DelphiModal?.openEnsemble) return;
        const comps = linkedIds.map(id => state.compMap.get(id)).filter(Boolean);
        if (comps.length === 0) return;
        const mappings = {};
        comps.forEach(c => { if (c && c.id) mappings[c.id] = mcEnsembleMappingForCategory(c.category); });
        // Hide the MC modal so the Delphi modal isn't stacked behind it.
        document.getElementById('mc-modal-overlay')?.classList.add('hidden');
        window.DelphiModal.openEnsemble({
          components: comps,
          mappings,
          relationships: [],
          contentOverrides: {},
          mode: 'assembled',
          ensembleName: `Story Ensemble: ${story.name || 'Untitled Story'}`,
          title: `Story Ensemble: ${story.name || 'Untitled Story'}`,
          scopeLabel: 'Story Ensemble',
          setSource: 'story',
          storyId
        });
        return;
      }

      // Open Bot Performance Analytics Modal
      const analyticsBtn = t.closest('.mc-open-bot-analytics');
      if (analyticsBtn) {
        const recordId = analyticsBtn.dataset.recordId;
        if (recordId) M?.openBotAnalyticsModal(recordId);
        return;
      }

      // Export Story Brief
      const exportBriefBtn = t.closest('.mc-export-story-brief');
      if (exportBriefBtn) {
        M?.exportStoryBrief(exportBriefBtn.dataset.storyId);
        return;
      }

      // Close Modal helper
      const closeModalBtn = t.closest('.mc-close-modal');
      if (closeModalBtn) {
        M?.closeModal();
        return;
      }

      // Open Story Hub Modal
      const hubBtn = t.closest('.mc-open-story-hub');
      if (hubBtn) {
        const storyId = hubBtn.dataset.storyId;
        M?.openStoryHubModal(storyId);
        return;
      }

      // Open Link Vault Modal
      const linkModalBtn = t.closest('.mc-open-link-vault-modal');
      if (linkModalBtn) {
        const storyId = linkModalBtn.dataset.storyId;
        M?.openLinkVaultModal(storyId);
        return;
      }

      // Link item in Link Vault Modal
      const linkItemBtn = t.closest('.mc-link-vault-item');
      if (linkItemBtn) {
        const storyId = linkItemBtn.dataset.storyId;
        const compId = linkItemBtn.dataset.compId;
        const story = state.allTrackerRecords.find(r => r.id === storyId);
        if (story) {
          const updatedIds = Array.from(new Set([...(story.linkedVaultIds || []), compId]));
          await window.ForgeDB.saveTrackerRecord({ ...story, linkedVaultIds: updatedIds });
          await loadAll();
          M?.openLinkVaultModal(storyId);
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast('Vault asset linked to Story!', 'success');
        }
        return;
      }

      // Unlink item in Link Vault Modal
      const unlinkItemBtn = t.closest('.mc-unlink-vault-item');
      if (unlinkItemBtn) {
        const storyId = unlinkItemBtn.dataset.storyId;
        const compId = unlinkItemBtn.dataset.compId;
        const story = state.allTrackerRecords.find(r => r.id === storyId);
        if (story) {
          const updatedIds = (story.linkedVaultIds || []).filter(id => id !== compId);
          await window.ForgeDB.saveTrackerRecord({ ...story, linkedVaultIds: updatedIds });
          await loadAll();
          M?.openLinkVaultModal(storyId);
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast('Vault asset unlinked.', 'info');
        }
        return;
      }

      // Open Character Voice Rapid Interview Tester
      const interviewBtn = t.closest('.mc-open-interview');
      if (interviewBtn) {
        const charId = interviewBtn.dataset.charId;
        const charName = interviewBtn.dataset.name;
        if (window.MissionControlInterviewModal) {
          window.MissionControlInterviewModal.openModal(charId, charName);
        }
        return;
      }

      // Open Delphi Diagnostic Modal (Action button or name badge click)
      const delphiTrigger = t.closest('.mc-open-delphi') || t.closest('.mc-delphi-badge');
      if (delphiTrigger) {
        const compId = delphiTrigger.dataset.id;
        if (compId && window.DelphiModal?.open) {
          window.DelphiModal.open(compId);
        }
        return;
      }

      // Open Quick Asset Creator (opens Vault editor pre-filled with active category)
      const quickAssetBtn = t.closest('.mc-quick-add-asset') || t.closest('#mc-quick-add-asset');
      if (quickAssetBtn) {
        const cat = quickAssetBtn.dataset.cat || 'character';
        if (window.ForgeAppBridge && window.ForgeAppBridge.openEditorNew) {
          window.ForgeAppBridge.openEditorNew({ category: cat });
        }
        return;
      }

      // Concept stub detail/edit. Origin is only as specific as the
      // surface that actually supplied context: Forge, Story, or a
      // named Story. Merely viewing Institutions does not make a new
      // character stub institution-originated.
      const stubDetailBtn = t.closest('.mc-open-stub-detail');
      if (stubDetailBtn) {
        M?.openStubDetailModal(stubDetailBtn.dataset.stubId);
        return;
      }
      const stubEditBtn = t.closest('.mc-edit-stub');
      if (stubEditBtn) {
        M?.openStubModal({ stubId: stubEditBtn.dataset.stubId });
        return;
      }
      const storyStubBtn = t.closest('.mc-add-story-stub');
      if (storyStubBtn) {
        const story = state.allTrackerRecords.find(r => r.id === storyStubBtn.dataset.storyId);
        M?.openStubModal({
          originKind: 'story',
          originLabel: `Story: ${story?.name || storyStubBtn.dataset.storyTitle || 'Untitled'}`,
          originStoryId: storyStubBtn.dataset.storyId,
          universe: story?.universe || ''
        });
        return;
      }

      // Archive / Reactivate story toggle
      if (t.matches('.mc-toggle-story-archive')) {
        const storyId = t.dataset.storyId;
        const story = state.allTrackerRecords.find(r => r.id === storyId);
        if (story) {
          const newStatus = story.status === 'Archived' ? 'Active' : 'Archived';
          await window.ForgeDB.saveTrackerRecord({ ...story, status: newStatus });
          await loadAll();
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast(`Story status set to ${newStatus}.`, 'info');
        }
        return;
      }

      // Archive / Reactivate release toggle
      if (t.matches('.mc-toggle-release-archive')) {
        const releaseId = t.dataset.releaseId;
        const release = state.allTrackerRecords.find(r => r.id === releaseId);
        if (release) {
          const newStatus = release.status === 'Archived' ? 'Active' : 'Archived';
          await window.ForgeDB.saveTrackerRecord({ ...release, status: newStatus });
          await loadAll();
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast(`Release status set to ${newStatus}.`, 'info');
        }
        return;
      }

      // Unlink asset in Story Hub Modal
      if (t.matches('.mc-hub-unlink-asset')) {
        const storyId = t.dataset.storyId;
        const compId = t.dataset.compId;
        const story = state.allTrackerRecords.find(r => r.id === storyId);
        if (story) {
          const updatedIds = (story.linkedVaultIds || []).filter(id => id !== compId);
          await window.ForgeDB.saveTrackerRecord({ ...story, linkedVaultIds: updatedIds });
          await loadAll();
          M?.openStoryHubModal(storyId);
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast('Vault asset unlinked from Story.', 'info');
        }
        return;
      }

      // Open Quick Metrics Snapshot Modal
      const quickMetricsBtn = t.closest('.mc-open-quick-metrics');
      if (quickMetricsBtn) {
        const recordId = quickMetricsBtn.dataset.recordId || null;
        M?.openQuickMetricsModal(recordId);
        return;
      }

      // Bulk "Run Metrics" update — fetch + snapshot every linked release
      if (t.id === 'mc-btn-run-metrics') {
        t.disabled = true;
        try {
          await M?.runBulkMetricsUpdate();
        } finally {
          const btn = document.getElementById('mc-btn-run-metrics');
          if (btn) btn.disabled = false;
        }
        return;
      }

      // Open Vault component in editor
      const vaultItemBtn = t.closest('[data-vault-id]');
      if (vaultItemBtn) {
        const id = vaultItemBtn.dataset.vaultId;
        M?.closeModal();
        if (window.ForgeAppBridge && window.ForgeAppBridge.openEditor) {
          window.ForgeAppBridge.openEditor(id);
        } else if (document.getElementById('btn-vault')) {
          document.getElementById('btn-vault').click();
        }
        return;
      }

      // Pin / Unpin Vault item
      const pinBtn = t.closest('.mc-pin-toggle');
      if (pinBtn) {
        const id = pinBtn.dataset.id;
        const comp = state.allComponents.find(c => c.id === id);
        if (comp) {
          const pinned = !(comp.tracker?.pinned);
          await window.ForgeDB.updateVaultTracker(id, { pinned });
          await loadAll();
          await renderCurrentTab();
        }
        return;
      }


      // Pipeline step checkbox toggle
      const pipeBtn = t.closest('.mc-pipe-btn');
      if (pipeBtn && !pipeBtn.disabled) {
        const id = pipeBtn.dataset.id;
        const step = pipeBtn.dataset.step;
        const store = pipeBtn.dataset.store;

        if (store === 'vault') {
          const comp = state.allComponents.find(c => c.id === id);
          if (!comp) return;
          const pipeline = { ...(comp.tracker?.pipeline || window.ForgeDB.defaultTrackerPipeline(comp.category)) };
          pipeline[step] = !pipeline[step];
          await window.ForgeDB.updateVaultTracker(id, { pipeline });
          await loadAll();
          await renderCurrentTab();
        } else {
          const rec = state.allTrackerRecords.find(r => r.id === id);
          if (!rec) return;
          const pipeline = { ...(rec.pipeline || window.ForgeDB.defaultTrackerPipeline(rec.assetType)) };
          pipeline[step] = !pipeline[step];
          await window.ForgeDB.saveTrackerRecord({ ...rec, pipeline });
          await loadAll();
          await renderCurrentTab();
        }
        return;
      }

      // Toggle Pre-Release Bots section
      const preReleaseToggle = t.closest('#mc-pre-release-toggle');
      if (preReleaseToggle) {
        state.preReleaseExpanded = !state.preReleaseExpanded;
        await renderCurrentTab();
        return;
      }

      // Toggle Private Bots section
      const privateToggle = t.closest('#mc-private-toggle');
      if (privateToggle) {
        state.privateExpanded = !state.privateExpanded;
        await renderCurrentTab();
        return;
      }

      // Toggle Archived Bots section
      const archivedToggle = t.closest('#mc-archived-toggle');
      if (archivedToggle) {
        state.archivedExpanded = !state.archivedExpanded;
        await renderCurrentTab();
        return;
      }

      // Submit Metric Snapshot
      if (t.id === 'mc-btn-submit-snapshot' || t.closest('#mc-btn-submit-snapshot')) {
        const btn = t.id === 'mc-btn-submit-snapshot' ? t : t.closest('#mc-btn-submit-snapshot');
        const botId = btn.dataset.botId;
        if (botId) {
          await M?.submitMetricSnapshot(botId);
          await renderCurrentTab();
        }
        return;
      }

      // Bios tab → Bio Builder entry point
      const bbBtn = t.closest('.mc-open-bio-builder');
      if (bbBtn) {
        const bioId = bbBtn.dataset.id;
        const owner = state.allProjects.find(pr => (pr.componentIds || []).includes(bioId));
        if (owner) await openBioBuilder(owner.id);
        else if (typeof showToast === 'function') showToast('That Bio is not staged in a project yet — pick or make a bot in the Bio Builder.', 'info');
        return;
      }

      // Sub-tab switching
      const subtabBtn = t.closest('.mc-subtab');
      if (subtabBtn) {
        // Vault asset tabs share one persistent selection (enables building an
        // ad-hoc project across tabs). Stories/Releases reuse the same Set for
        // record ids, so clear whenever moving to or from a non-vault tab.
        const VAULT_ASSET_TABS = ['characters', 'companions', 'scenarios', 'bios', 'messages', 'orgs'];
        const prevTab = state.activeSubTab;
        const nextTab = subtabBtn.dataset.subtab;
        const keepSelection = VAULT_ASSET_TABS.includes(prevTab) && VAULT_ASSET_TABS.includes(nextTab);
        state.activeSubTab = nextTab;
        state.activeTagFilter = '';
        if (!keepSelection) state.selectedIds.clear();
        state.currentPage = 1;
        await renderCurrentTab();
        return;
      }

      // Overview Delphi quick-action buttons
      if (t.id === 'mc-overview-delphi-hub' || t.closest('#mc-overview-delphi-hub') || t.id === 'mc-delphi-opt-hub' || t.closest('#mc-delphi-opt-hub')) {
        const dd = document.getElementById('mc-delphi-batch-dropdown');
        if (dd) dd.style.display = 'none';
        window.DelphiModal?.openBatchPicker?.();
        return;
      }
      if (t.id === 'mc-overview-delphi-golden' || t.closest('#mc-overview-delphi-golden')) {
        const targets = state.allComponents.filter(c => ['character', 'scenario', 'organization'].includes(c.category) && c.isTemplate === true);
        if (targets.length === 0) {
          window.DelphiModal?.openBatchPicker?.();
        } else {
          window.DelphiModal?.openBatch(targets.map(c => c.id), '⭐ Golden Templates Audit');
        }
        return;
      }
      if (t.id === 'mc-overview-delphi-unrun' || t.closest('#mc-overview-delphi-unrun')) {
        const targets = state.allComponents.filter(c => ['character', 'scenario', 'organization'].includes(c.category) && (!c.delphi || !c.delphi.verdict));
        if (targets.length === 0) {
          window.DelphiModal?.openBatchPicker?.();
        } else {
          window.DelphiModal?.openBatch(targets.map(c => c.id), '🔮 Unrun Components Audit');
        }
        return;
      }

      // Overview Universe Category filter pill
      const uniPill = t.closest('.mc-overview-uni-pill');
      if (uniPill) {
        if (!state.overviewFilters) state.overviewFilters = {};
        state.overviewFilters.universeCat = uniPill.dataset.cat;
        await renderCurrentTab();
        return;
      }

      // Clickable Tag Chip filter
      const tagChip = t.closest('.mc-tag-chip');
      if (tagChip && tagChip.dataset.tag) {
        state.filters.tag = tagChip.dataset.tag;
        state.currentPage = 1;
        await renderCurrentTab();
        if (typeof showToast === 'function') showToast(`Filtering by tag #${tagChip.dataset.tag}`, 'info');
        return;
      }

      // Clear Tag Filter
      if (t.matches('.mc-clear-tag-filter')) {
        state.filters.tag = '';
        state.currentPage = 1;
        await renderCurrentTab();
        if (typeof showToast === 'function') showToast('Tag filter cleared.', 'info');
        return;
      }

      // Portfolio cumulative chart metric pill
      const portPill = t.closest('.mc-portfolio-pill');
      if (portPill) {
        state.portfolioChartMetric = portPill.dataset.metric;
        await renderCurrentTab();
        return;
      }

      // Series filter pill (Metrics tab)
      const seriesPill = t.closest('.mc-series-filter-pill');
      if (seriesPill) {
        state.metricsSeriesFilter = seriesPill.dataset.seriesFilter || 'all';
        await renderCurrentTab();
        return;
      }

      // Leaderboard sort pill
      const lbPill = t.closest('.mc-leaderboard-pill');
      if (lbPill) {
        state.leaderboardSort = lbPill.dataset.sort;
        await renderCurrentTab();
        return;
      }

      // Token Count inline edit — click on the dashed span
      const tokenCell = t.closest('.mc-token-count-cell');
      if (tokenCell && t.classList.contains('mc-token-display')) {
        const recId = tokenCell.dataset.recordId;
        const rec = state.allTrackerRecords.find(r => r.id === recId);
        if (!rec) return;
        const currentVal = rec.tokenCount || '';
        tokenCell.innerHTML = `<input type="number" class="mc-token-input" value="${currentVal}"
          min="0" step="1" style="width:72px; font-size:0.82rem; text-align:center;
          background:var(--bg-tertiary); border:1px solid var(--accent); border-radius:4px;
          color:var(--text-primary); padding:2px 4px;" autocomplete="off"
          data-1p-ignore="true" data-lpignore="true" data-bwignore="true">`;
        const inp = tokenCell.querySelector('.mc-token-input');
        inp.focus();
        inp.select();

        const save = async () => {
          const v = parseInt(inp.value, 10);
          const newVal = isNaN(v) || v <= 0 ? null : v;
          rec.tokenCount = newVal;
          await window.ForgeDB.saveTrackerRecord(rec);
          tokenCell.innerHTML = `<span class="mc-token-display" title="Click to set token count"
            style="cursor:pointer; font-size:0.82rem; color:${newVal ? 'var(--text-primary)' : 'var(--text-muted)'};
            padding:2px 6px; border-radius:4px; display:inline-block; min-width:32px; text-align:center;
            border:1px dashed ${newVal ? 'var(--border-color)' : 'rgba(148,163,184,0.3)'}; transition:border-color 0.15s;">
            ${newVal ? newVal.toLocaleString() : '—'}</span>`;
        };

        inp.addEventListener('blur', save);
        inp.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); }
          if (ev.key === 'Escape') {
            tokenCell.innerHTML = `<span class="mc-token-display" title="Click to set token count"
              style="cursor:pointer; font-size:0.82rem; color:${currentVal ? 'var(--text-primary)' : 'var(--text-muted)'};
              padding:2px 6px; border-radius:4px; display:inline-block; min-width:32px; text-align:center;
              border:1px dashed ${currentVal ? 'var(--border-color)' : 'rgba(148,163,184,0.3)'}; transition:border-color 0.15s;">
              ${currentVal ? parseInt(currentVal).toLocaleString() : '—'}</span>`;
          }
        });
        return;
      }

      // Overview Role / Faction mode pill
      const rolePill = t.closest('.mc-overview-role-pill');
      if (rolePill) {
        if (!state.overviewFilters) state.overviewFilters = {};
        state.overviewFilters.roleMode = rolePill.dataset.mode;
        await renderCurrentTab();
        return;
      }

      // Bulk checkbox toggle or click on checkbox cell
      const checkCell = t.closest('.mc-cell-check');
      const bulkCheck = t.matches('.mc-bulk-check') ? t : (checkCell ? checkCell.querySelector('.mc-bulk-check') : null);
      if (bulkCheck) {
        // If clicked on cell but not the input element itself, toggle the input
        if (t !== bulkCheck) {
          bulkCheck.checked = !bulkCheck.checked;
        }

        const id = String(bulkCheck.dataset.id);
        const allChecks = Array.from(container.querySelectorAll('.mc-bulk-check'));

        // Shift+Click range selection
        if (e.shiftKey && lastClickedCheck && lastClickedCheck !== bulkCheck && allChecks.includes(lastClickedCheck)) {
          const fromIdx = allChecks.indexOf(lastClickedCheck);
          const toIdx = allChecks.indexOf(bulkCheck);
          const start = Math.min(fromIdx, toIdx);
          const end = Math.max(fromIdx, toIdx);
          const targetState = bulkCheck.checked;
          for (let i = start; i <= end; i++) {
            const chk = allChecks[i];
            chk.checked = targetState;
            const cid = String(chk.dataset.id);
            if (targetState) state.selectedIds.add(cid);
            else state.selectedIds.delete(cid);
            chk.closest('tr')?.classList.toggle('mc-row--selected', targetState);
          }
        } else {
          if (bulkCheck.checked) state.selectedIds.add(id);
          else state.selectedIds.delete(id);
          bulkCheck.closest('tr')?.classList.toggle('mc-row--selected', bulkCheck.checked);
        }

        lastClickedCheck = bulkCheck;
        updateBulkSelectionUI();
        return;
      }

      // Select All on page or section
      const selectAllBtn = t.closest('#mc-bulk-select-all, .mc-bulk-select-all');
      if (selectAllBtn) {
        const table = selectAllBtn.closest('table') || container;
        const checks = Array.from(table.querySelectorAll('.mc-bulk-check'));
        const shouldCheck = selectAllBtn.checked;
        checks.forEach(chk => {
          chk.checked = shouldCheck;
          const cid = String(chk.dataset.id);
          if (shouldCheck) state.selectedIds.add(cid);
          else state.selectedIds.delete(cid);
          chk.closest('tr')?.classList.toggle('mc-row--selected', shouldCheck);
        });
        lastClickedCheck = null;
        updateBulkSelectionUI();
        return;
      }

      // Bulk deselect
      if (t.id === 'mc-bulk-deselect' || t.closest('#mc-bulk-deselect')) {
        state.selectedIds.clear();
        const checks = container.querySelectorAll('.mc-bulk-check');
        checks.forEach(chk => {
          chk.checked = false;
          chk.closest('tr')?.classList.remove('mc-row--selected');
        });
        lastClickedCheck = null;
        updateBulkSelectionUI();
        return;
      }

      // Bulk: Batch Delphi (independent component audits)
      if (t.closest('#mc-bulk-batch-delphi')) {
        const ids = [...state.selectedIds];
        if (!ids.length) return;
        if (window.DelphiModal?.openBatch) {
          window.DelphiModal.openBatch(ids, { title: `Batch Delphi Audit (${ids.length} selected)` });
        }
        return;
      }

      // Bulk: Ensemble Audit (holistic multi-component cast/faction audit)
      if (t.closest('#mc-bulk-ensemble-delphi')) {
        const ids = [...state.selectedIds];
        if (ids.length < 2) return;
        const selectedComps = ids.map(id => state.compMap.get(id)).filter(Boolean);
        if (!selectedComps.length || !window.DelphiModal?.openEnsemble || !window.Delphi?.diagnoseEnsemble) return;

        const uniSet = new Set(selectedComps.map(c => c.tracker?.universe || c.universe).filter(Boolean));
        const uniName = uniSet.size === 1 ? Array.from(uniSet)[0] : (state.filters.universe !== 'all' ? state.filters.universe : '');
        const ensName = uniName ? `${uniName} Ensemble (${selectedComps.length})` : `Selected Ensemble (${selectedComps.length} components)`;

        // Ensemble rebuild: every path goes through the same correct
        // pre-run call — the old code ran diagnoseEnsemble directly with
        // mappings {} and hardcoded mode 'faction', bypassing the coverage
        // gate and mislabeling Scenario/Bio/Initial Message items. A bulk
        // vault selection is a piecemeal set, so mode is 'assembled'.
        const mappings = {};
        selectedComps.forEach(c => { if (c && c.id) mappings[c.id] = mcEnsembleMappingForCategory(c.category); });

        window.DelphiModal.openEnsemble({
          components: selectedComps,
          mappings,
          relationships: [],
          contentOverrides: {},
          mode: 'assembled',
          ensembleName: ensName,
          universeName: uniName,
          title: ensName,
          scopeLabel: 'Selected Ensemble',
          setSource: 'mission-control'
        });
        return;
      }

      // Bulk: new project from selection
      if (t.closest('#mc-bulk-new-project')) {
        const ids = [...state.selectedIds];
        if (!ids.length) return;
        if (window.NewProjectModal?.open) window.NewProjectModal.open(ids);
        return;
      }

      // Bulk pin / unpin
      if (t.id === 'mc-bulk-pin' || t.id === 'mc-bulk-unpin') {
        const pinVal = t.id === 'mc-bulk-pin';
        const promises = [];
        for (const id of state.selectedIds) {
          const comp = state.compMap.get(id);
          if (comp) {
            if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
            comp.tracker.pinned = pinVal;
            promises.push(window.ForgeDB.updateVaultTracker(id, { pinned: pinVal }, false));
          }
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`${promises.length} items ${pinVal ? 'pinned' : 'unpinned'}`, 'success');
        await renderCurrentTab();
        return;
      }

      // Pin toggle (single item)
      if (t.matches('.mc-pin-toggle')) {
        const id = t.dataset.id;
        const comp = state.compMap.get(id);
        if (comp) {
          if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
          const newVal = !comp.tracker.pinned;
          comp.tracker.pinned = newVal;
          await window.ForgeDB.updateVaultTracker(id, { pinned: newVal }, false);
          await renderCurrentTab();
        }
        return;
      }

      // Sort toggle
      if (t.closest('#mc-sort-toggle')) {
        state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        await renderCurrentTab();
        return;
      }

      // Priority group toggle
      if (t.closest('#mc-group-priority')) {
        state.groupByPriority = !state.groupByPriority;
        await renderCurrentTab();
        return;
      }

      // Tag chip filter
      if (t.matches('.mc-tag-chip') && !t.id === 'mc-clear-tag') {
        state.activeTagFilter = t.dataset.tag === state.activeTagFilter ? '' : t.dataset.tag;
        await renderCurrentTab();
        return;
      }
      if (t.id === 'mc-clear-tag') {
        state.activeTagFilter = '';
        await renderCurrentTab();
        return;
      }

      // Pipeline checkbox toggle (vault)
      if (t.matches('.mc-pipe-btn') && !t.disabled) {
        const id = t.dataset.id;
        const step = t.dataset.step;
        const store = t.dataset.store;
        if (store === 'vault') {
          const comp = state.allComponents.find(c => c.id === id);
          if (!comp) return;
          if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
          if (!comp.tracker.pipeline) comp.tracker.pipeline = window.ForgeDB.defaultTrackerPipeline(comp.category);

          comp.tracker.pipeline[step] = !comp.tracker.pipeline[step];

          t.classList.toggle('checked', comp.tracker.pipeline[step]);
          t.textContent = comp.tracker.pipeline[step] ? '✓' : '';

          const row = t.closest('.mc-row');
          if (row) {
            const readinessEl = row.querySelector('.mc-cell-readiness');
            if (readinessEl) readinessEl.innerHTML = S.readinessPct(S.calcReadinessForVault(comp));
          }

          window.ForgeDB.updateVaultTracker(id, { pipeline: comp.tracker.pipeline });
        } else {
          const rec = state.allTrackerRecords.find(r => r.id === id);
          if (!rec) return;
          if (!rec.pipeline) rec.pipeline = {};

          rec.pipeline[step] = !rec.pipeline[step];

          t.classList.toggle('checked', rec.pipeline[step]);
          t.textContent = rec.pipeline[step] ? '✓' : '';

          const row = t.closest('.mc-row');
          if (row) {
            const readinessEl = row.querySelector('.mc-cell-readiness');
            if (readinessEl) readinessEl.innerHTML = S.readinessPct(S.calcReadinessForRecord(rec));
          }

          window.ForgeDB.saveTrackerRecord({ ...rec });
        }
        return;
      }

      // Open in Vault
      if (t.matches('.mc-name-link[data-vault-id]') || t.matches('.mc-action-btn[data-vault-id]')) {
        const id = t.dataset.vaultId;
        if (window.ForgeAppBridge?.openEditor) window.ForgeAppBridge.openEditor(id);
        return;
      }

      // Inline editable text field (e.g. Project)
      if (t.matches('.mc-editable')) {
        const id = t.dataset.id;
        const field = t.dataset.field;
        const store = t.dataset.store;
        const currentVal = t.textContent === '—' ? '' : t.textContent.trim();

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'mc-modal-input';
        input.style.cssText = 'padding:2px 6px; font-size:0.8rem; height:24px; width:110px; display:inline-block;';
        input.value = currentVal;
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('data-1p-ignore', 'true');
        input.setAttribute('data-lpignore', 'true');
        input.setAttribute('data-bwignore', 'true');

        t.replaceWith(input);
        input.focus();
        input.select();

        let saved = false;
        const commitEdit = async () => {
          if (saved) return;
          saved = true;
          const newVal = input.value.trim();

          const span = document.createElement('span');
          span.className = 'mc-editable';
          span.dataset.field = field;
          span.dataset.id = id;
          span.dataset.store = store;
          span.title = 'Click to edit';
          span.textContent = newVal || '—';

          input.replaceWith(span);

          if (store === 'vault') {
            const comp = state.allComponents.find(c => c.id === id);
            if (comp) {
              if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
              comp.tracker[field] = newVal;
            }
            window.ForgeDB.updateVaultTracker(id, { [field]: newVal });
          } else {
            const rec = state.allTrackerRecords.find(r => r.id === id);
            if (rec) {
              rec[field] = newVal;
              window.ForgeDB.saveTrackerRecord(rec);
            }
          }
        };

        input.addEventListener('blur', commitEdit);
        input.addEventListener('keydown', (ke) => {
          if (ke.key === 'Enter') { input.blur(); }
          if (ke.key === 'Escape') {
            saved = true;
            const span = document.createElement('span');
            span.className = 'mc-editable';
            span.dataset.field = field;
            span.dataset.id = id;
            span.dataset.store = store;
            span.title = 'Click to edit';
            span.textContent = currentVal || '—';
            input.replaceWith(span);
          }
        });
        return;
      }

      // Open in Assembler
      if (t.closest('.mc-open-assembler')) {
        const projId = t.closest('[data-project-id]')?.dataset.projectId || t.dataset.projectId;
        if (projId && window.ProjectAssembler?.open) window.ProjectAssembler.open(projId);
        return;
      }

      // Playtest in Sandbox
      if (t.closest('.mc-open-sandbox')) {
        const projId = t.closest('[data-project-id]')?.dataset.projectId || t.dataset.projectId;
        if (projId && window.SandboxPlaytest?.start) window.SandboxPlaytest.start(projId);
        return;
      }

      // Edit tracker record
      if (t.closest('.mc-edit-record')) {
        const id = t.closest('[data-record-id]')?.dataset.recordId || t.dataset.recordId;
        const rec = state.allTrackerRecords.find(r => r.id === id);
        if (rec) M?.openRecordModal(rec, rec.assetType);
        return;
      }

      // Delete tracker record
      if (t.matches('.mc-delete-record')) {
        const id = t.dataset.recordId;
        const confirmed = await showConfirmModal({
          title: '🗑️ Delete Record',
          message: 'Delete this tracker record?',
          okText: 'Delete',
          cancelText: 'Cancel',
          danger: true
        });
        if (confirmed) {
          await window.ForgeDB.deleteTrackerRecord(id);
          await loadAll();
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast('Record deleted.', 'info');
        }
        return;
      }

      // Pagination buttons
      if (t.id === 'mc-pag-prev' && state.currentPage > 1) {
        state.currentPage--;
        await renderCurrentTab();
        return;
      }
      if (t.id === 'mc-pag-next') {
        state.currentPage++;
        await renderCurrentTab();
        return;
      }

      // Delphi Batch Presets dropdown toggle
      if (t.id === 'mc-delphi-batch-caret') {
        const dd = document.getElementById('mc-delphi-batch-dropdown');
        if (dd) dd.style.display = dd.style.display === 'none' ? 'block' : 'none';
        return;
      }

      // Delphi Batch main button opens the Batch & Ensemble QA Hub
      if (t.id === 'mc-delphi-preset-golden') {
        const dd = document.getElementById('mc-delphi-batch-dropdown');
        if (dd) dd.style.display = 'none';
        window.DelphiModal?.openBatchPicker?.();
        return;
      }

      // Delphi Batch Preset: Golden Templates
      if (t.id === 'mc-delphi-opt-golden') {
        const dd = document.getElementById('mc-delphi-batch-dropdown');
        if (dd) dd.style.display = 'none';
        const filtered = S.filterComponents(state.allComponents.filter(c => c.category === (state.activeCategory || 'character')));
        const golden = filtered.filter(c => c.isTemplate || c.tracker?.pipeline?.goldenTemplate);
        if (!golden.length) {
          if (typeof showToast === 'function') showToast('No Golden Templates in current filter — opening Batch Hub.', 'info');
          window.DelphiModal?.openBatchPicker?.();
          return;
        }
        window.DelphiModal?.openBatch(golden.map(c => c.id), {
          title: `Batch Audit — ⭐ Golden Templates (${golden.length})`
        });
        return;
      }

      // Delphi Batch Preset: Modified Since Last Delphi Run
      if (t.id === 'mc-delphi-opt-stale') {
        const dd = document.getElementById('mc-delphi-batch-dropdown');
        if (dd) dd.style.display = 'none';
        const filtered = S.filterComponents(state.allComponents.filter(c => c.category === (state.activeCategory || 'character')));
        const stale = filtered.filter(c => {
          if (!c.delphi || !c.delphi.verdict) return false;
          if (c.delphi.contentHash && window.Delphi?.buildComponentContentSnapshot && window.Delphi?.computeContentHash) {
            const liveHash = window.Delphi.computeContentHash(window.Delphi.buildComponentContentSnapshot(c));
            return liveHash !== c.delphi.contentHash;
          }
          if (c.modifiedAt && c.delphi.timestamp) {
            return new Date(c.modifiedAt).getTime() > new Date(c.delphi.timestamp).getTime();
          }
          return false;
        });
        if (!stale.length) {
          if (typeof showToast === 'function') showToast('No components modified since their last Delphi run.', 'info');
          return;
        }
        window.DelphiModal?.openBatch(stale.map(c => c.id), {
          title: `Batch Audit — 🔄 Modified Since Last Run (${stale.length})`
        });
        return;
      }

      // Delphi Batch Preset: Unrun Components
      if (t.id === 'mc-delphi-opt-unrun') {
        const dd = document.getElementById('mc-delphi-batch-dropdown');
        if (dd) dd.style.display = 'none';
        const filtered = S.filterComponents(state.allComponents.filter(c => c.category === (state.activeCategory || 'character')));
        const unrun = filtered.filter(c => !c.delphi || !c.delphi.verdict);
        if (!unrun.length) {
          if (typeof showToast === 'function') showToast('All components in current view have already been audited.', 'info');
          return;
        }
        window.DelphiModal?.openBatch(unrun.map(c => c.id), {
          title: `Batch Audit — 🔮 Unrun Components (${unrun.length})`
        });
        return;
      }

      // Add concept stub — single
      if (t.id === 'mc-add-stub' || t.id === 'mc-add-stub-single' || t.id === 'mc-stub-opt-single') {
        document.getElementById('mc-stub-dropdown')?.setAttribute('style', 'display:none; position:absolute; top:calc(100% + 4px); right:0; background:var(--bg-secondary); border:1px solid var(--border-color); border-radius:var(--radius-md); min-width:160px; z-index:500; box-shadow:0 8px 24px rgba(0,0,0,0.4); overflow:hidden;');
        M?.openStubModal(state.activeSubTab === 'stories'
          ? { originKind: 'story', originLabel: 'Story' }
          : { originKind: 'forge', originLabel: 'Forge' });
        return;
      }

      // Add concept stub — caret dropdown toggle
      if (t.id === 'mc-add-stub-caret') {
        const dd = document.getElementById('mc-stub-dropdown');
        if (dd) dd.style.display = dd.style.display === 'none' ? 'block' : 'none';
        return;
      }

      // Add concept stubs — cast (bulk)
      if (t.id === 'mc-add-stub-cast' || t.id === 'mc-stub-opt-cast') {
        document.getElementById('mc-stub-dropdown')?.setAttribute('style', 'display:none; position:absolute; top:calc(100% + 4px); right:0; background:var(--bg-secondary); border:1px solid var(--border-color); border-radius:var(--radius-md); min-width:160px; z-index:500; box-shadow:0 8px 24px rgba(0,0,0,0.4); overflow:hidden;');
        M?.openCastModal(state.activeSubTab === 'stories'
          ? { originKind: 'story', originLabel: 'Story' }
          : { originKind: 'forge', originLabel: 'Forge' });
        return;
      }

      // Add tracker record
      if (t.id === 'mc-add-record') { M?.openRecordModal(null, t.dataset.type); return; }

      // Build stub → vault
      const buildStubBtn = t.closest('.mc-build-btn');
      if (buildStubBtn) {
        await M?.promoteStub(buildStubBtn.dataset.stubId);
        return;
      }

      // Delete stub
      const deleteStubBtn = t.closest('.mc-delete-stub-btn');
      if (deleteStubBtn) {
        const stubId = deleteStubBtn.dataset.stubId;
        const confirmed = await showConfirmModal({
          title: '🗑️ Remove Concept Stub',
          message: 'Remove this concept stub?',
          okText: 'Remove',
          cancelText: 'Cancel',
          danger: true
        });
        if (confirmed) {
          await window.ForgeDB.deleteTrackerRecord(stubId);
          M?.closeModal();
          await loadAll();
          await renderCurrentTab();
        }
        return;
      }

      // Modal save
      if (t.id === 'mc-modal-save') { await M?.saveModalRecord(); return; }
      if (t.id === 'mc-modal-cancel') { M?.closeModal(); return; }

      // Calendar nav
      if (t.id === 'mc-cal-prev') { state.calendarWeekOffset--; await renderCurrentTab(); return; }
      if (t.id === 'mc-cal-next') { state.calendarWeekOffset++; await renderCurrentTab(); return; }

    });

    // Filter inputs + live derived field
    let searchDebounceTimer = null;
    container.addEventListener('input', (e) => {
      const S = getS();
      const state = S ? S.state : {};
      const t = e.target;
      if (t.id === 'mc-search') {
        state.filters.search = t.value;
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
          renderCurrentTab();
        }, 120);
      }
      if (t.id === 'mc-rec-unique-chats' || t.id === 'mc-rec-messages') {
        const msgs = parseInt(document.getElementById('mc-rec-messages')?.value) || 0;
        const chats = parseInt(document.getElementById('mc-rec-unique-chats')?.value) || 0;
        const el = document.getElementById('mc-derived-mpc');
        if (el) el.textContent = chats > 0 ? (msgs / chats).toFixed(2) : '—';
      }
    });

    container.addEventListener('change', async (e) => {
      const S = getS();
      const state = S ? S.state : {};
      const t = e.target;

      if (t.id === 'mc-filter-universe') {
        state.filters.universe = t.value;
        state.currentPage = 1;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-filter-role') {
        state.filters.role = t.value;
        state.currentPage = 1;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-filter-priority') {
        state.filters.priority = t.value;
        state.currentPage = 1;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-filter-series') {
        state.filters.series = t.value;
        state.currentPage = 1;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-include-prerelease-cb') {
        state.includePreRelease = t.checked;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-include-private-cb') {
        state.includePrivate = t.checked;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-include-archived-cb') {
        state.includeArchived = t.checked;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-auto-metrics-pull-cb') {
        if (window.JanitorAPI) window.JanitorAPI.setAutoPullEnabled(t.checked);
        if (typeof showToast === 'function') showToast(t.checked ? 'Daily metrics auto-pull enabled.' : 'Daily metrics auto-pull disabled.', 'info');
        return;
      }

      if (t.id === 'mc-janitor-proxy-input') {
        if (window.JanitorAPI) window.JanitorAPI.setProxyPrefix(t.value);
        if (typeof showToast === 'function') showToast(t.value.trim() ? 'JanitorAI CORS proxy updated.' : 'JanitorAI CORS proxy fallback disabled.', 'info');
        return;
      }

      if (t.matches('.mc-hub-add-vault')) {
        const storyId = t.dataset.storyId;
        const compId = t.value;
        if (storyId && compId) {
          const story = state.allTrackerRecords.find(r => r.id === storyId);
          if (story) {
            const updatedIds = Array.from(new Set([...(story.linkedVaultIds || []), compId]));
            await window.ForgeDB.saveTrackerRecord({ ...story, linkedVaultIds: updatedIds });
            await loadAll();
            M?.openStoryHubModal(storyId);
            await renderCurrentTab();
            if (typeof showToast === 'function') showToast('Vault asset linked to Story!', 'success');
          }
        }
        return;
      }

      // Inline Universe select
      if (t.matches('.mc-universe-select')) {
        const store = t.dataset.store;
        if (store === 'vault') {
          await window.ForgeDB.updateVaultTracker(t.dataset.id, { universe: t.value });
          await loadAll();
          await renderCurrentTab();
        } else {
          const rec = state.allTrackerRecords.find(r => r.id === t.dataset.id);
          if (rec) {
            await window.ForgeDB.saveTrackerRecord({ ...rec, universe: t.value });
            await loadAll();
            await renderCurrentTab();
          }
        }
        return;
      }

      // Inline Series select
      if (t.matches('.mc-series-select')) {
        const rec = state.allTrackerRecords.find(r => r.id === t.dataset.id);
        if (rec) {
          await window.ForgeDB.saveTrackerRecord({ ...rec, series: t.value });
          await loadAll();
          await renderCurrentTab();
        }
        return;
      }

      // Inline Story Status select
      if (t.matches('.mc-story-status-select')) {
        const rec = state.allTrackerRecords.find(r => r.id === t.dataset.id);
        if (rec && rec.status !== t.value) {
          await window.ForgeDB.saveTrackerRecord({ ...rec, status: t.value });
          await loadAll();
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast(`Story "${rec.name}" status set to ${t.value}.`, 'info');
        }
        return;
      }

      // Inline Role select
      if (t.matches('.mc-role-select')) {
        const store = t.dataset.store;
        if (store === 'vault') {
          await window.ForgeDB.updateVaultTracker(t.dataset.id, { role: t.value });
          await loadAll();
          await renderCurrentTab();
        }
        return;
      }

      // Inline Priority select
      if (t.matches('.mc-priority-select')) {
        const store = t.dataset.store;
        if (store === 'vault') {
          await window.ForgeDB.updateVaultTracker(t.dataset.id, { priority: t.value || null });
          await loadAll();
          await renderCurrentTab();
        } else {
          const rec = state.allTrackerRecords.find(r => r.id === t.dataset.id);
          if (rec) {
            await window.ForgeDB.saveTrackerRecord({ ...rec, priority: t.value || null });
            await loadAll();
            await renderCurrentTab();
          }
        }
        return;
      }


      if (t.id === 'mc-pag-size-select') {
        state.pageSize = t.value === 'all' ? 'all' : parseInt(t.value, 10);
        state.currentPage = 1;
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-bulk-universe') {
        const uniVal = t.value;
        if (!uniVal) return;
        const promises = [];
        for (const id of state.selectedIds) {
          const comp = state.compMap.get(id);
          if (comp) {
            if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
            comp.tracker.universe = uniVal;
            promises.push(window.ForgeDB.updateVaultTracker(id, { universe: uniVal }));
          }
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Universe set to ${uniVal} for ${promises.length} items`, 'success');
        await renderCurrentTab();
        return;
      }

      if (t.id === 'mc-bulk-priority') {
        const prioVal = t.value === '__clear__' ? null : t.value;
        if (t.value === '') return;
        const promises = [];
        for (const id of state.selectedIds) {
          const comp = state.compMap.get(id);
          if (comp) {
            if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
            comp.tracker.priority = prioVal;
            promises.push(window.ForgeDB.updateVaultTracker(id, { priority: prioVal }));
          }
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Priority ${prioVal ? 'set to ' + prioVal : 'cleared'} for ${promises.length} items`, 'success');
        await renderCurrentTab();
        return;
      }


      if (t.id === 'mc-bulk-role') {
        const roleVal = t.value;
        if (!roleVal) return;
        const promises = [];
        for (const id of state.selectedIds) {
          const comp = state.compMap.get(id);
          if (comp) {
            if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
            comp.tracker.role = roleVal;
            promises.push(window.ForgeDB.updateVaultTracker(id, { role: roleVal }));
          }
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Role set to ${roleVal} for ${promises.length} items`, 'success');
        await renderCurrentTab();
        return;
      }

      // ── BULK ACTION BAR HANDLERS ──────────────────────────────────────────

      // Bulk assign universe (vault or tracker records)
      if (t.id === 'mc-bulk-assign-universe') {
        const val = t.value;
        if (!val) return;
        const store = t.closest('.mc-bulk-bar')?.dataset.store || 'vault';
        const promises = [];
        for (const id of state.selectedIds) {
          if (store === 'vault') {
            const comp = state.compMap.get(id);
            if (comp) {
              if (!comp.tracker) comp.tracker = {};
              comp.tracker.universe = val;
              promises.push(window.ForgeDB.updateVaultTracker(id, { universe: val }));
            }
          } else {
            const rec = state.recordMap.get(id);
            if (rec) promises.push(window.ForgeDB.saveTrackerRecord({ ...rec, universe: val }));
          }
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Universe set to "${val}" for ${promises.length} item(s)`, 'success');
        await loadAll(); await renderCurrentTab();
        return;
      }

      // Bulk assign priority (vault or tracker records)
      if (t.id === 'mc-bulk-assign-priority') {
        const raw = t.value;
        if (!raw) return;
        const val = raw === '__clear__' ? null : raw;
        const store = t.closest('.mc-bulk-bar')?.dataset.store || 'vault';
        const promises = [];
        for (const id of state.selectedIds) {
          if (store === 'vault') {
            const comp = state.compMap.get(id);
            if (comp) {
              if (!comp.tracker) comp.tracker = {};
              comp.tracker.priority = val;
              promises.push(window.ForgeDB.updateVaultTracker(id, { priority: val }));
            }
          } else {
            const rec = state.recordMap.get(id);
            if (rec) promises.push(window.ForgeDB.saveTrackerRecord({ ...rec, priority: val }));
          }
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Priority ${val ? 'set to ' + val : 'cleared'} for ${promises.length} item(s)`, 'success');
        await loadAll(); await renderCurrentTab();
        return;
      }

      // Bulk assign role (vault only)
      if (t.id === 'mc-bulk-assign-role') {
        const val = t.value;
        if (!val) return;
        const promises = [];
        for (const id of state.selectedIds) {
          const comp = state.compMap.get(id);
          if (comp) {
            if (!comp.tracker) comp.tracker = {};
            comp.tracker.role = val;
            promises.push(window.ForgeDB.updateVaultTracker(id, { role: val }));
          }
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Role set to "${val}" for ${promises.length} item(s)`, 'success');
        await loadAll(); await renderCurrentTab();
        return;
      }

      // Bulk assign story status
      if (t.id === 'mc-bulk-assign-status') {
        const val = t.value;
        if (!val) return;
        const promises = [];
        for (const id of state.selectedIds) {
          const rec = state.recordMap.get(id);
          if (rec) promises.push(window.ForgeDB.saveTrackerRecord({ ...rec, status: val }));
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Status set to "${val}" for ${promises.length} story/stories`, 'success');
        await loadAll(); await renderCurrentTab();
        return;
      }

      // Bulk assign series (releases)
      if (t.id === 'mc-bulk-assign-series') {
        const val = t.value;
        if (!val) return;
        const promises = [];
        for (const id of state.selectedIds) {
          const rec = state.recordMap.get(id);
          if (rec) promises.push(window.ForgeDB.saveTrackerRecord({ ...rec, series: val }));
        }
        await Promise.all(promises);
        state.selectedIds.clear();
        if (typeof showToast === 'function') showToast(`Series set for ${promises.length} release(s)`, 'success');
        await loadAll(); await renderCurrentTab();
        return;
      }

      if (t.matches('.mc-role-select') && t.dataset.store === 'vault') {
        const comp = state.allComponents.find(c => c.id === t.dataset.id);
        if (comp) {
          if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
          comp.tracker.role = t.value || '';

          const row = t.closest('.mc-row');
          if (row) {
            const roleTd = row.children[3];
            if (roleTd) roleTd.innerHTML = S.roleBadge(t.value);
          }

          window.ForgeDB.updateVaultTracker(t.dataset.id, { role: t.value });
        }
        return;
      }

      if (t.matches('.mc-priority-select') && t.dataset.store === 'vault') {
        const comp = state.allComponents.find(c => c.id === t.dataset.id);
        if (comp) {
          if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
          comp.tracker.priority = t.value || null;
          window.ForgeDB.updateVaultTracker(t.dataset.id, { priority: t.value || null });
        }
        return;
      }

      if (t.matches('.mc-universe-select') && t.dataset.store === 'vault') {
        const comp = state.allComponents.find(c => c.id === t.dataset.id);
        if (comp) {
          if (!comp.tracker) comp.tracker = window.ForgeDB.defaultTracker();
          comp.tracker.universe = t.value || '';

          const row = t.closest('.mc-row');
          if (row) {
            const uniTd = row.children[2];
            if (uniTd) uniTd.innerHTML = S.universeBadge(t.value);
            row.dataset.universe = S.esc(t.value || '');
          }

          window.ForgeDB.updateVaultTracker(t.dataset.id, { universe: t.value });
        }
        return;
      }

      if (t.matches('.mc-vis-select')) {
        const rec = state.allTrackerRecords.find(r => r.id === t.dataset.id);
        if (rec) {
          const newVis = t.value || null;
          const updated = { ...rec, visibility: newVis };
          if (newVis === 'Private' && !updated.privateLaunchDate) {
            updated.privateLaunchDate = new Date().toISOString();
          }
          await window.ForgeDB.saveTrackerRecord(updated);
          await loadAll();
          await renderCurrentTab();
          if (typeof showToast === 'function') showToast(`Visibility set to ${newVis || 'None'}${newVis === 'Private' ? ' (Private Build Test stamped)' : ''}`, 'info');
        }
        return;
      }

      if (t.matches('.mc-date-input')) {
        const rec = state.allTrackerRecords.find(r => r.id === t.dataset.id);
        if (rec) {
          await window.ForgeDB.saveTrackerRecord({ ...rec, scheduledDate: t.value || null });
          if (window.ForgeDB?.logActivity) {
            const isPub = S.isReleasePublished({ ...rec, scheduledDate: t.value || null });
            window.ForgeDB.logActivity({
              action: isPub ? 'published' : 'scheduled',
              targetType: 'release',
              targetId: rec.id,
              targetName: rec.name,
              details: t.value || 'cleared'
            }).catch(e => console.error(e));
          }
          await loadAll();
        }
        return;
      }

    });
  }

  // ─── Bio Builder ────────────────────────────────────────────────────────────

  let pendingBioBuilderProjectId = null;

  async function openBioBuilder(projectId) {
    pendingBioBuilderProjectId = projectId || null;
    const S = getS();
    if (S) S.state.activeSubTab = 'bio-builder';
    if (!document.getElementById('mc-content')) await init();
    else await renderCurrentTab();
  }

  // ─── Main Render ──────────────────────────────────────────────────────────────

  const CAT_FOR_TAB = {
    characters: 'character', companions: 'companion', scenarios: 'scenario',
    bios: 'bio', messages: 'initial_message', orgs: 'organization'
  };

  async function renderCurrentTab() {
    const view = document.getElementById('mission-control-view');
    if (!view) return;

    let contentEl = document.getElementById('mc-content');
    if (!contentEl) {
      await init();
      return;
    }

    const S = getS();
    const Tabs = getTabs();

    // Re-render subtab bar
    const subtabEl = document.getElementById('mc-subtab-bar');
    if (subtabEl && S) subtabEl.innerHTML = S.subTabBar().replace('<div class="mc-subtab-bar">', '').replace('</div>', '');

    const tab = S ? S.state.activeSubTab : 'overview';
    let html = '';

    // Bio Builder is a stateful editor: mount once, unmount on leaving,
    // and never let a generic re-render wipe an editing session.
    if (tab !== 'bio-builder' && window.BioBuilderTab?.isMounted()) {
      await window.BioBuilderTab.unmount();
    }
    if (tab !== 'bio-assistant' && window.BioAssistantTab?.isMounted()) {
      await window.BioAssistantTab.unmount();
    }
    if (tab === 'bio-assistant' && window.BioAssistantTab?.isMounted()) {
      view.querySelectorAll('.mc-subtab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.subtab === tab);
      });
      return;
    }
    if (tab === 'bio-builder' && window.BioBuilderTab?.isMounted() && !pendingBioBuilderProjectId) {
      view.querySelectorAll('.mc-subtab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.subtab === tab);
      });
      return;
    }

    try {
      if (tab === 'overview' && Tabs?.renderOverview) {
        html = await Tabs.renderOverview();
      } else if (tab === 'universes' && Tabs?.renderUniversesTab) {
        html = Tabs.renderUniversesTab();
      } else if (CAT_FOR_TAB[tab] && Tabs?.renderAssetTab) {
        html = Tabs.renderAssetTab(CAT_FOR_TAB[tab]);
      } else if (tab === 'stories' && Tabs?.renderStoriesTab) {
        html = Tabs.renderStoriesTab();
      } else if (tab === 'launchpad' && Tabs?.renderLaunchPad) {
        html = Tabs.renderLaunchPad();
      } else if (tab === 'metrics') {
        // Dashboard Metrics is canonical (2026-12-30). Forge keeps legacy
        // fields untouched as reference; no daily pull runs here.
        html = `<div style="padding:30px;max-width:640px;margin:0 auto;text-align:center">
          <h3>📊 Metrics moved to Dashboard</h3>
          <p>Canonical snapshots, timeline notes, and daily pull live in Dashboard Metrics.
          Legacy Forge metrics remain untouched as reference.</p>
          <p><a href="../?screen=metrics" style="font-weight:700">Open Dashboard Metrics ↗</a></p>
        </div>`;
      } else if (tab === 'bio-builder') {
        html = '<div id="bb-root"></div>';
      } else if (tab === 'bio-assistant') {
        html = '<div id="ba-root"></div>';
      }
    } catch (err) {
      console.error('Error rendering Mission Control tab:', err);
      html = `<div style="padding:30px; text-align:center; color:var(--danger);">
        <h4>Error loading tab "${tab}"</h4>
        <p style="font-size:0.8rem; color:var(--text-muted);">${S ? S.esc(err.message) : err.message}</p>
      </div>`;
    }

    const activeEl = document.activeElement;
    const isSearchFocused = activeEl && activeEl.id === 'mc-search';
    const selectionStart = isSearchFocused ? activeEl.selectionStart : 0;
    const selectionEnd = isSearchFocused ? activeEl.selectionEnd : 0;

    const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    const viewScrollTop = view ? view.scrollTop : 0;
    const contentScrollTop = contentEl ? contentEl.scrollTop : 0;
    const oldTableWrap = contentEl ? contentEl.querySelector('.mc-table-wrap') : null;
    const tableScrollTop = oldTableWrap ? oldTableWrap.scrollTop : 0;
    const tableScrollLeft = oldTableWrap ? oldTableWrap.scrollLeft : 0;

    contentEl.innerHTML = html;

    if (tab === 'bio-assistant' && window.BioAssistantTab) {
      const baRoot = document.getElementById('ba-root');
      if (window.BioAssistantTab.isMounted()) await window.BioAssistantTab.unmount();
      if (baRoot) await window.BioAssistantTab.mount(baRoot, {});
    }

    if (tab === 'bio-builder' && window.BioBuilderTab) {
      const bbRoot = document.getElementById('bb-root');
      const projectId = pendingBioBuilderProjectId;
      pendingBioBuilderProjectId = null;
      if (window.BioBuilderTab.isMounted()) await window.BioBuilderTab.unmount();
      if (bbRoot) await window.BioBuilderTab.mount(bbRoot, { projectId });
    }

    // Daily metrics pull is owned by Dashboard Metrics; Forge does not pull.

    window.scrollTo(0, scrollY);
    if (view) view.scrollTop = viewScrollTop;
    if (contentEl) contentEl.scrollTop = contentScrollTop;
    const newTableWrap = contentEl ? contentEl.querySelector('.mc-table-wrap') : null;
    if (newTableWrap) {
      newTableWrap.scrollTop = tableScrollTop;
      newTableWrap.scrollLeft = tableScrollLeft;
    }

    if (isSearchFocused) {
      const searchEl = document.getElementById('mc-search');
      if (searchEl) {
        searchEl.focus();
        try { searchEl.setSelectionRange(selectionStart, selectionEnd); } catch (e) { }
      }
    }

    view.querySelectorAll('.mc-subtab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.subtab === tab);
    });

    const store = tab === 'stories' ? 'record-story' : (tab === 'launchpad' ? 'record-release' : 'vault');
    updateBulkSelectionUI(store);
  }

  function bindGlobalListeners() {
    if (window._mcEscapeBound) return;
    window._mcEscapeBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const modal = document.getElementById('mc-modal-overlay');
        if (modal && !modal.classList.contains('hidden')) {
          modal.classList.add('hidden');
        }
        const dd = document.getElementById('mc-stub-dropdown');
        if (dd) dd.style.display = 'none';
        const ddDelphi = document.getElementById('mc-delphi-batch-dropdown');
        if (ddDelphi) ddDelphi.style.display = 'none';
      }
    });

    document.addEventListener('click', (e) => {
      const dd = document.getElementById('mc-stub-dropdown');
      if (dd && !e.target.closest('#mc-add-stub-caret') && !e.target.closest('#mc-stub-dropdown')) {
        dd.style.display = 'none';
      }
      const ddDelphi = document.getElementById('mc-delphi-batch-dropdown');
      if (ddDelphi && !e.target.closest('#mc-delphi-batch-caret') && !e.target.closest('#mc-delphi-batch-dropdown')) {
        ddDelphi.style.display = 'none';
      }
    });

    window.addEventListener('universeChanged', async () => {
      await loadAll();
      await renderCurrentTab();
    });

    window.addEventListener('delphi:verdict-saved', async () => {
      await loadAll();
      await renderCurrentTab();
    });
  }

  // ─── Init ─────────────────────────────────────────────────────────────────────

  async function init() {
    await loadAll();

    const view = document.getElementById('mission-control-view');
    if (!view) return;

    const S = getS();

    view.innerHTML = `
      <div class="mc-layout">
        <div id="mc-subtab-bar" class="mc-subtab-bar">
          ${S ? S.subTabBar().replace('<div class="mc-subtab-bar">', '').replace('</div>', '') : ''}
        </div>
        <div id="mc-content" class="mc-content"></div>
      </div>

      <!--Record Edit Modal-->
      <div id="mc-modal-overlay" class="modal-overlay hidden">
        <div class="modal" style="max-width:520px; width:92%;">
          <div class="modal-header">
            <h3 id="mc-modal-title">Edit Record</h3>
            <button id="mc-modal-cancel" class="btn btn-ghost btn-icon">&times;</button>
          </div>
          <div class="modal-body" id="mc-modal-body"></div>
          <div class="modal-footer">
            <button id="mc-modal-cancel2" class="btn btn-secondary">Cancel</button>
            <button id="mc-modal-save" class="btn btn-primary">Save</button>
          </div>
        </div>
      </div>`;

    view.addEventListener('click', (e) => {
      if (e.target.id === 'mc-modal-cancel2') getModals()?.closeModal();
    });

    bindGlobalListeners();
    bindEvents(view);
    await renderCurrentTab();
    await handleDashboardStoryHandoff();
  }


  async function handleDashboardStoryHandoff() {
    const params = new URLSearchParams(location.search);
    const action = params.get('dashboardStoryAction');
    const storyId = params.get('storyId');
    if (!action || !storyId) return;
    params.delete('dashboardStoryAction'); params.delete('storyId');
    history.replaceState(null, '', `${location.pathname}${params.toString() ? `?${params}` : ''}${location.hash}`);
    const S = getS(); const state = S?.state || {};
    const story = (state.allTrackerRecords || []).find(r => r.id === storyId) ||
      await window.ForgeDB?.getTrackerRecord(storyId);
    if (!story) { if (typeof showToast === 'function') showToast('Story record not found.', 'error'); return; }
    if (action === 'create-project') {
      await window.ProjectAssembler?.createFromStory(storyId);
      return;
    }
    if (action === 'ensemble') {
      const linkedIds = story.linkedVaultIds || [];
      const comps = linkedIds.map(id => state.compMap?.get(id)).filter(Boolean);
      if (!comps.length || !window.DelphiModal?.openEnsemble) {
        if (typeof showToast === 'function') showToast('No linked Vault assets for Ensemble.', 'error');
        return;
      }
      const mappings = {};
      comps.forEach(c => { mappings[c.id] = mcEnsembleMappingForCategory(c.category); });
      window.DelphiModal.openEnsemble({
        components: comps, mappings, relationships: [], contentOverrides: {},
        mode: 'assembled', ensembleName: `Story Ensemble: ${story.name || 'Untitled Story'}`,
        title: `Story Ensemble: ${story.name || 'Untitled Story'}`,
        scopeLabel: 'Story Ensemble', setSource: 'story', storyId
      });
    }
  }

  async function openNewReleaseForProject(proj) {
    if (!proj) return;
    const S = getS();
    const M = getModals();
    if (S) S.state.activeSubTab = 'launchpad';
    await renderCurrentTab();

    const pipeline = window.ForgeDB.defaultTrackerPipeline('release');
    const compIds = proj.componentIds || [];
    if (compIds.length > 0 && S) {
      const comps = S.state.allComponents.filter(c => compIds.includes(c.id));
      if (comps.some(c => c.category === 'bio')) pipeline.bio = true;
      if (comps.some(c => c.category === 'scenario')) pipeline.scenario = true;
      if (comps.some(c => c.category === 'initial_message')) pipeline.initialMessage = true;
    }

    // Carry Story/Project context: scheduling must not drop universe,
    // tags, notes, priority, or the originating Story link.
    let story = null;
    if (proj.originStoryId) {
      try { story = await window.ForgeDB.getTrackerRecord(proj.originStoryId); } catch (e) {}
    }
    const rec = {
      assetType: 'release',
      name: proj.name || 'New Release',
      projectId: proj.id,
      sourceStoryId: proj.originStoryId || null,
      universe: proj.universe || story?.universe || '',
      project: proj.name || '',
      priority: story?.priority ?? proj.priority ?? null,
      tags: [...(story?.tags || proj.tags || [])],
      notes: story?.notes || proj.notes || '',
      pipeline
    };

    M?.openRecordModal(rec, 'release');
  }

  function exportCompleteBackup() {
    return getModals()?.exportCompleteBackup ? getModals().exportCompleteBackup() : Promise.resolve();
  }

  // ─── Public API ───────────────────────────────────────────────────────────────

  window.MissionControl = {
    init,
    renderCurrentTab,
    loadAll,
    openNewReleaseForProject,
    openUniverseManagerModal: () => getModals()?.openUniverseManagerModal(),
    openStoryHubModal: (id) => getModals()?.openStoryHubModal(id),
    openLinkVaultModal: (id) => getModals()?.openLinkVaultModal(id),
    openQuickMetricsModal: (id) => getModals()?.openQuickMetricsModal(id),
    submitMetricSnapshot: (id) => getModals()?.submitMetricSnapshot(id),
    spawnReleaseFromStory: (id) => getModals()?.spawnReleaseFromStory(id),
    exportCompleteBackup,
    openBioBuilder,
    refreshData: loadAll
  };

})();
