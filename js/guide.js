/**
 * js/guide.js
 * AnansiForge Guide — Phase 1 showcase for new creators.
 *
 * "This is what AnansiForge can do for you."
 *
 * Two kinds of content live here, on purpose:
 *   - Written: the hook, the three promises, the first-bot path, and the
 *     concept summaries. Creator-to-creator, no marketing gloss.
 *   - Generated: every live demo and the entire block reference are
 *     rendered at runtime from the Bio Builder registry
 *     (window.BioBuilderCore). Add a block to the registry and it shows
 *     up in the reference with its fields and options — the guide cannot
 *     drift out of date on the parts that change fastest.
 *
 * Pure render functions + one mount() that wires the interactive demos.
 * Loadable in Node for tests (module.exports); pass a Core explicitly
 * there, in the browser it reads window.BioBuilderCore.
 * No external assets, fonts, or images: demos are text-only blocks.
 */
(() => {
  'use strict';

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function core(explicit) {
    if (explicit) return explicit;
    if (typeof window !== 'undefined' && window.BioBuilderCore) return window.BioBuilderCore;
    throw new Error('Guide: BioBuilderCore not available');
  }

  // Sample block: registry defaults with demo data merged over them, so
  // demos track schema changes instead of pinning a stale shape.
  function blk(Core, type, data) {
    const b = Core.newBlock(type);
    b.data = { ...b.data, ...(data || {}) };
    return b;
  }

  const SAMPLE_PALETTE = { background: '#17101F', panel: '#241733', text: '#F2EAF7', accent: '#B388FF' };
  const GALA_PALETTE = { background: '#0A0E1A', panel: '#161D2E', text: '#F0E8D8', accent: '#C9A84C' };

  function draft(Core, palette, blocks) {
    return { palette: { ...palette }, blocks };
  }

  // ─── Demo drafts (generic example content, no real bots) ─────────────

  function afterBioDraft(Core) {
    return draft(Core, SAMPLE_PALETTE, [
      blk(Core, 'alert_banner', { tone: 'warning', text: 'STATUS UPDATE: ABOUT TO DO SOMETHING INCREDIBLY STUPID', scroll: false }),
      blk(Core, 'text_panel', {
        eyebrow: 'APARTMENT 4B // LATE EVENING', heading: 'Mara Voss',
        body: 'You and Mara go way back. Childhood-level back — the friend who was always just *there*, constant as gravity.\n\nSo dropping by her place was obvious. Knock on the door, grab food, watch something terrible.\n\nYou were not prepared for what opened that door.',
        callout: false, imageUrl: '', imagePosition: 'none'
      }),
      blk(Core, 'tag_pills', {
        style: 'outline', alignment: 'center',
        pills: [
          { label: 'Slow Burn', icon: '🔥', link: '' },
          { label: 'Childhood Friends', icon: '', link: '' },
          { label: 'AnyPOV', icon: '', link: '' }
        ]
      }),
      blk(Core, 'ornament_divider', { preset: 'custom', center: '⚡', motif: '✧ · ✦ · ✧', frame: true }),
      blk(Core, 'stat_meters', {
        eyebrow: '', heading: 'Under the Hood', max: 10, imageUrl: '', imagePosition: 'none',
        stats: [
          { label: 'Ride-or-Die', value: 9, color: '#B388FF', note: 'Non-negotiable' },
          { label: 'Deflection', value: 9, color: '#9C7CFF', note: 'Olympic-tier' },
          { label: 'Bravery', value: 4, color: '#FF8A80', note: 'Currently MIA' },
          { label: 'Hope', value: 8, color: '#80CBC4', note: 'Against all evidence' }
        ]
      })
    ]);
  }

  function ornamentDraft(Core) {
    const picks = ['royal', 'gothic', 'nautical', 'sci-fi', 'floral', 'minimal'];
    const presets = (Core.ORNAMENT_PRESETS || []).filter(p => picks.includes(p.id));
    return draft(Core, GALA_PALETTE, presets.map(p =>
      blk(Core, 'ornament_divider', { preset: p.id, center: p.center, motif: p.motif, frame: p.frame !== false })));
  }

  const DEVICE_DEMO = {
    phone: {
      time: '11:45', place: 'Home', owner: "Mara's phone",
      apps: [
        ['✉', 'Messages', 'Draft · You ♡', 'A chat thread lives here — the conversation she never sent.'],
        ['✎', 'Diary', '3 entries', 'Foldouts inside foldouts. Excavation depth.'],
        ['❀', 'Photos', '16 images', 'A gallery, in the scroll pane, at phone scale.']
      ]
    },
    communicator: {
      time: 'T-04:12', place: 'All channels · Link secure', owner: 'Unit comms',
      apps: [
        ['◉', 'Ops', '2 unread', 'Channel traffic for the team.'],
        ['◎', 'Intel', 'new feed', 'What the team knows, and when they learned it.'],
        ['✚', 'Medbay', 'standby', 'Status, injuries, who is cleared.']
      ]
    },
    terminal: {
      time: '> READY', place: 'HOST // ARCHIVE-07', owner: 'guest@archive:~',
      apps: [
        ['▤', '/logs', '12 files', 'System logs, some of them redacted.'],
        ['✉', '/mail', '3 unread', 'Mail the character should not have kept.'],
        ['⚙', '/system', 'nominal', 'Diagnostics. Mostly nominal.']
      ]
    },
    grimoire: {
      time: 'Grimoire', place: 'Bound in ash & oak', owner: 'Property of —',
      apps: [
        ['❦', 'Chapters', 'p. 1', 'What the book teaches, in order.'],
        ['⚠', 'Warnings', 'read last', 'The chapter everyone reads first.'],
        ['✎', 'Marginalia', 'in her hand', 'Notes from a previous owner.']
      ]
    },
    case_file: {
      time: 'CASE FILE', place: 'Classification · Internal', owner: 'Subject: —',
      apps: [
        ['◉', 'Suspects', '3 persons', 'Who, and why them.'],
        ['▣', 'Evidence', '14 items', 'What was found, and what it proves.'],
        ['◷', 'Timeline', '2019–2026', 'When it happened, in the order it mattered.']
      ]
    }
  };

  function deviceDraft(Core, themeId) {
    const demo = DEVICE_DEMO[themeId] || DEVICE_DEMO.phone;
    const b = blk(Core, 'phone', {
      theme: themeId, themeApplied: themeId,
      time: demo.time, place: demo.place, owner: demo.owner,
      photoUrl: '', photoPosition: 'none',
      apps: demo.apps.map(([icon, name, badge, text]) => ({
        icon, name, badge, color: '#7A5AA8',
        children: [blk(Core, 'text_panel', { eyebrow: '', heading: '', body: text, callout: false, imageUrl: '', imagePosition: 'none' })]
      }))
    });
    return draft(Core, SAMPLE_PALETTE, [b]);
  }

  function selectorDraft(Core) {
    return draft(Core, GALA_PALETTE, [
      blk(Core, 'nested_selector', {
        eyebrow: 'ATTENDANCE', heading: "The Evening's Company", enlargeImages: false,
        items: [
          { name: 'The Household', subtitle: 'Family, Found and Otherwise', imageUrl: '', imagePosition: 'none',
            intro: 'Hosting the evening with varying degrees of enthusiasm.',
            readouts: [
              { label: 'The Host', body: 'Philanthropist. His commitment to the city extends far beyond the festivities.' },
              { label: 'The Butler', body: 'Keeps the manor running with impeccable grace and drier wit.' },
              { label: 'The Eldest', body: 'Charming company, and far more capable than his easy smile suggests.' }
            ] },
          { name: 'Notable Guests', subtitle: 'Invited, Invited-Adjacent, and Otherwise Present', imageUrl: '', imagePosition: 'none',
            intro: "The city's more distinctive personalities, each attending for their own reasons.",
            readouts: [
              { label: 'The Rival', body: 'Billionaire, genius, arguably the most intelligent person in the room. He would say so.' },
              { label: 'The Journalist', body: 'Asking difficult questions is both profession and pleasure.' },
              { label: 'The Occultist', body: "Somehow on the guest list. Don't ask about the hors d'oeuvres." }
            ] }
        ]
      })
    ]);
  }

  function factsDraft(Core) {
    return draft(Core, GALA_PALETTE, [
      blk(Core, 'vitals', {
        eyebrow: 'PARTICULARS', heading: 'The Evening', columns: 'auto',
        facts: [
          { label: 'Venue', value: 'The Manor, Gotham City' },
          { label: 'Dress Code', value: 'Black Tie' },
          { label: 'Format', value: 'Open-ended social sandbox' },
          { label: 'Tone', value: 'Elegant, conversational, character-driven' }
        ]
      }),
      blk(Core, 'timeline', {
        eyebrow: 'PREVIOUSLY', heading: 'How We Got Here',
        entries: [
          { marker: 'YEAR 01', title: 'The Meeting', body: 'Two strangers, one shared problem, no reason to trust each other.', imageUrl: '', imagePosition: 'none' },
          { marker: 'YEAR 03', title: 'The Falling-Out', body: 'The argument neither of them will admit started it.', imageUrl: '', imagePosition: 'none' },
          { marker: 'NOW', title: 'The Invitation', body: 'An envelope, no return address, and a date circled twice.', imageUrl: '', imagePosition: 'none' }
        ]
      })
    ]);
  }

  function galleryDraft(Core, layout) {
    const cards = [
      ['EXHIBIT A', 'Arrival', 'First scene'],
      ['EXHIBIT B', 'The Argument', 'Second scene'],
      ['EXHIBIT C', 'The Truce', 'Third scene'],
      ['EXHIBIT D', 'Departure', 'Final scene']
    ].map(([label, title, caption]) => ({ imageUrl: '', imageAlt: '', imageDecorative: true, imagePosition: 'none', label, title, caption }));
    return draft(Core, SAMPLE_PALETTE, [
      blk(Core, 'gallery', { heading: 'Exhibits', layout, aspect: 'landscape', cropPosition: 'center', enlargeImages: false, cards })
    ]);
  }

  function themeDemoDraft(Core, theme) {
    const base = draft(Core, Core.DEFAULT_PALETTE, [
      blk(Core, 'text_panel', {
        eyebrow: 'TEAM IDENTITY', heading: 'Same chrome, every character',
        body: 'Apply a theme and the palette plus signature defaults — ornament, device skin, pill style, gallery layout — follow the whole set. Swap the accent per character; the identity holds.',
        callout: false, imageUrl: '', imagePosition: 'none'
      }),
      blk(Core, 'tag_pills', {
        style: 'outline', alignment: 'center',
        pills: [{ label: 'Team Set', icon: '', link: '' }, { label: 'Accent = Character', icon: '', link: '' }]
      }),
      blk(Core, 'ornament_divider', { preset: 'minimal', center: '✦', motif: '· ✧ ·', frame: true })
    ]);
    return Core.applyBioThemeToDraft(base, theme);
  }

  // ─── Generated block reference ────────────────────────────────────────

  function fieldHTML(f) {
    const opts = f.options && f.options.length
      ? ` <span class="guide-field-opts">${f.options.map(esc).join(' / ')}</span>` : '';
    const items = f.itemFields && f.itemFields.length
      ? `<ul class="guide-subfields">${f.itemFields.map(fieldHTML).join('')}</ul>` : '';
    return `<li><strong>${esc(f.label || f.key)}</strong> <code>${esc(f.key)}</code> <em>${esc(f.type || '')}</em>${opts}` +
      (f.purpose ? `<div class="guide-field-purpose">${esc(f.purpose)}</div>` : '') + items + '</li>';
  }

  function referenceHTML(Core) {
    const groups = Core.menuBlockGroups();
    const total = groups.reduce((n, g) => n + g.types.length, 0);
    const sections = groups.map(group => {
      const cards = group.types.map(type => {
        const def = Core.BLOCK_TYPES[type];
        const search = `${def.name} ${type} ${def.description || ''}`.toLowerCase();
        return `<article class="guide-block-card" data-guide-search="${esc(search)}">
          <h4>${esc(def.thumbnail || '▭')} ${esc(def.name)} <code>${esc(type)}</code></h4>
          <p>${esc(def.description || '')}</p>
          <details><summary>Fields (${(def.fields || []).length})</summary>
            <ul class="guide-fields">${(def.fields || []).map(fieldHTML).join('')}</ul>
          </details>
        </article>`;
      }).join('');
      return `<h3>${esc(group.name)}</h3><div class="guide-block-grid">${cards}</div>`;
    }).join('');
    return `<div class="guide-reference" data-guide-block-count="${total}">
      <label class="guide-search-label">Filter blocks
        <input type="search" id="guide-block-filter" placeholder="e.g. device, image position, timeline…" autocomplete="off">
      </label>
      ${sections}
      <p class="guide-hint" id="guide-block-filter-empty" hidden>No blocks match that filter.</p>
    </div>`;
  }

  // ─── Written sections ─────────────────────────────────────────────────

  function hookHTML(Core) {
    const before = `<div class="guide-before">
      <p>You and Mara go way back. Childhood-level back — the kind of friend who was always just there, constant as gravity. She was one of the guys. The friend who'd wrestle you for the remote, steal the last slice of pizza without a shred of guilt, and somehow make it endearing.</p>
      <p>Then college happened, and lucky for both of you, you ended up at the same one. Same dynamic. Same easy, unspoken rhythm.</p>
      <p>So when you found yourself with a free evening and no real plans, dropping by her apartment was a no-brainer. Knock on the door, see if she wanted to grab food or watch something terrible on TV. The usual.</p>
      <p>You were not prepared for what opened that door.</p>
      <p>----</p>
      <p>Little Commentary. A lot of thought went into this one…</p>
    </div>`;
    return `<section class="guide-section" id="guide-hook">
      <h2>Same bot. Two bios.</h2>
      <p>On the left, a bio the way most of us start: good prose in a plain text box. On the right, the same bot built from blocks — a status banner in her voice, tag pills that make honest promises, an ornament divider, stat meters where the gap between the numbers tells the story.</p>
      <p>Nothing on the right is hand-written HTML, and no AI built it. Every piece is a block you add by hand, fill in, and rearrange — and that right-hand bio is rendering live on this page, from the same code that will render yours.</p>
      <div class="guide-before-after">
        <div><h3>Before</h3>${before}</div>
        <div><h3>After</h3><div class="guide-demo">${Core.renderDraft(afterBioDraft(Core))}</div></div>
      </div>
    </section>`;
  }

  function promisesHTML() {
    return `<section class="guide-section" id="guide-promises">
      <h2>What AnansiForge can do for you</h2>
      <div class="guide-promises">
        <article>
          <h3>Build characters once, reuse everywhere</h3>
          <p>Characters, scenarios, organizations, companions, bios, and greetings live in <strong>The Vault</strong> as reusable components — not trapped inside one bot card. Assemble a cast from components, give the ensemble a <strong>lorebook</strong> so the right character surfaces at the right moment, and when you improve a character, every bot built from them can pick up the improvement. A 36-character gala ensemble is two lorebooks and a guest list, not 36 copies of the same work.</p>
        </article>
        <article>
          <h3>Bios that survive</h3>
          <p>Bio Builder blocks render to plain inline styles — the most boring, durable substrate there is. No borrowing the host site's internal CSS classes, no external fonts or stylesheets: the tricks that look clever today and break every bot you own the next time the site redeploys. What you paste into JanitorAI keeps rendering because there is nothing external left to break.</p>
        </article>
        <article>
          <h3>AI Assist, if you want it</h3>
          <p>Everything that uses AI in AnansiForge is optional — an accelerant, never a requirement. No API key is needed to use the Forge. If you do want it, you bring your own model: a cloud provider with your own key, or a local model through Ollama, LM Studio, Kobold, or a custom endpoint. The <strong>Bio Assistant</strong> then plans before it builds: it tells you which blocks it wants and why, you accept or reject the whole proposal, and nothing touches your bio without your say-so. It is taught restraint — a quiet character bot gets a quiet bio, not a showcase of every block in the toolbox. Brief it like a collaborator: <em>“Build a bio for this bot. Surprise me.”</em> Or skip it entirely and place every block yourself; the result is the same kind of bio either way.</p>
        </article>
      </div>
    </section>`;
  }

  function demosHTML(Core) {
    const deviceButtons = (Core.DEVICE_THEME_IDS || Object.keys(DEVICE_DEMO)).map(id => {
      const t = Core.DEVICE_THEMES && Core.DEVICE_THEMES[id];
      const label = (t && (t.name || t.label)) || id.replace(/_/g, ' ');
      return `<button type="button" class="btn btn-ghost btn-sm guide-flip" data-guide-device="${esc(id)}" aria-pressed="${id === 'phone'}">${esc(label)}</button>`;
    }).join('');
    const galleryLayouts = ((Core.BLOCK_TYPES.gallery.fields.find(f => f.key === 'layout') || {}).options || ['swipe', 'grid']);
    const galleryButtons = galleryLayouts.map(l =>
      `<button type="button" class="btn btn-ghost btn-sm guide-flip" data-guide-gallery="${esc(l)}" aria-pressed="${l === 'grid'}">${esc(l)}</button>`).join('');
    const themeButtons = (Core.BUILTIN_BIO_THEMES || []).map((t, i) =>
      `<button type="button" class="btn btn-ghost btn-sm guide-flip" data-guide-theme="${i}" aria-pressed="${i === 0}">${esc(t.name)}</button>`).join('');
    return `<section class="guide-section" id="guide-demos">
      <h2>See it</h2>
      <p>Everything below is a live block, rendered on this page. Click around — foldouts open, selectors switch, device rows expand. This is the actual output your readers get.</p>

      <h3>Ornament dividers</h3>
      <p>Presets with a glyph picker and auto-mirroring, composed by hand in seconds. If you use the Assistant, it knows the same grammar and can compose one for your bot's world.</p>
      <div class="guide-demo">${Core.renderDraft(ornamentDraft(Core))}</div>

      <h3>One Device block, five skins</h3>
      <p>A phone for a character's inner life, a communicator for team ops, a terminal, a grimoire, a case file. Same mechanism — exclusive rows, scrollable panes, ordinary blocks inside — different fiction. Flip the skin:</p>
      <div class="guide-flip-row" role="group" aria-label="Device theme">${deviceButtons}</div>
      <div class="guide-demo" id="guide-device-demo">${Core.renderDraft(deviceDraft(Core, 'phone'))}</div>

      <h3>Nested selector: the guest list</h3>
      <p>Two levels of exclusive foldouts. Ensembles, forms, dossiers — excavation without a wall of text.</p>
      <div class="guide-demo">${Core.renderDraft(selectorDraft(Core))}</div>

      <h3>Vitals and timeline</h3>
      <p>Quick facts scanned in seconds, and a chronology rail for backstory that earns its place.</p>
      <div class="guide-demo">${Core.renderDraft(factsDraft(Core))}</div>

      <h3>Gallery layouts</h3>
      <p>One gallery block, five layouts. (Text-only cards here so the guide works offline; yours will carry images.)</p>
      <div class="guide-flip-row" role="group" aria-label="Gallery layout">${galleryButtons}</div>
      <div class="guide-demo" id="guide-gallery-demo">${Core.renderDraft(galleryDraft(Core, 'grid'))}</div>

      <h3>Themes: a team identity</h3>
      <p>Save a look once — palette, ornament, device skin, pill style — and apply it across a whole set of bots, swapping only the accent per character. Themes are manual-first; if you use the Assistant, it also knows your saved themes and can propose one when a bot clearly belongs to the set.</p>
      <div class="guide-flip-row" role="group" aria-label="Bio theme">${themeButtons}</div>
      <div class="guide-demo" id="guide-theme-demo">${(Core.BUILTIN_BIO_THEMES || []).length ? Core.renderDraft(themeDemoDraft(Core, Core.BUILTIN_BIO_THEMES[0])) : ''}</div>
    </section>`;
  }

  function firstBotHTML() {
    const steps = [
      ['Create or import a character', 'In <strong>The Vault</strong>, click <strong>New Item</strong> — or drag a SillyTavern PNG/JSON card onto the welcome screen and break it out into reusable components. <strong>Import</strong> does the same from a file.'],
      ['Build the pieces, not just the bot', 'Character, scenario, greeting, organization, companion — each is a component you can reuse. Stage a cast in the drawer and click <strong>Assemble</strong> when you are ready to compile a bot from parts.'],
      ['Give the ensemble a lorebook', 'Set <strong>Lorebook Keywords</strong> on components, then <strong>Export Lorebook</strong> from the assembler. The right character surfaces when their name comes up, instead of every character costing tokens all the time.'],
      ['Build the bio from blocks', 'Open <strong>🧩 Bio Builder</strong> for your bot. <strong>Add a block</strong> — Structure is scaffolding, Artifacts are the in-fiction objects. Pick a palette, or sample one from your cover art. Drafts autosave; the bio itself changes only when you click <strong>Save to Bio</strong>.'],
      ['Optional: brief the Assistant', 'Skip this step entirely if you like — <strong>Add a block</strong> by hand builds the same bio, and no model or API key is ever required. If you have configured your own provider or local model and want the accelerant, open <strong>Bio Assistant</strong> and say what you want — <em>“Build a bio for this bot. Surprise me.”</em> Read its plan, accept or reject, then edit by hand. It designs with placeholders for images; you plug in real URLs, and it never sees them.'],
      ['Save the look as a theme', 'In Bio Builder\'s <strong>Bio Theme</strong> card, <strong>Save current as theme…</strong> captures the palette and signature choices. Your next bot in the set applies it and swaps the accent.'],
      ['Ship it', '<strong>Copy for JanitorAI</strong> and paste into your bot\'s bio. Then <strong>Export Vault Backup</strong> from the sidebar, so the whole library is one file you own.']
    ];
    return `<section class="guide-section" id="guide-first-bot">
      <h2>Your first bot in 15 minutes</h2>
      <ol class="guide-steps">${steps.map(([title, body]) =>
        `<li><h3>${esc(title)}</h3><p>${body}</p></li>`).join('')}</ol>
    </section>`;
  }

  function conceptsHTML() {
    const concepts = [
      ['The Vault', 'Your component library: characters, scenarios, bios, greetings, organizations, companions. Components are versioned, searchable, and reusable across bots. Golden Templates mark your baseline rules; variants branch from them.'],
      ['Lorebooks', 'Keyword-triggered entries exported from your components, so a large cast costs context only when someone is actually mentioned. Keywords live on the component, so a character carries their triggers into every lorebook they join.'],
      ['Companions', 'A bonded companion is a reusable presence — an AI aide, a familiar, a voice in the ear — attachable to {{User}}, to a character, or left unattached. Build once, bond anywhere.'],
      ['Themes', 'A saved team/series identity: palette plus signature block defaults, accent as the per-character slot. Capture from a finished draft, apply across a set, export/import as JSON to share. All by hand — and if you use the Assistant, it can propose a saved theme by name.'],
      ['AI Assist (optional)', 'The Bio Assistant and the other AI features are accelerants layered on a manual-first tool, not the price of admission. Configure your own cloud provider and API key, or point the Forge at a local model — or configure nothing at all. The Vault, lorebooks, blocks, and themes work exactly the same with zero AI.'],
      ['Backups', 'Everything lives locally in your browser; <strong>Export Vault Backup</strong> writes it all — components, projects, bio records, themes — to one JSON file you own. Restore merges or overwrites, and offers a backup first. Your library is never hostage to a server.']
    ];
    return `<section class="guide-section" id="guide-concepts">
      <h2>Concepts, briefly</h2>
      <p class="guide-hint">The short versions. This section expands as the guide grows.</p>
      <div class="guide-concepts">${concepts.map(([title, body]) =>
        `<article><h3>${esc(title)}</h3><p>${body}</p></article>`).join('')}</div>
    </section>`;
  }

  function renderGuideHTML(explicitCore) {
    const Core = core(explicitCore);
    const blockCount = Core.menuBlockGroups().reduce((n, g) => n + g.types.length, 0);
    return `<div class="guide">
      <header class="guide-hero">
        <h2>🕸️ AnansiForge</h2>
        <p class="guide-tagline">A modular studio for character bots: build characters once, assemble ensembles, and ship bios that survive.</p>
        <p>I built this because I was tired of rebuilding the same character in every bot, and of bios that broke whenever the site changed its mind. Everything below is live — poke it.</p>
        <p class="guide-ai-optional"><strong>AI is optional here.</strong> The Vault, lorebooks, Bio Builder blocks, and themes all work by hand, with no model configured and no API key. The AI Assist features are there if you want them — the Forge never requires them.</p>
        <nav class="guide-nav" aria-label="Guide sections">
          <a href="#guide-hook">Before / after</a>
          <a href="#guide-promises">What it does</a>
          <a href="#guide-demos">See it</a>
          <a href="#guide-first-bot">First bot</a>
          <a href="#guide-concepts">Concepts</a>
          <a href="#guide-reference">Block reference (${blockCount})</a>
        </nav>
      </header>
      ${hookHTML(Core)}
      ${promisesHTML()}
      ${demosHTML(Core)}
      ${firstBotHTML()}
      ${conceptsHTML()}
      <section class="guide-section" id="guide-reference">
        <h2>Block reference</h2>
        <p>Generated from the block registry itself — all ${blockCount} blocks, grouped the way the <strong>Add a block</strong> menu groups them: <strong>Structure</strong> is the bio's scaffolding, <strong>Artifacts</strong> are the in-fiction objects dropped into it. When a new block ships, it appears here on its own.</p>
        ${referenceHTML(Core)}
      </section>
    </div>`;
  }

  // ─── Mounting + interactivity ─────────────────────────────────────────

  function mountGuide(root, explicitCore) {
    const Core = core(explicitCore);
    root.innerHTML = renderGuideHTML(Core);
    const press = (btn) => {
      btn.parentElement.querySelectorAll('.guide-flip').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    };
    root.addEventListener('click', (e) => {
      const deviceBtn = e.target.closest('[data-guide-device]');
      if (deviceBtn) {
        press(deviceBtn);
        root.querySelector('#guide-device-demo').innerHTML =
          Core.renderDraft(deviceDraft(Core, deviceBtn.dataset.guideDevice));
        return;
      }
      const galleryBtn = e.target.closest('[data-guide-gallery]');
      if (galleryBtn) {
        press(galleryBtn);
        root.querySelector('#guide-gallery-demo').innerHTML =
          Core.renderDraft(galleryDraft(Core, galleryBtn.dataset.guideGallery));
        return;
      }
      const themeBtn = e.target.closest('[data-guide-theme]');
      if (themeBtn) {
        press(themeBtn);
        const theme = (Core.BUILTIN_BIO_THEMES || [])[Number(themeBtn.dataset.guideTheme)];
        if (theme) root.querySelector('#guide-theme-demo').innerHTML =
          Core.renderDraft(themeDemoDraft(Core, theme));
      }
    });
    root.addEventListener('input', (e) => {
      if (e.target.id !== 'guide-block-filter') return;
      const q = e.target.value.trim().toLowerCase();
      let visible = 0;
      root.querySelectorAll('.guide-block-card').forEach(card => {
        const show = !q || card.dataset.guideSearch.includes(q);
        card.hidden = !show;
        if (show) visible++;
      });
      const empty = root.querySelector('#guide-block-filter-empty');
      if (empty) empty.hidden = visible > 0;
    });
    return root;
  }

  const api = {
    renderGuideHTML, referenceHTML, mountGuide,
    demos: { afterBioDraft, ornamentDraft, deviceDraft, selectorDraft, factsDraft, galleryDraft, themeDemoDraft }
  };
  if (typeof window !== 'undefined') window.AnansiGuide = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
