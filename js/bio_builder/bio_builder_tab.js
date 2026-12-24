/**
 * js/bio_builder/bio_builder_tab.js
 * AnansiForge Mission Control — Bio Builder tab.
 *
 * Stateful editor mounted into #mc-content by mission-control.js.
 * All draft edits go through BioBuilderCore.applyOperation; the Bio
 * component changes only on Save to Bio. Images are URLs; the reference
 * image for color matching is held in memory only and never stored.
 */
(() => {
  'use strict';
  const Core = () => window.BioBuilderCore;
  const DB = () => window.ForgeDB;
  const esc = (s) => Core().esc(s);

  let root = null;
  let state = null;
  let autosaveTimer = null;
  let undoTimer = null;
  let sampler = null; // { bitmap/canvas, objectUrl }

  function freshState() {
    return {
      projects: [], components: [], records: new Map(), themes: [],
      selectedThemeId: null, themeAccent: null,
      projectId: null, project: null,
      draft: Core().emptyDraft(),
      bioComponentId: null, lastExport: null, lastCopied: null,
      replacedSnapshot: null, recordCreatedAt: null,
      unmanagedBio: null,        // existing Bio content with no builder record
      adoptionCandidate: null,   // exact-name unstaged bio component
      brokenLink: false,
      previewWidth: 'desktop',
      previewBg: '#1a1d27',
      search: '',
      saving: false
    };
  }

  // ─── Data helpers ───────────────────────────────────────────────────────

  function stagedBio(project) {
    if (!project) return null;
    const ids = project.componentIds || [];
    return state.components.find(c => ids.includes(c.id) && c.category === 'bio') || null;
  }

  function bioStatusFor(project) {
    const record = state.records.get(project.id);
    const bio = stagedBio(project);
    if (!record) {
      if (!bio) return 'No Bio yet';
      return Core().looksLikeHtml(bio.content) ? 'Unmanaged HTML Bio' : 'Plain-text Bio';
    }
    const draft = { palette: record.palette, blocks: record.blocks || [] };
    const draftHtml = (record.blocks || []).length ? Core().renderDraft(draft) : '';
    const draftFp = Core().contentFingerprint(draftHtml);
    const bioFp = bio ? Core().contentFingerprint(bio.content || '') : null;
    const last = record.lastExport;
    const stale = !!(last && bioFp && (bioFp.hash !== last.hash || bioFp.length !== last.length));
    const ahead = !last || draftFp.hash !== last.hash || draftFp.length !== last.length;
    if (stale && ahead) return 'Stale + draft ahead';
    if (stale) return 'Stale';
    if (ahead) return 'Draft ahead';
    return 'Builder-managed';
  }

  function currentStatus() {
    if (!state.project) return { key: 'none', label: 'Pick a bot to begin' };
    const bio = stagedBio(state.project);
    const html = state.draft.blocks.length ? Core().renderDraft(state.draft) : '';
    const draftFp = Core().contentFingerprint(html);
    const last = state.lastExport;
    if (state.brokenLink) return { key: 'broken', label: 'Broken Bio link — the linked Bio is missing or unstaged' };
    if (state.unmanagedBio !== null && !last) return { key: 'unmanaged', label: 'Existing Bio not yet managed by the builder — Save will replace it (with confirmation)' };
    const stale = !!(last && bio && (() => { const f = Core().contentFingerprint(bio.content || ''); return f.hash !== last.hash || f.length !== last.length; })());
    const ahead = !last || draftFp.hash !== last.hash || draftFp.length !== last.length;
    if (stale && ahead) return { key: 'both', label: 'Draft ahead · Bio has manual edits (stale)' };
    if (stale) return { key: 'stale', label: 'Bio has manual edits — stale' };
    if (ahead) return { key: 'ahead', label: 'Draft saved · Bio not updated' };
    return { key: 'sync', label: 'Bio up to date' };
  }

  async function loadLists() {
    const [projects, components, records, themes] = await Promise.all([
      DB().getAllProjects(), DB().getAllComponents(), DB().getAllBioBuilderRecords(),
      DB().getAllBioThemes ? DB().getAllBioThemes() : Promise.resolve([])
    ]);
    state.projects = projects;
    state.components = components;
    state.records = new Map(records.map(r => [r.projectId, r]));
    state.themes = (themes || []).map(t => Core().normalizeBioTheme(t, { forceUser: true }));
  }

  function allBioThemes() {
    return [...(Core().BUILTIN_BIO_THEMES || []), ...state.themes];
  }
  function selectedBioTheme() {
    return allBioThemes().find(t => t.id === state.selectedThemeId) || allBioThemes()[0] || null;
  }

  async function selectProject(projectId) {
    await flushAutosave();
    releaseSampler();
    state.projectId = projectId;
    state.project = state.projects.find(p => p.id === projectId) || null;
    state.unmanagedBio = null;
    state.adoptionCandidate = null;
    state.brokenLink = false;
    state.bioComponentId = null;
    state.lastExport = null;
    state.lastCopied = null;
    state.replacedSnapshot = null;
    state.recordCreatedAt = null;
    if (!state.project) {
      state.draft = Core().emptyDraft();
      const first = selectedBioTheme();
      state.selectedThemeId = first && first.id;
      state.themeAccent = first && first.palette.accent;
      render(); return;
    }
    try { localStorage.setItem('anansi_bio_builder_last_project', projectId); } catch (e) {}

    const record = state.records.get(projectId) || await DB().getBioBuilderRecord(projectId);
    const bio = stagedBio(state.project);
    if (record) {
      state.draft = {
        palette: { ...Core().DEFAULT_PALETTE, ...(record.palette || {}) },
        blocks: Core().clone(record.blocks || []),
        ...(record.theme ? { theme: Core().normalizeBioTheme(record.theme) } : {})
      };
      state.bioComponentId = record.bioComponentId || null;
      state.lastExport = record.lastExport || null;
      state.lastCopied = record.lastCopied || null;
      state.replacedSnapshot = record.replacedSnapshot || null;
      state.recordCreatedAt = record.createdAt || null;
      if (state.bioComponentId) {
        const linked = state.components.find(c => c.id === state.bioComponentId);
        const staged = (state.project.componentIds || []).includes(state.bioComponentId);
        const mapped = (state.project.mappings || {})[state.bioComponentId] === 'description';
        if (!linked || !staged || !mapped) state.brokenLink = true;
      }
    } else if (bio) {
      state.bioComponentId = bio.id;
      if (Core().looksLikeHtml(bio.content)) {
        state.draft = Core().emptyDraft();
        state.unmanagedBio = bio.content || '';
      } else {
        state.draft = Core().draftFromPlainTextBio(bio.content || '');
        state.unmanagedBio = bio.content || '';
      }
    } else {
      state.draft = Core().emptyDraft();
      const candidate = state.components.find(c => c.category === 'bio' && c.name === state.project.name);
      if (candidate) state.adoptionCandidate = candidate;
    }
    const applied = state.draft.theme;
    const selected = (applied && allBioThemes().find(t => t.id === applied.id)) || selectedBioTheme();
    state.selectedThemeId = selected && selected.id;
    state.themeAccent = applied ? state.draft.palette.accent
      : selected && selected.palette.accent;
    render();
  }

  function recordFromState() {
    return {
      projectId: state.projectId,
      bioComponentId: state.bioComponentId,
      recordVersion: Core().RECORD_VERSION,
      palette: state.draft.palette,
      blocks: state.draft.blocks,
      theme: state.draft.theme || null,
      lastExport: state.lastExport,
      lastCopied: state.lastCopied,
      replacedSnapshot: state.replacedSnapshot,
      createdAt: state.recordCreatedAt || undefined
    };
  }

  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { flushAutosave(); }, 400);
  }

  async function flushAutosave() {
    clearTimeout(autosaveTimer);
    if (!state || !state.projectId) return;
    try {
      const saved = await DB().saveBioBuilderRecord(recordFromState());
      state.records.set(state.projectId, saved);
      state.recordCreatedAt = saved.createdAt;
      updateStatusLine();
    } catch (e) {
      console.error('[BioBuilder] autosave failed', e);
      toast('Draft autosave failed: ' + e.message, 'error');
    }
  }

  function applyOp(op, rerender = true) {
    try {
      state.draft = Core().applyOperation(state.draft, op);
    } catch (e) {
      toast(e.message, 'error');
      if (rerender) renderBlocks();
      return false;
    }
    scheduleAutosave();
    schedulePreview();
    updateStatusLine();
    if (rerender) renderBlocks();
    return true;
  }

  function toast(message, type = 'info') {
    if (typeof window.showToast === 'function') window.showToast(message, type);
  }

  async function confirmDialog(title, message, okText = 'Continue') {
    if (typeof window.showConfirmModal === 'function') {
      return window.showConfirmModal({ title, message, okText, cancelText: 'Cancel' });
    }
    return window.confirm(message.replace(/<[^>]+>/g, ''));
  }

  // ─── Rendering ──────────────────────────────────────────────────────────

  function pickerOptions() {
    const q = state.search.trim().toLowerCase();
    return state.projects
      .filter(p => !q || p.name.toLowerCase().includes(q))
      .map(p => `<option value="${esc(p.id)}" ${p.id === state.projectId ? 'selected' : ''}>${esc(p.name)} — ${esc(bioStatusFor(p))}</option>`)
      .join('');
  }

  function paletteHTML() {
    const p = state.draft.palette;
    const ratioText = Core().contrastRatio(p.text, p.panel);
    const ratioAccent = Core().contrastRatio(p.accent, p.panel);
    const swatches = Core().PALETTE_TOKENS.map(token => `
      <label class="bb-swatch">
        <span>${token} <code>${esc(Core().normalizeColor(p[token], '#000000'))}</code></span>
        <input type="color" data-palette-token="${token}" value="${esc(Core().normalizeColor(p[token], '#000000'))}">
      </label>`).join('');
    const presets = Core().PALETTE_PRESETS.map(pr =>
      `<button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-preset="${pr.id}">${esc(pr.name)}</button>`).join('');
    return `<div class="bb-card">
      <div class="bb-card-title">Palette</div>
      <div class="bb-swatches">${swatches}</div>
      <div class="bb-presets">${presets}</div>
      <div class="bb-contrast">Contrast on panel — text ${ratioText ?? '—'}:1 · accent ${ratioAccent ?? '—'}:1</div>
      <div class="bb-sampler">
        <div class="bb-card-title">Reference image for color matching</div>
        <p class="bb-hint">Temporary only: viewed and sampled here, never stored or exported. Only sampled colors persist.</p>
        <input type="file" id="bb-ref-file" accept="image/png,image/jpeg,image/webp" hidden>
        <button class="mc-btn mc-btn-secondary mc-btn-sm" id="bb-ref-open">Open reference image…</button>
        <label class="bb-inline">Sample into
          <select id="bb-sample-target">${Core().PALETTE_TOKENS.map(t => `<option value="${t}">${t}</option>`).join('')}</select>
        </label>
        <div id="bb-ref-wrap" class="bb-ref-wrap" hidden>
          <canvas id="bb-ref-canvas"></canvas>
          <div class="bb-hint">Click the image to sample a color. <button class="mc-btn mc-btn-ghost mc-btn-sm" id="bb-ref-close">Close &amp; release</button></div>
        </div>
      </div>
    </div>`;
  }

  function themeHTML() {
    const themes = allBioThemes();
    const selected = selectedBioTheme();
    const applied = state.draft.theme ? Core().normalizeBioTheme(state.draft.theme) : null;
    const accent = Core().normalizeColor(state.themeAccent || (selected && selected.palette.accent), '#35C4E8');
    const options = themes.map(t =>
      `<option value="${esc(t.id)}" ${selected && t.id === selected.id ? 'selected' : ''}>${esc(t.name)}${t.builtin ? ' (built-in)' : ''}</option>`).join('');
    return `<div class="bb-card">
      <div class="bb-card-title">Bio Theme</div>
      <div class="bb-hint" style="margin:0 0 8px">${applied
        ? `Applied: <strong>${esc(applied.name)}</strong> — new blocks inherit its signature defaults.`
        : 'No theme applied. A theme is a team/series identity: palette plus signature block defaults.'}</div>
      <label class="bb-inline" style="margin-left:0">Theme
        <select id="bb-theme-select" title="Saved and built-in Bio Themes">${options}</select>
      </label>
      <label class="bb-inline" title="Per-character accent slot: applied instead of the theme accent">Character accent
        <input type="color" id="bb-theme-accent" value="${esc(accent)}"> <code>${esc(accent)}</code>
      </label>
      <div class="bb-presets">
        <button class="mc-btn mc-btn-secondary mc-btn-sm" id="bb-theme-apply" title="Apply palette and signature defaults; edited blocks are never overwritten">Apply theme</button>
        <button class="mc-btn mc-btn-ghost mc-btn-sm" id="bb-theme-save" title="Capture this draft's palette and signature choices as a reusable theme">Save current as theme…</button>
        <button class="mc-btn mc-btn-ghost mc-btn-sm" id="bb-theme-rename" ${!selected || selected.builtin ? 'disabled' : ''} title="Rename the selected saved theme">Rename</button>
        <button class="mc-btn mc-btn-ghost mc-btn-sm" id="bb-theme-delete" ${!selected || selected.builtin ? 'disabled' : ''} title="Delete the selected saved theme (drafts keep their applied snapshot)">Delete</button>
        <button class="mc-btn mc-btn-ghost mc-btn-sm" id="bb-theme-export" title="Download the selected theme as JSON">Export</button>
        <button class="mc-btn mc-btn-ghost mc-btn-sm" id="bb-theme-import-open" title="Import a Bio Theme JSON file">Import…</button>
        <input type="file" id="bb-theme-import-file" accept="application/json,.json" hidden>
      </div>
      ${selected ? `<div class="bb-hint">${esc(Core().bioThemeSummary(selected))}</div>` : ''}
    </div>`;
  }

  async function saveCurrentAsTheme() {
    if (!state.project) { toast('Pick or make a bot first.', 'error'); return; }
    const suggested = (state.draft.theme && state.draft.theme.name) || '';
    const name = window.prompt('Theme name (e.g. Young Justice):', suggested);
    if (!name || !name.trim()) return;
    const existing = state.themes.find(t => t.name.toLowerCase() === name.trim().toLowerCase());
    if (existing && !(await confirmDialog('Overwrite theme',
      `A saved theme named “${esc(existing.name)}” already exists. Overwrite it with this draft's palette and signature choices?`, 'Overwrite'))) return;
    try {
      const captured = Core().captureBioTheme(state.draft, name.trim(), existing);
      const saved = await DB().saveBioTheme(captured);
      const normalized = Core().normalizeBioTheme(saved, { forceUser: true });
      state.themes = [...state.themes.filter(t => t.id !== normalized.id), normalized]
        .sort((a, b) => a.name.localeCompare(b.name));
      state.selectedThemeId = normalized.id;
      state.themeAccent = state.draft.palette.accent;
      applyOp({ kind: 'setDraftTheme', theme: normalized }, false);
      toast(`Saved Bio Theme “${normalized.name}”.`, 'success');
      render();
    } catch (e) {
      toast('Save theme failed: ' + e.message, 'error');
    }
  }

  async function renameSelectedTheme() {
    const selected = selectedBioTheme();
    if (!selected || selected.builtin) return;
    const name = window.prompt('Rename theme:', selected.name);
    if (!name || !name.trim() || name.trim() === selected.name) return;
    const clash = state.themes.some(t => t.id !== selected.id &&
      t.name.toLowerCase() === name.trim().toLowerCase());
    if (clash) { toast('Another saved theme already has that name.', 'error'); return; }
    try {
      const saved = await DB().saveBioTheme({ ...selected, name: name.trim() });
      const normalized = Core().normalizeBioTheme(saved, { forceUser: true });
      state.themes = state.themes.map(t => t.id === normalized.id ? normalized : t)
        .sort((a, b) => a.name.localeCompare(b.name));
      if (state.draft.theme && state.draft.theme.id === normalized.id) {
        applyOp({ kind: 'setDraftTheme', theme: { ...state.draft.theme, name: normalized.name } }, false);
      }
      render();
    } catch (e) { toast('Rename theme failed: ' + e.message, 'error'); }
  }

  async function deleteSelectedTheme() {
    const selected = selectedBioTheme();
    if (!selected || selected.builtin) return;
    if (!(await confirmDialog('Delete theme',
      `Delete saved Bio Theme “${esc(selected.name)}”? Drafts that already applied it keep their snapshot.`, 'Delete'))) return;
    try {
      await DB().deleteBioTheme(selected.id);
      state.themes = state.themes.filter(t => t.id !== selected.id);
      const next = selectedBioTheme();
      state.selectedThemeId = next && next.id;
      state.themeAccent = next && next.palette.accent;
      toast(`Deleted Bio Theme “${selected.name}”.`, 'success');
      render();
    } catch (e) { toast('Delete theme failed: ' + e.message, 'error'); }
  }

  function exportSelectedTheme() {
    const selected = selectedBioTheme();
    if (!selected) return;
    const blob = new Blob([Core().serializeBioTheme(selected)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selected.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') + '-bio-theme.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importThemeFile(file) {
    if (!file) return;
    try {
      const imported = Core().parseBioThemeImport(await file.text());
      let name = imported.name;
      if (allBioThemes().some(t => t.name.toLowerCase() === name.toLowerCase())) {
        let n = 2;
        while (allBioThemes().some(t => t.name.toLowerCase() === `${name} (${n})`.toLowerCase())) n++;
        name = `${name} (${n})`;
      }
      const saved = await DB().saveBioTheme({ ...imported, name });
      const normalized = Core().normalizeBioTheme(saved, { forceUser: true });
      state.themes = [...state.themes, normalized].sort((a, b) => a.name.localeCompare(b.name));
      state.selectedThemeId = normalized.id;
      state.themeAccent = normalized.palette.accent;
      toast(`Imported Bio Theme “${normalized.name}” — Apply when ready.`, 'success');
      render();
    } catch (e) { toast('Import theme failed: ' + e.message, 'error'); }
  }

  // Two-group "Add a block" menu: Structure (scaffolding) first,
  // Artifacts (in-fiction objects) second. addAttr is data-bb-add at
  // the top level, data-bb-child-add inside a section.
  function groupedBlockMenuHTML(addAttr, excludeTypes = [], extraAttr = '') {
    return Core().menuBlockGroups(excludeTypes).map(group => `
      <div class="bb-menu-group">
        <div class="bb-menu-group-name">${esc(group.name)}</div>
        <div class="bb-menu">${group.types.map(type => {
          const def = Core().BLOCK_TYPES[type];
          return `<button class="bb-menu-item" ${addAttr}="${type}"${extraAttr} title="${esc(def.description)}"><span class="bb-thumb">${esc(def.thumbnail)}</span>${esc(def.name)}</button>`;
        }).join('')}</div>
      </div>`).join('');
  }

  function blockMenuHTML() {
    return `<div class="bb-card"><div class="bb-card-title">Add a block</div>
      ${groupedBlockMenuHTML('data-bb-add')}
    </div>`;
  }

  // Device block: header/row labels follow the theme (Clock time ->
  // Mission clock, Apps -> Channels...). Core owns the label sets.
  function deviceLabels(block) {
    const themes = Core().DEVICE_THEMES || {};
    const theme = themes[block && block.data && block.data.theme] || themes.phone || {};
    return theme.editorLabels || {};
  }

  function fieldHTML(block, field, value, path) {
    const idAttr = `data-bb-field="${esc(path)}"`;
    let fieldLabel = field.label;
    if (block && block.type === 'phone' && ['time', 'place', 'owner'].includes(field.key)) {
      fieldLabel = deviceLabels(block)[field.key] || fieldLabel;
    }
    const label = `<span class="bb-field-label">${esc(fieldLabel)}</span>`;
    switch (field.type) {
      case 'markdown':
        return `<label class="bb-field">${label}<textarea ${idAttr} rows="4" placeholder="Markdown-lite: **bold**, *italic*, [label](https://…)">${esc(value || '')}</textarea></label>`;
      case 'checklist': {
        // Content Warning criteria tree: Dead Dove groups first, then
        // content-warning-only groups, each labeled. Checked ids are
        // the stored value; toggling rewrites the whole array.
        const selected = new Set(Array.isArray(value) ? value : []);
        const groups = Core().CONTENT_WARNING_GROUPS || [];
        let lastSeverity = '';
        const body = groups.map(group => {
          const head = group.severity !== lastSeverity
            ? `<div class="bb-checklist-severity">${group.severity === 'dead_dove'
                ? 'Dead Dove — warning required' : 'Content warning — required, not Dead Dove'}</div>` : '';
          lastSeverity = group.severity;
          const boxes = group.items.map(item =>
            `<label class="bb-checklist-item"><input type="checkbox" data-bb-cw-path="${esc(path)}" data-bb-cw-item="${esc(item.id)}" ${selected.has(item.id) ? 'checked' : ''}> ${esc(item.label)}</label>`).join('');
          return `${head}<div class="bb-checklist-group"><div class="bb-checklist-group-name">${esc(group.label)}</div><div class="bb-checklist-items">${boxes}</div></div>`;
        }).join('');
        return `<div class="bb-field"><span class="bb-field-label">${esc(field.label)}</span>` +
          `<div class="bb-hint">Check only themes hard-coded or mentioned in the bot. Only checked items render; the panel is always fully visible. Place this block last in the bio.</div>` +
          `<div class="bb-checklist">${body}</div></div>`;
      }
      case 'toggle':
        return `<label class="bb-field bb-field--toggle"${field.purpose ? ` title="${esc(field.purpose)}"` : ''}><input type="checkbox" ${idAttr} ${value ? 'checked' : ''}> ${esc(field.label)}</label>`;
      case 'choice': {
        const optionLabel = (o) => (block && block.type === 'phone' && field.key === 'theme' &&
          Core().DEVICE_THEMES && Core().DEVICE_THEMES[o]) ? Core().DEVICE_THEMES[o].label : o;
        return `<label class="bb-field"${field.purpose ? ` title="${esc(field.purpose)}"` : ''}>${label}<select ${idAttr}>${field.options.map(o => `<option value="${o}" ${o === value ? 'selected' : ''}>${esc(optionLabel(o))}</option>`).join('')}</select></label>`;
      }
      case 'color':
        return `<label class="bb-field bb-field--color">${label}<input type="color" ${idAttr} value="${esc(Core().normalizeColor(value, '#000000'))}"> <code>${esc(Core().normalizeColor(value, '#000000'))}</code></label>`;
      case 'number':
        return `<label class="bb-field">${label}<input type="number" step="1" ${idAttr} value="${esc(value ?? '')}"></label>`;
      case 'money':
        return `<label class="bb-field">${label}<input type="text" inputmode="decimal" ${idAttr} value="${esc(value ?? '')}" placeholder="0.00"></label>`;
      case 'speaker': {
        const speakers = block.data.speakers || [];
        return `<label class="bb-field">${label}<select ${idAttr}><option value="">— pick speaker —</option>${speakers.map(s => `<option value="${esc(s.id)}" ${s.id === value ? 'selected' : ''}>${esc(s.name || 'Unnamed')}</option>`).join('')}</select></label>`;
      }
      case 'url': {
        const isPlaceholder = Core().isPlaceholderUrl && Core().isPlaceholderUrl(value);
        const isAsset = Core().isAssetRef && Core().isAssetRef(value);
        const thumbSrc = Core().imageSrc ? Core().imageSrc(value) : '';
        const thumb = thumbSrc ? `<img class="bb-url-thumb" src="${esc(thumbSrc)}" alt="" loading="lazy" onerror="this.classList.add('bb-broken')">` : '';
        const hint = isPlaceholder ? '<span class="bb-placeholder-hint">⚠ placeholder — plug in a real URL</span>'
          : isAsset ? '<span class="bb-placeholder-hint">⚠ unresolved asset reference — plug in a real URL</span>' : '';
        return `<label class="bb-field${isPlaceholder || isAsset ? ' bb-field--placeholder' : ''}">${label}<span class="bb-url-row"><input type="url" ${idAttr} value="${esc(value || '')}" placeholder="https://…">${thumb}</span>${hint}</label>`;
      }
      default: {
        const listAttr = field.key === 'group' ? ' list="bb-foldout-groups"' : '';
        return `<label class="bb-field">${label}<input type="text" ${idAttr}${listAttr} value="${esc(value || '')}"></label>`;
      }
    }
  }

  const collapsed = new Set();
  const collapseBtn = (key) => `<button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-collapse="${esc(key)}" title="${collapsed.has(key) ? 'Expand' : 'Minimize'}" aria-expanded="${!collapsed.has(key)}">${collapsed.has(key) ? '▸' : '▾'}</button>`;

  function listHTML(block, field, items, path) {
    const rows = (items || []).map((item, i) => {
      const itemPath = `${path}.${i}`;
      const fields = (field.itemFields || []).map(sub => {
        if (sub.type === 'list') return listHTML(block, sub, item[sub.key] || [], `${itemPath}.${sub.key}`);
        if (sub.type === 'blocks') return containerChildrenHTML(item[sub.key] || [], `${itemPath}.${sub.key}`, ['phone'], sub.label);
        return fieldHTML(block, sub, item[sub.key], `${itemPath}.${sub.key}`);
      }).join('');
      const itemKey = `item:${block.id}:${itemPath}`;
      return `<div class="bb-item" data-bb-item="${esc(itemPath)}">
        <div class="bb-item-head">
          ${collapseBtn(itemKey)}
          <span>${esc(field.label.replace(/ies$/, 'y').replace(/s$/, ''))} ${i + 1}</span>
          <span class="bb-item-actions">
            <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-item-move="${esc(itemPath)}:-1" title="Move up">↑</button>
            <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-item-move="${esc(itemPath)}:1" title="Move down">↓</button>
            <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-item-dup="${esc(itemPath)}" title="Duplicate">⧉</button>
            <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-item-del="${esc(itemPath)}" title="Delete">✕</button>
          </span>
        </div>${collapsed.has(itemKey) ? '' : fields}</div>`;
    }).join('');
    return `<div class="bb-list"><div class="bb-list-head"><span>${esc(field.label)}</span>
      <button class="mc-btn mc-btn-secondary mc-btn-sm" data-bb-item-add="${esc(path)}">+ Add</button></div>${rows}</div>`;
  }

  function overridesHTML(block, childRef = null) {
    const rows = Core().PALETTE_TOKENS.map(token => {
      const v = block.overrides && block.overrides[token];
      const inputAttr = childRef === null ? `data-bb-override="${token}"` : `data-bb-child-override="${esc(childRef)}:${token}"`;
      const resetAttr = childRef === null ? `data-bb-override-reset="${token}"` : `data-bb-child-override-reset="${esc(childRef)}:${token}"`;
      return `<label class="bb-override"><span>${token}</span>
        <input type="color" ${inputAttr} value="${esc(Core().normalizeColor(v || state.draft.palette[token], '#000000'))}">
        ${v ? `<button class="mc-btn mc-btn-ghost mc-btn-sm" ${resetAttr} title="Reset to inherit">inherit</button>` : '<span class="bb-hint">inherited</span>'}
      </label>`;
    }).join('');
    return `<details class="bb-overrides"><summary>Palette overrides</summary>${rows}</details>`;
  }

  // Container children editor, shared by sections and phone apps.
  // childrenPath addresses the children array inside the top-level
  // block's data ("children", "apps.0.children",
  // "children.2.apps.1.children"); child refs are childrenPath + index.
  function containerChildrenHTML(kids, childrenPath, excludeTypes, label) {
    const menu = groupedBlockMenuHTML('data-bb-child-add', excludeTypes,
      ` data-bb-child-container="${esc(childrenPath)}"`);
    return `<div class="bb-children">
      <div class="bb-list-head"><span>${esc(label)} (${kids.length})</span></div>
      ${kids.map((child, ci) => blockHTML(child, ci, `${childrenPath}.${ci}.`, `${childrenPath}.${ci}`)).join('') ||
        '<div class="bb-hint">Empty — add blocks below.</div>'}
      <div class="bb-card-title" style="margin-top:10px">Add a block</div>
      ${menu}
    </div>`;
  }

  // Ornament Divider glyph picker: desktop-first, click-to-place so
  // nobody has to type emoji. Target toggles between motif and center;
  // placed glyphs are chips, click one to remove it. The text fields
  // above stay plain text, so pasting glyphs still works.
  let ornamentPickerTarget = 'motif';
  function ornamentPickerHTML(block, prefix) {
    const d = block.data;
    const motif = Core().parseGlyphs(d.motif);
    const chip = (glyph, attrs, title) =>
      `<button class="bb-glyph-chip" ${attrs} title="${esc(title)}">${esc(glyph)}</button>`;
    const placed = [
      ...motif.map((g, i) => chip(g,
        `data-bb-ornament-remove="motif:${i}" data-bb-ornament-prefix="${esc(prefix)}"`,
        'Remove from motif')),
      chip(d.center || '✦',
        `data-bb-ornament-remove="center" data-bb-ornament-prefix="${esc(prefix)}"`,
        'Center glyph — click to clear')
    ].join('');
    const groups = Core().ORNAMENT_GLYPH_GROUPS.map(group => `
      <div class="bb-glyph-group"><span class="bb-glyph-group-name">${esc(group.name)}</span>
      <span class="bb-glyph-row">${group.glyphs.map(g =>
        `<button class="bb-glyph" data-bb-ornament-glyph="${esc(g)}" data-bb-ornament-prefix="${esc(prefix)}" title="Add ${esc(g)} to ${ornamentPickerTarget}">${esc(g)}</button>`).join('')}</span></div>`).join('');
    return `<div class="bb-ornament-picker">
      <div class="bb-ornament-head">
        <span>Glyph picker</span>
        <span class="bb-ornament-target">Add to:
          <button class="mc-btn mc-btn-sm ${ornamentPickerTarget === 'motif' ? 'mc-btn-secondary' : 'mc-btn-ghost'}" data-bb-ornament-target="motif">Motif</button>
          <button class="mc-btn mc-btn-sm ${ornamentPickerTarget === 'center' ? 'mc-btn-secondary' : 'mc-btn-ghost'}" data-bb-ornament-target="center">Center</button>
        </span>
      </div>
      <div class="bb-ornament-placed" title="Placed glyphs — motif, then center. Click to remove.">${placed}</div>
      <div class="bb-hint">Left motif only (${motif.length}/9) — the right side mirrors automatically. Click a placed glyph to remove it.</div>
      ${groups}
    </div>`;
  }

  // prefix/childRef set when rendering a block inside a container
  // (section or phone app): field paths stay relative to the top-level
  // block's data, so edits flow through updateBlock like any field.
  // childRef addresses the child ("children.2", "apps.0.children.1").
  // Never pass blockHTML bare to Array.map: map's (value, index, array)
  // would land the blocks array in prefix and corrupt every field path
  // ("[object Object]items.0.imageUrl") — edits silently never commit.
  function blockHTML(block, index, prefix = '', childRef = null) {
    if (typeof prefix !== 'string') prefix = '';
    if (childRef === undefined) childRef = null;
    const isChild = childRef !== null;
    const def = Core().BLOCK_TYPES[block.type];
    const actions = isChild
      ? `<span class="bb-block-actions">
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-child-move="${esc(childRef)}:-1" title="Move up">↑</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-child-move="${esc(childRef)}:1" title="Move down">↓</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-child-dup="${esc(childRef)}" title="Duplicate block">⧉</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-child-del="${esc(childRef)}" title="Delete block">✕</button>
        </span>`
      : `<span class="bb-block-actions">
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-move="-1" title="Move up">↑</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-move="1" title="Move down">↓</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-duplicate title="Duplicate block">⧉</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-delete title="Delete block">✕</button>
        </span>`;
    if (!def) {
      return `<div class="bb-block bb-block--unknown" ${isChild ? `data-bb-child-block="${esc(block.id)}"` : `data-bb-block="${esc(block.id)}"`}>
        <div class="bb-block-head"><span>⚠ Unknown block (${esc(block.type)}) — preserved, omitted from export</span>
        ${actions}</div></div>`;
    }
    const fields = def.fields.map(field => {
      if (field.type === 'blocks') {
        const exclude = block.type === 'section' ? ['section'] : ['phone'];
        return containerChildrenHTML(block.data[field.key] || [], prefix + field.key, exclude, field.label);
      }
      if (field.type === 'list') {
        const listField = (block.type === 'phone' && field.key === 'apps')
          ? { ...field, label: deviceLabels(block).rows || field.label } : field;
        return listHTML(block, listField, block.data[field.key] || [], prefix + field.key);
      }
      return fieldHTML(block, field, block.data[field.key], prefix + field.key);
    }).join('');
    const extra = block.type === 'receipt'
      ? `<div class="bb-receipt-total" data-bb-receipt-total="${esc(prefix.replace(/\.$/, ''))}">Total: <strong>${esc(Core().formatMoney(Core().receiptTotals(block.data).totalCents, String(block.data.currency ?? '$')))}</strong></div>`
      : block.type === 'ornament_divider' ? ornamentPickerHTML(block, prefix) : '';
    const labelInput = isChild
      ? `<input class="bb-block-label" type="text" data-bb-child-label="${esc(childRef)}" value="${esc(block.label || '')}" placeholder="label…" title="Editor-only label for this block; never exported" maxlength="80">`
      : `<input class="bb-block-label" type="text" data-bb-block-label value="${esc(block.label || '')}" placeholder="label…" title="Editor-only label for this block; never exported" maxlength="80">`;
    return `<div class="bb-block${isChild ? ' bb-block--child' : ''}" ${isChild ? `data-bb-child-block="${esc(block.id)}"` : `data-bb-block="${esc(block.id)}"`}>
      <div class="bb-block-head">
        ${isChild ? '' : `<span class="bb-drag" draggable="true" data-bb-drag="${esc(block.id)}" title="Drag to reorder">⠿</span>`}
        ${collapseBtn('block:' + block.id)}
        <span class="bb-block-name">${index + 1}. ${esc(def.name)}${block.label ? ` - &quot;${esc(block.label)}&quot;` : ''}</span>
        ${labelInput}
        ${actions}
      </div>
      ${collapsed.has('block:' + block.id) ? '' : `<div class="bb-block-body">${fields}${extra}${overridesHTML(block, childRef)}</div>`}
    </div>`;
  }

  function renderBlocks() {
    const el = root && root.querySelector('#bb-blocks');
    if (!el) return;
    const groups = [...new Set(state.draft.blocks.filter(b => b.type === 'foldout' && b.data.group).map(b => b.data.group))];
    el.innerHTML = `<datalist id="bb-foldout-groups">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist>` +
      (state.draft.blocks.length
        ? `<div class="bb-blocks-toolbar"><span>${state.draft.blocks.length} block${state.draft.blocks.length === 1 ? '' : 's'}</span>
             <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-collapse-all>Minimize all</button>
             <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-expand-all>Expand all</button></div>` +
          state.draft.blocks.map((block, i) => blockHTML(block, i)).join('')
        : '<div class="bb-empty">No blocks yet. Add one from the menu above.</div>');
  }

  let previewTimer = null;
  let lastPreviewHtml = null;
  // Typing fires an edit per keystroke; reloading the preview iframe each
  // time flickers. Debounce: render once typing pauses.
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 450);
  }

  function updatePreview() {
    clearTimeout(previewTimer);
    const frame = root && root.querySelector('#bb-preview-frame');
    if (!frame) return;
    const html = state.draft.blocks.length ? Core().renderDraft(state.draft) : '';
    const cacheKey = state.previewBg + '\n' + html;
    if (cacheKey === lastPreviewHtml) return;
    lastPreviewHtml = cacheKey;
    // Preserve preview scroll across the reload so editing low in a
    // long bio doesn't bounce the preview back to the top.
    let scrollY = 0;
    try { scrollY = frame.contentWindow?.scrollY || 0; } catch (e) { /* opaque origin */ }
    frame.onload = () => {
      try { frame.contentWindow?.scrollTo(0, scrollY); } catch (e) { /* ignore */ }
    };
    frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;padding:12px;background:${state.previewBg};font-family:system-ui,sans-serif}</style></head><body>${Core().previewHtml(html)}</body></html>`;
    const sizeEl = root.querySelector('#bb-html-size');
    if (sizeEl) sizeEl.textContent = html ? `Bio HTML: ${new Blob([html]).size.toLocaleString()} bytes` : '';
  }

  function updateStatusLine() {
    const el = root && root.querySelector('#bb-status');
    if (!el) return;
    const status = currentStatus();
    el.textContent = status.label;
    el.dataset.state = status.key;
    const empty = state.draft.blocks.length === 0;
    const saveBtn = root.querySelector('#bb-save');
    const copyBtn = root.querySelector('#bb-copy');
    if (saveBtn) saveBtn.disabled = empty || state.saving;
    if (copyBtn) copyBtn.disabled = empty;
  }


  const PREVIEW_WIDTHS = { desktop: '100%', tablet: '768px', phone: '390px' };
  function applyPreviewFrame(frame) {
    frame.style.width = PREVIEW_WIDTHS[state.previewWidth] || '100%';
    frame.style.maxWidth = '100%';
    frame.style.background = state.previewBg;
    if (root) {
      root.querySelectorAll('[data-bb-width]').forEach(b =>
        b.setAttribute('aria-pressed', String(b.dataset.bbWidth === state.previewWidth)));
      root.querySelectorAll('[data-bb-bg]').forEach(b =>
        b.setAttribute('aria-pressed', String(b.dataset.bbBg === state.previewBg)));
    }
  }

  function render() {
    if (!root) return;
    const adoption = state.adoptionCandidate
      ? `<div class="bb-banner">An unstaged Bio named “${esc(state.adoptionCandidate.name)}” exists. <button class="mc-btn mc-btn-secondary mc-btn-sm" id="bb-adopt">Adopt it as this bot’s Bio</button></div>` : '';
    const unmanaged = state.unmanagedBio !== null && !state.lastExport
      ? `<details class="bb-banner"><summary>Current Bio (will be replaced on Save, with confirmation)</summary><pre class="bb-current-bio">${esc(state.unmanagedBio)}</pre></details>` : '';
    const snapshot = state.replacedSnapshot
      ? `<details class="bb-banner"><summary>Replaced Bio snapshot (recovery copy)</summary><pre class="bb-current-bio">${esc(state.replacedSnapshot)}</pre></details>` : '';
    root.innerHTML = `
    <div class="bb-layout">
      <div class="bb-main">
        <div class="bb-toolbar">
          <input type="search" id="bb-search" placeholder="Search bots…" value="${esc(state.search)}">
          <select id="bb-picker">${pickerOptions()}</select>
          <button class="mc-btn mc-btn-secondary" id="bb-make-new">Make new</button>
        </div>
        <div class="bb-actions">
          <span id="bb-status" class="bb-status"></span>
          <span id="bb-html-size" class="bb-hint"></span>
          <button class="mc-btn mc-btn-primary" id="bb-save">Save to Bio</button>
          <button class="mc-btn mc-btn-secondary" id="bb-copy">Copy for JanitorAI</button>
        </div>
        ${adoption}${unmanaged}${snapshot}
        ${paletteHTML()}
        ${themeHTML()}
        ${blockMenuHTML()}
        <div id="bb-blocks"></div>
      </div>
      <div class="bb-preview">
        <div class="bb-preview-head">
          <span>Preview (simulates JanitorAI)</span>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-width="desktop">Desktop</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-width="tablet">Tablet</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-width="phone">Phone</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-bg="#1a1d27" title="Dark background">Dark</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-bg="#f4f1ea" title="Light background">Light</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-bb-bg="#2a1e3f" title="JanitorAI purple background">Purple</button>
          <input type="color" id="bb-preview-bg-custom" value="${state.previewBg}" title="Custom preview background" style="width:34px;height:26px;padding:0;border:0;background:none;cursor:pointer">
        </div>
        <iframe id="bb-preview-frame" sandbox="allow-popups" title="Bio preview"></iframe>
      </div>
    </div>
    <div id="bb-undo" class="bb-undo" hidden><span id="bb-undo-text"></span><button class="mc-btn mc-btn-secondary mc-btn-sm" id="bb-undo-btn">Undo</button></div>
    <div id="bb-copy-fallback" hidden>
      <p class="bb-hint">Clipboard unavailable — select and copy the HTML:</p>
      <textarea id="bb-copy-text" rows="8" readonly></textarea>
    </div>`;
    renderBlocks();
    updatePreview();
    updateStatusLine();
    const frame = root.querySelector('#bb-preview-frame');
    if (frame) applyPreviewFrame(frame);
    if (sampler) restoreSamplerUI();
  }

  // ─── Save / Copy ────────────────────────────────────────────────────────

  async function gatherConfirmations(actionLabel) {
    const status = currentStatus();
    const warnings = Core().collectWarnings(state.draft);
    const lines = [];
    if (status.key === 'stale' || status.key === 'both') {
      lines.push('The Bio has manual edits that are not in this draft. Continuing will replace them.');
    }
    if (status.key === 'unmanaged') lines.push('This replaces the existing Bio content (a recovery snapshot is kept).');
    if (status.key === 'broken') lines.push('The linked Bio is missing or unstaged. Continuing recreates/re-stages it.');
    if (actionLabel === 'Copy' && status.key === 'ahead') lines.push('Copying the draft — the Bio in Forge is not updated yet.');
    for (const w of warnings) lines.push(w.message);
    if (!lines.length) return true;
    return confirmDialog(`${actionLabel} — check first`,
      lines.map(l => `• ${esc(l)}`).join('<br>'), actionLabel);
  }

  async function saveToBio() {
    if (!state.project || !state.draft.blocks.length || state.saving) return;
    if (!(await gatherConfirmations('Save to Bio'))) return;
    state.saving = true;
    updateStatusLine();
    try {
      await flushAutosave();
      const html = Core().renderDraft(state.draft);
      const project = await DB().getProject(state.projectId);
      let bio = null;
      if (state.bioComponentId) bio = await DB().getComponent(state.bioComponentId);
      if (!bio) bio = stagedBio({ ...project, componentIds: project.componentIds || [] }) ||
        state.components.find(c => (project.componentIds || []).includes(c.id) && c.category === 'bio') || null;

      const previousContent = bio ? (bio.content || '') : (state.unmanagedBio || '');
      if (previousContent && previousContent !== html && !state.lastExport) {
        state.replacedSnapshot = previousContent;
      }

      if (bio) {
        bio = await DB().saveComponent({ ...bio, content: html });
      } else {
        bio = await DB().saveComponent({
          name: project.name, category: 'bio', content: html, tags: []
        });
      }
      state.bioComponentId = bio.id;

      const componentIds = [...new Set([...(project.componentIds || []), bio.id])];
      const mappings = { ...(project.mappings || {}), [bio.id]: 'description' };
      const savedProject = await DB().saveProject({ ...project, componentIds, mappings });
      state.project = savedProject;
      state.brokenLink = false;
      state.unmanagedBio = null;
      state.lastExport = { ...Core().contentFingerprint(html), savedAt: new Date().toISOString() };
      await flushAutosave();
      await loadLists();
      await window.MissionControl?.refreshData?.();
      toast(`Bio saved for ${savedProject.name}.`, 'success');
      render();
    } catch (e) {
      console.error('[BioBuilder] save failed', e);
      toast('Save to Bio failed: ' + e.message, 'error');
    } finally {
      state.saving = false;
      updateStatusLine();
    }
  }

  async function copyForJanitor() {
    if (!state.draft.blocks.length) return;
    if (!(await gatherConfirmations('Copy'))) return;
    const html = Core().renderDraft(state.draft);
    try {
      await navigator.clipboard.writeText(html);
      toast('Bio HTML copied — paste it into JanitorAI.', 'success');
    } catch (e) {
      const wrap = root.querySelector('#bb-copy-fallback');
      const area = root.querySelector('#bb-copy-text');
      if (wrap && area) { wrap.hidden = false; area.value = html; area.focus(); area.select(); }
    }
    state.lastCopied = { ...Core().contentFingerprint(html), copiedAt: new Date().toISOString() };
    scheduleAutosave();
  }

  async function makeNew() {
    const name = window.prompt('New bot name:');
    if (!name || !name.trim()) return;
    const trimmed = name.trim();
    const dupeProject = state.projects.some(p => p.name.toLowerCase() === trimmed.toLowerCase());
    const dupeBio = state.components.some(c => c.category === 'bio' && c.name.toLowerCase() === trimmed.toLowerCase());
    if ((dupeProject || dupeBio) && !(await confirmDialog('Duplicate name',
      `A ${dupeProject ? 'project' : 'Bio'} named “${esc(trimmed)}” already exists. Create another anyway?`, 'Create'))) return;
    const project = await DB().saveProject({ name: trimmed, componentIds: [], mappings: {} });
    await loadLists();
    await selectProject(project.id);
    toast(`Created ${trimmed}. Build the bio first; stage the cast later.`, 'success');
  }

  async function adoptCandidate() {
    if (!state.adoptionCandidate || !state.project) return;
    const candidate = state.adoptionCandidate;
    const project = await DB().getProject(state.projectId);
    const componentIds = [...new Set([...(project.componentIds || []), candidate.id])];
    const mappings = { ...(project.mappings || {}), [candidate.id]: 'description' };
    await DB().saveProject({ ...project, componentIds, mappings });
    await loadLists();
    state.adoptionCandidate = null;
    await selectProject(state.projectId);
    toast(`Adopted “${candidate.name}” as this bot’s Bio.`, 'success');
  }

  // ─── Reference-image sampler (memory only) ──────────────────────────────

  function releaseSampler() {
    if (sampler && sampler.objectUrl) URL.revokeObjectURL(sampler.objectUrl);
    sampler = null;
  }

  function restoreSamplerUI() {
    const wrap = root && root.querySelector('#bb-ref-wrap');
    const canvas = root && root.querySelector('#bb-ref-canvas');
    if (!wrap || !canvas || !sampler) return;
    wrap.hidden = false;
    canvas.width = sampler.canvas.width;
    canvas.height = sampler.canvas.height;
    canvas.getContext('2d').drawImage(sampler.canvas, 0, 0);
  }

  async function openReferenceImage(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      toast('Reference image must be PNG, JPEG, or WebP.', 'error');
      return;
    }
    try {
      releaseSampler();
      const objectUrl = URL.createObjectURL(file);
      let bitmap;
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch (e) {
        bitmap = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = objectUrl;
        });
      }
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      sampler = { canvas, objectUrl };
      restoreSamplerUI();
    } catch (e) {
      releaseSampler();
      toast('Could not decode that image; nothing changed.', 'error');
    }
  }

  function sampleAt(event) {
    const canvas = root.querySelector('#bb-ref-canvas');
    if (!canvas || !sampler) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * (sampler.canvas.width / rect.width));
    const y = Math.floor((event.clientY - rect.top) * (sampler.canvas.height / rect.height));
    const ctx = sampler.canvas.getContext('2d');
    const [r, g, b, a] = ctx.getImageData(
      Math.max(0, Math.min(x, sampler.canvas.width - 1)),
      Math.max(0, Math.min(y, sampler.canvas.height - 1)), 1, 1).data;
    // Composite alpha over the current background token.
    const bg = Core().normalizeColor(state.draft.palette.background, '#0B1420');
    const bgRgb = [1, 3, 5].map(i => parseInt(bg.slice(i, i + 2), 16));
    const alpha = a / 255;
    const mix = (fg, back) => Math.round(fg * alpha + back * (1 - alpha));
    const hex = '#' + [mix(r, bgRgb[0]), mix(g, bgRgb[1]), mix(b, bgRgb[2])]
      .map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    const target = root.querySelector('#bb-sample-target')?.value || 'accent';
    applyOp({ kind: 'setPalette', palette: { [target]: hex } }, false);
    render();
    toast(`Sampled ${hex} into ${target}.`, 'success');
  }

  // ─── Undo toast for deletes ─────────────────────────────────────────────

  function showUndo(label, snapshotDraft) {
    const wrap = root.querySelector('#bb-undo');
    const text = root.querySelector('#bb-undo-text');
    if (!wrap) return;
    text.textContent = label;
    wrap.hidden = false;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { wrap.hidden = true; }, 6000);
    root.querySelector('#bb-undo-btn').onclick = () => {
      wrap.hidden = true;
      applyOp({ kind: 'replaceDraft', draft: snapshotDraft });
    };
  }

  // ─── Field path helpers ─────────────────────────────────────────────────

  function getPath(obj, path) {
    return path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj);
  }
  function setPath(obj, path, value) {
    const keys = path.split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]];
    cur[keys[keys.length - 1]] = value;
  }

  function updateBlockField(blockId, path, value) {
    const block = state.draft.blocks.find(b => b.id === blockId);
    if (!block) return;
    const data = Core().clone(block.data);
    setPath(data, path, value);
    // Chat: deleting/renaming speakers is handled by list ops; here a
    // speaker removal through list delete is guarded in item delete.
    applyOp({ kind: 'updateBlock', id: blockId, patch: data }, false);
    if (block.type === 'receipt' || /(^|\.)children\.\d+\./.test(path)) {
      // Update the total in place; re-rendering blocks here would destroy
      // the focused input on every keystroke.
      const updated = state.draft.blocks.find(b => b.id === blockId);
      const blockEl = root && [...root.querySelectorAll('[data-bb-block]')].find(el => el.dataset.bbBlock === blockId);
      const m = path.match(/^((?:.*\.)?children\.\d+)\./);
      const totalWrap = blockEl && [...blockEl.querySelectorAll('[data-bb-receipt-total]')]
        .find(el => el.dataset.bbReceiptTotal === (m ? m[1] : ''));
      const totalEl = totalWrap && totalWrap.querySelector('strong');
      const receiptBlock = m
        ? updated && getPath(updated.data, m[1])
        : updated;
      if (receiptBlock && receiptBlock.type === 'receipt' && totalEl) {
        totalEl.textContent = Core().formatMoney(
          Core().receiptTotals(receiptBlock.data).totalCents,
          String(receiptBlock.data.currency ?? '$'));
      }
    }
  }

  // ─── Events ─────────────────────────────────────────────────────────────

  function bindEvents() {
    root.addEventListener('click', async (e) => {
      const t = e.target;
      const blockEl = t.closest('[data-bb-block]');
      const blockId = blockEl && blockEl.dataset.bbBlock;

      const collapseToggle = t.closest('[data-bb-collapse]');
      if (collapseToggle) {
        const key = collapseToggle.dataset.bbCollapse;
        if (collapsed.has(key)) collapsed.delete(key); else collapsed.add(key);
        renderBlocks();
        return;
      }
      if (t.closest('[data-bb-collapse-all]')) {
        Core().flattenBlocks(state.draft.blocks).forEach(b => collapsed.add('block:' + b.id));
        renderBlocks();
        return;
      }
      if (t.closest('[data-bb-expand-all]')) {
        collapsed.clear();
        renderBlocks();
        return;
      }
      if (t.id === 'bb-make-new') return makeNew();
      if (t.id === 'bb-save') return saveToBio();
      if (t.id === 'bb-copy') return copyForJanitor();
      if (t.id === 'bb-adopt') return adoptCandidate();
      if (t.id === 'bb-ref-open') return root.querySelector('#bb-ref-file')?.click();
      if (t.id === 'bb-ref-close') { releaseSampler(); render(); return; }
      if (t.id === 'bb-ref-canvas') return sampleAt(e);

      const widthBtn = t.closest('[data-bb-width]');
      if (widthBtn) {
        state.previewWidth = widthBtn.dataset.bbWidth;
        const frame = root.querySelector('#bb-preview-frame');
        if (frame) applyPreviewFrame(frame);
        return;
      }
      const bgBtn = t.closest('[data-bb-bg]');
      if (bgBtn) {
        state.previewBg = bgBtn.dataset.bbBg;
        const custom = root.querySelector('#bb-preview-bg-custom');
        if (custom) custom.value = state.previewBg;
        const frame = root.querySelector('#bb-preview-frame');
        if (frame) applyPreviewFrame(frame);
        updatePreview();
        return;
      }
      if (t.id === 'bb-theme-apply') {
        const selected = selectedBioTheme();
        if (!selected) return;
        if (!state.project) { toast('Pick or make a bot first.', 'error'); return; }
        if (applyOp({ kind: 'applyTheme', theme: selected, accent: state.themeAccent }, false)) {
          toast(`Applied Bio Theme “${selected.name}”.`, 'success');
          render();
        }
        return;
      }
      if (t.id === 'bb-theme-save') return saveCurrentAsTheme();
      if (t.id === 'bb-theme-rename') return renameSelectedTheme();
      if (t.id === 'bb-theme-delete') return deleteSelectedTheme();
      if (t.id === 'bb-theme-export') return exportSelectedTheme();
      if (t.id === 'bb-theme-import-open') return root.querySelector('#bb-theme-import-file')?.click();
      const preset = t.closest('[data-bb-preset]');
      if (preset) {
        const pr = Core().PALETTE_PRESETS.find(x => x.id === preset.dataset.bbPreset);
        if (pr) { applyOp({ kind: 'setPalette', palette: pr.palette }, false); render(); }
        return;
      }
      const add = t.closest('[data-bb-add]');
      if (add) {
        if (!state.project) { toast('Pick or make a bot first.', 'error'); return; }
        applyOp({ kind: 'addBlock', type: add.dataset.bbAdd });
        return;
      }
      if (!blockId) return;

      // Ornament Divider picker clicks. Prefix addresses the block's
      // data inside the top-level block ('' or 'children.N.'), so the
      // same handler serves section children.
      const ornamentTargetBtn = t.closest('[data-bb-ornament-target]');
      if (ornamentTargetBtn) {
        ornamentPickerTarget = ornamentTargetBtn.dataset.bbOrnamentTarget;
        renderBlocks();
        return;
      }
      const ornamentGlyph = t.closest('[data-bb-ornament-glyph]');
      const ornamentRemove = t.closest('[data-bb-ornament-remove]');
      if (ornamentGlyph || ornamentRemove) {
        const el = ornamentGlyph || ornamentRemove;
        const prefix = el.dataset.bbOrnamentPrefix || '';
        const block = state.draft.blocks.find(b => b.id === blockId);
        const data = Core().clone(block.data);
        const target = prefix ? getPath(data, prefix.replace(/\.$/, '')).data : data;
        if (ornamentGlyph) {
          if (ornamentPickerTarget === 'center') {
            target.center = ornamentGlyph.dataset.bbOrnamentGlyph;
          } else {
            const glyphs = Core().parseGlyphs(target.motif);
            if (glyphs.length >= 9) { toast('Motif is capped at 9 glyphs.', 'error'); return; }
            glyphs.push(ornamentGlyph.dataset.bbOrnamentGlyph);
            target.motif = glyphs.join(' ');
          }
        } else if (ornamentRemove.dataset.bbOrnamentRemove === 'center') {
          target.center = '';
        } else {
          const glyphs = Core().parseGlyphs(target.motif);
          glyphs.splice(Number(ornamentRemove.dataset.bbOrnamentRemove.split(':')[1]), 1);
          target.motif = glyphs.join(' ');
        }
        target.preset = 'custom';
        target.presetApplied = '';
        applyOp({ kind: 'updateBlock', id: blockId, patch: data });
        return;
      }

      if (t.closest('[data-bb-move]')) {
        const dir = Number(t.closest('[data-bb-move]').dataset.bbMove);
        const idx = state.draft.blocks.findIndex(b => b.id === blockId);
        applyOp({ kind: 'moveBlock', id: blockId, toIndex: idx + dir });
        return;
      }
      if (t.closest('[data-bb-duplicate]')) { applyOp({ kind: 'duplicateBlock', id: blockId }); return; }
      if (t.closest('[data-bb-delete]')) {
        const snapshot = Core().clone(state.draft);
        const block = state.draft.blocks.find(b => b.id === blockId);
        const name = Core().BLOCK_TYPES[block.type]?.name || block.type;
        if (applyOp({ kind: 'deleteBlock', id: blockId })) showUndo(`Deleted ${name}.`, snapshot);
        return;
      }
      const overrideReset = t.closest('[data-bb-override-reset]');
      if (overrideReset) {
        applyOp({ kind: 'setOverride', id: blockId, token: overrideReset.dataset.bbOverrideReset, value: null });
        return;
      }

      // Container child actions (section children, phone app
      // children): refs address the child inside the top-level block's
      // data ("children.2", "apps.0.children.1"); all edits patch the
      // top-level block through updateBlock, so validation stays central.
      const containerOf = (ref) => {
        const parts = String(ref).split('.');
        const index = Number(parts.pop());
        const childrenPath = parts.join('.');
        const top = state.draft.blocks.find(b => b.id === blockId);
        const data = Core().clone(top.data);
        const children = getPath(data, childrenPath) || [];
        return { data, children, index,
          patch: () => { setPath(data, childrenPath, children);
            return applyOp({ kind: 'updateBlock', id: blockId, patch: data }); } };
      };
      const childAdd = t.closest('[data-bb-child-add]');
      if (childAdd) {
        const containerPath = childAdd.dataset.bbChildContainer || 'children';
        const top = state.draft.blocks.find(b => b.id === blockId);
        const data = Core().clone(top.data);
        const children = getPath(data, containerPath) || [];
        children.push(Core().newBlock(childAdd.dataset.bbChildAdd, state.draft.theme));
        setPath(data, containerPath, children);
        applyOp({ kind: 'updateBlock', id: blockId, patch: data });
        return;
      }
      const childMove = t.closest('[data-bb-child-move]');
      if (childMove) {
        const raw = childMove.dataset.bbChildMove;
        const dir = Number(raw.slice(raw.lastIndexOf(':') + 1));
        const { children, index, patch } = containerOf(raw.slice(0, raw.lastIndexOf(':')));
        const to = index + dir;
        if (to < 0 || to >= children.length) return;
        [children[index], children[to]] = [children[to], children[index]];
        patch();
        return;
      }
      const childDup = t.closest('[data-bb-child-dup]');
      if (childDup) {
        const { children, index, patch } = containerOf(childDup.dataset.bbChildDup);
        const orig = children[index];
        const copy = Core().clone(orig);
        const refresh = (v) => {
          if (Array.isArray(v)) v.forEach(refresh);
          else if (v && typeof v === 'object') {
            if (v.id) v.id = Core().generateId();
            Object.values(v).forEach(refresh);
          }
        };
        refresh(copy);
        // Remap chat speaker references anywhere inside the copy.
        const remapChat = (o, d) => {
          if (!o || !d) return;
          if (d.type === 'chat_thread') {
            const idMap = new Map((o.data.speakers || []).map((sp, si) =>
              [sp.id, d.data.speakers[si] && d.data.speakers[si].id]));
            (d.data.messages || []).forEach(m => { if (idMap.has(m.speakerId)) m.speakerId = idMap.get(m.speakerId); });
          }
          ((d.data && d.data.children) || []).forEach((c, ci) =>
            remapChat(((o.data && o.data.children) || [])[ci], c));
          ((d.data && d.data.apps) || []).forEach((app, ai) =>
            ((app && app.children) || []).forEach((c, ci) =>
              remapChat((((o.data && o.data.apps) || [])[ai] || {}).children?.[ci], c)));
        };
        remapChat(orig, copy);
        children.splice(index + 1, 0, copy);
        patch();
        return;
      }
      const childDel = t.closest('[data-bb-child-del]');
      if (childDel) {
        const snapshot = Core().clone(state.draft);
        const { children, index, patch } = containerOf(childDel.dataset.bbChildDel);
        const name = Core().BLOCK_TYPES[children[index].type]?.name || children[index].type;
        children.splice(index, 1);
        if (patch()) showUndo(`Deleted ${name}.`, snapshot);
        return;
      }
      const childOverrideReset = t.closest('[data-bb-child-override-reset]');
      if (childOverrideReset) {
        const raw = childOverrideReset.dataset.bbChildOverrideReset;
        const token = raw.slice(raw.lastIndexOf(':') + 1);
        const { children, index, patch } = containerOf(raw.slice(0, raw.lastIndexOf(':')));
        if (children[index]) {
          children[index].overrides = children[index].overrides || {};
          delete children[index].overrides[token];
          patch();
        }
        return;
      }

      // Repeatable-item actions. Path like "cards.0" or "items.1.readouts.0".
      const itemAction = (attr) => t.closest(`[data-bb-item-${attr}]`);
      const addItem = itemAction('add');
      if (addItem) {
        const path = addItem.dataset.bbItemAdd;
        const block = state.draft.blocks.find(b => b.id === blockId);
        const field = findListField(block, path);
        const data = Core().clone(block.data);
        const list = getPath(data, path) || [];
        if (/(^|\.)apps$/.test(path) && list.length >= (Core().PHONE_MAX_APPS || 8)) {
          toast(`A device holds at most ${Core().PHONE_MAX_APPS || 8} rows.`, 'error');
          return;
        }
        if (/(^|\.)apps$/.test(path) && Core().phoneAppDefaults) {
          // Seed new rows from the device theme (Ops/Intel/...,
          // /logs..., Chapters...) based on position.
          const parentPath = path.replace(/\.?apps$/, '');
          const parent = parentPath ? (getPath(data, parentPath) || {}) : data;
          const deviceData = parent.data || parent;
          list.push({ id: Core().generateId(), ...Core().phoneAppDefaults(list.length, deviceData.theme) });
        } else {
          list.push(Core().newItem(field));
        }
        setPath(data, path, list);
        applyOp({ kind: 'updateBlock', id: blockId, patch: data });
        return;
      }
      for (const action of ['move', 'dup', 'del']) {
        const el = itemAction(action);
        if (!el) continue;
        let raw = el.dataset[`bbItem${action[0].toUpperCase()}${action.slice(1)}`];
        let dir = 0;
        if (action === 'move') { const [p, d] = raw.split(':'); raw = p; dir = Number(d); }
        const parts = raw.split('.');
        const index = Number(parts.pop());
        const listPath = parts.join('.');
        const block = state.draft.blocks.find(b => b.id === blockId);
        const data = Core().clone(block.data);
        const list = getPath(data, listPath) || [];
        if (action === 'move') {
          const to = index + dir;
          if (to < 0 || to >= list.length) return;
          [list[index], list[to]] = [list[to], list[index]];
          setPath(data, listPath, list);
          applyOp({ kind: 'updateBlock', id: blockId, patch: data });
        } else if (action === 'dup') {
          const copy = Core().clone(list[index]);
          copy.id = Core().generateId();
          // Nested readouts get fresh ids too.
          const refresh = (v) => {
            if (Array.isArray(v)) v.forEach(refresh);
            else if (v && typeof v === 'object') {
              if (v !== copy && v.id) v.id = Core().generateId();
              Object.values(v).forEach(refresh);
            }
          };
          refresh(copy);
          list.splice(index + 1, 0, copy);
          setPath(data, listPath, list);
          applyOp({ kind: 'updateBlock', id: blockId, patch: data });
        } else if (action === 'del') {
          // Guard: a chat speaker with messages cannot be deleted.
          const chatData = (() => {
            if (!/(^|\.)speakers$/.test(listPath)) return null;
            const parentPath = listPath.replace(/\.?speakers$/, '');
            const holder = parentPath ? getPath(block.data, parentPath) : block;
            return holder && holder.type === 'chat_thread' ? holder.data
              : block.type === 'chat_thread' && !parentPath ? block.data : null;
          })();
          if (chatData) {
            const speaker = list[index];
            const used = (chatData.messages || []).some(m => m.speakerId === speaker.id);
            if (used) { toast('That speaker has messages. Reassign or delete those messages first.', 'error'); return; }
          }
          const snapshot = Core().clone(state.draft);
          list.splice(index, 1);
          setPath(data, listPath, list);
          if (applyOp({ kind: 'updateBlock', id: blockId, patch: data })) showUndo('Deleted item.', snapshot);
        }
        return;
      }
    });

    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'bb-preview-bg-custom') {
        state.previewBg = t.value;
        const frame = root.querySelector('#bb-preview-frame');
        if (frame) applyPreviewFrame(frame);
        schedulePreview();
        return;
      }
      if (t.id === 'bb-theme-accent') { state.themeAccent = t.value.toUpperCase(); return; }
      if (t.id === 'bb-search') {
        state.search = t.value;
        const picker = root.querySelector('#bb-picker');
        if (picker) picker.innerHTML = pickerOptions();
        return;
      }
      const paletteToken = t.dataset && t.dataset.paletteToken;
      if (paletteToken) {
        applyOp({ kind: 'setPalette', palette: { [paletteToken]: t.value.toUpperCase() } }, false);
        return;
      }
      const blockEl = t.closest('[data-bb-block]');
      if (!blockEl) return;
      const blockId = blockEl.dataset.bbBlock;
      if (t.dataset.bbChildOverride) {
        const raw = t.dataset.bbChildOverride;
        const token = raw.slice(raw.lastIndexOf(':') + 1);
        const ref = raw.slice(0, raw.lastIndexOf(':'));
        const top = state.draft.blocks.find(b => b.id === blockId);
        const data = Core().clone(top.data);
        const child = getPath(data, ref);
        if (child) {
          child.overrides = { ...(child.overrides || {}), [token]: t.value.toUpperCase() };
          applyOp({ kind: 'updateBlock', id: blockId, patch: data }, false);
        }
        return;
      }
      if (t.dataset.bbOverride) {
        applyOp({ kind: 'setOverride', id: blockId, token: t.dataset.bbOverride, value: t.value.toUpperCase() }, false);
        return;
      }
      if (t.dataset.bbCwItem) {
        const block = state.draft.blocks.find(b => b.id === blockId);
        const cwPath = t.dataset.bbCwPath;
        const current = getPath(block.data, cwPath) || [];
        const next = t.checked
          ? [...current, t.dataset.bbCwItem]
          : current.filter(id => id !== t.dataset.bbCwItem);
        updateBlockField(blockId, cwPath, next);
        return;
      }
      const path = t.dataset.bbField;
      if (!path) return;
      const value = t.type === 'checkbox' ? t.checked : t.value;
      updateBlockField(blockId, path, value);
    });

    root.addEventListener('change', (e) => {
      const childLabel = e.target.closest && e.target.closest('[data-bb-child-label]');
      if (childLabel) {
        const topEl = childLabel.closest('[data-bb-block]');
        const top = topEl && state.draft.blocks.find(b => b.id === topEl.dataset.bbBlock);
        if (top) {
          const data = Core().clone(top.data);
          const child = getPath(data, childLabel.dataset.bbChildLabel);
          if (child) {
            const label = childLabel.value.trim().slice(0, 80);
            if (label) child.label = label; else delete child.label;
            applyOp({ kind: 'updateBlock', id: top.id, patch: data });
          }
        }
        return;
      }
      const labelInput = e.target.closest && e.target.closest('[data-bb-block-label]');
      if (labelInput) {
        const blockEl = labelInput.closest('[data-bb-block]');
        if (blockEl) { applyOp({ kind: 'setBlockLabel', id: blockEl.dataset.bbBlock, label: labelInput.value }); }
        return;
      }
    });
    root.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.id === 'bb-picker') { await selectProject(t.value); return; }
      if (t.id === 'bb-theme-select') {
        state.selectedThemeId = t.value;
        const selected = selectedBioTheme();
        state.themeAccent = selected && selected.palette.accent;
        render();
        return;
      }
      if (t.id === 'bb-theme-import-file') { await importThemeFile(t.files[0]); t.value = ''; return; }
      if (t.id === 'bb-ref-file') { await openReferenceImage(t.files[0]); t.value = ''; return; }
      // Re-render blocks after structural field changes (layout, aspect,
      // speaker roster names in message dropdowns, image thumbnails).
      const blockEl = t.closest('[data-bb-block]');
      if (blockEl && (t.tagName === 'SELECT' || t.type === 'url' || t.type === 'color')) renderBlocks();
      if (t.dataset && t.dataset.paletteToken) render();
    });

    // Drag reorder by handle.
    let dragId = null;
    root.addEventListener('dragstart', (e) => {
      const handle = e.target.closest('[data-bb-drag]');
      if (!handle) return;
      dragId = handle.dataset.bbDrag;
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragId); } catch (err) {}
    });
    root.addEventListener('dragover', (e) => {
      if (dragId && e.target.closest('[data-bb-block]')) e.preventDefault();
    });
    root.addEventListener('drop', (e) => {
      const target = e.target.closest('[data-bb-block]');
      if (!dragId || !target) return;
      e.preventDefault();
      const toIndex = state.draft.blocks.findIndex(b => b.id === target.dataset.bbBlock);
      applyOp({ kind: 'moveBlock', id: dragId, toIndex });
      dragId = null;
    });
  }

  // Resolve the list field schema for a data path, walking through
  // container children (section children, phone app children) by
  // resolving each child block's own field schema.
  function findListField(block, path) {
    const parts = String(path).split('.');
    let fields = (Core().BLOCK_TYPES[block.type] || {}).fields || [];
    let data = block.data || {};
    let found = null;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!isNaN(Number(part))) { data = (data || [])[Number(part)]; continue; }
      found = fields.find(f => f.key === part);
      if (!found) return { itemDefaults: () => ({}) };
      if (found.type === 'blocks') {
        // Next segment indexes into the children; the child block
        // there supplies the schema for the rest of the path.
        const child = (data[part] || [])[Number(parts[i + 1])];
        if (!child) return { itemDefaults: () => ({}) };
        return findListField(child, parts.slice(i + 2).join('.'));
      }
      data = data ? data[part] : null;
      fields = found.itemFields || [];
    }
    return found || { itemDefaults: () => ({}) };
  }

  // ─── Mount / unmount ────────────────────────────────────────────────────

  async function mount(container, options = {}) {
    root = container;
    state = freshState();
    root.innerHTML = '<div class="bb-empty">Loading Bio Builder…</div>';
    await loadLists();
    bindEvents();
    let initial = options.projectId || null;
    if (!initial) {
      try { initial = localStorage.getItem('anansi_bio_builder_last_project'); } catch (e) {}
    }
    if (!initial && window.ProjectAssembler?.getActiveProjectId) {
      initial = window.ProjectAssembler.getActiveProjectId();
    }
    if (!initial || !state.projects.some(p => p.id === initial)) {
      initial = state.projects[0]?.id || null;
    }
    if (initial) await selectProject(initial);
    else render();
  }

  async function unmount() {
    await flushAutosave();
    releaseSampler();
    clearTimeout(undoTimer);
    root = null;
    state = null;
  }

  window.BioBuilderTab = { mount, unmount, isMounted: () => !!root };
})();
