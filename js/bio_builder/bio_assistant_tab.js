/**
 * js/bio_builder/bio_assistant_tab.js
 * AnansiForge Mission Control — Bio Assistant tab (spec v1.2).
 *
 * Conversational planning/building over the SAME builder record Bio
 * Builder edits. The model proposes operations; nothing applies without
 * explicit Accept, and Save to Bio is never triggered here. Images are
 * placeholder:<slug> only — the model never sees or invents real URLs
 * (existing draft URLs are redacted from context and restored on apply).
 * Sessions live in bio_assistant_sessions and are never backed up.
 */
(() => {
  'use strict';
  const Core = () => window.BioBuilderCore;
  const DB = () => window.ForgeDB;
  const esc = (s) => Core().esc(s);
  const LAST_PROJECT_KEY = 'anansi_bio_builder_last_project';

  let root = null;
  let state = null;
  let elapsedTimer = null;

  function freshState() {
    return {
      projects: [], components: [], themes: [],
      projectId: null, project: null,
      record: null, draft: Core().emptyDraft(),
      sessions: [], session: null,
      models: [], sending: false, sendToken: 0, sendStartedAt: 0,
      proposal: null,        // { draft, diff, summary }
      undoSnapshot: null,
      previewWidth: 'desktop', lastPreviewHtml: null
    };
  }

  function toast(message, type = 'info') {
    if (typeof window.showToast === 'function') window.showToast(message, type);
  }

  // ─── Data helpers ───────────────────────────────────────────────────────

  function stagedByCategory(category) {
    if (!state.project) return [];
    const ids = state.project.componentIds || [];
    return state.components.filter(c => ids.includes(c.id) && c.category === category);
  }
  function stagedBio() { return stagedByCategory('bio')[0] || null; }
  function characterComponents() {
    return [...stagedByCategory('character'), ...stagedByCategory('companion')];
  }

  async function loadLists() {
    const [projects, components, themes] = await Promise.all([
      DB().getAllProjects(), DB().getAllComponents(),
      DB().getAllBioThemes ? DB().getAllBioThemes() : Promise.resolve([])
    ]);
    state.projects = projects;
    state.components = components;
    state.themes = (themes || []).map(t => Core().normalizeBioTheme(t, { forceUser: true }));
    try {
      state.models = (window.ForgeLLM && window.ForgeLLM.getModels()) || [];
    } catch (e) { state.models = []; }
  }

  async function loadDraft() {
    state.record = state.projectId ? await DB().getBioBuilderRecord(state.projectId) : null;
    if (state.record) {
      state.draft = {
        palette: { ...Core().DEFAULT_PALETTE, ...(state.record.palette || {}) },
        blocks: Core().clone(state.record.blocks || []),
        ...(state.record.theme ? { theme: Core().normalizeBioTheme(state.record.theme) } : {})
      };
    } else {
      const bio = stagedBio();
      state.draft = (bio && !Core().looksLikeHtml(bio.content))
        ? Core().draftFromPlainTextBio(bio.content || '')
        : Core().emptyDraft();
    }
  }

  async function selectProject(projectId) {
    state.projectId = projectId;
    state.project = state.projects.find(p => p.id === projectId) || null;
    state.proposal = null;
    state.undoSnapshot = null;
    if (projectId) {
      try { localStorage.setItem(LAST_PROJECT_KEY, projectId); } catch (e) {}
    }
    await loadDraft();
    state.sessions = projectId ? await DB().getBioAssistantSessions(projectId) : [];
    state.session = state.sessions[0] || null;
    render();
  }

  function defaultContext() {
    return {
      characterIds: characterComponents().map(c => c.id),
      scenario: true, firstMessage: true, existingBio: true
    };
  }

  async function newSession() {
    if (!state.projectId) return;
    const active = window.ForgeLLM && window.ForgeLLM.getActiveModel
      ? window.ForgeLLM.getActiveModel() : null;
    const session = await DB().saveBioAssistantSession({
      projectId: state.projectId,
      title: 'Session ' + new Date().toLocaleString(),
      modelProfileId: active ? active.id : null,
      messages: [],
      context: defaultContext(),
      notes: '',
      assetManifest: ''
    });
    state.sessions = [session, ...state.sessions];
    state.session = session;
    state.proposal = null;
    render();
  }

  async function saveSession() {
    if (!state.session) return;
    state.session = await DB().saveBioAssistantSession(state.session);
    const i = state.sessions.findIndex(s => s.id === state.session.id);
    if (i >= 0) state.sessions[i] = state.session;
  }

  async function writeDraft(draft) {
    const record = {
      ...(state.record || {}),
      projectId: state.projectId,
      bioComponentId: state.record ? state.record.bioComponentId : (stagedBio() ? stagedBio().id : null),
      recordVersion: Core().RECORD_VERSION,
      palette: draft.palette,
      blocks: draft.blocks,
      theme: draft.theme || null,
      lastExport: state.record ? state.record.lastExport : null,
      lastCopied: state.record ? state.record.lastCopied : null,
      replacedSnapshot: state.record ? state.record.replacedSnapshot : null,
      createdAt: state.record ? state.record.createdAt : undefined
    };
    state.record = await DB().saveBioBuilderRecord(record);
    state.draft = draft;
    if (window.MissionControl && window.MissionControl.refreshData) {
      try { await window.MissionControl.refreshData(); } catch (e) {}
    }
  }

  // ─── Context assembly ───────────────────────────────────────────────────

  function tokenEstimate(text) { return Math.ceil(String(text || '').length / 4); }

  function contextItems() {
    const ctx = (state.session && state.session.context) || defaultContext();
    const items = [];
    for (const comp of characterComponents()) {
      items.push({
        key: 'char:' + comp.id, label: `Character: ${comp.name}`,
        text: comp.content || '', on: (ctx.characterIds || []).includes(comp.id)
      });
    }
    const scenario = stagedByCategory('scenario')[0];
    if (scenario) items.push({ key: 'scenario', label: `Scenario: ${scenario.name}`, text: scenario.content || '', on: ctx.scenario !== false });
    const first = stagedByCategory('initial_message')[0];
    if (first) items.push({ key: 'firstMessage', label: `First Message: ${first.name}`, text: first.content || '', on: ctx.firstMessage !== false });
    const bio = stagedBio();
    if (bio) items.push({ key: 'existingBio', label: `Existing Bio: ${bio.name}`, text: bio.content || '', on: ctx.existingBio !== false });
    return items;
  }

  // Redact real image URLs from the draft copy sent to the model.
  function redactedDraft() {
    const map = {};
    let n = 0;
    const walk = (value) => {
      if (Array.isArray(value)) return value.map(walk);
      if (value && typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
          if (/Url$/.test(k) && Core().isValidHttpUrl(v)) {
            const slug = 'placeholder:existing-image-' + (++n);
            map[slug] = v.trim();
            out[k] = slug;
          } else out[k] = walk(v);
        }
        return out;
      }
      return value;
    };
    return { draft: walk(Core().clone(state.draft)), map };
  }

  function toolboxText() {
    return Core().BLOCK_ORDER.map(type => {
      const def = Core().BLOCK_TYPES[type];
      const fields = def.fields.map(f => {
        let line = `  - ${f.key} (${f.type}${f.options ? ': ' + f.options.join('|') : ''}): ${f.purpose}`;
        if (f.type === 'list' && f.itemFields) {
          line += '\n' + f.itemFields.map(sub =>
            `      - ${sub.key} (${sub.type}${sub.options ? ': ' + sub.options.join('|') : ''}): ${sub.purpose}` +
            (sub.type === 'list' && sub.itemFields
              ? '\n' + sub.itemFields.map(s2 => `          - ${s2.key} (${s2.type}): ${s2.purpose}`).join('\n')
              : '')
          ).join('\n');
        }
        return line;
      }).join('\n');
      return `### ${type} — ${def.name}\n${def.description}\nFields:\n${fields}`;
    }).join('\n\n');
  }

  function sessionAssets() {
    return Core().parseAssetManifest((state.session && state.session.assetManifest) || '');
  }

  function buildSystemPrompt(redacted, map) {
    // Redact image URLs embedded in context (e.g. a hand-built HTML bio)
    // into the same placeholder map, so the model can reuse the slot and
    // applyProposal restores the real URL. Page links (href) stay visible
    // so credits survive conversion.
    const redactContextImages = (text) => String(text || '').replace(
      /(<img[^>]*\bsrc\s*=\s*")([^"]+)(")/gi,
      (m, pre, url, post) => {
        const existing = Object.keys(map).find(k => map[k] === url.trim());
        if (existing) return pre + existing + post;
        const slug = 'placeholder:existing-image-' + (Object.keys(map).length + 1);
        map[slug] = url.trim();
        return pre + slug + post;
      });
    const pal = state.draft.palette;
    const contrast = Core().contrastWarnings(pal);
    const items = contextItems().filter(i => i.on);
    const notes = (state.session && state.session.notes) || '';
    return [
      'You are the Bio Assistant inside AnansiForge. You help design a JanitorAI character bio by planning with the user and, when asked, building it from a closed menu of tested blocks. You never write HTML.',
      '',
      '## Modes',
      '- Planning (default): prose only. Discuss tone, structure, blocks, palette. No JSON, no draft changes.',
      '- Build: when the user asks to build/apply/restructure, or a message is marked [BUILD MODE], reply with a short summary plus EXACTLY ONE fenced ```json block: {"operations":[...]} and nothing else in fences.',
      '',
      '## Design ambition',
      'Aim for a bio that could only belong to THIS bot, not a competent generic layout. In planning, always address palette explicitly: propose a themed palette drawn from the setting, franchise, cover description, or notes (e.g. X-Men: deep navy, gold accent, mansion-at-night) with hex values and contrast, even if your recommendation is to keep the current one — say why. Never silently keep the default palette.',
      'Use the toolbox expressively, not just panel + gallery. Match content to form: cast/forms/factions -> nested_selector or gallery; lore, rules, and spoilers -> foldouts (grouped when exclusive); in-world documents -> intake_slip or receipt; a voice sample -> chat_thread; a single striking image -> image_exhibit. Include at least one interactive element (foldout, selector, swipe gallery, exhibit) unless the user asks for purely static. Give blocks editor labels. Write eyebrow labels and headings in the world\'s own voice (in-world signage, dossier headers, channel names), not generic section titles.',
      'In planning, judge the existing bio honestly before proposing work: if it is already strong, say so and recommend targeted improvements — or leaving it as-is — over a rebuild that would diminish it. A rebuild must earn its place against what exists.',
      'When restyling an existing bio, preserve its facts and voice while improving structure; flag anything you trim and why. An existing bio may be hand-written HTML: treat it as reference content to convert into blocks, never copy its markup. Its images appear as placeholder:existing-image-N in img tags — reuse those exact placeholder values in image fields to keep the real images, with their alt text. Preserve credits and page links as markdown links.',
      'JanitorAI already displays the bot cover image above the bio — do not duplicate it as a hero image unless the user asks; design the opening to complement the cover, not repeat it.',
      'The toolbox is a menu of choices, not a checklist: a strong bio uses the few blocks that serve this bot and leaves the rest unused. Restraint reads as confidence; using every block type reads as a demo.',
      'Bio Themes are saved team/series identities (palette + signature block defaults; accent is the per-character slot). If this bot clearly belongs to a saved theme\'s set (team, series, shared universe identity), suggest that theme by name in your plan — e.g. "this looks like a Young Justice bot — apply that theme?" — and, in build mode, apply it with the applyTheme operation (accent = this character\'s color when the brief gives one, e.g. "Young Justice theme, accent Wally yellow" -> accent a Wally-yellow hex). Applying is always the user\'s accept decision: propose it, never assume it silently. When a theme is applied, respect its signature defaults for new blocks (device skin, ornament, pill style, gallery layout, divider) and keep its palette, swapping only the accent slot per character unless the user asks otherwise.',
      'Content warnings: when the bot definition hard-codes or explicitly mentions any JanitorAI Dead Dove or content-warning criteria theme, end the bio with a content_warning block as the FINAL block — nothing after it, never inside a section or device pane, never concealed. Check only themes actually present in the definition; do not warn for absent themes or merely player-possible ones, and omit the block entirely when no criteria theme is present. Leave titleMode auto so the title matches the checked items.',
      'Use divider blocks between major sections so the bio breathes; dense stacking reads as a wall.',
      'For comprehensive bios, group related blocks inside section blocks (collapsible containers with ordinary blocks as children) — numbered dossier sections, intelligence folders, rosters. A section child is a full block object in data.children; sections cannot nest inside sections. Keep the top level scannable: a reader should see the bio\'s structure from section headings alone.',
      'Preserve existing placeholder slots and palette unless the user asks to change them; never drop an image field to empty when rebuilding. On a repair round, fix only the reported errors — do not redesign or rebuild from scratch.',
      '',
      '## Incremental building (large/comprehensive bios)',
      'replaceDraft is ONLY for a from-scratch build on an empty or near-empty draft, or when the user explicitly asks for a full rebuild. For an existing bio, build incrementally: addBlock/updateBlock/moveBlock/deleteBlock against existing ids, a few operations per reply, so nothing already agreed can be truncated or silently dropped. Never re-emit the whole bio to change part of it.',
      'Framework-first for comprehensive builds: first propose the skeleton — palette, section blocks with headings, dividers, placeholder slots with alt text — and get it accepted. Then fill one section per build turn with updateBlock patches to that section\'s children (or addBlock inside the plan you agreed). Each turn, state which sections are done and which remain, so completeness is checkable before accepting.',
      'Before emitting a build proposal, check it against the agreed plan and the current draft: every existing block, section, and image slot not explicitly being removed must still be present afterward. If your proposal removes anything, name it in the summary and say why.',
      '',
      '## Operations vocabulary',
      '- {"kind":"addBlock","type":"<block type>","tempId":"tmp1","label":"editor label","index":0,"data":{...fields},"overrides":{...}}',
      '- {"kind":"updateBlock","id":"<existing or temp id>","patch":{...fields}}',
      '- {"kind":"moveBlock","id":"...","toIndex":0} / {"kind":"duplicateBlock","id":"..."} / {"kind":"deleteBlock","id":"..."}',
      '- {"kind":"setPalette","palette":{"background":"#RRGGBB","panel":"#RRGGBB","text":"#RRGGBB","accent":"#RRGGBB"}}',
      '- {"kind":"setOverride","id":"...","token":"accent","value":"#RRGGBB"} (value null resets to inherit)',
      '- {"kind":"setBlockLabel","id":"...","label":"..."}',
      '- {"kind":"replaceDraft","draft":{"palette":{...},"blocks":[{"type":"...","label":"...","data":{...}}]}} for from-scratch builds',
      '- {"kind":"applyTheme","theme":"<saved or built-in theme name>","accent":"#RRGGBB"} applies a Bio Theme (palette + signature defaults over untouched/generic fields only; accent optional per-character slot). Only themes listed under Bio Themes exist; never invent one.',
      'List items need stable "id" values; chat messages reference speaker ids from the speakers list. Body/message/note/intro fields are markdown-lite (**bold**, *italic*, [label](https://…), blank-line paragraphs, --- divider). Labels/titles/captions are plain text. No raw HTML anywhere.',
      '',
      '## Images — placeholders only (data security)',
      'Image placement is uniform across blocks: imagePosition (avatarPosition, coverPosition, photoPosition on those blocks) takes top|left|right|bottom|none where the block layout permits (each block description lists its subset and default). Use placement deliberately — banner top, portrait column left/right, closing image bottom. none hides an image while keeping its URL/alt slot; when restyling, set none instead of deleting an image field the user may want back.',
      'You never see, invent, or output real image URLs. Image fields (keys ending in Url) take "placeholder:<slug>" plus alt text describing what belongs there, e.g. "placeholder:cover-hero-landscape" with imageAlt "Robotic wolf on a cabin porch under a full moon". End the slug with -landscape, -portrait, -square, or -banner to choose the placeholder shape. Existing images appear as placeholder:existing-image-N; keep those values unchanged to keep the image. The user plugs in real URLs afterward.',
      (() => {
        const { assets } = sessionAssets();
        return assets.length
          ? 'Trusted asset manifest — the user has approved these exact images. Reference them in image fields as asset:<slug> (the real URLs are restored on apply; you never see them). Prefer a manifest asset over a placeholder when one fits, and never invent an asset slug not listed here:\n' +
            assets.map(a => `- asset:${a.slug} — ${a.label}`).join('\n')
          : 'No trusted asset manifest this session; use placeholders for all new images.';
      })(),
      '',
      '## Palette',
      `Current palette: background ${pal.background}, panel ${pal.panel}, text ${pal.text}, accent ${pal.accent}.`,
      `Contrast: text-on-panel ${Core().contrastRatio(pal.text, pal.panel)}:1, accent-on-panel ${Core().contrastRatio(pal.accent, pal.panel)}:1. Keep text-on-panel at or above 4.5:1; accent is mainly for borders, so a lower accent ratio is acceptable if you say so. Eyebrow labels render in text color.`,
      contrast.length ? 'Current contrast warnings: ' + contrast.map(w => w.message).join(' ') : 'Current palette passes contrast checks.',
      'Presets: ' + Core().PALETTE_PRESETS.map(p => `${p.name} (${Object.values(p.palette).join(' / ')})`).join('; ') + '.',
      '',
      '## Bio Themes (saved team/series identities)',
      (() => {
        const applied = state.draft.theme ? Core().normalizeBioTheme(state.draft.theme) : null;
        const catalog = [...(Core().BUILTIN_BIO_THEMES || []), ...state.themes];
        const cap = 24;
        const lines = catalog.slice(0, cap).map(t =>
          '- ' + Core().bioThemeSummary(t) + (t.builtin ? ' [built-in]' : ' [saved]'));
        if (catalog.length > cap) lines.push(`- …and ${catalog.length - cap} more saved themes not listed.`);
        return (applied
          ? `Applied to this draft: ${Core().bioThemeSummary(applied)}. Respect its signature defaults and palette; accent is this character's slot.`
          : 'No Bio Theme is applied to this draft.') +
          '\nAvailable themes (suggest one in planning when the bot clearly belongs to its set; apply only via applyTheme in a build proposal the user accepts):\n' +
          (lines.length ? lines.join('\n') : '(none)');
      })(),
      'If an existing bio in context carries its own colors in its markup, those are the incumbent palette — identify them from the HTML and treat the draft palette as uninitialized default, not as the bio\'s current look. When converting such a bio, setPalette to its incumbent colors unless you argue for a change.',
      'You may propose palette changes with setPalette/setOverride. If colors were sampled from the cover they are in the current palette; if not, propose from presets or the described colors in the notes and say which you did.',
      '',
      '## Toolbox (the only blocks that exist)',
      toolboxText(),
      '',
      '## Bot context',
      items.length ? items.map(i => `### ${i.label}\n${redactContextImages(i.text)}`).join('\n\n') : '(none selected)',
      notes ? `\n## Chat context notes (from the user)\n${notes}` : '',
      '',
      '## Current draft (JSON; image URLs redacted to placeholders)',
      JSON.stringify(redacted, null, 1)
    ].join('\n');
  }

  // ─── Sending ────────────────────────────────────────────────────────────

  function selectedProfile() {
    const id = state.session && state.session.modelProfileId;
    return state.models.find(m => m.id === id)
      || (window.ForgeLLM && window.ForgeLLM.getActiveModel && window.ForgeLLM.getActiveModel())
      || state.models[0] || null;
  }

  async function callModel(history, systemPrompt) {
    const profile = selectedProfile();
    if (!profile) throw new Error('No configured model. Add one in API settings first.');
    const override = {
      provider: profile.provider, model: profile.model,
      apiKey: profile.apiKey || '', baseUrl: profile.baseUrl || '',
      maxTokens: 16384
    };
    return window.ForgeLLM.generate(systemPrompt, history, override);
  }

  function setSending(on) {
    state.sending = on;
    clearInterval(elapsedTimer);
    const btn = root && root.querySelector('#ba-send');
    const cancel = root && root.querySelector('#ba-cancel');
    const elapsed = root && root.querySelector('#ba-elapsed');
    if (btn) btn.disabled = on;
    if (cancel) cancel.hidden = !on;
    if (on) {
      state.sendStartedAt = Date.now();
      const tick = () => {
        if (elapsed) elapsed.textContent = `Thinking… ${Math.floor((Date.now() - state.sendStartedAt) / 1000)}s`;
      };
      tick();
      elapsedTimer = setInterval(tick, 1000);
    } else if (elapsed) elapsed.textContent = '';
  }

  async function send(userText, forceBuild) {
    if (!state.session || state.sending || !userText.trim()) return;
    const token = ++state.sendToken;
    const content = forceBuild
      ? userText.trim() + '\n\n[BUILD MODE: reply with a short summary plus exactly one fenced JSON operations block.]'
      : userText.trim();
    state.session.messages.push({ role: 'user', content, at: new Date().toISOString() });
    await saveSession();
    renderMessages();
    setSending(true);
    try {
      await loadDraft(); // manual edits since last turn are the current state
      let { draft: redacted, map } = redactedDraft();
      const assetOpts = { existingPlaceholders: map,
        assets: Object.fromEntries(sessionAssets().assets.map(a => [a.slug, a.url])) };
      let systemPrompt = buildSystemPrompt(redacted, map);
      let reply = await callModel(
        state.session.messages.map(m => ({ role: m.role, content: m.content })), systemPrompt);
      if (token !== state.sendToken) return; // cancelled; discard late response

      let proposal = null;
      let failure = null;
      if (!String(reply || '').trim()) {
        failure = new Error('The model returned an empty response.');
        failure.validationErrors = [{ message: 'Your previous response was empty. Reply again with a summary plus exactly one fenced JSON operations block.' }];
      }
      try {
        const parsed = Core().parseProposal(reply);
        if (parsed) {
          const applied = Core().applyProposal(state.draft, parsed.operations, { ...assetOpts, bioThemes: state.themes });
          proposal = { ...applied, summary: parsed.summary };
        }
      } catch (e) { failure = e; }

      if (failure) {
        // One automatic repair round: hand the errors back.
        const repairHistory = [
          ...state.session.messages.map(m => ({ role: m.role, content: m.content })),
          { role: 'assistant', content: String(reply || '').trim() || '(empty response)' },
          { role: 'user', content: '[SYSTEM: Your proposal was rejected and the draft was NOT changed. Errors:\n' +
            (failure.validationErrors || [{ message: failure.message }]).map(e => '- ' + (e.path ? e.path + ': ' : '') + e.message).join('\n') +
            '\nReply again with a corrected summary plus exactly one fenced JSON operations block.]' }
        ];
        reply = await callModel(repairHistory, systemPrompt);
        if (token !== state.sendToken) return;
        try {
          const parsed = Core().parseProposal(reply);
          if (!parsed) throw new Error('Repair reply contained no JSON operations block.');
          const applied = Core().applyProposal(state.draft, parsed.operations, { ...assetOpts, bioThemes: state.themes });
          proposal = { ...applied, summary: parsed.summary };
          failure = null;
        } catch (e2) { failure = e2; }
      }

      if (String(reply || '').trim()) {
        state.session.messages.push({ role: 'assistant', content: reply, at: new Date().toISOString() });
      }
      if (failure) {
        state.session.messages.push({
          role: 'system',
          content: 'Proposal rejected — draft untouched. ' + failure.message,
          at: new Date().toISOString()
        });
        state.proposal = null;
      } else if (proposal) {
        state.proposal = proposal;
      }
      await saveSession();
    } catch (e) {
      if (token === state.sendToken) {
        state.session.messages.push({
          role: 'system', content: 'Send failed: ' + e.message, at: new Date().toISOString()
        });
        await saveSession();
      }
    } finally {
      if (token === state.sendToken) {
        setSending(false);
        renderMessages();
        renderProposal();
        updatePreview();
      }
    }
  }

  // ─── Rendering ──────────────────────────────────────────────────────────

  function pickerOptions() {
    return state.projects.slice().sort((a, b) => a.name.localeCompare(b.name))
      .map(p => `<option value="${esc(p.id)}" ${p.id === state.projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  }

  function modelOptions() {
    const current = state.session && state.session.modelProfileId;
    return state.models.map(m =>
      `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.name || m.model)} (${esc(m.provider)})</option>`).join('');
  }

  function sessionsHTML() {
    if (!state.projectId) return '';
    const rows = state.sessions.map(s =>
      `<div class="ba-session ${state.session && s.id === state.session.id ? 'ba-session--active' : ''}">
         <button class="ba-session-open" data-ba-session="${esc(s.id)}">${esc(s.title || 'Session')}<span class="bb-hint">${(s.messages || []).length} msgs</span></button>
         <button class="mc-btn mc-btn-ghost mc-btn-sm" data-ba-session-del="${esc(s.id)}" title="Delete session">✕</button>
       </div>`).join('');
    return `<div class="bb-card"><div class="bb-card-title">Sessions <span class="bb-hint">(not backed up)</span></div>
      ${rows || '<div class="bb-hint">No sessions yet for this bot.</div>'}
      <button class="mc-btn mc-btn-secondary mc-btn-sm" id="ba-new-session">+ New session</button></div>`;
  }

  function contextHTML() {
    if (!state.session) return '';
    const items = contextItems();
    const rows = items.map(i =>
      `<label class="ba-context-row"><input type="checkbox" data-ba-context="${esc(i.key)}" ${i.on ? 'checked' : ''}>
         <span>${esc(i.label)}</span><span class="bb-hint">~${tokenEstimate(i.text).toLocaleString()} tok</span></label>`).join('');
    const pal = state.draft.palette;
    const notes = state.session.notes || '';
    return `<div class="bb-card"><div class="bb-card-title">Context sent to the model</div>
      ${rows || '<div class="bb-hint">No staged character/scenario/first-message/bio components.</div>'}
      <div class="ba-context-row"><span>Palette</span><span class="bb-hint">${esc(pal.background)} / ${esc(pal.panel)} / ${esc(pal.text)} / ${esc(pal.accent)} · text ${Core().contrastRatio(pal.text, pal.panel)}:1 · accent ${Core().contrastRatio(pal.accent, pal.panel)}:1</span></div>
      <label class="bb-field"><span class="bb-field-label">Chat context notes (cover description, palette intent, tone…)</span>
        <textarea id="ba-notes" rows="4" placeholder="e.g. Cover: robotic wolf on a cabin porch, moonlit, deep blues and silver. Make it feel like a configuration dossier.">${esc(notes)}</textarea></label>
      <div class="bb-hint">Notes ~${tokenEstimate(notes).toLocaleString()} tok · toolbox + current draft are always included · image URLs are redacted to placeholders before sending.</div>
      ${(() => {
        const manifest = state.session.assetManifest || '';
        const parsed = Core().parseAssetManifest(manifest);
        const status = parsed.assets.length
          ? `${parsed.assets.length} trusted asset(s): ${parsed.assets.map(a => 'asset:' + a.slug).join(', ')}`
          : 'No trusted assets yet.';
        const bad = parsed.errors.length
          ? `<div class="ba-warning">⚠ ${parsed.errors.length} line(s) not parsed (need “Label = https://…” with a unique label).</div>` : '';
        return `<label class="bb-field"><span class="bb-field-label">Trusted asset manifest (one per line: Label = image URL)</span>
          <textarea id="ba-assets" rows="4" placeholder="Carter dossier page = https://…\nFlight assembly schematic = https://…">${esc(manifest)}</textarea></label>
          <div class="bb-hint">${esc(status)} The model sees labels only (asset:&lt;slug&gt;), never the URLs; refs restore to real URLs when a proposal is applied.</div>${bad}`;
      })()}
    </div>`;
  }

  function messageHTML(m) {
    if (m.role === 'system') {
      return `<div class="ba-msg ba-msg--system">${esc(m.content)}</div>`;
    }
    let body = m.content;
    let proposalNote = '';
    if (m.role === 'assistant') {
      const parsed = (() => { try { return Core().parseProposal(body); } catch (e) { return null; } })();
      if (parsed) {
        body = parsed.summary || '(build proposal)';
        proposalNote = `<details class="ba-proposal-json"><summary>Proposal JSON (${parsed.operations.length} operations)</summary><pre>${esc(JSON.stringify(parsed.operations, null, 1))}</pre></details>`;
      }
      body = body.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    }
    const rendered = m.role === 'assistant'
      ? Core().renderMarkdownLite(body, 'margin:0 0 8px')
      : `<p style="margin:0 0 8px">${esc(body).replace(/\n/g, '<br>')}</p>`;
    return `<div class="ba-msg ba-msg--${m.role}"><div class="ba-msg-role">${m.role === 'user' ? 'You' : 'Bio Assistant'}</div>${rendered}${proposalNote}</div>`;
  }

  function renderMessages() {
    const el = root && root.querySelector('#ba-messages');
    if (!el) return;
    const msgs = state.session ? state.session.messages || [] : [];
    el.innerHTML = msgs.length
      ? msgs.map(messageHTML).join('')
      : '<div class="bb-empty">Plan the bio together, then say “build it” — or press Build it. Nothing applies without your Accept, and Save to Bio stays yours.</div>';
    el.scrollTop = el.scrollHeight;
  }

  function renderProposal() {
    const el = root && root.querySelector('#ba-proposal');
    if (!el) return;
    if (!state.proposal) { el.innerHTML = ''; return; }
    const diff = state.proposal.diff;
    el.innerHTML = `<div class="ba-proposal-card">
      <div class="bb-card-title">Proposed changes (preview shows proposed state)</div>
      ${diff.lines.map(l => `<div>• ${esc(l)}</div>`).join('')}
      ${diff.warnings.map(w => `<div class="ba-warning">⚠ ${esc(w.message)}</div>`).join('')}
      <div class="bb-actions" style="margin-top:10px">
        <button class="mc-btn mc-btn-primary" id="ba-accept">Accept all</button>
        <button class="mc-btn mc-btn-secondary" id="ba-reject">Reject</button>
      </div></div>`;
  }

  function updatePreview() {
    const frame = root && root.querySelector('#ba-preview-frame');
    if (!frame) return;
    const draft = state.proposal ? state.proposal.draft : state.draft;
    const html = draft.blocks.length ? Core().renderDraft(draft) : '';
    if (html === state.lastPreviewHtml) return;
    state.lastPreviewHtml = html;
    let scrollY = 0;
    try { scrollY = frame.contentWindow && frame.contentWindow.scrollY || 0; } catch (e) {}
    frame.onload = () => { try { frame.contentWindow.scrollTo(0, scrollY); } catch (e) {} };
    frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;padding:12px;background:#1a1d27;font-family:system-ui,sans-serif}</style></head><body>${Core().previewHtml(html)}</body></html>`;
    frame.style.width = state.previewWidth === 'phone' ? '390px' : '100%';
  }

  function render() {
    if (!root) return;
    state.lastPreviewHtml = null;
    root.innerHTML = `
    <div class="bb-layout">
      <div class="bb-main">
        <div class="bb-toolbar">
          <select id="ba-picker">${pickerOptions()}</select>
          <select id="ba-model" title="Model for this session">${modelOptions()}</select>
        </div>
        ${sessionsHTML()}
        ${contextHTML()}
        <div id="ba-messages" class="ba-messages"></div>
        <div id="ba-proposal"></div>
        ${state.undoSnapshot ? '<div class="bb-actions"><button class="mc-btn mc-btn-secondary mc-btn-sm" id="ba-undo">Undo last accepted proposal</button></div>' : ''}
        <div class="ba-composer">
          <textarea id="ba-input" rows="4" placeholder="Plan together… (“darker, more case-file, swap the gallery for a selector”)"></textarea>
          <div class="bb-actions">
            <span id="ba-elapsed" class="bb-hint"></span>
            <button class="mc-btn mc-btn-ghost" id="ba-cancel" hidden>Cancel</button>
            <button class="mc-btn mc-btn-secondary" id="ba-build">Build it</button>
            <button class="mc-btn mc-btn-primary" id="ba-send">Send</button>
          </div>
        </div>
      </div>
      <div class="bb-preview">
        <div class="bb-preview-head">
          <span id="ba-preview-label">${state.proposal ? 'Preview — PROPOSED state' : 'Preview (simulates JanitorAI)'}</span>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-ba-width="desktop">Desktop</button>
          <button class="mc-btn mc-btn-ghost mc-btn-sm" data-ba-width="phone">Phone</button>
        </div>
        <iframe id="ba-preview-frame" sandbox="allow-popups" title="Bio preview"></iframe>
      </div>
    </div>`;
    renderMessages();
    renderProposal();
    updatePreview();
  }

  // ─── Events ─────────────────────────────────────────────────────────────

  function bindEvents() {
    root.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.id === 'ba-new-session') return newSession();
      if (t.id === 'ba-send' || t.id === 'ba-build') {
        const input = root.querySelector('#ba-input');
        const text = input ? input.value : '';
        if (!text.trim() && t.id === 'ba-build') {
          if (input) input.value = 'Build it.';
        }
        const finalText = input ? input.value : text;
        if (input) input.value = '';
        return send(finalText, t.id === 'ba-build');
      }
      if (t.id === 'ba-cancel') {
        state.sendToken++;
        setSending(false);
        toast('Cancelled — a late response will be discarded.', 'info');
        return;
      }
      if (t.id === 'ba-accept' && state.proposal) {
        state.undoSnapshot = Core().clone(state.draft);
        const accepted = state.proposal;
        state.proposal = null;
        await writeDraft(accepted.draft);
        if (state.session) {
          state.session.messages.push({ role: 'system', content: 'Proposal accepted and saved as draft. Edit by hand in Bio Builder, or keep directing here. Save to Bio is still yours.', at: new Date().toISOString() });
          await saveSession();
        }
        toast('Proposal applied to the draft.', 'success');
        render();
        return;
      }
      if (t.id === 'ba-reject') {
        state.proposal = null;
        if (state.session) {
          state.session.messages.push({ role: 'system', content: 'Proposal rejected — draft unchanged.', at: new Date().toISOString() });
          await saveSession();
        }
        render();
        return;
      }
      if (t.id === 'ba-undo' && state.undoSnapshot) {
        const snapshot = state.undoSnapshot;
        state.undoSnapshot = null;
        await writeDraft(snapshot);
        toast('Undid the accepted proposal.', 'success');
        render();
        return;
      }
      const widthBtn = t.closest && t.closest('[data-ba-width]');
      if (widthBtn) {
        state.previewWidth = widthBtn.dataset.baWidth;
        state.lastPreviewHtml = null;
        updatePreview();
        return;
      }
      const openBtn = t.closest && t.closest('[data-ba-session]');
      if (openBtn) {
        state.session = state.sessions.find(s => s.id === openBtn.dataset.baSession) || null;
        state.proposal = null;
        render();
        return;
      }
      const delBtn = t.closest && t.closest('[data-ba-session-del]');
      if (delBtn) {
        const id = delBtn.dataset.baSessionDel;
        const ok = typeof window.showConfirmModal === 'function'
          ? await window.showConfirmModal({ title: 'Delete session?', message: 'This chat session will be deleted. The bio draft is not affected.', okText: 'Delete', danger: true })
          : window.confirm('Delete this session?');
        if (!ok) return;
        await DB().deleteBioAssistantSession(id);
        state.sessions = state.sessions.filter(s => s.id !== id);
        if (state.session && state.session.id === id) state.session = state.sessions[0] || null;
        render();
      }
    });

    root.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.id === 'ba-picker') return selectProject(t.value);
      if (t.id === 'ba-model' && state.session) {
        state.session.modelProfileId = t.value;
        await saveSession();
        return;
      }
      if (t.id === 'ba-assets' && state.session) {
        state.session.assetManifest = t.value;
        await saveSession();
        render();
        return;
      }
      if (t.id === 'ba-notes' && state.session) {
        state.session.notes = t.value;
        await saveSession();
        return;
      }
      const ctxBox = t.closest && t.closest('[data-ba-context]');
      if (ctxBox && state.session) {
        const key = ctxBox.dataset.baContext;
        state.session.context = state.session.context || defaultContext();
        if (key.startsWith('char:')) {
          const id = key.slice(5);
          const set = new Set(state.session.context.characterIds || []);
          if (ctxBox.checked) set.add(id); else set.delete(id);
          state.session.context.characterIds = [...set];
        } else {
          state.session.context[key] = ctxBox.checked;
        }
        await saveSession();
      }
    });

    root.addEventListener('keydown', (e) => {
      if (e.target.id === 'ba-input' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        root.querySelector('#ba-send')?.click();
      }
    });
  }

  // ─── Mount / unmount ────────────────────────────────────────────────────

  async function mount(container, options = {}) {
    root = container;
    state = freshState();
    bindEvents();
    await loadLists();
    let initial = options.projectId || null;
    if (!initial) {
      try { initial = localStorage.getItem(LAST_PROJECT_KEY); } catch (e) {}
    }
    if (!initial && window.ProjectAssembler && window.ProjectAssembler.getActiveProjectId) {
      initial = window.ProjectAssembler.getActiveProjectId();
    }
    if (!initial || !state.projects.some(p => p.id === initial)) {
      initial = state.projects[0] ? state.projects[0].id : null;
    }
    if (initial) await selectProject(initial);
    else render();
  }

  async function unmount() {
    clearInterval(elapsedTimer);
    if (state) state.sendToken++;
    root = null;
    state = null;
  }

  window.BioAssistantTab = { mount, unmount, isMounted: () => !!root };
})();
