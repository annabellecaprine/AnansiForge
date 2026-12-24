/**
 * js/guide.js
 * AnansiForge Guide — getting started first, then the feature map,
 * showcase demos, concepts, Assistant craft, and recipes for new creators.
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
 *
 * Phase 3: the same renderer mounts in-app (index.html) and standalone
 * (guide.html, the shareable GitHub Pages page). One source of truth —
 * the standalone shell loads only bio_core.js + this file, no app
 * boot, no Vault, no IndexedDB.
 */
(() => {
  'use strict';

  // Canonical shareable URL (GitHub Pages). The in-app Guide's
  // "Share this guide" affordance copies exactly this.
  const GUIDE_URL = 'https://annabellecaprine.github.io/AnansiForge/guide.html';
  const APP_URL = 'https://annabellecaprine.github.io/AnansiForge/';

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

  // Getting Started is the spine (Bradley, Dec 24 2026): the zero-AI
  // path from opening the Forge to a shipped bot, before any showcase.
  function gettingStartedHTML() {
    const steps = [
      ['Open the Forge — that is the whole install',
       'AnansiForge is a web page. Nothing to install, no account to make, and no API key: <strong>AI is optional here</strong>, and this entire walkthrough uses none. Your library lives in your browser’s storage on your machine. On the left is the sidebar — <strong>The Vault</strong> and <strong>Projects</strong> tabs, <strong>Mission Control</strong>, and this <strong>📖 Guide</strong>. The main canvas starts on a welcome screen with a drop zone.'],
      ['Meet the Vault',
       'The Vault is your component library. A bot is not one card here; it is assembled from reusable <strong>components</strong> — Characters, Scenarios, Character Bios, Initial Messages, Organizations, Companions. Filter by <strong>Category</strong>, Lineage, or Scenario, search by name, or use <strong>Omni Search</strong> across everything. Empty Vault? That is the correct starting state.'],
      ['Create your first character',
       'Click <strong>New Item</strong> (or <strong>Create New Component</strong> on the welcome screen) and pick the Character category. The structured form walks you through Identity &amp; Background, Core Psychology, Voice &amp; Expression, and friends — every field optional, fill what earns its place. Prefer freeform? The <strong>Raw Markdown / W++</strong> tab is always there. Click <strong>Save to Vault</strong>. You now own a component you can reuse in every bot this character ever appears in.'],
      ['Or import a card you already have',
       'Drag a SillyTavern PNG card or JSON spec onto the welcome drop zone, or click <strong>Import</strong>. The Forge breaks the card out into components — character, scenario, bio, greeting — so the pieces become reusable instead of trapped in one file. Save the pieces you want to the Vault.'],
      ['Add the other pieces (only the ones you need)',
       'A scenario component for the situation, an Initial Message for the opening, a Character Bio for the public face, an Organization if a faction matters, a Companion if someone rides along. One character alone is a valid bot; the rest is seasoning. Mark a baseline <strong>⭐ Golden Template</strong> and branch <strong>Create Variant</strong> when you want a season or alternate take without disturbing the original.'],
      ['Stage components into a Project',
       'Click the <strong>＋</strong> on each component you want in this bot. They collect in the <strong>Staged Components</strong> drawer at the bottom of the sidebar. When the cast is staged, click <strong>Assemble</strong> — you are now in <strong>Assemble Project</strong>, where the bot gets its name.'],
      ['Map fields, define relationships, watch the token budget',
       'In <strong>Field Compilation Mapping</strong>, assign each staged component to a card field. <strong>Cast Relationships</strong> records how characters act toward each other. The sidebar’s <strong>Compilation Metrics</strong> shows the estimated compiled size in tokens against a warning threshold you set — your token budget — and the <strong>Compilation Guard</strong> flags problems before they ship. Pick a <strong>Universe</strong> here if shared world rules should merge into the scenario.'],
      ['Export: JSON, PNG Card, or Lorebook',
       'Three buttons, three destinations. <strong>Export JSON</strong> for a card file, <strong>Export PNG Card</strong> for a Tavern-style image card (set cover art in <strong>Card Cover Artwork</strong> first), <strong>Export Lorebook</strong> for keyword-triggered entries from your staged cast. The compiled bot also lands in the sidebar <strong>Projects</strong> tab, where you can reopen it in the assembler or playtest it any time.'],
      ['Get it into JanitorAI',
       'Create your bot on JanitorAI and paste or upload what you exported — personality/scenario/greeting from the compiled card, lorebook entries into its lorebook. For the bio, open <strong>🧩 Bio Builder</strong> from the assembler, <strong>Add a block</strong> by hand (Structure is scaffolding, Artifacts are the in-fiction objects), pick a palette, click <strong>Save to Bio</strong>, then <strong>Copy for JanitorAI</strong> and paste. Drafts autosave; the bio changes only on your click.'],
      ['Optional: brief the Assistant',
       'Skip this entirely if you like — no model or API key is ever required, and <strong>Add a block</strong> by hand builds the same bio. If you have configured your own provider or local model and want the accelerant, open <strong>Bio Assistant</strong> and say what you want — <em>“Build a bio for this bot. Surprise me.”</em> Read its plan, accept or reject, then edit by hand. It designs with placeholders for images; you plug in real URLs, and it never sees them.'],
      ['Back up the workshop',
       'Sidebar <strong>Export</strong> writes one JSON file with the whole library — components, projects, personas, universes, bio records, saved themes. <strong>Restore</strong> brings it back. Browser storage is local, which cuts both ways: clearing site data clears the Forge, so keep a backup somewhere that is not the same browser. Do this once now, while the library is small, so it is a habit before it is a rescue.']
    ];
    const secondLoop = [
      ['Give the ensemble a lorebook', 'Set <strong>Lorebook Keywords</strong> on components (or leave the name/alias defaults), stage the cast, <strong>Assemble</strong>, <strong>Export Lorebook</strong>. Characters enter context when named, not on every reply. See <a href="#guide-concept-lorebooks">Lorebooks</a> in Concepts.'],
      ['Save the look as a theme', 'Finished a bio you like? In Bio Builder’s <strong>Bio Theme</strong> card, <strong>Save current as theme…</strong> captures palette and signature choices. The next bot in the set applies it and swaps the accent. See <a href="#guide-concept-themes">Bio Themes</a>.'],
      ['Track the work in Mission Control', 'When one bot becomes a roster, <strong>Mission Control</strong> is the production board — stories, universes, pipeline checklists, launch scheduling, metrics. Use some or all of it, as fits your workflow; none of it is required to ship a bot. The map below shows what lives where.']
    ];
    const render = (list) => `<ol class="guide-steps">${list.map(([title, body]) =>
      `<li><h3>${esc(title)}</h3><p>${body}</p></li>`).join('')}</ol>`;
    return `<section class="guide-section" id="guide-getting-started">
      <h2>Getting started: your first bot, no AI required</h2>
      <p>The whole path, start to shipped, using nothing but your hands. Fifteen minutes if your character already lives in your head; longer if you are inventing as you go, which is also fine.</p>
      ${render(steps)}
      <h3>The second loop</h3>
      <p>Once one bot ships, these are the three upgrades most creators reach for next — in the order they usually matter.</p>
      ${render(secondLoop)}
    </section>`;
  }

  // Feature map: Bradley's structure, verified against the UI. Each item
  // one-liners what/why + where; depth lives in Concepts/Recipes via anchor.
  function mapItem(id, title, where, body) {
    return `<article class="guide-map-item" id="${id}">
      <h4>${title}</h4>
      <p class="guide-map-where">${where}</p>
      <p>${body}</p>
    </article>`;
  }

  function featureMapHTML() {
    return `<section class="guide-section" id="guide-feature-map">
      <h2>The feature map</h2>
      <p>Everything in the Forge, in the order you will meet it. Manual-first throughout; the AI tools are separated at the end because they are optional.</p>

      <h3>The Vault</h3>
      <div class="guide-map-grid">
        ${mapItem('guide-map-vault', 'The Vault', 'Sidebar · The Vault tab',
          'Your reusable component library — Characters, Scenarios, Character Bios, Initial Messages, Organizations, Companions — with search, Category/Lineage/Scenario filters, ⭐ Golden Templates, and variants. Build a character once; stage them into any bot. Depth: <a href="#guide-concept-vault">The Vault</a> in Concepts.')}
      </div>

      <h3>Projects</h3>
      <p>Staged components compile into a Project — a bot — in <strong>Assemble Project</strong>. Compiled projects live in the sidebar <strong>Projects</strong> tab, ready to reopen, playtest, or re-export.</p>
      <div class="guide-map-grid">
        ${mapItem('guide-map-token-budget', 'Token Budget', 'Assemble Project · Compilation Metrics + Compilation Guard',
          'Estimated compiled size in tokens, live as you stage and map, against a warning threshold you set. The Guard flags an over-budget card (and other compile problems) before it ships, so context bloat is a decision, not a surprise.')}
        ${mapItem('guide-map-export-card', 'Export JSON / PNG Card', 'Assemble Project · header buttons',
          'The compiled bot as a card file: <strong>Export JSON</strong> for the spec, <strong>Export PNG Card</strong> for a Tavern-style image card with your cover art embedded.')}
        ${mapItem('guide-map-export-lorebook', 'Export Lorebook', 'Assemble Project · header button',
          'Keyword-triggered entries from the staged cast, so ensemble members enter context when named instead of costing tokens on every reply. Depth: <a href="#guide-concept-lorebooks">Lorebooks</a>.')}
      </div>

      <h3>Mission Control</h3>
      <p>The production board for when one bot becomes a roster. <strong>Use some or all of it, as fits your workflow</strong> — every tab is a view over the same Vault, with pipeline checklists and readiness scores, and none of it is required to ship. It opens on <strong>📊 Overview</strong>; the tabs run:</p>
      <div class="guide-map-grid">
        ${mapItem('guide-map-stories', '📖 Stories', 'Mission Control · Stories tab',
          'Story records above individual bots: linked assets, spawned releases, status and priority. A story is the idea; releases are the bots it becomes.')}
        ${mapItem('guide-map-universes', '🌐 Universes', 'Mission Control · Universes tab',
          'Shared world rules — setting, culture, technology, tone — that merge into the scenario on export, so a whole set of bots plays by the same physics.')}
        ${mapItem('guide-map-characters', '👤 Characters', 'Mission Control · Characters tab',
          'Every character component as a pipeline row: readiness, universe, role, Delphi verdict, used-in-projects count. The roster at a glance.')}
        ${mapItem('guide-map-companions', '🔗 Companions', 'Mission Control · Companions tab',
          'Bonded Companions in the same pipeline view. Depth: <a href="#guide-concept-companions">Companions</a> in Concepts.')}
        ${mapItem('guide-map-scenarios', '🎭 Scenarios', 'Mission Control · Scenarios tab',
          'Scenario components tracked like characters — what is drafted, tested, trimmed, and ready to stage.')}
        ${mapItem('guide-map-bios', '📋 Bios', 'Mission Control · Bios tab',
          'Character Bio components in the pipeline, with a door straight into Bio Builder for the bot each bio belongs to.')}
        ${mapItem('guide-map-messages', '💬 Init Msgs', 'Mission Control · Init Msgs tab',
          'Initial Message components — alternate openings as first-class, reusable pieces instead of text trapped in one card.')}
        ${mapItem('guide-map-orgs', '🏢 Orgs', 'Mission Control · Orgs tab',
          'Organizations and factions as components: the guild, the agency, the family — staged and lorebooked like characters.')}
        ${mapItem('guide-map-launchpad', '🚀 Launch Pad', 'Mission Control · Launch Pad tab',
          'Releases and a release calendar: schedule a bot, work its checklist (bio, thumbnail, tags, tests, polish), ship on purpose. <strong>🚀 Schedule Release</strong> in the assembler lands here.')}
        ${mapItem('guide-map-metrics', '📈 Metrics', 'Mission Control · Metrics tab',
          'How published bots are doing — messages, chats, favorites — pulled from JanitorAI for releases with a publish URL, snapshotted over time.')}
        ${mapItem('guide-map-bio-builder', '🧩 Bio Builder', 'Mission Control · Bio Builder tab (also from Assemble Project)',
          'The block editor for JanitorAI bios: Structure and Artifacts blocks, palettes, themes, live preview at phone/tablet/desktop widths. Manual-first; every block placed by hand. The full catalog is in the <a href="#guide-reference">block reference</a> below.')}
      </div>

      <h3>AI Tools <span class="guide-hint">— optional, bring your own model</span></h3>
      <p>Everything above works with no model configured and no API key. These four are accelerants for creators who want them, powered by your own cloud provider key or a local model (Ollama, LM Studio, Kobold, custom endpoint).</p>
      <div class="guide-map-grid">
        ${mapItem('guide-map-ai-forge', 'AI Forge', 'Sidebar · AI Forge button',
          'A collaborative design chat: anchor Vault components or a compiled Project as context, argue about the design, and save the drafted asset back to the Vault. Task recipes draft bios, greetings, nemeses, and scenarios.')}
        ${mapItem('guide-map-voice-test', 'Character Voice Rapid Test', '🎙️ button on a character or companion',
          'Fire quick scenario prompts at a character and read how they actually sound — dialogue voice and response style — before the bot ships. Save a good sample to the component’s notes.')}
        ${mapItem('guide-map-delphi', 'Delphi', 'Editor · Delphi QA card; sidebar · Batch Delphi &amp; Ensemble QA',
          'A diagnostic audit, not a roleplayer: it reads a component’s wording and flags interpretive risks — sycophancy traps, trait eclipse, unresolved polarity, voice overlap across an ensemble — as hypotheses to investigate. Flags are prompts to check the citation, never verdicts.')}
        ${mapItem('guide-map-bio-assistant', 'Bio Assistant', 'Mission Control · Bio Assistant tab',
          'Plans a bio in prose, builds it as a proposal you accept or reject whole, and never touches Save to Bio — that click is always yours. Craft notes: <a href="#guide-assistant">Assistant craft</a>.')}
      </div>
    </section>`;
  }

  function faqHTML() {
    const faqs = [
      ['Where is my data?',
       'In your browser’s storage, on your machine. No account, no server copy. Sidebar <strong>Export</strong> writes the whole library to one JSON backup file; <strong>Restore</strong> brings it back. See <a href="#guide-concept-backups">Backups &amp; your data</a>.'],
      ['What if I clear my browser?',
       'Clearing site data clears the Forge — that is the trade of local-first. The backup file is the durability: export one and keep it somewhere that is not the same browser.'],
      ['Do I need an account or an API key?',
       'No. The Vault, Projects, Mission Control, Bio Builder, and themes all work with no model configured and no API key. A key (or a local model) is only for the optional AI Tools, and it is always your own.'],
      ['How does a bot get into JanitorAI?',
       'Export the compiled card (<strong>Export JSON</strong> / <strong>Export PNG Card</strong>) and lorebook (<strong>Export Lorebook</strong>) from Assemble Project, then paste or upload into your JanitorAI bot. The bio travels separately: <strong>Copy for JanitorAI</strong> in Bio Builder, paste into the bio field. Blocks are inline styles, so what you paste keeps rendering.'],
      ['Is the AI going to rewrite my work?',
       'Only where you invite it, and never silently. The Bio Assistant proposes; you accept or reject whole, with undo. Save to Bio is always your click. The AI Forge drafts into a preview; saving to the Vault is yours. Delphi only flags. Skip all of it and the Forge is a manual workshop.']
    ];
    return `<section class="guide-section" id="guide-faq">
      <h2>First-timer questions</h2>
      ${faqs.map(([q, a]) => `<article class="guide-concept"><h3>${esc(q)}</h3><p>${a}</p></article>`).join('')}
    </section>`;
  }

  // Phase 2: deep concepts, Assistant craft, recipes. Written content;
  // every UI label below is verified against index.html / the tabs.
  function conceptArticle(id, title, what, why, how, tip) {
    return `<article class="guide-concept" id="${id}">
      <h3>${title}</h3>
      <p>${what}</p>
      <p><strong>Why it matters:</strong> ${why}</p>
      <p><strong>How:</strong> ${how}</p>
      <p class="guide-tip"><strong>Tip:</strong> ${tip}</p>
    </article>`;
  }

  function conceptsHTML() {
    return `<section class="guide-section" id="guide-concepts">
      <h2>Concepts, in depth</h2>
      <p>The five ideas the Forge is built on. All of them work by hand, with no AI configured — the Assistant, when you use it, works <em>inside</em> these structures, not instead of them.</p>
      <nav class="guide-nav guide-subnav" aria-label="Concept sections">
        <a href="#guide-concept-vault">The Vault</a>
        <a href="#guide-concept-lorebooks">Lorebooks</a>
        <a href="#guide-concept-companions">Companions</a>
        <a href="#guide-concept-themes">Bio Themes</a>
        <a href="#guide-concept-backups">Backups &amp; your data</a>
      </nav>
      ${conceptArticle('guide-concept-vault', 'The Vault',
        'Your component library. Characters, scenarios, character bios, initial messages, organizations, and companions are separate, reusable <strong>components</strong> — filterable by <strong>Category</strong>, lineage, and scenario, searchable from the sidebar or with <strong>Omni Search</strong>. A <strong>⭐ Golden Template</strong> marks the canonical baseline for a lineage; <strong>Create Variant</strong> branches it for a season, an alternate universe, a specific host.',
        'A character built once can be staged into many bots. Improve the component and every future assembly gets the improvement, instead of the same person existing as twelve slightly different copies in twelve cards. <strong>Universes</strong> carry shared world rules: pick one in the assembler and it merges with the scenario on export, so the whole set plays by the same physics.',
        '<strong>New Item</strong> creates a component; <strong>Import</strong> breaks a SillyTavern PNG/JSON card out into components you can reuse. Stage pieces with the <strong>＋</strong> button into the <strong>Staged Components</strong> drawer, click <strong>Assemble</strong>, map each component to a card field, define cast relationships, then export JSON, a PNG card, or a lorebook.',
        'Name variants for the difference, not the date — “Mara — Winter Court” ages better than “Mara v3 final.” And keep the Golden Template clean: variants are where experiments belong.')}
      ${conceptArticle('guide-concept-lorebooks', 'Lorebooks',
        'Keyword-triggered entries exported from your staged components. A character, companion, or organization component becomes an entry that only enters context when one of its trigger words is mentioned.',
        'Ensembles stop costing tokens for people who are not in the scene. A 36-character gala, a whole team, a city of factions — the cast is present when named and silent when not, instead of every biography riding along in every reply.',
        'Set <strong>Lorebook Keywords (comma separated)</strong> on a component, or leave it blank: the default is the name, its slash-separated aliases, and its lineage. Stage the cast, click <strong>Assemble</strong>, then <strong>Export Lorebook</strong>. Keywords live on the component, so a character carries their triggers into every lorebook they join.',
        'Tags are for organizing your Vault, never triggers — a tag like “hero” would fire the entry on any mention of the word, so the Forge deliberately never uses tags as keys. Add the names people actually say in chat: nicknames, titles, the surname alone.')}
      ${conceptArticle('guide-concept-companions', 'Companions',
        'A <strong>Bonded Companion</strong> is a reusable presence — an AI aide in the ear, a familiar, a bonded spirit — built once as its own component category, host-agnostic. Its form asks the questions that make it playable: overview, personality, perception, communication and voice, agency and control, manifestation, capabilities and limitations, initiative and restraint, and the bond itself.',
        'The same companion can bond to {{User}}, to a character, or stay unattached until a story needs it — without rewriting it each time. The agency fields are the point: what it may do alone, what needs the host’s permission, and how control is handed back. For a {{User}}-bonded companion the default is firm: it does not dictate the player’s decisions, dialogue, thoughts, or feelings.',
        'Create a component with <strong>Category: Companion</strong> and fill the fields that apply. Keep the template host-agnostic, then <strong>Create Variant</strong> to fill in the pairing-specific bond for a specific host. Stage the variant with its host in the assembler and define the relationship in <strong>Cast Relationships</strong>.',
        'Write the restraint before the powers. “When it naturally stays quiet” is what separates a companion from a narrator who will not stop talking.')}
      ${conceptArticle('guide-concept-themes', 'Bio Themes',
        'A saved team or series identity for bios: palette plus signature block defaults — ornament preset, device skin, pill style, gallery layout, divider style — with the <strong>accent as the per-character slot</strong>. Built-ins (Young Justice, Avengers, SSR Dossier) are starting points; yours are the point.',
        'A set of bots reads as a set at a glance — same chrome, same voice in the eyebrows — while each character still owns their color. Applying a theme fills generic defaults and never overwrites blocks you have edited, so it is safe on a draft already in progress.',
        'Finish one bio in the set, then in Bio Builder’s <strong>Bio Theme</strong> card click <strong>Save current as theme…</strong> — it captures the palette and the signature choices from the blocks in the draft. On the next bot, pick the theme, set the <strong>Character accent</strong>, click <strong>Apply theme</strong>. <strong>Export</strong> downloads a theme as JSON to share; <strong>Import…</strong> brings one in. Saved themes ride in your vault backups.',
        'Capture the theme from a finished bio, not from intentions. The modal choices in a real draft are the identity; the ones you meant to use are not.')}
      ${conceptArticle('guide-concept-backups', 'Backups &amp; your data',
        'Local-first. Your Vault lives in your browser’s storage on your machine — components, projects, personas, universes, bio records, and saved themes. No account, no server copy, and no AI: using the Forge needs no model and no API key, ever.',
        'Your library is never hostage to a service staying up, changing terms, or deciding your content is unwelcome. One JSON file is the whole workshop, and it moves between machines and browsers.',
        'The sidebar <strong>Export</strong> button (Export Vault Backup) writes the backup; <strong>Restore</strong> brings one back, merging or overwriting records — and offers you a backup of the current Vault first. Export before big imports, after big building sessions, and whenever the library starts feeling irreplaceable.',
        'Browser storage is local, which cuts both ways: clearing site data clears the Forge. The backup file is the durability. Keep one somewhere that is not the same browser.')}
    </section>`;
  }

  function assistantHTML() {
    return `<section class="guide-section" id="guide-assistant">
      <h2>Assistant craft <span class="guide-hint">— AI Assist (optional)</span></h2>
      <p>Everything in this section is optional. The Bio Assistant is an accelerant layered on a manual-first tool: skip it and <strong>Add a block</strong> by hand builds the same bio. If you do configure your own cloud provider or local model, here is how to get work worth accepting.</p>

      <h3>Brief like a collaborator, not a vending machine</h3>
      <p>Minimal guidance works, because the Assistant reads the bot, the palette, and the toolbox rules before it plans. Start small:</p>
      <pre class="guide-brief">Build a bio for this bot. Surprise me.</pre>
      <p>Add direction where you actually have an opinion — tone, palette, a theme — and leave the rest open:</p>
      <pre class="guide-brief">Young Justice theme, accent is Wally yellow. Keep it playful, not grim.</pre>
      <pre class="guide-brief">Deep navy and gold, mansion at night. The guest list is the centerpiece.</pre>
      <p>Palette direction is the highest-leverage sentence in a brief. So is naming what the bio is <em>for</em>: first impressions, a guest list, an inner life to excavate.</p>

      <h3>Plan first, then build</h3>
      <p>The Assistant plans in prose — which blocks, why those, what palette — before it builds anything. Argue with the plan; that is the cheap moment to change your mind. When it builds, the proposal arrives as a diff over your draft: <strong>Accept all</strong> or <strong>Reject</strong>, nothing in between, and <strong>Undo last accepted proposal</strong> if you regret it. <strong>Save to Bio</strong> is always your click, never the model’s.</p>

      <h3>The toolbox is a menu, not a checklist</h3>
      <p>Restraint is taught, not hoped for: a strong bio uses the few blocks that serve this bot and leaves the rest unused. A quiet character gets a quiet bio. If a plan reaches for a Device, a receipt, and a timeline on an intimate one-person bot, reject it and say why — that feedback is the steering.</p>

      <h3>It will tell you to leave a good bio alone</h3>
      <p>Ask it to judge an existing bio before proposing work. It is instructed to appraise honestly: if the bio is already strong, it should say so and recommend targeted improvements — or leaving it as-is — over a rebuild that would diminish it. A rebuild has to earn its place against what exists. Hand-written HTML bios are treated as reference to convert into blocks, preserving facts, voice, and credits — never copied markup.</p>

      <h3>Images: placeholders and assets</h3>
      <p>The model never sees or invents real image URLs. It designs with <code>placeholder:&lt;slug&gt;</code> slots and alt text describing what belongs there; you plug in real URLs afterward, in the same fields you would edit by hand. Images already in your draft are redacted to placeholders before anything is sent. If you approve a trusted asset manifest, it references those as <code>asset:&lt;slug&gt;</code> labels — still never the URLs themselves.</p>

      <h3>Specify what you want, not what you fear</h3>
      <p>Guardrails work best unmentioned. Instead of listing prohibitions, describe the thing itself so completely that the wrong thing has no slot to fit in: a competent ensemble, a genuine charity gala, a player who was already selected. Positive specification carries the constraints implicitly — in briefs, in scenario rules, in character writing generally. It is the single most transferable habit in this guide.</p>
    </section>`;
  }

  function recipeArticle(id, title, goal, blocks, brief, pitfalls) {
    return `<article class="guide-recipe" id="${id}">
      <h3>${title}</h3>
      <p><strong>Goal:</strong> ${goal}</p>
      <p><strong>Blocks:</strong> ${blocks}</p>
      <p><strong>Brief:</strong></p>
      <pre class="guide-brief">${brief}</pre>
      <p class="guide-tip"><strong>Pitfalls:</strong> ${pitfalls}</p>
    </article>`;
  }

  function recipesHTML() {
    return `<section class="guide-section" id="guide-recipes">
      <h2>Recipes</h2>
      <p>Worked patterns, generic examples. Build each by hand with <strong>Add a block</strong>, or paste the brief to the Assistant if you use it — the recipe is the same either way.</p>
      ${recipeArticle('guide-recipe-quiet', 'The quiet character bot',
        'One person, intimate tone. The bio should feel like the character, not like a product page.',
        'Text &amp; Panel for the hook, Tag Pills for honest promises, one Ornament Divider, Stat Meters or a Letter only if they reveal something the prose cannot. Five to seven blocks is plenty.',
        'Build a bio for this bot. Surprise me. Quiet and intimate — her voice, not a showcase.',
        'The Device and Chat Thread write themselves for this bot and are usually wrong: they turn a slow burn into a discovery artifact and spoil the reveal. Vitals tiles flatten a character whose point is not fitting the tile. Preserve any creator’s-note section verbatim.')}
      ${recipeArticle('guide-recipe-ensemble', 'The ensemble sandbox',
        'A cast and a place: a gala, a mansion, a station. Readers need to browse who is here and decide who to approach.',
        'Alert Banner as the invitation, Text &amp; Panel for the premise, Vitals for the particulars, Tag Pills for format promises, Nested Selector for the guest list grouped by faction, Foldouts for house rules presented as etiquette. Pair it with a lorebook so the cast costs context only when named.',
        'Ensemble sandbox. The guest list is the centerpiece; group it by faction. Elegant, conversational, no crisis required.',
        'Do not dump 36 biographies into the bio — one line per guest, in voice, spoiler-free. Guardrails read as house rules, not as a rulebook: specify the evening you want and the wrong evening has nowhere to sit.')}
      ${recipeArticle('guide-recipe-team', 'The team set with themes',
        'A whole roster that reads as one series, each character still themselves.',
        'Whatever the first finished bio uses — then <strong>Save current as theme…</strong> captures palette and signature defaults. Each next bot: <strong>Apply theme</strong>, swap the <strong>Character accent</strong>, write content. Device skin, ornament, pill style, and gallery layout follow the set automatically.',
        'Young Justice theme, accent is Wally yellow.',
        'Capture the theme from a finished bio, not a plan. And let the accent actually vary — if every character keeps the team accent, the slot is wasted and the set reads as clones.')}
      ${recipeArticle('guide-recipe-convert', 'Convert a freeform or class-based bio',
        'An existing hand-written HTML bio — possibly built on the host site’s internal CSS classes, possibly already broken — rebuilt on durable blocks.',
        'Read the old bio as content, not markup: hook becomes Text &amp; Panel, tag rows become Tag Pills, dropdowns become Foldouts or a Nested Selector, galleries stay galleries, dividers become Ornament Dividers. Keep the palette it already had; keep credits as links.',
        'Convert this bio to blocks. Preserve its facts, voice, palette, and credits. Tell me honestly if it does not need a rebuild.',
        'Site classes are borrowed substrate: they break on redeploy and may only render for the account owner. Inline-style blocks are the fix, but conversion is also the moment to cut — a bio that needed 700KB of markup usually needed an editor, not more markup.')}
      ${recipeArticle('guide-recipe-device', 'The discovery-artifact bio',
        'A character whose inner life is the point, excavated by tapping: the phone she never sent from, the team communicator, the case file.',
        'One Device block — phone, communicator, terminal, grimoire, or case file skin — with three to six rows. Rows hold ordinary blocks: Chat Thread in Messages, Gallery in Photos, Foldouts in Diary or Chapters. Badges tease in the skin’s idiom: “Draft · You ♡”, “2 unread”, “read last”.',
        'Her phone is the discovery artifact. Messages, diary, photos. Badges should tease, not summarize.',
        'One device per bio, and not every bot needs one. Do not duplicate the bio’s main content inside it — the device is what readers find, not a second copy of what they were told. Free scroll in the panes; paging fights the reader.')}
    </section>`;
  }

  function renderGuideHTML(explicitCore, options) {
    const Core = core(explicitCore);
    const standalone = !!(options && options.standalone);
    const blockCount = Core.menuBlockGroups().reduce((n, g) => n + g.types.length, 0);
    // Standalone readers arrived from a link: give them the door into
    // the Forge. In-app readers get the share affordance instead.
    const heroCta = standalone
      ? `<div class="guide-cta-row">
          <a class="btn btn-primary btn-lg" href="./">Open AnansiForge</a>
          <button type="button" class="btn btn-ghost btn-lg" data-guide-share>Share this guide</button>
        </div>`
      : `<div class="guide-cta-row">
          <button type="button" class="btn btn-ghost" data-guide-share title="Copy the public link to this guide">🔗 Share this guide</button>
          <a class="btn btn-ghost" href="guide.html" target="_blank" rel="noopener">Open shareable page</a>
        </div>`;
    const footerCta = standalone
      ? `<footer class="guide-footer">
          <p>That is the tour. The Forge itself is one click away — no account, no API key, your library stays in your browser.</p>
          <div class="guide-cta-row">
            <a class="btn btn-primary btn-lg" href="./">Open AnansiForge</a>
            <button type="button" class="btn btn-ghost btn-lg" data-guide-share>Share this guide</button>
          </div>
        </footer>`
      : '';
    return `<div class="guide">
      <header class="guide-hero">
        <h2>🕸️ AnansiForge</h2>
        <p class="guide-tagline">A modular studio for character bots: build characters once, assemble ensembles, and ship bios that survive.</p>
        <p>I built this because I was tired of rebuilding the same character in every bot, and of bios that broke whenever the site changed its mind. Everything below is live — poke it.</p>
        ${heroCta}
        <p class="guide-ai-optional"><strong>AI is optional here.</strong> The Vault, lorebooks, Bio Builder blocks, and themes all work by hand, with no model configured and no API key. The AI Assist features are there if you want them — the Forge never requires them.</p>
        <nav class="guide-nav" aria-label="Guide sections">
          <a href="#guide-hook">Before / after</a>
          <a href="#guide-getting-started">Getting started</a>
          <a href="#guide-feature-map">Feature map</a>
          <a href="#guide-promises">What it does</a>
          <a href="#guide-demos">See it</a>
          <a href="#guide-concepts">Concepts</a>
          <a href="#guide-assistant">Assistant craft</a>
          <a href="#guide-recipes">Recipes</a>
          <a href="#guide-faq">Questions</a>
          <a href="#guide-reference">Block reference (${blockCount})</a>
        </nav>
      </header>
      ${hookHTML(Core)}
      ${gettingStartedHTML()}
      ${featureMapHTML()}
      ${promisesHTML()}
      ${demosHTML(Core)}
      ${conceptsHTML()}
      ${assistantHTML()}
      ${recipesHTML()}
      ${faqHTML()}
      <section class="guide-section" id="guide-reference">
        <h2>Block reference</h2>
        <p>Generated from the block registry itself — all ${blockCount} blocks, grouped the way the <strong>Add a block</strong> menu groups them: <strong>Structure</strong> is the bio's scaffolding, <strong>Artifacts</strong> are the in-fiction objects dropped into it. When a new block ships, it appears here on its own.</p>
        ${referenceHTML(Core)}
      </section>
      ${footerCta}
    </div>`;
  }

  // ─── Mounting + interactivity ─────────────────────────────────────────

  function mountGuide(root, explicitCore, options) {
    const Core = core(explicitCore);
    root.innerHTML = renderGuideHTML(Core, options);
    const press = (btn) => {
      btn.parentElement.querySelectorAll('.guide-flip').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    };
    root.addEventListener('click', (e) => {
      const shareBtn = e.target.closest('[data-guide-share]');
      if (shareBtn) {
        const done = () => {
          const original = shareBtn.textContent;
          shareBtn.textContent = 'Link copied ✓';
          setTimeout(() => { shareBtn.textContent = original; }, 2000);
        };
        const fallback = () => {
          // Clipboard API unavailable (file://, older browser): select
          // a temporary field holding the URL so the user can copy.
          try {
            const ta = document.createElement('textarea');
            ta.value = GUIDE_URL;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand && document.execCommand('copy');
            ta.remove();
            if (ok) done(); else shareBtn.textContent = GUIDE_URL;
          } catch (_) { shareBtn.textContent = GUIDE_URL; }
        };
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(GUIDE_URL).then(done, fallback);
        } else fallback();
        return;
      }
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
    GUIDE_URL, APP_URL,
    renderGuideHTML, referenceHTML, mountGuide,
    demos: { afterBioDraft, ornamentDraft, deviceDraft, selectorDraft, factsDraft, galleryDraft, themeDemoDraft }
  };
  if (typeof window !== 'undefined') window.AnansiGuide = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
