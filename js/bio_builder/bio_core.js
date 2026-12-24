/**
 * js/bio_builder/bio_core.js
 * AnansiForge Bio Builder — core registry, schemas, validation,
 * operations, and HTML renderers.
 *
 * Pure data in, HTML out. No DOM, no IndexedDB, no UI state: the editor
 * (bio_builder_tab.js) and any future AI assist both work through this
 * layer, so a block built by hand and a block built by a model are the
 * same editable object. Loadable in Node for tests (module.exports).
 */
(() => {
  'use strict';

  const RECORD_VERSION = 1;

  const DEFAULT_PALETTE = { background: '#0B1420', panel: '#132238', text: '#F4F7FB', accent: '#35C4E8' };

  const PALETTE_PRESETS = [
    { id: 'default', name: 'Neutral Dark', palette: { ...DEFAULT_PALETTE } },
    { id: 'watchtower', name: 'Watchtower', palette: { background: '#081426', panel: '#10233F', text: '#F5F9FF', accent: '#38BDF8' } },
    { id: 'juniper', name: 'Juniper', palette: { background: '#16241B', panel: '#213528', text: '#F3EAD8', accent: '#C9A227' } },
    { id: 'paper', name: 'Paper', palette: { background: '#EFE6D4', panel: '#FBF6EA', text: '#2B2118', accent: '#8A4B2A' } },
    { id: 'monochrome', name: 'Monochrome', palette: { background: '#111111', panel: '#1D1D1D', text: '#F2F2F2', accent: '#BDBDBD' } }
  ];

  const PALETTE_TOKENS = ['background', 'panel', 'text', 'accent'];

  // ─── Small utilities ────────────────────────────────────────────────────

  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const clone = (v) => JSON.parse(JSON.stringify(v ?? null));

  // FNV-1a 32-bit, hex. Deterministic across sessions; used for stale
  // detection and stable group names, not for security.
  function hashString(str) {
    let h = 0x811c9dc5;
    const s = String(str ?? '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  function contentFingerprint(html) {
    const s = String(html ?? '');
    return { hash: hashString(s), length: s.length };
  }

  function isValidHttpUrl(value) {
    if (!value || typeof value !== 'string') return false;
    try {
      const u = new URL(value.trim());
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (e) { return false; }
  }

  // ─── Image placeholders (Bio Assistant, spec v1.2 §6) ───────────────────
  // The model never handles real URLs; it designs with placeholder:<slug>
  // slots and the user plugs in actual URLs in Bio Builder. Unresolved
  // placeholders export as branded hosted images so layout reads true.
  const PLACEHOLDER_BASE = 'https://annabellecaprine.github.io/AnansiForge/assets/';
  const PLACEHOLDER_VARIANTS = ['landscape', 'portrait', 'square', 'banner'];

  function isPlaceholderUrl(value) {
    return typeof value === 'string' && /^placeholder:[a-z0-9][a-z0-9-]*$/i.test(value.trim());
  }
  function placeholderSlug(value) {
    return isPlaceholderUrl(value) ? value.trim().slice('placeholder:'.length).toLowerCase() : '';
  }
  function placeholderVariant(value, aspectHint) {
    const slug = placeholderSlug(value);
    for (const v of PLACEHOLDER_VARIANTS) {
      if (slug === v || slug.endsWith('-' + v)) return v;
    }
    if (PLACEHOLDER_VARIANTS.includes(aspectHint)) return aspectHint;
    return 'landscape';
  }
  function placeholderImageUrl(value, aspectHint) {
    return PLACEHOLDER_BASE + 'placeholder-' + placeholderVariant(value, aspectHint) + '.svg';
  }
  // ─── Trusted asset manifest (Bio Assistant) ─────────────────────────────
  // The user pastes labeled image URLs per session; the model sees only
  // asset:<slug> labels and references them in image fields. On apply,
  // refs restore to the real URLs — the model never sees them, and URL
  // sanitization is not relaxed. Unresolved refs (typed by hand, or a
  // manifest that changed) render as branded placeholders and warn.
  function isAssetRef(value) {
    return typeof value === 'string' && /^asset:[a-z0-9][a-z0-9-]*$/i.test(value.trim());
  }
  function assetSlug(value) {
    return isAssetRef(value) ? value.trim().slice('asset:'.length).toLowerCase() : '';
  }
  function slugifyAssetLabel(label) {
    return String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  // Parse "Label = https://…" / "Label | https://…" / "Label https://…"
  // lines. Returns { assets:[{label,slug,url}], errors:[line,...] }.
  function parseAssetManifest(text) {
    const assets = [], errors = [], seen = new Set();
    for (const raw of String(text ?? '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const m = line.match(/^(.+?)\s*[=|]\s*(https?:\/\/\S+)$/) ||
                line.match(/^(.+?)\s+(https?:\/\/\S+)$/);
      if (!m || !isValidHttpUrl(m[2])) { errors.push(line); continue; }
      const label = m[1].trim();
      const slug = slugifyAssetLabel(label);
      if (!slug || seen.has(slug)) { errors.push(line); continue; }
      seen.add(slug);
      assets.push({ label, slug, url: m[2].trim() });
    }
    return { assets, errors };
  }

  // Resolve an image field value to a renderable src, or '' if unusable.
  function imageSrc(url, aspectHint) {
    if (isPlaceholderUrl(url)) return placeholderImageUrl(url, aspectHint);
    if (isAssetRef(url)) {
      return placeholderImageUrl('placeholder:' + assetSlug(url), aspectHint);
    }
    if (isValidHttpUrl(url)) return url.trim();
    return '';
  }

  function isHexColor(value) {
    return typeof value === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
  }

  function normalizeColor(value, fallback) {
    if (!isHexColor(value)) return fallback;
    let hex = value.trim().slice(1);
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    return '#' + hex.toUpperCase();
  }

  // WCAG contrast ratio between two hex colors; null if unparseable.
  function contrastRatio(a, b) {
    const lum = (hex) => {
      if (!isHexColor(hex)) return null;
      let h = hex.trim().slice(1);
      if (h.length === 3) h = h.split('').map(c => c + c).join('');
      const rgb = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
        .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    };
    const la = lum(a), lb = lum(b);
    if (la === null || lb === null) return null;
    const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  }

  // ─── Markdown-lite ──────────────────────────────────────────────────────
  // **bold**, *italic*, [label](https://…), blank-line paragraphs,
  // single line breaks preserved, --- divider. Everything else escaped.

  function renderInline(text) {
    let out = esc(text);
    // Links first (on escaped text; URL chars survive escaping except & → &amp; which is correct in href)
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, label, url) => {
      const cleanUrl = url.replace(/&amp;/g, '&');
      if (!isValidHttpUrl(cleanUrl)) return m;
      return `<a href="${esc(cleanUrl)}">${label}</a>`;
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return out;
  }

  function renderMarkdownLite(text, pStyle) {
    const src = String(text ?? '').replace(/\r\n/g, '\n').trim();
    if (!src) return '';
    const style = pStyle ? ` style="${pStyle}"` : '';
    return src.split(/\n{2,}/).map(para => {
      const trimmed = para.trim();
      if (trimmed === '---') return '<hr style="border:0;border-top:1px solid currentColor;opacity:.35;margin:10px 0">';
      const lines = trimmed.split('\n').map(l => renderInline(l.trim())).join('<br>');
      return `<p${style}>${lines}</p>`;
    }).join('');
  }

  // ─── Field schemas ──────────────────────────────────────────────────────
  // Machine-readable: the editor form is generated from these, and the
  // same schemas describe blocks to a future AI assist.
  // Types: text | markdown | url | color | toggle | choice | number |
  //        money | image (url+alt+decorative) | list (repeatable items)

  const imageFields = (prefix, noun = 'Image') => ([
    { key: prefix + 'Url', type: 'url', label: noun + ' URL', purpose: 'Hosted image address (JanitorAI gallery URLs work). Leave blank for no image.' },
    { key: prefix + 'Alt', type: 'text', label: noun === 'Image' ? 'Alt text' : noun + ' alt text', purpose: 'Describes the image for readers who cannot see it.' },
    { key: prefix + 'Decorative', type: 'toggle', label: 'Decorative only — no alt text needed', purpose: 'Screen readers skip this image; use for pure mood/texture that carries no information. Alt text is then not needed.' }
  ]);

  // Uniform image-placement vocabulary (Bradley, 2026-12-24): every
  // image-bearing block/item exposes <prefix>Position from this set
  // (subset where a layout cannot use a value), always in this order,
  // always after URL/alt/decorative. 'none' hides the image while
  // retaining URL/alt — quick-editing an AI-assisted design should
  // never require deleting the slot to try the layout without it.
  // Absent/invalid values render as the block's legacy default.
  const IMAGE_POSITIONS = ['top', 'left', 'right', 'bottom', 'none'];
  const imagePositionField = (prefix, options, noun = 'Image') => ({
    key: prefix + 'Position', type: 'choice', label: noun + ' position', options,
    purpose: 'Where the image sits relative to the text. none hides it while keeping the URL and alt text, so it can be switched back on.'
  });
  const imageClusterFields = (prefix, options, noun = 'Image') => [
    ...imageFields(prefix, noun),
    imagePositionField(prefix, options, noun)
  ];
  const resolveImagePosition = (value, fallback) =>
    IMAGE_POSITIONS.includes(value) ? value : fallback;

  const TAG_PILLS_MAX = 12;
  const TIMELINE_MAX = 12;
  const VITALS_MAX = 12;

  const BLOCK_TYPES = {};
  const BLOCK_ORDER = [];

  function registerBlock(def) {
    if (!BLOCK_TYPES[def.type]) BLOCK_ORDER.push(def.type);
    BLOCK_TYPES[def.type] = def;
    return def;
  }

  // "Add a block" menu grouping: Structure is the bio's scaffolding,
  // Artifacts are the in-fiction objects dropped into it. Every block
  // declares menuGroup + menuOrder (reach-frequency within its group);
  // the registry test fails if a block lands in neither group.
  const BLOCK_GROUPS = [
    { id: 'structure', name: 'Structure' },
    { id: 'artifacts', name: 'Artifacts' }
  ];

  // Grouped menu model: [{ id, name, types }] in display order.
  // excludeTypes hides blocks that can't go in the target container
  // (e.g. a section inside a section); empty groups are omitted.
  function menuBlockGroups(excludeTypes = []) {
    const excluded = new Set(excludeTypes);
    return BLOCK_GROUPS.map(group => ({
      ...group,
      types: BLOCK_ORDER
        .filter(type => !excluded.has(type) && BLOCK_TYPES[type].menuGroup === group.id)
        .sort((a, b) => (BLOCK_TYPES[a].menuOrder ?? 99) - (BLOCK_TYPES[b].menuOrder ?? 99))
    })).filter(group => group.types.length);
  }

  // Resolve palette tokens for a block: shared palette + block overrides.
  function resolvePalette(draftPalette, block) {
    const base = { ...DEFAULT_PALETTE, ...(draftPalette || {}) };
    const over = (block && block.overrides) || {};
    const out = {};
    for (const token of PALETTE_TOKENS) {
      out[token] = normalizeColor(over[token] || base[token], DEFAULT_PALETTE[token]);
    }
    return out;
  }

  const panelStyle = (p, extra = '') =>
    `box-sizing:border-box;margin:12px 0;padding:16px 18px;border:1px solid ${p.accent}55;border-radius:12px;background:${p.panel};color:${p.text};line-height:1.55;overflow-wrap:anywhere${extra}`;
  const eyebrowStyle = (p) => `color:${p.text};font:700 11px monospace;letter-spacing:.18em;text-transform:uppercase`;
  const headingStyle = (p) => `margin:2px 0 8px;font-size:1.35rem;font-weight:800;line-height:1.15;color:${p.text}`;
  const imgStyle = 'display:block;width:100%;height:auto;border-radius:8px';

  function imageHtml(url, alt, decorative, style, aspectHint) {
    const src = imageSrc(url, aspectHint);
    if (!src) return '';
    const altText = decorative ? '' : String(alt || '');
    return `<img src="${esc(src)}" alt="${esc(altText)}" loading="lazy" style="${style || imgStyle}">`;
  }

  // Native popover enlargement, shared by Image Exhibit, Gallery, and
  // Nested Selector. JanitorAI's editor prefixes element IDs with
  // user-content- but leaves popovertarget unchanged, so buttons target
  // the prefixed ID. Placeholder slots never enlarge (nothing real to
  // read yet). seed must be unique per image within the bio.
  function enlargeHtml(seed, url, alt, decorative, caption, p) {
    if (!isValidHttpUrl(url)) return '';
    const popId = `bb-exhibit-${hashString(seed)}`;
    const target = `user-content-${popId}`;
    const cap = caption ? `<div style="margin-top:8px;opacity:.9;font-size:.92rem">${esc(caption)}</div>` : '';
    return `<div style="margin-top:8px"><button popovertarget="${target}" style="cursor:pointer;padding:6px 12px;border-radius:8px;border:1px solid ${p.accent};background:${p.background};color:${p.text};font-weight:700">Enlarge</button></div><div id="${popId}" popover="auto" style="max-width:min(94vw,900px);max-height:92vh;overflow:auto;padding:12px;border:1px solid ${p.accent};border-radius:12px;background:${p.panel};color:${p.text}">${imageHtml(url, alt, decorative, imgStyle)}${cap}<div style="margin-top:8px"><button popovertarget="${target}" popovertargetaction="hide" style="cursor:pointer;padding:6px 12px;border-radius:8px;border:1px solid ${p.accent};background:${p.background};color:${p.text};font-weight:700">Close</button></div></div>`;
  }


  // Gallery moodboard layouts (bento / square / polaroid). Swipe and
  // grid keep their original render path byte-identical; these are
  // additive. Free scroll only — no snap (verified fight, 2026-12-24).
  function renderGalleryMoodboard(block, palette) {
    const d = block.data, p = palette;
    const pos = d.cropPosition === 'top' ? 'top' : d.cropPosition === 'bottom' ? 'bottom' : 'center';
    const heading = d.heading ? `<div style="${headingStyle(p)};margin:12px 0 4px">${esc(d.heading)}</div>` : '';
    const label = esc(d.heading || 'Gallery');
    const cardPos = (card) => resolveImagePosition(card.imagePosition, 'top');
    const textBits = (card) =>
      (card.label ? `<div style="${eyebrowStyle(p)}">${esc(card.label)}</div>` : '') +
      (card.title ? `<div style="font-weight:800;font-size:1.05rem;line-height:1.2;margin:2px 0 4px">${esc(card.title)}</div>` : '') +
      (card.caption ? `<div style="opacity:.85;font-size:.92rem">${esc(card.caption)}</div>` : '');
    const enlarge = (card, ci) => d.enlargeImages && cardPos(card) !== 'none'
      ? enlargeHtml(block.id + ':' + (card.id || ci), card.imageUrl, card.imageAlt, card.imageDecorative,
          [card.title, card.caption].filter(Boolean).join(' — '), p) : '';
    const cards = d.cards || [];
    if (d.layout === 'polaroid') {
      const tiles = cards.map((card, ci) => {
        const posn = cardPos(card);
        const img = posn === 'none' ? '' : imageHtml(card.imageUrl, card.imageAlt, card.imageDecorative,
          `display:block;width:100%;height:auto;aspect-ratio:1/1;object-fit:cover;object-position:${pos}${posn === 'bottom' ? ';margin-top:10px' : ''}`, 'square');
        const cap = [card.title, card.caption].filter(Boolean).join(' — ');
        const capHtml = cap ? `<div style="font:italic 14px Georgia,serif;text-align:center;margin-top:10px">${esc(cap)}</div>` : '';
        const inner = posn === 'bottom' ? capHtml + img : img + capHtml;
        return `<div style="box-sizing:border-box;flex:0 0 min(72%,220px);background:#FBF8F1;color:#2B2118;padding:10px 10px 14px;border-radius:4px;box-shadow:0 3px 12px rgba(0,0,0,.35);line-height:1.4;overflow-wrap:anywhere">${inner}` +
          enlarge(card, ci) + `</div>`;
      }).join('');
      return `${heading}<div tabindex="0" role="region" aria-label="${label}" style="display:flex;gap:14px;overflow-x:auto;padding:10px 4px">${tiles}</div>`;
    }
    const bento = d.layout === 'bento';
    const tiles = cards.map((card, ci) => {
      const hero = bento && ci === 0;
      const posn = cardPos(card);
      const img = posn === 'none' ? '' : imageHtml(card.imageUrl, card.imageAlt, card.imageDecorative,
        imgStyle + `;aspect-ratio:1/1;object-fit:cover;object-position:${pos};margin:${posn === 'bottom' ? '10px 0 0' : '0 0 10px'}`, 'square');
      const span = hero ? 'grid-column:span 2;grid-row:span 2;' : '';
      const inner = posn === 'bottom' ? textBits(card) + img : img + textBits(card);
      return `<div style="box-sizing:border-box;min-width:0;${span}padding:14px;border-radius:12px;background:${p.panel};color:${p.text};border:1px solid ${p.accent}44;line-height:1.45;overflow-wrap:anywhere">${inner}${enlarge(card, ci)}</div>`;
    }).join('');
    const cols = bento
      ? 'repeat(auto-fit,minmax(min(100%,150px),1fr))'
      : 'repeat(2,minmax(0,1fr))';
    return `${heading}<div tabindex="0" role="region" aria-label="${label}" style="display:grid;grid-template-columns:${cols};gap:12px;padding:4px">${tiles}</div>`;
  }

  // ─── Block definitions ──────────────────────────────────────────────────

  registerBlock({
    type: 'text_panel',
    name: 'Text & Panel',
    thumbnail: '▭',
    menuGroup: 'structure', menuOrder: 2,
    description: 'A styled panel with an optional eyebrow label, heading, body text, and image. The default block for premises, hooks, and section copy. Image placement (imagePosition): top (banner), left/right (column beside the text), bottom, or none (hides the image, keeps URL/alt).',
    fields: [
      { key: 'eyebrow', type: 'text', label: 'Eyebrow label', purpose: 'Small label above the heading, e.g. WATCHTOWER // CASE FILE.' },
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Panel title.' },
      { key: 'body', type: 'markdown', label: 'Body', purpose: 'Main copy. Markdown-lite: **bold**, *italic*, links, blank-line paragraphs.' },
      { key: 'callout', type: 'toggle', label: 'Callout style', purpose: 'Accent left border and tinted fill, for warnings or alerts.' },
      ...imageClusterFields('image', IMAGE_POSITIONS)
    ],
    defaults: () => ({ eyebrow: '', heading: '', body: '', callout: false, imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'top' }),
    render(block, palette) {
      const d = block.data, p = palette;
      const pos = resolveImagePosition(d.imagePosition, 'top');
      const extra = d.callout ? `;border-left:4px solid ${p.accent}` : '';
      let text = '';
      if (d.eyebrow) text += `<div style="${eyebrowStyle(p)}">${esc(d.eyebrow)}</div>`;
      if (d.heading) text += `<div style="${headingStyle(p)}">${esc(d.heading)}</div>`;
      text += renderMarkdownLite(d.body, 'margin:0 0 10px');
      if (pos === 'none') return `<div style="${panelStyle(p, extra)}">${text}</div>`;
      if (pos === 'left' || pos === 'right') {
        const img = imageHtml(d.imageUrl, d.imageAlt, d.imageDecorative, imgStyle);
        if (!img) return `<div style="${panelStyle(p, extra)}">${text}</div>`;
        const imgCol = `<div style="flex:0 1 220px;min-width:150px">${img}</div>`;
        const textCol = `<div style="flex:1 1 260px;min-width:0">${text}</div>`;
        const cols = pos === 'left' ? imgCol + textCol : textCol + imgCol;
        return `<div style="${panelStyle(p, extra)}"><div style="display:flex;gap:16px;flex-wrap:wrap">${cols}</div></div>`;
      }
      const img = imageHtml(d.imageUrl, d.imageAlt, d.imageDecorative,
        imgStyle + (pos === 'bottom' ? ';margin:12px 0 0' : ';margin:0 0 12px'));
      return `<div style="${panelStyle(p, extra)}">${pos === 'bottom' ? text + img : img + text}</div>`;
    }
  });

  registerBlock({
    type: 'foldout',
    name: 'Foldout',
    thumbnail: '▾',
    menuGroup: 'structure', menuOrder: 4,
    description: 'A click-to-open disclosure for cast notes, scene options, credits, and exhibits. Independent by default; foldouts sharing a named group open one at a time.',
    fields: [
      { key: 'label', type: 'text', label: 'Label', purpose: 'The always-visible summary line.' },
      { key: 'body', type: 'markdown', label: 'Body', purpose: 'Revealed copy. Markdown-lite supported.' },
      { key: 'defaultOpen', type: 'toggle', label: 'Open by default', purpose: 'Starts expanded when the bio loads.' },
      { key: 'group', type: 'text', label: 'Exclusive group (optional)', purpose: 'Foldouts with the same group name open one at a time. Blank = independent.' }
    ],
    defaults: () => ({ label: '', body: '', defaultOpen: false, group: '' }),
    render(block, palette) {
      const d = block.data, p = palette;
      const group = String(d.group || '').trim();
      const nameAttr = group ? ` name="bb-g-${hashString(group.toLowerCase())}"` : '';
      const openAttr = d.defaultOpen ? ' open' : '';
      return `<details${nameAttr}${openAttr} style="box-sizing:border-box;margin:8px 0;padding:10px 14px;border:1px solid ${p.accent}55;border-radius:10px;background:${p.panel};color:${p.text};line-height:1.55;overflow-wrap:anywhere"><summary style="cursor:pointer;font-weight:700;color:${p.text}">${esc(d.label || 'Details')}</summary><div style="margin-top:8px">${renderMarkdownLite(d.body, 'margin:0 0 10px')}</div></details>`;
    }
  });

  registerBlock({
    type: 'gallery',
    name: 'Gallery',
    thumbnail: '▦',
    menuGroup: 'structure', menuOrder: 5,
    description: 'Repeatable cards in a swipeable row, wrapping grid, or moodboard layout (bento hero+tiles, square 2x2, polaroid strip). Cards can be text-only or carry an image, label, title, and caption. Aspect choice applies to swipe/grid; moodboard layouts crop square. Rules: swipe/grid for exhibits and portraits that must be read; bento/square/polaroid for mood and aesthetic, where images carry and captions whisper; polaroid captions are handwritten asides, not titles; do not mix document artwork into a moodboard — it will be cropped. Per-card image placement (cards[].imagePosition): top, bottom, or none (hides that card image, keeps URL/alt); left/right do not apply inside gallery tiles.',
    fields: [
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Optional gallery title.' },
      { key: 'layout', type: 'choice', label: 'Layout', options: ['swipe', 'grid', 'bento', 'square', 'polaroid'], purpose: 'Swipe Row scrolls sideways; Wrapping Grid flows onto new rows; Bento is hero+tiles moodboard; Square is a 2x2 grid; Polaroid is a white-frame photo strip.' },
      { key: 'aspect', type: 'choice', label: 'Image aspect', options: ['natural', 'landscape', 'portrait', 'square'], purpose: 'Natural keeps each image as-is; others crop uniformly (landscape 3:2, portrait 2:3).' },
      { key: 'cropPosition', type: 'choice', label: 'Crop position', options: ['top', 'center', 'bottom'], purpose: 'Which part of the image survives a uniform crop.' },
      { key: 'enlargeImages', type: 'toggle', label: 'Enlarge buttons', purpose: 'Native popover enlargement on every card image — for document artwork that must be readable. Placeholder slots never enlarge.' },
      {
        key: 'cards', type: 'list', label: 'Cards', purpose: 'One card per exhibit, portrait, or scene.',
        itemFields: [
          ...imageClusterFields('image', ['top', 'bottom', 'none']),
          { key: 'label', type: 'text', label: 'Label', purpose: 'Small label, e.g. EXHIBIT A.' },
          { key: 'title', type: 'text', label: 'Title', purpose: 'Card title.' },
          { key: 'caption', type: 'text', label: 'Caption', purpose: 'Short caption under the title.' }
        ],
        itemDefaults: () => ({ imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'top', label: '', title: '', caption: '' })
      }
    ],
    defaults: () => ({ heading: '', layout: 'swipe', aspect: 'natural', cropPosition: 'center', enlargeImages: false, cards: [] }),
    render(block, palette) {
      const d = block.data, p = palette;
      if (d.layout === 'bento' || d.layout === 'square' || d.layout === 'polaroid') {
        return renderGalleryMoodboard(block, palette);
      }
      const aspectCss = { landscape: 'aspect-ratio:3/2;object-fit:cover;', portrait: 'aspect-ratio:2/3;object-fit:cover;', square: 'aspect-ratio:1/1;object-fit:cover;' }[d.aspect] || '';
      const posCss = aspectCss ? `object-position:${d.cropPosition === 'top' ? 'top' : d.cropPosition === 'bottom' ? 'bottom' : 'center'};` : '';
      const cards = (d.cards || []).map((card, ci) => {
        const posn = resolveImagePosition(card.imagePosition, 'top');
        const img = posn === 'none' ? '' : imageHtml(card.imageUrl, card.imageAlt, card.imageDecorative,
          imgStyle + ';' + aspectCss + posCss + (posn === 'bottom' ? 'margin:10px 0 0' : 'margin:0 0 10px'), d.aspect);
        let text = '';
        if (card.label) text += `<div style="${eyebrowStyle(p)}">${esc(card.label)}</div>`;
        if (card.title) text += `<div style="font-weight:800;font-size:1.05rem;line-height:1.2;margin:2px 0 4px">${esc(card.title)}</div>`;
        if (card.caption) text += `<div style="opacity:.85;font-size:.92rem">${esc(card.caption)}</div>`;
        let inner = posn === 'bottom' ? text + img : img + text;
        if (d.enlargeImages && posn !== 'none') inner += enlargeHtml(block.id + ':' + (card.id || ci), card.imageUrl, card.imageAlt, card.imageDecorative, [card.title, card.caption].filter(Boolean).join(' — '), p);
        const flex = d.layout === 'grid'
          ? 'box-sizing:border-box;min-width:0;padding:14px;border-radius:12px'
          : 'box-sizing:border-box;flex:0 0 min(82%,250px);scroll-snap-align:start;padding:14px;border-radius:12px';
        return `<div style="${flex};background:${p.panel};color:${p.text};border:1px solid ${p.accent}44;line-height:1.45;overflow-wrap:anywhere">${inner}</div>`;
      }).join('');
      const rowStyle = d.layout === 'grid'
        ? 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;padding:4px'
        : 'display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x proximity;padding:8px 4px';
      const heading = d.heading ? `<div style="${headingStyle(p)};margin:12px 0 4px">${esc(d.heading)}</div>` : '';
      return `${heading}<div tabindex="0" role="region" aria-label="${esc(d.heading || 'Gallery')}" style="${rowStyle}">${cards}</div>`;
    }
  });

  registerBlock({
    type: 'nested_selector',
    name: 'Nested Selector',
    thumbnail: '☰',
    menuGroup: 'structure', menuOrder: 6,
    description: 'Two-level selector: exclusive outer items (forms, suits, dossiers), each with an optional image, intro, and inner readouts grouped per item. Inner state persists while switching outer items. Per-item image placement (items[].imagePosition): top, left/right (column beside intro/readouts), bottom, or none (hides image and its enlarge button, keeps URL/alt).',
    fields: [
      { key: 'eyebrow', type: 'text', label: 'Eyebrow label', purpose: 'Small label above the heading.' },
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Selector title, e.g. LUNA // CONFIGURATION SELECTOR.' },
      { key: 'enlargeImages', type: 'toggle', label: 'Enlarge buttons', purpose: 'Native popover enlargement on every item image — for dossier/document artwork that must be readable. Placeholder slots never enlarge.' },
      {
        key: 'items', type: 'list', label: 'Outer items', purpose: 'One per form/configuration. Numbering is generated from position.',
        itemFields: [
          { key: 'name', type: 'text', label: 'Name', purpose: 'Item name, e.g. Autonomous.' },
          { key: 'subtitle', type: 'text', label: 'Subtitle', purpose: 'Tagline, e.g. The Companion.' },
          ...imageClusterFields('image', IMAGE_POSITIONS),
          { key: 'intro', type: 'markdown', label: 'Intro', purpose: 'Optional copy above the readouts.' },
          {
            key: 'readouts', type: 'list', label: 'Inner readouts', purpose: 'Labelled disclosures inside this item only.',
            itemFields: [
              { key: 'label', type: 'text', label: 'Label', purpose: 'Readout label, e.g. Sensors.' },
              { key: 'body', type: 'markdown', label: 'Body', purpose: 'Readout copy.' }
            ],
            itemDefaults: () => ({ label: '', body: '' })
          }
        ],
        itemDefaults: () => ({ name: '', subtitle: '', imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'top', intro: '', readouts: [{ id: generateId(), label: 'Sensors', body: '' }] })
      }
    ],
    defaults: () => ({ eyebrow: '', heading: '', enlargeImages: false, items: [] }),
    render(block, palette) {
      const d = block.data, p = palette;
      const outerName = `bb-sel-${hashString(block.id)}`;
      const items = (d.items || []).map((item, idx) => {
        const num = String(idx + 1).padStart(2, '0');
        const title = [item.name, item.subtitle].filter(Boolean).join(' · ');
        const pos = resolveImagePosition(item.imagePosition, 'top');
        const innerName = `bb-sel-${hashString(block.id + ':' + (item.id || idx))}`;
        const readouts = (item.readouts || []).map((r, ri) =>
          `<details name="${innerName}"${ri === 0 ? ' open' : ''} style="margin:6px 0;padding:8px 12px;border:1px solid ${p.accent}44;border-radius:8px;background:${p.background};color:${p.text}"><summary style="cursor:pointer;font-weight:700">${esc(r.label || 'Readout')}</summary><div style="margin-top:6px">${renderMarkdownLite(r.body, 'margin:0 0 8px')}</div></details>`
        ).join('');
        const content = `${renderMarkdownLite(item.intro, 'margin:0 0 10px')}${readouts}`;
        let inner = content;
        if (pos !== 'none') {
          const enlarge = d.enlargeImages
            ? enlargeHtml(block.id + ':' + (item.id || idx), item.imageUrl, item.imageAlt, item.imageDecorative, title, p) : '';
          if (pos === 'left' || pos === 'right') {
            const img = imageHtml(item.imageUrl, item.imageAlt, item.imageDecorative, imgStyle);
            if (img) {
              const imgCol = `<div style="flex:0 1 220px;min-width:150px">${img}${enlarge}</div>`;
              const textCol = `<div style="flex:1 1 260px;min-width:0">${content}</div>`;
              inner = `<div style="display:flex;gap:16px;flex-wrap:wrap">${pos === 'left' ? imgCol + textCol : textCol + imgCol}</div>`;
            }
          } else {
            const img = imageHtml(item.imageUrl, item.imageAlt, item.imageDecorative,
              imgStyle + (pos === 'bottom' ? ';margin:12px 0 0' : ';margin:0 0 12px'));
            inner = pos === 'bottom' ? `${content}${img}${enlarge}` : `${img}${enlarge}${content}`;
          }
        }
        return `<details name="${outerName}"${idx === 0 ? ' open' : ''} style="box-sizing:border-box;margin:8px 0;padding:12px 14px;border:1px solid ${p.accent}55;border-radius:10px;background:${p.panel};color:${p.text};line-height:1.55;overflow-wrap:anywhere"><summary style="cursor:pointer;font-weight:800">${num} / ${esc(title || 'Item')}</summary><div style="margin-top:10px">${inner}</div></details>`;
      }).join('');
      let head = '';
      if (d.eyebrow) head += `<div style="${eyebrowStyle(p)};margin-top:12px">${esc(d.eyebrow)}</div>`;
      if (d.heading) head += `<div style="${headingStyle(p)}">${esc(d.heading)}</div>`;
      return `${head}${items}`;
    }
  });

  registerBlock({
    type: 'chat_thread',
    name: 'Chat Thread',
    thumbnail: '💬',
    menuGroup: 'artifacts', menuOrder: 1,
    description: 'A fictional message thread: channel title, a speaker roster defined once (name, accent, optional avatar URL), and message rows that pick a speaker. Per-speaker avatar placement (speakers[].avatarPosition): left, right, or none (hides the avatar, keeps URL/alt); top/bottom do not apply to a message row.',
    fields: [
      { key: 'channel', type: 'text', label: 'Channel title', purpose: 'Thread heading, e.g. #field-team.' },
      { key: 'subtitle', type: 'text', label: 'Subtitle', purpose: 'Optional line under the channel title.' },
      {
        key: 'speakers', type: 'list', label: 'Speakers', purpose: 'Define each speaker once; renaming or recoloring updates all their messages.',
        itemFields: [
          { key: 'name', type: 'text', label: 'Display name', purpose: 'Name shown on messages.' },
          { key: 'accent', type: 'color', label: 'Accent color', purpose: 'Speaker name/bubble accent.' },
          ...imageClusterFields('avatar', ['left', 'right', 'none'], 'Avatar')
        ],
        itemDefaults: () => ({ name: '', accent: '#35C4E8', avatarUrl: '', avatarAlt: '', avatarDecorative: true, avatarPosition: 'left' })
      },
      {
        key: 'messages', type: 'list', label: 'Messages', purpose: 'One row per message, in order.',
        itemFields: [
          { key: 'speakerId', type: 'speaker', label: 'Speaker', purpose: 'Who sent this message.' },
          { key: 'text', type: 'markdown', label: 'Message', purpose: 'Message copy. Markdown-lite supported.' }
        ],
        itemDefaults: () => ({ speakerId: '', text: '' })
      }
    ],
    defaults: () => ({ channel: '', subtitle: '', speakers: [], messages: [] }),
    render(block, palette) {
      const d = block.data, p = palette;
      const speakers = new Map((d.speakers || []).map(s => [s.id, s]));
      const rows = (d.messages || []).map(msg => {
        const sp = speakers.get(msg.speakerId) || { name: 'Unknown', accent: p.accent };
        const accent = normalizeColor(sp.accent, p.accent);
        const avatarPos = resolveImagePosition(sp.avatarPosition, 'left');
        const avatarSrc = avatarPos === 'none' ? '' : imageSrc(sp.avatarUrl, 'square');
        const avatar = avatarSrc
          ? `<img src="${esc(avatarSrc)}" alt="${esc(sp.avatarDecorative ? '' : (sp.avatarAlt || ''))}" loading="lazy" style="width:32px;height:32px;border-radius:50%;object-fit:cover;flex:0 0 auto">`
          : '';
        const bubble = `<div style="min-width:0"><div style="font-weight:800;color:${accent}">${esc(sp.name || 'Unknown')}</div><div style="background:${p.background};border:1px solid ${accent}55;border-radius:4px 12px 12px 12px;padding:8px 12px">${renderMarkdownLite(msg.text, 'margin:0 0 6px')}</div></div>`;
        return `<div style="display:flex;gap:10px;margin:0 0 10px;align-items:flex-start">${avatarPos === 'right' ? bubble + avatar : avatar + bubble}</div>`;
      }).join('');
      let head = '';
      if (d.channel) head += `<div style="font-weight:800;font-size:1.1rem;color:${p.text}">${esc(d.channel)}</div>`;
      if (d.subtitle) head += `<div style="opacity:.8;font-size:.9rem;margin-bottom:10px">${esc(d.subtitle)}</div>`;
      return `<div style="${panelStyle(p)}">${head}${rows}</div>`;
    }
  });

  const paperFields = () => ([
    { key: 'paper', type: 'color', label: 'Paper color', purpose: 'Slip/receipt background.' },
    { key: 'ink', type: 'color', label: 'Ink color', purpose: 'Slip/receipt text.' }
  ]);
  const tornEdgeStyle = 'mask:conic-gradient(from 135deg at 50% 0,#000 90deg,transparent 0) top/10px 5px repeat-x,linear-gradient(#000 0 0) center/100% calc(100% - 9px) no-repeat,conic-gradient(from -45deg at 50% 100%,#000 90deg,transparent 0) bottom/10px 5px repeat-x;';

  registerBlock({
    type: 'intake_slip',
    name: 'Intake Slip',
    thumbnail: '🧾',
    menuGroup: 'artifacts', menuOrder: 9,
    description: 'A paper evidence/intake slip: heading, label/value rows, optional torn edge. Readable as a plain rectangle if the edge effect is stripped.',
    fields: [
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Slip title, e.g. EVIDENCE INTAKE.' },
      {
        key: 'rows', type: 'list', label: 'Rows', purpose: 'Label/value pairs.',
        itemFields: [
          { key: 'label', type: 'text', label: 'Label', purpose: 'Row label, e.g. STATUS.' },
          { key: 'value', type: 'text', label: 'Value', purpose: 'Row value.' }
        ],
        itemDefaults: () => ({ label: '', value: '' })
      },
      { key: 'note', type: 'markdown', label: 'Note', purpose: 'Optional closing line.' },
      { key: 'tornEdge', type: 'toggle', label: 'Torn edge', purpose: 'Serrated paper edge effect.' },
      ...paperFields()
    ],
    defaults: () => ({ heading: '', rows: [], note: '', tornEdge: true, paper: '#F4EFE5', ink: '#302923' }),
    render(block, palette) {
      const d = block.data;
      const paper = normalizeColor(d.paper, '#F4EFE5'), ink = normalizeColor(d.ink, '#302923');
      const rows = (d.rows || []).filter(r => r.label || r.value).map(r =>
        `<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px"><span>${esc(r.label)}</span><strong>${esc(r.value)}</strong></div>`
      ).join('');
      const head = d.heading ? `<div style="text-align:center;font-weight:800">${esc(d.heading)}</div><hr style="border:0;border-top:1px dashed ${ink}88;margin:10px 0">` : '';
      const note = d.note ? `<hr style="border:0;border-top:1px dashed ${ink}88;margin:10px 0">${renderMarkdownLite(d.note, 'margin:0 0 6px')}` : '';
      return `<div style="box-sizing:border-box;max-width:420px;margin:14px auto;padding:20px;background:${paper};color:${ink};font:14px/1.5 ui-monospace,monospace;overflow-wrap:anywhere;${d.tornEdge ? tornEdgeStyle : 'border-radius:4px;'}">${head}${rows}${note}</div>`;
    }
  });

  registerBlock({
    type: 'image_exhibit',
    name: 'Image Exhibit',
    thumbnail: '🖼',
    menuGroup: 'structure', menuOrder: 7,
    description: 'A framed image with caption, optional native enlarge (popover), and a labeled link to the original as fallback. Image placement (imagePosition): top (shown) or none (whole exhibit hidden, URL/alt/caption kept for quick re-enable); other positions do not apply — the image is the block.',
    fields: [
      ...imageClusterFields('image', ['top', 'none']),
      { key: 'caption', type: 'text', label: 'Caption', purpose: 'Caption under the image.' },
      { key: 'enlarge', type: 'toggle', label: 'Enlarge button', purpose: 'Native popover enlargement. Buttons target the ID JanitorAI produces.' },
      { key: 'originalLabel', type: 'text', label: 'Original link label', purpose: 'Text of the fallback link to the full image.' }
    ],
    defaults: () => ({ imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'top', caption: '', enlarge: true, originalLabel: 'View original' }),
    render(block, palette) {
      const d = block.data, p = palette;
      if (resolveImagePosition(d.imagePosition, 'top') === 'none') return '';
      if (!imageSrc(d.imageUrl)) return '';
      const placeholder = isPlaceholderUrl(d.imageUrl) || isAssetRef(d.imageUrl);
      const url = imageSrc(d.imageUrl);
      const img = imageHtml(url, d.imageAlt, d.imageDecorative, imgStyle);
      const caption = d.caption ? `<div style="margin-top:8px;opacity:.9;font-size:.92rem">${esc(d.caption)}</div>` : '';
      const original = placeholder ? '' : `<div style="margin-top:6px"><a href="${esc(url)}" style="color:${p.accent};font-weight:700">${esc(d.originalLabel || 'View original')}</a></div>`;
      const enlarge = d.enlarge
        ? enlargeHtml(block.id, d.imageUrl, d.imageAlt, d.imageDecorative, d.caption, p) : '';
      return `<div style="${panelStyle(p)}">${img}${caption}${enlarge}${original}</div>`;
    }
  });

  // Receipt — added through the registry like every other block; the
  // editor core has no receipt-specific code. (Registry-extension test.)
  function parseMoneyToCents(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.\-]/g, ''));
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100);
  }
  function formatMoney(cents, symbol) {
    const sign = cents < 0 ? '-' : '';
    const abs = Math.abs(cents);
    return `${sign}${symbol}${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
  }
  function receiptTotals(data) {
    const lines = (data.lines || []).filter(l => String(l.item || '').trim() !== '' || parseMoneyToCents(l.unitPrice) !== null);
    let total = 0;
    const computed = lines.map(l => {
      const qty = Number.isInteger(Number(l.quantity)) ? Number(l.quantity) : 0;
      const unit = parseMoneyToCents(l.unitPrice) ?? 0;
      const lineTotal = qty * unit;
      total += lineTotal;
      return { ...l, quantity: qty, unitCents: unit, lineTotalCents: lineTotal };
    });
    return { lines: computed, totalCents: total };
  }

  registerBlock({
    type: 'receipt',
    name: 'Receipt',
    thumbnail: '🧮',
    menuGroup: 'artifacts', menuOrder: 10,
    description: 'An itemized paper receipt: quantity × item × unit price lines with a computed total. Negative lines are comps/discounts. No tax or tip machinery.',
    fields: [
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Receipt title, e.g. BAR TAB.' },
      { key: 'currency', type: 'text', label: 'Currency symbol', purpose: 'Prefix for amounts; fictional units allowed.' },
      {
        key: 'lines', type: 'list', label: 'Lines', purpose: 'Whole-number quantities; negative price = comp/discount.',
        itemFields: [
          { key: 'quantity', type: 'number', label: 'Qty', purpose: 'Whole number.' },
          { key: 'item', type: 'text', label: 'Item', purpose: 'Line item name.' },
          { key: 'unitPrice', type: 'money', label: 'Unit price', purpose: 'Price per unit.' }
        ],
        itemDefaults: () => ({ quantity: 1, item: '', unitPrice: '' })
      },
      { key: 'note', type: 'markdown', label: 'Note', purpose: 'Optional clerk’s note.' },
      { key: 'tornEdge', type: 'toggle', label: 'Torn edge', purpose: 'Serrated paper edge effect.' },
      ...paperFields()
    ],
    defaults: () => ({ heading: '', currency: '$', lines: [], note: '', tornEdge: true, paper: '#F4EFE5', ink: '#302923' }),
    render(block, palette) {
      const d = block.data;
      const paper = normalizeColor(d.paper, '#F4EFE5'), ink = normalizeColor(d.ink, '#302923');
      const symbol = String(d.currency ?? '$');
      const { lines, totalCents } = receiptTotals(d);
      const rows = lines.map(l =>
        `<div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px"><span>${l.quantity} × ${esc(l.item)}</span><span>${formatMoney(l.lineTotalCents, esc(symbol))}</span></div>`
      ).join('');
      const head = d.heading ? `<div style="text-align:center;font-weight:800">${esc(d.heading)}</div><hr style="border:0;border-top:1px dashed ${ink}88;margin:10px 0">` : '';
      const note = d.note ? `<hr style="border:0;border-top:1px dashed ${ink}88;margin:10px 0">${renderMarkdownLite(d.note, 'margin:0 0 6px')}` : '';
      return `<div style="box-sizing:border-box;max-width:420px;margin:14px auto;padding:20px;background:${paper};color:${ink};font:14px/1.5 ui-monospace,monospace;overflow-wrap:anywhere;${d.tornEdge ? tornEdgeStyle : 'border-radius:4px;'}">${head}${rows}<hr style="border:0;border-top:1px dashed ${ink}88;margin:10px 0"><div style="display:flex;justify-content:space-between;font-weight:800"><span>TOTAL</span><span>${formatMoney(totalCents, esc(symbol))}</span></div>${note}</div>`;
    }
  });

  registerBlock({
    type: 'divider',
    name: 'Divider',
    thumbnail: '➖',
    menuGroup: 'structure', menuOrder: 8,
    description: 'Breathing room between sections: a rule, an ornament, or plain space, with an optional centered label. Use between major sections so the bio does not read as one dense wall.',
    fields: [
      { key: 'label', type: 'text', label: 'Label (optional)', purpose: 'Centered section label, e.g. THE RESIDENTS.' },
      { key: 'style', type: 'choice', label: 'Style', purpose: 'Rule line, ornament, or space only.', options: ['rule', 'ornament', 'space'] },
      { key: 'size', type: 'choice', label: 'Size', purpose: 'How much vertical space.', options: ['small', 'medium', 'large'] }
    ],
    defaults: () => ({ label: '', style: 'rule', size: 'medium' }),
    render(block, palette) {
      const d = block.data;
      const pad = d.size === 'large' ? 30 : d.size === 'small' ? 10 : 20;
      const label = d.label
        ? `<div style="text-align:center;color:${palette.text};font:700 11px monospace;letter-spacing:.22em;text-transform:uppercase;margin:0 0 8px">${esc(d.label)}</div>` : '';
      const mark = d.style === 'space' ? ''
        : d.style === 'ornament'
          ? `<div style="text-align:center;color:${palette.accent};font-size:15px;letter-spacing:.6em">✦ ✦ ✦</div>`
          : `<div style="border-top:1px solid ${palette.accent}66"></div>`;
      return `<div style="box-sizing:border-box;padding:${pad}px 8px">${label}${mark}</div>`;
    }
  });

  const eyebrowHtml = (text, p) => text ? `<div style="${eyebrowStyle(p)}">${esc(text)}</div>` : '';
  const headingHtml = (text, p) => text ? `<div style="${headingStyle(p)}">${esc(text)}</div>` : '';

  registerBlock({
    type: 'stat_meters', name: 'Stat Meters', thumbnail: '📊', menuGroup: 'artifacts', menuOrder: 7,
    description: 'Labeled stat bars with numeric readouts — Marvel Power Grid energy. Use for powers, threat levels, condition, reputation. Subject image placement (imagePosition): left/right (portrait column), top/bottom (banner), or none (hides the image, keeps URL/alt).',
    fields: [
      { key: 'eyebrow', type: 'text', label: 'Eyebrow', purpose: 'Small label above heading.' },
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Block title, e.g. POWER GRID.' },
      { key: 'max', type: 'number', label: 'Scale max', purpose: 'Top of scale, e.g. 7 for Marvel grid or 100.' },
      ...imageClusterFields('image', IMAGE_POSITIONS),
      { key: 'stats', type: 'list', label: 'Stats', purpose: 'One bar per stat.',
        itemFields: [
          { key: 'label', type: 'text', label: 'Label', purpose: 'Stat name.' },
          { key: 'value', type: 'number', label: 'Value', purpose: 'Whole number on the scale.' },
          { key: 'color', type: 'color', label: 'Bar color (optional)', purpose: 'Per-stat accent.' },
          { key: 'note', type: 'text', label: 'Note (optional)', purpose: 'Short qualifier.' }
        ],
        itemDefaults: () => ({ label: '', value: 0, color: '', note: '' }) }
    ],
    defaults: () => ({ eyebrow: '', heading: '', max: 7, imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'left', stats: [] }),
    render(block, palette) {
      const d = block.data;
      const max = Math.max(1, Number(d.max) || 7);
      const rows = (d.stats || []).filter(s => String(s.label || '').trim()).map(s => {
        const v = Math.max(0, Math.min(max, Number(s.value) || 0));
        const pct = Math.round((v / max) * 100);
        const color = isHexColor(s.color) ? normalizeColor(s.color) : palette.accent;
        return `<div style="margin:0 0 10px"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px"><span style="font-weight:700">${esc(s.label)}${s.note ? ` <span style="opacity:.75;font-weight:400">· ${esc(s.note)}</span>` : ''}</span><span style="font-family:monospace;font-weight:800">${v}/${max}</span></div><div style="height:10px;border-radius:5px;background:${palette.background};border:1px solid ${color}66;overflow:hidden"><div style="height:100%;width:${pct}%;background:${color};border-radius:5px"></div></div></div>`;
      }).join('');
      const head = `${eyebrowHtml(d.eyebrow, palette)}${headingHtml(d.heading, palette)}`;
      const pos = resolveImagePosition(d.imagePosition, 'left');
      const banner = pos === 'top' || pos === 'bottom';
      const hasImg = pos !== 'none' && imageSrc(d.imageUrl, banner ? 'banner' : 'portrait');
      if (hasImg && banner) {
        const img = imageHtml(d.imageUrl, d.imageAlt, d.imageDecorative,
          imgStyle + (pos === 'bottom' ? ';margin:12px 0 0' : ';margin:0 0 12px'), 'banner');
        return `<div style="${panelStyle(palette)}">${pos === 'bottom' ? head + rows + img : img + head + rows}</div>`;
      }
      if (hasImg) {
        const img = imageHtml(d.imageUrl, d.imageAlt, d.imageDecorative, 'display:block;width:100%;height:auto;border-radius:8px', 'portrait');
        const imgCol = `<div style="flex:0 1 180px;min-width:140px">${img}</div>`;
        const textCol = `<div style="flex:1 1 260px;min-width:0">${head}${rows}</div>`;
        return `<div style="${panelStyle(palette)}"><div style="display:flex;gap:16px;flex-wrap:wrap">${pos === 'right' ? textCol + imgCol : imgCol + textCol}</div></div>`;
      }
      return `<div style="${panelStyle(palette)}">${head}${rows}</div>`;
    }
  });

  registerBlock({
    type: 'alert_banner', name: 'Alert Banner', thumbnail: '⚠️', menuGroup: 'artifacts', menuOrder: 3,
    description: 'Thin loud strip for warnings, transmissions, clearance notices. One line, impossible to miss.',
    fields: [
      { key: 'tone', type: 'choice', label: 'Tone', purpose: 'Severity styling.', options: ['warning', 'transmission', 'classified', 'notice'] },
      { key: 'text', type: 'text', label: 'Text', purpose: 'The alert line.' },
      { key: 'scroll', type: 'toggle', label: 'Scrolling text', purpose: 'Marquee scroll — verified working on JanitorAI 2026-12-20.' }
    ],
    defaults: () => ({ tone: 'warning', text: '', scroll: false }),
    render(block, palette) {
      const d = block.data;
      const tones = { warning: '#E8A33D', transmission: palette.accent, classified: '#C0392B', notice: palette.accent };
      const color = tones[d.tone] || palette.accent;
      const icons = { warning: '⚠', transmission: '◉', classified: '⬢', notice: '◆' };
      const icon = `<span style="margin-right:8px">${icons[d.tone] || '◆'}</span>`;
      const line = d.scroll ? `<marquee behavior="scroll" direction="left">${icon}${esc(d.text)}</marquee>` : `${icon}${esc(d.text)}`;
      return `<div style="box-sizing:border-box;margin:12px 0;padding:10px 14px;border:1px solid ${color};border-left:6px solid ${color};border-radius:6px;background:${palette.panel};color:${palette.text};font:700 12px monospace;letter-spacing:.14em;text-transform:uppercase;overflow-wrap:anywhere">${line}</div>`;
    }
  });

  // ─── Content Warning ──────────────────────────────────────────────────
  // JanitorAI Dead Dove / content-warning criteria as a checkbox tree
  // (help.janitorai.com, fetched 2026-12-24). Warnings must be visible,
  // clear, and specific, and reviewable before use — so this block has
  // NO foldout/collapse/hidden variant by design, and only checked
  // items render. Placement: last block in the bio (Bradley's ruling,
  // 2026-12-24) — the bio ends on the warning, nothing after it.
  const CONTENT_WARNING_GROUPS = [
    { id: 'sexual-consent', label: 'Sexual consent', severity: 'dead_dove', items: [
      { id: 'sexual-assault', label: 'Sexual assault (SA)' },
      { id: 'non-consensual', label: 'Non-consensual (Non-con)' },
      { id: 'dubious-consent', label: 'Dubious consent (Dub-con)' },
      { id: 'consensual-non-consent', label: 'Consensual non-consent (CNC)' }
    ] },
    { id: 'violence-abuse', label: 'Violence and Abuse', severity: 'dead_dove', items: [
      { id: 'murder', label: 'Murder' },
      { id: 'violence', label: 'Violence, graphic or non-graphic' },
      { id: 'domestic-violence', label: 'Domestic violence' },
      { id: 'physical-abuse', label: 'Physical abuse' },
      { id: 'psychological-abuse', label: 'Psychological or emotional abuse' },
      { id: 'torture', label: 'Torture' },
      { id: 'cannibalism', label: 'Cannibalism' }
    ] },
    { id: 'self-harm-mental-health', label: 'Self-harm and Mental Health', severity: 'dead_dove', items: [
      { id: 'self-harm', label: 'Self-harm' },
      { id: 'suicide', label: 'Suicide or suicidal ideation' },
      { id: 'eating-disorders', label: 'Eating disorders' },
      { id: 'ptsd', label: 'PTSD' }
    ] },
    { id: 'fetish-dead-dove', label: 'Explicit fetish content', severity: 'dead_dove', items: [
      { id: 'vore', label: 'Vore' },
      { id: 'bloodplay', label: 'Bloodplay' }
    ] },
    { id: 'discrimination', label: 'Discrimination', severity: 'dead_dove', items: [
      { id: 'sexism', label: 'Misogyny/Misandry/Sexism' },
      { id: 'homophobia', label: 'Homophobia (internalized or not)' },
      { id: 'racism', label: 'Racism (fantastical or not)' },
      { id: 'xenophobia', label: 'Xenophobia (fantastical or not)' },
      { id: 'transphobia', label: 'Transphobia (internalized or not)' },
      { id: 'other-discrimination', label: 'Any other discrimination based on protected characteristics' }
    ] },
    { id: 'war-exploitation', label: 'War and Exploitation', severity: 'dead_dove', items: [
      { id: 'war-themes', label: 'War themes' },
      { id: 'slavery', label: 'Slavery or forced servitude' },
      { id: 'forced-prostitution', label: 'Forced prostitution and/or sexual exploitation' }
    ] },
    { id: 'crime', label: 'Crime and Criminal Activity', severity: 'dead_dove', items: [
      { id: 'organized-crime', label: 'Organized crime (gangs, mafia, yakuza, etc.)' },
      { id: 'criminal-acts', label: 'Any specific criminal acts or environments' }
    ] },
    { id: 'fetish-content-warning', label: 'Explicit fetish content', severity: 'content_warning', items: [
      { id: 'watersports', label: 'Watersports' },
      { id: 'scat', label: 'Scat' },
      { id: 'fart-content', label: 'Fart-related content' },
      { id: 'abdl', label: 'ABDL' },
      { id: 'age-play', label: 'Age play' }
    ] },
    { id: 'relationships', label: 'Relationships', severity: 'content_warning', items: [
      { id: 'infidelity', label: 'Infidelity or cheating' },
      { id: 'fauxcest', label: 'Fauxcest (adopcest, stepcest)' }
    ] }
  ];
  const CONTENT_WARNING_ITEM_IDS = new Set(
    CONTENT_WARNING_GROUPS.flatMap(g => g.items.map(i => i.id)));
  const CONTENT_WARNING_CUSTOM_MAX = 12;
  const CW_DEFAULT_INTRO = 'The following content may be present:';
  const CW_DEFAULT_JUDGMENT = 'While additional potentially triggering content may arise incidentally from the setting or player-directed storytelling, the themes listed above are explicitly accounted for in the bot\'s design. Individuals wishing to enjoy this bot are encouraged to exercise their own judgment regarding the stories they choose to explore.';

  // Checked ids in catalog order, unknown ids dropped, duplicates gone.
  function normalizeCheckedWarnings(value) {
    const set = new Set(Array.isArray(value) ? value : []);
    return CONTENT_WARNING_GROUPS.flatMap(g => g.items.map(i => i.id)).filter(id => set.has(id));
  }
  function hasDeadDoveItems(checked) {
    const set = new Set(normalizeCheckedWarnings(checked));
    return CONTENT_WARNING_GROUPS.some(g => g.severity === 'dead_dove' &&
      g.items.some(i => set.has(i.id)));
  }
  // Auto: Dead Dove title iff any Dead Dove item is checked.
  function contentWarningTitle(data) {
    const mode = data && data.titleMode;
    if (mode === 'dead_dove') return 'DEAD DOVE WARNING';
    if (mode === 'content_warning') return 'CONTENT WARNING';
    return hasDeadDoveItems(data && data.checked) ? 'DEAD DOVE WARNING' : 'CONTENT WARNING';
  }
  function customWarningLines(data) {
    return String((data && data.customItems) || '').split(/\r?\n/)
      .map(l => l.trim()).filter(Boolean).slice(0, CONTENT_WARNING_CUSTOM_MAX);
  }
  // Item-id catalog for the Assistant: it emits ids, never labels.
  const cwChecklistPurpose = 'Array of checked item ids (ids only, never labels). ' +
    CONTENT_WARNING_GROUPS.map(g =>
      `${g.severity === 'dead_dove' ? 'Dead Dove' : 'Content Warning'} — ${g.label}: ` +
      g.items.map(i => `${i.id} (${i.label})`).join(', ')).join('. ') + '.';

  registerBlock({
    type: 'content_warning', name: 'Content Warning', thumbnail: '🕊️', menuGroup: 'artifacts', menuOrder: 4,
    description: 'JanitorAI Dead Dove / content-warning panel with a checkbox tree of the official criteria categories. Only checked items render, grouped by category. Grammar: place this as the LAST block in the bio — the bio ends on the warning, with nothing after it. Check ONLY themes hard-coded or explicitly mentioned in the bot definition (personality, scenario, lore, openings); a theme that could merely arise from player direction does not get checked, and absent themes never get warned for — over-warning is its own dishonesty. Warnings stay visible, clear, and specific: this block deliberately has no foldout or hidden variant, never bury it inside a section or device pane, and never soften item labels into euphemisms. titleMode auto titles it DEAD DOVE WARNING when any Dead Dove item is checked and CONTENT WARNING otherwise; leave auto unless the user directs otherwise — a Dead Dove title with no Dead Dove items, or a plain Content Warning title over Dead Dove items, both misstate the bot. Themes needing a warning that the criteria list does not name go in customItems, one specific line each. commentary is free space for context (what the warning does and does not cover, how the bot handles the material); footer is an optional closing line such as an endorsement disclaimer ("In no way should this bot be interpreted as an endorsement of …"). Keep the default judgment paragraph unless the user rewrites it. Style: parchment is the classic warning panel; palette follows the bio; dark is a dark panel with a red accent. If no criteria theme is present in the bot, omit this block entirely.',
    fields: [
      { key: 'style', type: 'choice', label: 'Style', purpose: 'Parchment Alert (classic), Palette (follows the bio palette), or Dark Warning.', options: ['parchment', 'palette', 'dark'] },
      { key: 'titleMode', type: 'choice', label: 'Title', purpose: 'Auto: DEAD DOVE WARNING when any Dead Dove item is checked, CONTENT WARNING otherwise. Force only with intent.', options: ['auto', 'dead_dove', 'content_warning'] },
      { key: 'intro', type: 'text', label: 'Intro line', purpose: 'Line above the category list.' },
      { key: 'checked', type: 'checklist', label: 'Warning items', purpose: cwChecklistPurpose },
      { key: 'customItems', type: 'markdown', label: 'Additional warnings (one per line)', purpose: 'Specific warnings the criteria list does not name, one per line. Markdown-lite; **Label:** text reads like the grouped lines.' },
      { key: 'judgment', type: 'markdown', label: 'Judgment paragraph', purpose: 'Closing guidance paragraph. Blank omits it.' },
      { key: 'commentary', type: 'markdown', label: 'Commentary (optional)', purpose: 'Free space for anything else: context, scope, how the material is handled.' },
      { key: 'footer', type: 'markdown', label: 'Footer / disclaimer (optional)', purpose: 'Closing line, e.g. an endorsement disclaimer. Rendered bold after a rule.' }
    ],
    defaults: () => ({ style: 'parchment', titleMode: 'auto', intro: CW_DEFAULT_INTRO,
      checked: [], customItems: '', judgment: CW_DEFAULT_JUDGMENT, commentary: '', footer: '' }),
    render(block, palette) {
      const d = block.data;
      const checked = new Set(normalizeCheckedWarnings(d.checked));
      const custom = customWarningLines(d);
      if (!checked.size && !custom.length) return ''; // empty: warned in editor
      const skins = {
        parchment: { bg: '#E9DEC3', ink: '#302B21', accent: '#9C3028', soft: '#C8B58F' },
        palette: { bg: palette.panel, ink: palette.text, accent: palette.accent, soft: palette.accent + '66' },
        dark: { bg: '#1C1214', ink: '#F5E9E9', accent: '#E05252', soft: '#5A2E2E' }
      };
      const skin = skins[d.style] || skins.parchment;
      // Grouped lines; same-label groups (explicit fetish, both
      // severities) merge into one line.
      const lines = [];
      for (const group of CONTENT_WARNING_GROUPS) {
        const items = group.items.filter(i => checked.has(i.id)).map(i => i.label);
        if (!items.length) continue;
        const existing = lines.find(l => l.label === group.label);
        if (existing) existing.items.push(...items);
        else lines.push({ label: group.label, items });
      }
      const groupHtml = lines.map(l =>
        `<p style="margin:0 0 6px"><strong>${esc(l.label)}:</strong> ${esc(l.items.join(', '))}.</p>`).join('');
      const customHtml = custom.map(line =>
        `<p style="margin:0 0 6px">${renderInline(line)}</p>`).join('');
      const intro = String(d.intro || '').trim()
        ? `<p style="margin:0 0 8px">${esc(d.intro.trim())}</p>` : '';
      const judgment = renderMarkdownLite(d.judgment, 'margin:8px 0 0');
      const commentary = String(d.commentary || '').trim()
        ? `<hr style="border:0;border-top:1px solid ${skin.soft};margin:12px 0">${renderMarkdownLite(d.commentary, 'margin:0 0 6px')}` : '';
      const footer = String(d.footer || '').trim()
        ? `<hr style="border:0;border-top:1px solid ${skin.soft};margin:12px 0">${renderMarkdownLite(d.footer, 'margin:0;font-weight:700')}` : '';
      return `<div style="box-sizing:border-box;margin:20px 0 8px;padding:16px;background:${skin.bg};color:${skin.ink};border:1px solid ${skin.accent};border-left:4px solid ${skin.accent};border-radius:4px;line-height:1.55;overflow-wrap:anywhere">` +
        `<div style="color:${skin.accent};font-size:clamp(15px,4.5vw,18px);font-weight:700;letter-spacing:2px">⚠ ${contentWarningTitle(d)}</div>` +
        `<hr style="border:0;border-top:1px solid ${skin.accent};margin:10px 0">` +
        `${intro}${groupHtml}${customHtml}${judgment}${commentary}${footer}</div>`;
    }
  });

  registerBlock({
    type: 'letter', name: 'Letter / Telegram', thumbnail: '✉️', menuGroup: 'artifacts', menuOrder: 2,
    description: 'In-world correspondence on paper: a letter with salutation and signature, or a telegram in monospace caps.',
    fields: [
      { key: 'style', type: 'choice', label: 'Style', purpose: 'Letter or telegram.', options: ['letter', 'telegram'] },
      { key: 'heading', type: 'text', label: 'Heading (optional)', purpose: 'E.g. WESTERN UNION or a date line.' },
      { key: 'salutation', type: 'text', label: 'Salutation', purpose: 'Dear …' },
      { key: 'body', type: 'markdown', label: 'Body', purpose: 'Letter text.' },
      { key: 'signature', type: 'text', label: 'Signature', purpose: 'Sign-off name.' },
      ...paperFields()
    ],
    defaults: () => ({ style: 'letter', heading: '', salutation: '', body: '', signature: '', paper: '#F5ECD0', ink: '#2C1E10' }),
    render(block, palette) {
      const d = block.data;
      const paper = normalizeColor(d.paper, '#F5ECD0'), ink = normalizeColor(d.ink, '#2C1E10');
      const tele = d.style === 'telegram';
      const head = d.heading ? `<div style="text-align:center;font-weight:800;letter-spacing:.18em">${esc(d.heading)}</div><hr style="border:0;border-top:1px dashed ${ink}88;margin:10px 0">` : '';
      const sal = d.salutation ? `<p style="margin:0 0 10px">${esc(d.salutation)}</p>` : '';
      const sig = d.signature ? `<p style="margin:12px 0 0;text-align:right;font-style:italic">${esc(d.signature)}</p>` : '';
      const bodyText = tele ? String(d.body || '').toUpperCase() : d.body;
      return `<div style="box-sizing:border-box;max-width:560px;margin:14px auto;padding:22px;background:${paper};color:${ink};font:${tele ? '14px/1.6 ui-monospace,monospace;letter-spacing:.06em' : '15px/1.65 Georgia,serif'};overflow-wrap:anywhere;border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,.35)">${head}${sal}${renderMarkdownLite(bodyText, 'margin:0 0 10px')}${sig}</div>`;
    }
  });

  registerBlock({
    type: 'pull_quote', name: 'Pull Quote', thumbnail: '❝', menuGroup: 'artifacts', menuOrder: 5,
    description: 'One oversized line of voice with attribution. A character-defining quote, a motto, a threat.',
    fields: [
      { key: 'quote', type: 'markdown', label: 'Quote', purpose: 'The line itself.' },
      { key: 'attribution', type: 'text', label: 'Attribution', purpose: 'Who said it.' }
    ],
    defaults: () => ({ quote: '', attribution: '' }),
    render(block, palette) {
      const d = block.data;
      const attr = d.attribution ? `<div style="margin-top:10px;font:700 11px monospace;letter-spacing:.2em;text-transform:uppercase;opacity:.85">— ${esc(d.attribution)}</div>` : '';
      return `<div style="box-sizing:border-box;margin:12px 0;padding:18px 22px;border-left:4px solid ${palette.accent};background:${palette.panel};color:${palette.text};border-radius:0 12px 12px 0;overflow-wrap:anywhere"><div style="font-size:1.45rem;font-weight:800;line-height:1.3">${renderMarkdownLite(d.quote, 'margin:0')}</div>${attr}</div>`;
    }
  });

  registerBlock({
    type: 'tracklist', name: 'Tracklist', thumbnail: '🎵', menuGroup: 'artifacts', menuOrder: 12,
    description: 'Spotify-esque album/track listing: cover slot, numbered rows, durations, one track playing. Bands, mood playlists, setlists. Cover placement (coverPosition): left/right (beside title), top (above title), bottom (after tracks), or none (hides cover, keeps URL/alt).',
    fields: [
      { key: 'title', type: 'text', label: 'Album / playlist title', purpose: 'Header title.' },
      { key: 'artist', type: 'text', label: 'Artist', purpose: 'Header subtitle.' },
      ...imageClusterFields('cover', IMAGE_POSITIONS, 'Cover'),
      { key: 'tracks', type: 'list', label: 'Tracks', purpose: 'One row per track.',
        itemFields: [
          { key: 'title', type: 'text', label: 'Title', purpose: 'Track name.' },
          { key: 'artist', type: 'text', label: 'Artist (optional)', purpose: 'Per-track artist.' },
          { key: 'duration', type: 'text', label: 'Duration', purpose: 'E.g. 3:42.' },
          { key: 'playing', type: 'toggle', label: 'Now playing', purpose: 'Highlight with equalizer bars.' }
        ],
        itemDefaults: () => ({ title: '', artist: '', duration: '', playing: false }) }
    ],
    defaults: () => ({ title: '', artist: '', coverUrl: '', coverAlt: '', coverDecorative: false, coverPosition: 'left', tracks: [] }),
    render(block, palette) {
      const d = block.data;
      const coverPos = resolveImagePosition(d.coverPosition, 'left');
      const cover = coverPos !== 'none' && imageSrc(d.coverUrl, 'square')
        ? imageHtml(imageSrc(d.coverUrl, 'square'), d.coverAlt, d.coverDecorative, 'display:block;width:96px;height:96px;object-fit:cover;border-radius:8px', 'square')
        : '';
      const titleHtml = `<div style="font-size:1.25rem;font-weight:800;line-height:1.2">${esc(d.title)}</div><div style="opacity:.8">${esc(d.artist)}</div>`;
      let header;
      if (!cover) {
        header = `<div style="display:flex;gap:14px;align-items:center;margin-bottom:12px">${cover}<div style="min-width:0">${titleHtml}</div></div>`;
      } else if (coverPos === 'right') {
        header = `<div style="display:flex;gap:14px;align-items:center;margin-bottom:12px"><div style="flex:1;min-width:0">${titleHtml}</div>${cover}</div>`;
      } else if (coverPos === 'top') {
        header = `<div style="margin-bottom:12px">${cover}<div style="min-width:0;margin-top:10px">${titleHtml}</div></div>`;
      } else if (coverPos === 'bottom') {
        header = `<div style="margin-bottom:12px"><div style="min-width:0">${titleHtml}</div></div>`;
      } else {
        header = `<div style="display:flex;gap:14px;align-items:center;margin-bottom:12px">${cover}<div style="min-width:0">${titleHtml}</div></div>`;
      }
      const rows = (d.tracks || []).filter(t => String(t.title || '').trim()).map((t, i) => {
        const eq = t.playing
          ? `<span style="display:inline-flex;gap:2px;align-items:flex-end;height:12px"><span style="width:3px;height:8px;background:${palette.accent}"></span><span style="width:3px;height:12px;background:${palette.accent}"></span><span style="width:3px;height:6px;background:${palette.accent}"></span></span>`
          : `<span style="font-family:monospace;opacity:.7">${i + 1}</span>`;
        return `<div style="display:flex;gap:12px;align-items:center;padding:8px 10px;border-radius:8px;${t.playing ? `background:${palette.background};border:1px solid ${palette.accent}66` : ''}"><div style="width:20px;text-align:center;flex:none">${eq}</div><div style="flex:1;min-width:0"><div style="font-weight:${t.playing ? '800' : '600'};${t.playing ? `color:${palette.accent}` : ''}">${esc(t.title)}</div>${t.artist ? `<div style="opacity:.75;font-size:.88rem">${esc(t.artist)}</div>` : ''}</div><div style="font-family:monospace;opacity:.75;flex:none">${esc(t.duration)}</div></div>`;
      }).join('');
      const coverBottom = cover && coverPos === 'bottom' ? `<div style="margin-top:12px">${cover}</div>` : '';
      return `<div style="${panelStyle(palette)}">${header}${rows}${coverBottom}</div>`;
    }
  });

  registerBlock({
    type: 'redacted_doc', name: 'Redacted Document', thumbnail: '⬛', menuGroup: 'artifacts', menuOrder: 13,
    description: 'Intelligence-file prose with black-bar redactions. Wrap redacted spans in [[double brackets]]; selecting the text reveals it, like a real redaction failure.',
    fields: [
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Document title.' },
      { key: 'body', type: 'markdown', label: 'Body — [[redacted]] spans', purpose: 'Wrap secrets in [[...]].' },
      ...paperFields()
    ],
    defaults: () => ({ heading: '', body: '', paper: '#EDE6D6', ink: '#1E1A14' }),
    render(block, palette) {
      const d = block.data;
      const paper = normalizeColor(d.paper, '#EDE6D6'), ink = normalizeColor(d.ink, '#1E1A14');
      const parts = String(d.body || '').split(/\[\[(.+?)\]\]/gs);
      const html = parts.map((part, i) => {
        if (i % 2 === 0) return renderMarkdownLite(part, 'margin:0 0 10px');
        return `<span style="background:#111;color:#111;border-radius:2px;padding:0 6px">${esc(part)}</span>`;
      }).join('');
      const head = d.heading ? `<div style="text-align:center;font-weight:800;letter-spacing:.14em">${esc(d.heading)}</div><hr style="border:0;border-top:1px dashed ${ink}88;margin:10px 0">` : '';
      return `<div style="box-sizing:border-box;max-width:600px;margin:14px auto;padding:22px;background:${paper};color:${ink};font:14px/1.65 ui-monospace,monospace;overflow-wrap:anywhere;border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,.35)">${head}${html}</div>`;
    }
  });

  registerBlock({
    type: 'inventory', name: 'Inventory', thumbnail: '🎒', menuGroup: 'artifacts', menuOrder: 11,
    description: 'Item rows with tag chips — gear, loadout, possessions, evidence locker.',
    fields: [
      { key: 'eyebrow', type: 'text', label: 'Eyebrow', purpose: 'Small label above heading.' },
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Block title.' },
      { key: 'items', type: 'list', label: 'Items', purpose: 'One row per item.',
        itemFields: [
          { key: 'name', type: 'text', label: 'Item', purpose: 'Item name.' },
          { key: 'tag', type: 'text', label: 'Tag (optional)', purpose: 'Chip: RARE, EQUIPPED, DAMAGED…' },
          { key: 'detail', type: 'text', label: 'Detail (optional)', purpose: 'One-line description.' }
        ],
        itemDefaults: () => ({ name: '', tag: '', detail: '' }) }
    ],
    defaults: () => ({ eyebrow: '', heading: '', items: [] }),
    render(block, palette) {
      const d = block.data;
      const rows = (d.items || []).filter(it => String(it.name || '').trim()).map(it =>
        `<div style="display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid ${palette.accent}33"><div style="flex:1;min-width:0"><div style="font-weight:700">${esc(it.name)}</div>${it.detail ? `<div style="opacity:.8;font-size:.9rem">${esc(it.detail)}</div>` : ''}</div>${it.tag ? `<span style="flex:none;font:700 10px monospace;letter-spacing:.14em;padding:3px 8px;border:1px solid ${palette.accent};border-radius:999px;color:${palette.text}">${esc(it.tag)}</span>` : ''}</div>`
      ).join('');
      return `<div style="${panelStyle(palette)}">${eyebrowHtml(d.eyebrow, palette)}${headingHtml(d.heading, palette)}${rows}</div>`;
    }
  });


  registerBlock({
    type: 'tag_pills', name: 'Tag Pills', thumbnail: '🏷️', menuGroup: 'structure', menuOrder: 3,
    description: 'Wrapping pill strip of tropes, POV, genre, and content flags — or link chips to related bots. The at-a-glance metadata readers scan before prose. Rules: tags are promises — 3 to 7 pills, accurate genre/trope/POV/content labels, not adjectives or hype; every pill must be true of the bot as written. Link chips only to real, working destinations (related bots, series pages); never invent a URL. One icon/emoji per pill at most, and only when it aids scanning.',
    fields: [
      { key: 'style', type: 'choice', label: 'Style', purpose: 'Outline, filled accent, or soft panel pills.', options: ['outline', 'filled', 'soft'] },
      { key: 'alignment', type: 'choice', label: 'Alignment', purpose: 'Row alignment.', options: ['left', 'center'] },
      { key: 'pills', type: 'list', label: 'Pills', purpose: 'One pill per tag or link. At most 12; 3-7 reads best.',
        itemFields: [
          { key: 'label', type: 'text', label: 'Label', purpose: 'Tag text, e.g. Slow Burn, AnyPOV, Dead Dove.' },
          { key: 'icon', type: 'text', label: 'Icon (optional)', purpose: 'One glyph/emoji before the label.' },
          { key: 'link', type: 'url', label: 'Link (optional)', purpose: 'Makes the pill a clickable chip. Real destinations only.' }
        ],
        itemDefaults: () => ({ label: '', icon: '', link: '' }) }
    ],
    defaults: () => ({ style: 'outline', alignment: 'left', pills: [
      { label: 'Slow Burn', icon: '', link: '' },
      { label: 'AnyPOV', icon: '', link: '' },
      { label: 'Established Relationship', icon: '', link: '' }
    ] }),
    render(block, palette) {
      const d = block.data, p = palette;
      const pillStyle = d.style === 'filled'
        ? `background:${p.accent};color:${p.background};border:1px solid ${p.accent}`
        : d.style === 'soft'
          ? `background:${p.panel};color:${p.text};border:1px solid ${p.accent}44`
          : `background:transparent;color:${p.text};border:1px solid ${p.accent}`;
      const pills = (d.pills || []).filter(pl => String(pl.label || '').trim()).slice(0, TAG_PILLS_MAX).map(pl => {
        const inner = `${pl.icon ? esc(pl.icon) + ' ' : ''}${esc(pl.label)}`;
        const style = `display:inline-block;padding:5px 12px;border-radius:999px;font:700 12px/1.3 system-ui,sans-serif;letter-spacing:.04em;${pillStyle}`;
        return isValidHttpUrl(pl.link)
          ? `<a href="${esc(pl.link.trim())}" style="${style};text-decoration:none">${inner}</a>`
          : `<span style="${style}">${inner}</span>`;
      }).join('');
      if (!pills) return '';
      const justify = d.alignment === 'center' ? 'center' : 'flex-start';
      return `<div style="box-sizing:border-box;display:flex;flex-wrap:wrap;gap:8px;justify-content:${justify};margin:12px 0">${pills}</div>`;
    }
  });


  registerBlock({
    type: 'timeline', name: 'Timeline', thumbnail: '🛤️', menuGroup: 'artifacts', menuOrder: 6,
    description: 'Chronology rail of story beats: era marker, title, and a short beat per entry, optionally with an image. Backstory and series continuity at a glance — "previously on" for ensemble and multi-bot arcs. Rules: 3 to 6 beats, each a turning point, not a summary of everything; markers are eras (YEAR 03, BEFORE THE FALL) unless exact dates matter; the last beat lands in the present tense of the opening scene; exercise spoiler judgment — tease what the chat will reveal, do not retell the whole bio in rail form. Per-beat image placement (entries[].imagePosition): bottom (after the beat, default), top, left/right (thumbnail column), or none (hides the image, keeps URL/alt).',
    fields: [
      { key: 'eyebrow', type: 'text', label: 'Eyebrow', purpose: 'Small label above heading, e.g. PREVIOUSLY ON.' },
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Block title.' },
      { key: 'entries', type: 'list', label: 'Beats', purpose: 'One turning point per entry, oldest first. At most 12; 3-6 reads best.',
        itemFields: [
          { key: 'marker', type: 'text', label: 'Marker', purpose: 'Era label, e.g. YEAR 03 or BEFORE THE FALL.' },
          { key: 'title', type: 'text', label: 'Title', purpose: 'Beat title, e.g. The Fallout.' },
          { key: 'body', type: 'markdown', label: 'Beat', purpose: 'One or two sentences. Markdown-lite supported.' },
          ...imageClusterFields('image', IMAGE_POSITIONS)
        ],
        itemDefaults: () => ({ marker: '', title: '', body: '', imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'bottom' }) }
    ],
    defaults: () => ({ eyebrow: 'Previously on', heading: '', entries: [
      { marker: 'YEAR 01', title: 'The Meeting', body: '', imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'bottom' },
      { marker: 'YEAR 03', title: 'The Fallout', body: '', imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'bottom' },
      { marker: 'NOW', title: 'The Return', body: '', imageUrl: '', imageAlt: '', imageDecorative: false, imagePosition: 'bottom' }
    ] }),
    render(block, palette) {
      const d = block.data, p = palette;
      const entries = (d.entries || [])
        .filter(e => String(e.marker || '').trim() || String(e.title || '').trim() || String(e.body || '').trim())
        .slice(0, TIMELINE_MAX);
      if (!entries.length) return '';
      const rows = entries.map((e, i) => {
        const last = i === entries.length - 1;
        const pos = resolveImagePosition(e.imagePosition, 'bottom');
        const text =
          (e.marker ? `<div style="font:700 11px monospace;letter-spacing:.18em;text-transform:uppercase;color:${p.accent}">${esc(e.marker)}</div>` : '') +
          (e.title ? `<div style="font-weight:800;font-size:1.05rem;line-height:1.25;margin:1px 0 3px">${esc(e.title)}</div>` : '') +
          renderMarkdownLite(e.body, 'margin:0 0 6px');
        let inner = text;
        if (pos === 'left' || pos === 'right') {
          const img = imageHtml(e.imageUrl, e.imageAlt, e.imageDecorative,
            imgStyle + ';max-height:220px;object-fit:cover', 'landscape');
          if (img) {
            const imgCol = `<div style="flex:0 1 180px;min-width:120px">${img}</div>`;
            const textCol = `<div style="flex:1 1 240px;min-width:0">${text}</div>`;
            inner = `<div style="display:flex;gap:14px;flex-wrap:wrap">${pos === 'left' ? imgCol + textCol : textCol + imgCol}</div>`;
          }
        } else if (pos !== 'none') {
          const img = imageHtml(e.imageUrl, e.imageAlt, e.imageDecorative,
            imgStyle + (pos === 'top' ? ';margin:0 0 8px' : ';margin:8px 0 4px') + ';max-height:220px;object-fit:cover', 'landscape');
          inner = pos === 'top' ? img + text : text + img;
        }
        return `<div style="position:relative;padding:0 0 ${last ? '2' : '18'}px 22px">` +
          `<span style="position:absolute;left:-7px;top:3px;width:12px;height:12px;border-radius:50%;background:${p.accent};border:2px solid ${p.panel}"></span>` +
          inner + `</div>`;
      }).join('');
      return `<div style="${panelStyle(p)}">${eyebrowHtml(d.eyebrow, p)}${headingHtml(d.heading, p)}` +
        `<div style="border-left:2px solid ${p.accent}66;margin:8px 0 2px 6px;padding-top:2px">${rows}</div></div>`;
    }
  });


  registerBlock({
    type: 'vitals', name: 'Vitals Grid', thumbnail: '🪪', menuGroup: 'artifacts', menuOrder: 8,
    description: 'Neutral quick-facts grid: label/value tiles (Age, Pronouns, Role, POV, Status) scanned in seconds. The dossier without the fiction costume — use Intake Slip when the paperwork itself is in-world. Rules: scannable facts only, 4 to 8 tiles; only facts the card establishes, never invented measurements or biography; values are phrases, not sentences; do not duplicate prose the bio already states — if it needs a paragraph, it belongs in Text & Panel.',
    fields: [
      { key: 'eyebrow', type: 'text', label: 'Eyebrow', purpose: 'Small label above heading.' },
      { key: 'heading', type: 'text', label: 'Heading', purpose: 'Block title, e.g. VITALS.' },
      { key: 'columns', type: 'choice', label: 'Columns', purpose: 'Auto fits tiles to width; fixed counts hold on desktop and wrap on mobile.', options: ['auto', '2', '3'] },
      { key: 'facts', type: 'list', label: 'Facts', purpose: 'Label/value pairs. At most 12; 4-8 reads best.',
        itemFields: [
          { key: 'label', type: 'text', label: 'Label', purpose: 'Fact name, e.g. AGE, PRONOUNS, ROLE.' },
          { key: 'value', type: 'text', label: 'Value', purpose: 'Short phrase value.' }
        ],
        itemDefaults: () => ({ label: '', value: '' }) }
    ],
    defaults: () => ({ eyebrow: '', heading: '', columns: 'auto', facts: [
      { label: 'Age', value: '' }, { label: 'Pronouns', value: '' },
      { label: 'Role', value: '' }, { label: 'Status', value: '' }
    ] }),
    render(block, palette) {
      const d = block.data, p = palette;
      const facts = (d.facts || [])
        .filter(f => String(f.label || '').trim() || String(f.value || '').trim())
        .slice(0, VITALS_MAX);
      if (!facts.length) return '';
      const cols = d.columns === '2' ? 'repeat(2,minmax(0,1fr))'
        : d.columns === '3' ? 'repeat(3,minmax(0,1fr))'
        : 'repeat(auto-fit,minmax(min(100%,150px),1fr))';
      const tiles = facts.map(f =>
        `<div style="box-sizing:border-box;min-width:0;padding:10px 12px;border-radius:10px;background:${p.background};border:1px solid ${p.accent}44">` +
        `<div style="font:700 10px monospace;letter-spacing:.16em;text-transform:uppercase;color:${p.accent}">${esc(f.label)}</div>` +
        `<div style="font-weight:700;line-height:1.3;margin-top:2px;overflow-wrap:anywhere">${esc(f.value)}</div></div>`
      ).join('');
      return `<div style="${panelStyle(p)}">${eyebrowHtml(d.eyebrow, p)}${headingHtml(d.heading, p)}` +
        `<div style="display:grid;grid-template-columns:${cols};gap:10px;margin-top:6px">${tiles}</div></div>`;
    }
  });

  // ─── Ornament Divider ─────────────────────────────────────────────────
  // Symmetric mirrored glyph strings flanking one center glyph.
  // Verified on JanitorAI desktop + mobile 2026-12-24 (flex +
  // space-around + clamp() all survive). Only the LEFT motif is stored;
  // the right side is derived by mirroring, so hand/Assistant-built
  // dividers can never come out lopsided.

  const ORNAMENT_PRESETS = [
    { id: 'christmas', name: 'Christmas', center: '⚜', motif: '❄ ༺ ✧ 🎄 ✦ 🔔 ✦', frame: true },
    { id: 'gothic', name: 'Gothic', center: '☠', motif: '✟ ༺ ☙ 🦇 ✦ 🕯 ✦', frame: true },
    { id: 'minimal', name: 'Minimal', center: '❦', motif: '· ✧ · ✦ · ✧ ·', frame: false },
    { id: 'nautical', name: 'Nautical', center: '🧭', motif: '≈ ༺ ✧ 🐚 ✦ ⚓ ✦', frame: true },
    { id: 'sci-fi', name: 'Sci-fi', center: '✶', motif: '✧ ⟨ ◇ 🛰 ✦ ☄ ✦', frame: true },
    { id: 'floral', name: 'Floral', center: '❀', motif: '✿ ༺ ❧ 🌸 ✦ 🦋 ✦', frame: true },
    { id: 'celestial', name: 'Celestial', center: '☀', motif: '☾ ༺ ✧ 🌙 ✦ ☄ ✦', frame: true },
    { id: 'royal', name: 'Royal', center: '♛', motif: '♜ ༺ ✧ 👑 ✦ ⚜ ✦', frame: true },
    { id: 'western', name: 'Western', center: '⭐', motif: '★ ༺ ✧ 🌵 ✦ 🐎 ✦', frame: true }
  ];

  // Curated picker palette for the editor: glyphs that stay legible at
  // divider size. Anything outside it can still be pasted into the fields.
  const ORNAMENT_GLYPH_GROUPS = [
    { name: 'Stars & sparks', glyphs: ['✦', '✧', '✶', '✴', '★', '☆', '✩', '✰', '✴️', '⭐', '🌟', '✨', '💫'] },
    { name: 'Flourishes', glyphs: ['༺', '༻', '❦', '❧', '☙', '⟨', '⟩', '«', '»', '‹', '›', '❨', '❩', '〜', '≈', '∿', '·', '•', '◆', '◇'] },
    { name: 'Nature', glyphs: ['❄', '🌸', '🌿', '🍃', '🌙', '☾', '☀', '🦋', '🐚', '🌵', '🔥', '💧', '🌊', '🦇', '🐎', '🕊'] },
    { name: 'Objects', glyphs: ['🎄', '🔔', '🕯', '⚓', '🧭', '🛰', '☄', '👑', '🗝', '⚔', '🛡', '📜', '🎵', '🔮', '💀', '🪶'] },
    { name: 'Symbols', glyphs: ['⚜', '☠', '✟', '♛', '♜', '♞', '☯', '☮', '⚖', '⚙', '⬢', '⬣', '◉', '◎', '✚', '☥'] }
  ];

  // Paired glyphs swap when mirrored so flourishes face inward.
  const ORNAMENT_MIRROR_PAIRS = {
    '༺': '༻', '༻': '༺', '⟨': '⟩', '⟩': '⟨', '☙': '❧', '❧': '☙',
    '«': '»', '»': '«', '‹': '›', '›': '‹', '(': ')', ')': '(',
    '[': ']', ']': '[', '{': '}', '}': '{', '❨': '❩', '❩': '❨',
    '❪': '❫', '❫': '❪', '❬': '❭', '❭': '❬', '❮': '❯', '❯': '❮',
    '⟦': '⟧', '⟧': '⟦', '⟬': '⟭', '⟭': '⟬', '〈': '〉', '〉': '〈',
    '《': '》', '》': '《', '「': '」', '」': '「', '『': '』', '』': '『',
    '【': '】', '】': '【', '〔': '〕', '〕': '〔', '←': '→', '→': '←',
    '⇐': '⇒', '⇒': '⇐', '◀': '▶', '▶': '◀', '◁': '▷', '▷': '◁',
    '☜': '☞', '☞': '☜', '⟵': '⟶', '⟶': '⟵'
  };

  // Split a glyph string into grapheme clusters (emoji with variation
  // selectors / ZWJ sequences stay whole). Whitespace separates tokens;
  // unspaced runs split per grapheme.
  function parseGlyphs(value) {
    const src = String(value ?? '').trim();
    if (!src) return [];
    const segment = (s) => {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)]
          .map(part => part.segment);
      }
      return Array.from(s);
    };
    return src.split(/\s+/).flatMap(segment).filter(g => g.trim());
  }

  function mirrorMotif(motif) {
    return parseGlyphs(motif).slice(0, 9).reverse()
      .map(g => ORNAMENT_MIRROR_PAIRS[g] || g).join(' ');
  }

  // Normalize ornament data in place: preset application, one-glyph
  // center, motif capped at 9. Editing any field away from the applied
  // preset flips preset to 'custom' so the selector never lies.
  function normalizeOrnamentData(data) {
    const preset = ORNAMENT_PRESETS.find(p => p.id === data.preset);
    if (preset && data.presetApplied !== preset.id) {
      data.center = preset.center;
      data.motif = preset.motif;
      data.frame = preset.frame;
      data.presetApplied = preset.id;
    }
    data.center = parseGlyphs(data.center)[0] || '';
    data.motif = parseGlyphs(data.motif).slice(0, 9).join(' ');
    data.frame = data.frame !== false;
    if (preset && data.presetApplied === preset.id &&
        (data.center !== preset.center || data.motif !== preset.motif || data.frame !== preset.frame)) {
      data.preset = 'custom';
      data.presetApplied = '';
    }
    if (!preset) { data.preset = 'custom'; data.presetApplied = ''; }
    return data;
  }

  registerBlock({
    type: 'ornament_divider', name: 'Ornament Divider', thumbnail: '⚜', menuGroup: 'structure', menuOrder: 9,
    description: 'Decorative symmetric divider: mirrored ornament glyphs flanking one large center glyph, optionally in a gradient plaque frame. Verified rendering on JanitorAI desktop and mobile. Grammar: center is exactly ONE iconic glyph (⚜ ☠ 🧭 ✶ ❦) — the focal point; motif is 5–9 glyphs for the LEFT side only, never supply both sides (the right side auto-mirrors, paired flourishes like ༺/⟨/☙ swap correctly). Alternate small texture glyphs (✧ ✦ ·) with larger accents for rhythm, e.g. "❄ ༺ ✧ 🎄 ✦ 🔔 ✦". At most two emoji per side — emoji render full-color and fight the palette. Match the motif to the bot\'s world (anchors nautical, bats gothic, satellites sci-fi): a divider is tiny set dressing. Frame for major section breaks, frameless (frame:false) for breathing room within a section; do not frame every divider. Colors come from the bio palette automatically. Presets (set preset to the id and center/motif/frame fill in): christmas, gothic, minimal (frameless), nautical, sci-fi, floral, celestial, royal, western. Prefer a preset when one fits; use preset:"custom" with explicit center/motif/frame when the theme is uncovered or tweaking a preset. Overlong motifs are capped at 9 glyphs and center truncated to one, so layout cannot break.',
    fields: [
      { key: 'preset', type: 'choice', label: 'Preset', purpose: 'One-click complete set; fills center, motif, and frame. Choose custom to build your own with the picker or by pasting glyphs.', options: ['custom', ...ORNAMENT_PRESETS.map(p => p.id)] },
      { key: 'center', type: 'text', label: 'Center glyph', purpose: 'Exactly one iconic glyph, e.g. ⚜. Extra glyphs are truncated.' },
      { key: 'motif', type: 'text', label: 'Motif (left side, 5–9 glyphs)', purpose: 'Space-separated glyphs for the left side only; the right side auto-mirrors. Capped at 9.' },
      { key: 'frame', type: 'toggle', label: 'Plaque frame', purpose: 'Gradient plaque for major section breaks; off for a minimal frameless divider.' }
    ],
    defaults: () => ({ preset: 'christmas', presetApplied: 'christmas', center: '⚜', motif: '❄ ༺ ✧ 🎄 ✦ 🔔 ✦', frame: true }),
    render(block, palette) {
      const d = normalizeOrnamentData({ ...block.data });
      const p = palette;
      const left = parseGlyphs(d.motif).slice(0, 9);
      const right = parseGlyphs(mirrorMotif(d.motif));
      const side = (glyphs) =>
        `<span style="flex:1 1 0;min-width:0;display:flex;justify-content:space-around;align-items:center;white-space:nowrap;font-size:clamp(10px,2.8vw,18px);line-height:1">${glyphs.map(g => `<span>${esc(g)}</span>`).join('')}</span>`;
      const center = `<span style="flex:0 0 auto;color:${p.text};font-family:Georgia,serif;font-size:clamp(26px,7vw,36px);line-height:1;padding:0 4px;text-shadow:${p.accent}99 0 0 7px">${esc(d.center || '✦')}</span>`;
      const frameStyle = d.frame
        ? `padding:10px 6px;background:linear-gradient(${p.panel},${p.background});border:1px solid ${p.accent};border-radius:12px;box-shadow:rgba(0,0,0,.34) 0 5px 14px,rgba(0,0,0,.45) 0 0 11px inset;`
        : 'padding:6px;';
      return `<div style="box-sizing:border-box;width:100%;margin:16px 0;${frameStyle}display:flex;align-items:center;justify-content:center;gap:3px;overflow:hidden;color:${p.accent}">${side(left)}${center}${side(right)}</div>`;
    }
  });

  registerBlock({
    type: 'section', name: 'Section', thumbnail: '🗂', menuGroup: 'structure', menuOrder: 1,
    description: 'A collapsible container holding other blocks inside one expandable section — intelligence folders, ensemble rosters, equipment catalogues, lore collections. Children are ordinary blocks (no section inside a section).',
    fields: [
      { key: 'eyebrow', type: 'text', label: 'Eyebrow label', purpose: 'Small label above the section heading.' },
      { key: 'heading', type: 'text', label: 'Section heading', purpose: 'The always-visible summary line, e.g. 02 / TECHNICAL INTELLIGENCE.' },
      { key: 'defaultOpen', type: 'toggle', label: 'Open by default', purpose: 'Starts expanded when the bio loads.' },
      { key: 'group', type: 'text', label: 'Exclusive group (optional)', purpose: 'Sections/foldouts with the same group name open one at a time. Blank = independent.' },
      { key: 'children', type: 'blocks', label: 'Blocks in this section', purpose: 'Array of ordinary block objects {"type":"...","label":"...","data":{...},"overrides":{...}} rendered inside the section. No nested sections.' }
    ],
    defaults: () => ({ eyebrow: '', heading: '', defaultOpen: false, group: '', children: [] }),
    render(block, palette) {
      const d = block.data, p = palette;
      const group = String(d.group || '').trim();
      const nameAttr = group ? ` name="bb-g-${hashString(group.toLowerCase())}"` : '';
      const openAttr = d.defaultOpen ? ' open' : '';
      const inner = (d.children || []).map(child => {
        const def = BLOCK_TYPES[child.type];
        if (!def || child.type === 'section') return ''; // unknown/nested: omitted, warned elsewhere
        return def.render(child, resolvePalette(p, child));
      }).filter(Boolean).join('<div style="height:14px"></div>');
      const eyebrow = d.eyebrow ? `<div style="${eyebrowStyle(p)};margin-top:12px">${esc(d.eyebrow)}</div>` : '';
      return `${eyebrow}<details${nameAttr}${openAttr} style="box-sizing:border-box;margin:8px 0;padding:12px 14px;border:1px solid ${p.accent}55;border-radius:10px;background:${p.panel};color:${p.text};line-height:1.55;overflow-wrap:anywhere"><summary style="cursor:pointer;font:700 13px/1.5 monospace;letter-spacing:.09em;color:${p.text};text-transform:uppercase;overflow-wrap:anywhere">${esc(d.heading || 'Section')}</summary><div style="margin-top:10px">${inner}</div></details>`;
    }
  });


  // ─── Device artifact (phone / communicator / terminal / grimoire /
  // case file) ─────────────────────────────────────────────────────────
  // One block, themed skins: device chrome plus exclusive-accordion
  // rows (apps / channels / directories / chapters / tabs), each
  // holding ordinary blocks in a fixed-height internal scroll pane.
  // Internal type id stays 'phone' so existing bios/drafts keep
  // working; old data with no theme field is the phone theme and
  // renders exactly as before. Verified on JanitorAI via a hand-built
  // prototype (Dec 24, 2026): exclusive details groups, internal
  // scroll, and nesting all hold. Free scroll only — mandatory
  // scroll-snap fought the reader with continuous content, so no snap.
  const PHONE_MAX_APPS = 8;
  const PHONE_ICON_COLORS = ['#338C72', '#B07A3C', '#7A5AA8', '#C0506B', '#4A7AB5', '#5A8A4A', '#B55A8A', '#7A7A8A'];

  // Theme skins. `defaults` fill the header fields and `apps` seed the
  // rows when a theme is first applied — only over empty fields or
  // untouched previous-theme defaults, never over user content.
  // Chrome colors: phone/communicator derive from the bio palette;
  // terminal/grimoire/case_file use fixed in-fiction surfaces
  // (phosphor, parchment, manila) because the fiction IS the color —
  // palette accent still rings the frame where noted.
  const DEVICE_THEMES = {
    phone: {
      label: 'Phone',
      editorLabels: { time: 'Clock time', place: 'Place / date line', owner: 'Owner label', rows: 'Apps', row: 'App' },
      defaults: { time: '11:45', place: '', owner: '' },
      apps: [
        { icon: '✉', name: 'Messages', badge: '' },
        { icon: '✎', name: 'Diary', badge: '' },
        { icon: '❀', name: 'Photos', badge: '' }
      ],
      statusRight: '▂▄▆ ▰', notch: true, homeBar: true,
      footer: 'Tap the app title to return home',
      emptyApps: 'No apps yet.', emptyPane: 'Nothing here yet.'
    },
    communicator: {
      label: 'Team Communicator',
      editorLabels: { time: 'Mission clock', place: 'Channel / status line', owner: 'Unit label', rows: 'Channels', row: 'Channel' },
      defaults: { time: 'T-04:12', place: 'All channels · Link secure', owner: 'Unit comms' },
      apps: [
        { icon: '◉', name: 'Ops', badge: '2 unread', color: '#2E7D9B' },
        { icon: '◎', name: 'Intel', badge: 'new feed', color: '#5A6E3C' },
        { icon: '✚', name: 'Medbay', badge: 'standby', color: '#A33B4A' }
      ],
      statusRight: 'LINK ▂▄▆', notch: false, homeBar: false,
      footer: 'Tap a channel title to return to standby',
      emptyApps: 'No channels yet.', emptyPane: 'Channel quiet.'
    },
    terminal: {
      label: 'Terminal',
      editorLabels: { time: 'Prompt / headline', place: 'Host line', owner: 'User / path label', rows: 'Directories', row: 'Directory' },
      defaults: { time: '> READY', place: 'HOST // ARCHIVE-07', owner: 'guest@archive:~' },
      apps: [
        { icon: '▤', name: '/logs', badge: '12 files', color: '#1E4630' },
        { icon: '✉', name: '/mail', badge: '3 unread', color: '#1E4630' },
        { icon: '⚙', name: '/system', badge: 'nominal', color: '#1E4630' }
      ],
      statusRight: 'TTY1 ▰', notch: false, homeBar: false,
      footer: 'Select a directory to return to root',
      emptyApps: 'No directories.', emptyPane: '(empty)'
    },
    grimoire: {
      label: 'Grimoire',
      editorLabels: { time: 'Title', place: 'Binding / provenance line', owner: 'Owner inscription', rows: 'Chapters', row: 'Chapter' },
      defaults: { time: 'Grimoire', place: 'Bound in ash & oak', owner: 'Property of —' },
      apps: [
        { icon: '❦', name: 'Chapters', badge: 'p. 1', color: '#8A6D2F' },
        { icon: '⚠', name: 'Warnings', badge: 'read last', color: '#7A2E2E' },
        { icon: '✎', name: 'Marginalia', badge: 'in her hand', color: '#5A4A7A' }
      ],
      statusRight: '☾', notch: false, homeBar: false,
      footer: 'Close a chapter to return to the index',
      emptyApps: 'No chapters yet.', emptyPane: 'This page is blank.'
    },
    case_file: {
      label: 'Case File',
      editorLabels: { time: 'Case headline', place: 'Classification line', owner: 'Subject label', rows: 'Tabs', row: 'Tab' },
      defaults: { time: 'CASE FILE', place: 'Classification · Internal', owner: 'Subject: —' },
      apps: [
        { icon: '◉', name: 'Suspects', badge: '3 persons', color: '#6E5A3C' },
        { icon: '▣', name: 'Evidence', badge: '14 items', color: '#4A5A6E' },
        { icon: '◷', name: 'Timeline', badge: '2019–2026', color: '#7A3C3C' }
      ],
      statusRight: 'FILE COPY', notch: false, homeBar: false,
      footer: 'Tap a tab to return to the cover sheet',
      emptyApps: 'No tabs yet.', emptyPane: 'Nothing filed here yet.'
    }
  };
  const DEVICE_THEME_IDS = Object.keys(DEVICE_THEMES);
  const deviceTheme = (id) => DEVICE_THEMES[id] || DEVICE_THEMES.phone;

  function phoneAppDefaults(i, themeId) {
    const seeds = deviceTheme(themeId).apps;
    const seed = seeds[i] || { icon: '▣', name: 'App', badge: '' };
    return { ...seed, color: seed.color || PHONE_ICON_COLORS[i % PHONE_ICON_COLORS.length], children: [] };
  }

  // True when the app rows are still exactly a theme's untouched seeds
  // (same icon/name/badge/color, no children) — safe to re-seed on a
  // theme switch. Any user edit makes this false.
  function appsAreThemeSeeds(apps, themeId) {
    const seeds = deviceTheme(themeId).apps;
    if (!Array.isArray(apps) || apps.length !== seeds.length) return false;
    return apps.every((app, i) => app && app.icon === seeds[i].icon &&
      app.name === seeds[i].name && (app.badge || '') === (seeds[i].badge || '') &&
      normalizeColor(app.color, '') === normalizeColor(seeds[i].color || PHONE_ICON_COLORS[i % PHONE_ICON_COLORS.length], '') &&
      !(Array.isArray(app.children) && app.children.length));
  }

  // Normalize device data in place: theme resolved and applied (header
  // defaults + seed rows only over empty/untouched values, following
  // the ornament presetApplied pattern), apps capped, one-glyph icons,
  // sane name/badge lengths, valid icon colors, app children
  // normalized recursively (ids assigned, nested blocks valid).
  function normalizePhoneData(data) {
    data.theme = DEVICE_THEMES[data.theme] ? data.theme : 'phone';
    if (data.themeApplied !== data.theme) {
      const prevId = DEVICE_THEMES[data.themeApplied] ? data.themeApplied : 'phone';
      const prev = DEVICE_THEMES[prevId], next = DEVICE_THEMES[data.theme];
      for (const key of ['time', 'place', 'owner']) {
        if (!data[key] || data[key] === prev.defaults[key]) data[key] = next.defaults[key];
      }
      if (!Array.isArray(data.apps) || !data.apps.length || appsAreThemeSeeds(data.apps, prevId)) {
        data.apps = next.apps.map((seed, i) => ({ id: generateId(), ...phoneAppDefaults(i, data.theme) }));
      }
      data.themeApplied = data.theme;
    }
    data.photoPosition = resolveImagePosition(data.photoPosition, 'right');
    data.time = String(data.time || '11:45').slice(0, 24);
    data.place = String(data.place || '').slice(0, 60);
    data.owner = String(data.owner || '').slice(0, 60);
    const apps = Array.isArray(data.apps) ? data.apps : [];
    data.apps = apps.slice(0, PHONE_MAX_APPS).map((app, i) => {
      const a = { ...phoneAppDefaults(i, data.theme), ...(app || {}) };
      a.id = a.id || generateId();
      a.icon = parseGlyphs(a.icon)[0] || '▣';
      a.name = String(a.name || 'App').slice(0, 40);
      a.badge = String(a.badge || '').slice(0, 60);
      a.color = normalizeColor(a.color, PHONE_ICON_COLORS[i % PHONE_ICON_COLORS.length]);
      a.children = (Array.isArray(a.children) ? a.children : []).map(child => normalizeBlock({
        overrides: {}, ...child, id: child.id || generateId(), data: child.data || {}
      }));
      return a;
    });
    return data;
  }

  // Per-theme chrome. Phone values reproduce the original phone render
  // byte-for-byte; other themes re-skin frame/fonts/surfaces.
  function deviceChrome(themeId, p) {
    switch (themeId) {
      case 'communicator': return {
        maxWidth: '380px', radius: '18px', frameBorder: `3px solid ${p.accent}88`,
        frameBg: `linear-gradient(${p.panel},${p.background})`, ring: p.accent,
        font: 'Arial,sans-serif', text: p.text, accent: p.accent,
        headerBg: `linear-gradient(150deg,${p.panel},${p.background})`, headerBorder: `${p.accent}66`, headerRadius: '10px',
        titleFont: '700 30px Arial,sans-serif', placeFont: 'bold 10px/1.45 Arial,sans-serif',
        ownerFont: '700 13px Arial,sans-serif', ownerColor: p.accent,
        rowBg: p.panel, rowBorder: `${p.accent}33`, iconRadius: '6px', iconFont: '18px/34px Arial,sans-serif',
        nameFont: 'bold 14px Arial,sans-serif', nameTransform: 'uppercase', badgeFont: '11px Arial,sans-serif',
        paneBg: p.background, statusFont: 'bold 11px Arial,sans-serif', footerFont: '11px Arial,sans-serif',
        photoRadius: '8px'
      };
      case 'terminal': return {
        maxWidth: '420px', radius: '6px', frameBorder: '2px solid #1E4630',
        frameBg: '#060A08', ring: '#2E7D4F',
        font: 'ui-monospace,Menlo,Consolas,monospace', text: '#8FE3A8', accent: '#57E389',
        headerBg: 'repeating-linear-gradient(0deg,#0B120E 0 3px,#0E1711 3px 4px)', headerBorder: '#1E4630', headerRadius: '4px',
        titleFont: '700 26px ui-monospace,Menlo,Consolas,monospace', placeFont: '700 10px/1.45 ui-monospace,Menlo,Consolas,monospace',
        ownerFont: '13px ui-monospace,Menlo,Consolas,monospace', ownerColor: '#57E389',
        rowBg: '#0B120E', rowBorder: '#1E463055', iconRadius: '2px', iconFont: '17px/34px ui-monospace,Menlo,Consolas,monospace',
        nameFont: '700 14px ui-monospace,Menlo,Consolas,monospace', nameTransform: 'none', badgeFont: '11px ui-monospace,Menlo,Consolas,monospace',
        paneBg: 'repeating-linear-gradient(0deg,#060A08 0 3px,#090F0B 3px 4px)', statusFont: '700 11px ui-monospace,Menlo,Consolas,monospace',
        footerFont: '11px ui-monospace,Menlo,Consolas,monospace', photoRadius: '4px'
      };
      case 'grimoire': return {
        maxWidth: '400px', radius: '10px', frameBorder: '6px double #8A6D2F',
        frameBg: 'linear-gradient(#F2E5C8,#E7D6AE)', ring: '#B8860B',
        font: 'Georgia,serif', text: '#3A2A18', accent: '#8A4B2A',
        headerBg: 'linear-gradient(150deg,#F7EDD3,#EDDCB4)', headerBorder: '#8A6D2F88', headerRadius: '6px',
        titleFont: '34px Georgia,serif', placeFont: 'bold 10px/1.45 Georgia,serif',
        ownerFont: 'italic 14px Georgia,serif', ownerColor: '#8A4B2A',
        rowBg: '#F2E5C8', rowBorder: '#8A6D2F44', iconRadius: '50%', iconFont: '18px/34px Georgia,serif',
        nameFont: 'bold 15px Georgia,serif', nameTransform: 'none', badgeFont: 'italic 11px Georgia,serif',
        paneBg: '#F7EDD3', statusFont: '12px Georgia,serif', footerFont: 'italic 11px Georgia,serif',
        photoRadius: '6px'
      };
      case 'case_file': return {
        maxWidth: '420px', radius: '4px', frameBorder: '2px solid #8A7A5A',
        frameBg: 'linear-gradient(#EFE3C4,#E2D2AC)', ring: '#A33B2E',
        font: 'Arial,sans-serif', text: '#2E2620', accent: '#A33B2E',
        headerBg: 'linear-gradient(150deg,#F7EFD8,#EBDCB8)', headerBorder: '#8A7A5A88', headerRadius: '3px',
        titleFont: '700 28px Arial,sans-serif', placeFont: 'bold 10px/1.45 Arial,sans-serif',
        ownerFont: '700 13px Arial,sans-serif', ownerColor: '#A33B2E',
        rowBg: '#EFE3C4', rowBorder: '#8A7A5A55', iconRadius: '3px', iconFont: '18px/34px Arial,sans-serif',
        nameFont: 'bold 14px Arial,sans-serif', nameTransform: 'uppercase', badgeFont: '11px Arial,sans-serif',
        paneBg: '#F7EFD8', statusFont: 'bold 11px Arial,sans-serif', footerFont: '11px Arial,sans-serif',
        photoRadius: '3px'
      };
      default: return { // phone — original values, byte-identical render
        maxWidth: '360px', radius: '32px', frameBorder: `5px solid ${p.background}`,
        frameBg: `linear-gradient(${p.panel},${p.background})`, ring: p.accent,
        font: 'Arial,sans-serif', text: p.text, accent: p.accent,
        headerBg: `linear-gradient(150deg,${p.panel},${p.background})`, headerBorder: `${p.accent}44`, headerRadius: '16px',
        titleFont: '38px Georgia,serif', placeFont: 'bold 10px/1.45 Arial,sans-serif',
        ownerFont: 'italic 14px Georgia,serif', ownerColor: p.accent,
        rowBg: p.panel, rowBorder: `${p.accent}22`, iconRadius: '11px', iconFont: '20px/34px Arial,sans-serif',
        nameFont: 'bold 14px Arial,sans-serif', nameTransform: 'none', badgeFont: '11px Arial,sans-serif',
        paneBg: p.background, statusFont: 'bold 11px Arial,sans-serif', footerFont: '11px Arial,sans-serif',
        photoRadius: '12px'
      };
    }
  }

  registerBlock({
    type: 'phone', name: 'Device', thumbnail: '📱', menuGroup: 'artifacts', menuOrder: 14,
    description: 'A device artifact — one block, five themed skins (theme field): phone (personal inner life: messages, diary, photos), communicator (team ops: channels, unread badges, mission clock), terminal (system/logs: directories, host line, phosphor monospace), grimoire (magic/knowledge: chapters, warnings, marginalia), case_file (investigation: suspects, evidence, timeline tabs). Choose the device the character would actually carry; the theme is fiction, the mechanics are identical: device chrome (status bar, header widget, optional photo) over exclusive-accordion rows (icon, name, teasing badge) holding ordinary blocks in an internal scroll pane. Opening one row closes the others; readers excavate the character by tapping — a discovery artifact, not a container for the whole bio. Setting theme fills header defaults and seed rows only over empty/untouched values; supply your own time/place/owner/apps to override. 3–6 rows (hard cap 8); each row earns its place with a badge that teases in the theme idiom ("Draft · You ♡", "2 unread", "3 files", "read last", "14 items"). Do not duplicate the bio\'s main content inside it. Rows contain existing blocks: Messages/Ops -> chat_thread, Photos/Evidence -> gallery, Diary/Chapters -> text_panel/foldout entries, Logs/Timeline -> foldouts; nested foldouts inside rows create excavation depth. One device per bio, and not every bot needs one — restraint. Phone/communicator chrome derives from the bio palette; terminal/grimoire/case_file use fixed in-fiction surfaces. Per-row icon colors are free colors. A device may sit inside a section and sections may sit inside rows, but never a device inside a device. Photo is URL-only: placeholder:<slug> or asset:<slug>, never a real URL. Header photo placement (photoPosition): right (default), left, top/bottom (full-width in the header), or none (hides the photo, keeps URL/alt).',
    fields: [
      { key: 'theme', type: 'choice', label: 'Theme', purpose: 'Device skin: phone (personal), communicator (team ops), terminal (system/logs), grimoire (magic), case_file (investigation). Re-skins chrome and fills header/seed rows over untouched defaults only.', options: DEVICE_THEME_IDS },
      { key: 'time', type: 'text', label: 'Clock / header title', purpose: 'Status-bar and widget headline: 11:45 (phone), T-04:12 (communicator), > READY (terminal), Grimoire, CASE FILE.' },
      { key: 'place', type: 'text', label: 'Place / status line', purpose: 'Small uppercase line under the headline, e.g. Friday · Tokyo, HOST // ARCHIVE-07, Classification · Internal.' },
      { key: 'owner', type: 'text', label: 'Owner / unit label', purpose: 'Whose device this is, e.g. Reina’s phone, Unit comms, Property of —, Subject: —.' },
      ...imageClusterFields('photo', IMAGE_POSITIONS, 'Photo'),
      { key: 'apps', type: 'list', label: 'Apps / rows', purpose: '3–6 rows (cap 8): apps, channels, directories, chapters, or tabs. Each: one-glyph icon, name, teasing badge, icon color, and child blocks.',
        itemDefaults: () => phoneAppDefaults(3),
        itemFields: [
          { key: 'icon', type: 'text', label: 'Icon glyph', purpose: 'Exactly one glyph, e.g. ✉ ◉ ❦ ▤. Extra glyphs are truncated.' },
          { key: 'name', type: 'text', label: 'Row name', purpose: 'Messages, Ops, /logs, Chapters, Suspects…' },
          { key: 'badge', type: 'text', label: 'Badge', purpose: 'Teasing right-side text in theme idiom: "Draft · You ♡", "2 unread", "read last", "14 items".' },
          { key: 'color', type: 'color', label: 'Icon color', purpose: 'Row icon tile color.' },
          { key: 'children', type: 'blocks', label: 'Blocks in this row', purpose: 'Array of ordinary block objects {"type":"...","label":"...","data":{...}} rendered in the row scroll pane. No device inside a device.' }
        ] }
    ],
    defaults: () => ({
      theme: 'phone', themeApplied: 'phone',
      time: '11:45', place: '', owner: '',
      photoUrl: '', photoAlt: '', photoDecorative: false, photoPosition: 'right',
      apps: [0, 1, 2].map(i => ({ id: generateId(), ...phoneAppDefaults(i) }))
    }),
    render(block, palette) {
      const d = normalizePhoneData(clone(block.data || {}));
      const p = palette;
      const t = deviceTheme(d.theme);
      const c = deviceChrome(d.theme, p);
      // Exclusive group unique per device instance: block ids are unique
      // per draft (duplicates regenerate), so two devices never share
      // an accordion, and the bb-phone- prefix can't collide with
      // section/foldout bb-g- groups.
      const groupName = `bb-phone-${hashString(block.id || JSON.stringify(d))}`;
      const photoPos = resolveImagePosition(d.photoPosition, 'right');
      const photo = photoPos === 'none' ? '' : imageHtml(d.photoUrl, d.photoAlt, d.photoDecorative,
        `display:block;width:100%;height:128px;border-radius:${c.photoRadius};object-fit:cover;object-position:center 30%`, 'portrait');
      const headerText = `<div style="flex:1;min-width:0"><div style="font:${c.titleFont};line-height:1">${esc(d.time)}</div>${d.place ? `<div style="font:${c.placeFont};letter-spacing:1.3px;text-transform:uppercase">${esc(d.place)}</div>` : ''}${d.owner ? `<div style="font:${c.ownerFont};margin-top:10px;color:${c.ownerColor}">${esc(d.owner)}</div>` : ''}</div>`;
      const headerStyle = `margin:0 8px 8px;padding:14px;background:${c.headerBg};border:1px solid ${c.headerBorder};border-radius:${c.headerRadius}`;
      let header;
      if (!photo) {
        header = `<div style="display:flex;gap:12px;align-items:center;${headerStyle}">${headerText}</div>`;
      } else if (photoPos === 'top' || photoPos === 'bottom') {
        const photoWide = `<div style="width:100%">${photo}</div>`;
        header = `<div style="display:flex;flex-direction:column;gap:12px;${headerStyle}">${photoPos === 'top' ? photoWide + headerText : headerText + photoWide}</div>`;
      } else {
        const photoCol = `<div style="width:43%;max-width:103px;flex:none">${photo}</div>`;
        header = `<div style="display:flex;gap:12px;align-items:center;${headerStyle}">${photoPos === 'left' ? photoCol + headerText : headerText + photoCol}</div>`;
      }
      const apps = d.apps.map(app => {
        const inner = (app.children || []).map(child => {
          const def = BLOCK_TYPES[child.type];
          if (!def || child.type === 'phone') return ''; // unknown/device-in-device: omitted, warned elsewhere
          return def.render(child, resolvePalette(p, child));
        }).filter(Boolean).join('<div style="height:10px"></div>');
        const pane = inner ||
          `<div style="font:italic 13px Georgia,serif;opacity:.7;padding:6px 2px">${esc(t.emptyPane)}</div>`;
        const nameTransform = c.nameTransform === 'none' ? '' : `;text-transform:${c.nameTransform};letter-spacing:.06em`;
        return `<details name="${groupName}" style="background:${c.rowBg}"><summary style="list-style:none;cursor:pointer;padding:0 13px;height:54px;display:flex;align-items:center;gap:10px;border-bottom:1px solid ${c.rowBorder}"><span style="background:${app.color};color:#fff;font:${c.iconFont};width:34px;text-align:center;border-radius:${c.iconRadius};flex:none">${esc(app.icon)}</span><b style="flex:1;min-width:0;font:${c.nameFont};overflow-wrap:anywhere${nameTransform}">${esc(app.name)}</b>${app.badge ? `<span style="font:${c.badgeFont};color:${c.accent};text-align:right">${esc(app.badge)}</span>` : ''}<span style="color:${c.accent};font:19px Georgia,serif">↕</span></summary><div style="height:340px;overflow-y:auto;overflow-x:hidden;background:${c.paneBg};padding:10px;scrollbar-width:thin;scrollbar-color:${c.accent} ${p.background}">${pane}</div></details>`;
      }).join('');
      const emptyApps = d.apps.length ? '' :
        `<div style="padding:16px 13px;font:italic 13px Georgia,serif;opacity:.7">${esc(t.emptyApps)}</div>`;
      const notch = t.notch ? `<span style="background:${p.background};border-radius:10px;width:61px;height:15px"></span>` : '<span></span>';
      const homeBar = t.homeBar ? `<div style="width:110px;height:4px;border-radius:2px;background:${c.text}55;margin:7px auto 0"></div>` : '';
      return `<div style="box-sizing:border-box;width:100%;max-width:${c.maxWidth};margin:12px auto;background:${c.frameBg};border:${c.frameBorder};border-radius:${c.radius};overflow:hidden;color:${c.text};box-shadow:${c.ring} 0 0 0 2px,rgba(0,0,0,.35) 0 10px 24px;font-family:${c.font};overflow-wrap:anywhere"><div style="display:flex;align-items:center;justify-content:space-between;padding:10px 16px;font:${c.statusFont}"><span>${esc(d.time)}</span>${notch}<span>${esc(t.statusRight)}</span></div>${header}${apps}${emptyApps}<div style="text-align:center;padding:10px;font:${c.footerFont};opacity:.75">${esc(t.footer)}${homeBar}</div></div>`;
    }
  });


  // ─── Creatable Bio Themes ─────────────────────────────────────────────
  // A Bio Theme is a reusable team/series identity: palette (accent is
  // the per-character slot) plus signature block defaults. Applying a
  // theme sets the palette and fills signature fields only where an
  // existing block still carries the generic default; edited blocks
  // are never clobbered. The applied theme snapshot rides on the
  // draft (draft.theme) so newly added blocks inherit the identity
  // and the Bio Assistant can see/respect it. Divider labels and
  // eyebrow text are content, not identity, so they are not captured.
  const BIO_THEME_VERSION = 1;

  function defaultBioThemeDefaults() {
    return {
      ornament: { preset: 'christmas', center: '⚜', motif: '❄ ༺ ✧ 🎄 ✦ 🔔 ✦', frame: true },
      deviceTheme: 'phone',
      tagPills: { style: 'outline', alignment: 'left' },
      gallery: { layout: 'swipe', aspect: 'natural', cropPosition: 'center', enlargeImages: false },
      divider: { style: 'rule', size: 'medium' }
    };
  }

  const pickChoice = (value, options, fallback) => options.includes(value) ? value : fallback;

  function normalizeBioTheme(input, opts = {}) {
    const src = (input && typeof input === 'object') ? input : {};
    const defaultsIn = (src.defaults && typeof src.defaults === 'object') ? src.defaults : {};
    const generic = defaultBioThemeDefaults();
    const ornamentIn = { ...generic.ornament, ...(defaultsIn.ornament || {}) };
    const ornament = normalizeOrnamentData({
      preset: pickChoice(ornamentIn.preset, ['custom', ...ORNAMENT_PRESETS.map(p => p.id)], 'custom'),
      presetApplied: '',
      center: String(ornamentIn.center || ''),
      motif: String(ornamentIn.motif || ''),
      frame: ornamentIn.frame !== false
    });
    const paletteIn = (src.palette && typeof src.palette === 'object') ? src.palette : {};
    const palette = {};
    for (const token of PALETTE_TOKENS) {
      palette[token] = normalizeColor(paletteIn[token], DEFAULT_PALETTE[token]);
    }
    const name = String(src.name || 'Untitled theme').replace(/[<>]/g, '').trim().slice(0, 80) || 'Untitled theme';
    const theme = {
      id: opts.freshId ? generateId() : (String(src.id || '').trim().slice(0, 200) || generateId()),
      name,
      version: BIO_THEME_VERSION,
      builtin: opts.builtin === true ? true : (opts.forceUser ? false : src.builtin === true),
      palette,
      defaults: {
        ornament: {
          preset: ornament.preset,
          center: ornament.center || generic.ornament.center,
          motif: ornament.motif || generic.ornament.motif,
          frame: ornament.frame
        },
        deviceTheme: pickChoice(defaultsIn.deviceTheme, DEVICE_THEME_IDS, 'phone'),
        tagPills: {
          style: pickChoice(defaultsIn.tagPills && defaultsIn.tagPills.style, ['outline', 'filled', 'soft'], 'outline'),
          alignment: pickChoice(defaultsIn.tagPills && defaultsIn.tagPills.alignment, ['left', 'center'], 'left')
        },
        gallery: {
          layout: pickChoice(defaultsIn.gallery && defaultsIn.gallery.layout, ['swipe', 'grid', 'bento', 'square', 'polaroid'], 'swipe'),
          aspect: pickChoice(defaultsIn.gallery && defaultsIn.gallery.aspect, ['natural', 'landscape', 'portrait', 'square'], 'natural'),
          cropPosition: pickChoice(defaultsIn.gallery && defaultsIn.gallery.cropPosition, ['top', 'center', 'bottom'], 'center'),
          enlargeImages: !!(defaultsIn.gallery && defaultsIn.gallery.enlargeImages)
        },
        divider: {
          style: pickChoice(defaultsIn.divider && defaultsIn.divider.style, ['rule', 'ornament', 'space'], 'rule'),
          size: pickChoice(defaultsIn.divider && defaultsIn.divider.size, ['small', 'medium', 'large'], 'medium')
        }
      }
    };
    if (src.createdAt) theme.createdAt = String(src.createdAt);
    if (src.updatedAt) theme.updatedAt = String(src.updatedAt);
    if (isHexColor(src.accentOverride)) theme.accentOverride = normalizeColor(src.accentOverride);
    return theme;
  }

  const BUILTIN_BIO_THEMES = [
    normalizeBioTheme({
      id: 'builtin:young-justice', name: 'Young Justice', builtin: true,
      palette: { background: '#081426', panel: '#10233F', text: '#F5F9FF', accent: '#38BDF8' },
      defaults: {
        ornament: { preset: 'sci-fi', center: '✶', motif: '✧ ⟨ ◇ 🛰 ✦ ☄ ✦', frame: true },
        deviceTheme: 'communicator',
        tagPills: { style: 'filled', alignment: 'center' },
        gallery: { layout: 'grid', aspect: 'portrait', cropPosition: 'top', enlargeImages: false },
        divider: { style: 'ornament', size: 'medium' }
      }
    }, { builtin: true }),
    normalizeBioTheme({
      id: 'builtin:avengers', name: 'Avengers', builtin: true,
      palette: { background: '#0B1220', panel: '#16233A', text: '#F5F1E6', accent: '#C9A227' },
      defaults: {
        ornament: { preset: 'custom', center: '★', motif: '✦ ⟨ ◇ ★ ✦ ◇ ✦', frame: true },
        deviceTheme: 'communicator',
        tagPills: { style: 'filled', alignment: 'left' },
        gallery: { layout: 'bento', aspect: 'natural', cropPosition: 'center', enlargeImages: false },
        divider: { style: 'ornament', size: 'large' }
      }
    }, { builtin: true }),
    normalizeBioTheme({
      id: 'builtin:ssr-dossier', name: 'SSR Dossier', builtin: true,
      palette: { background: '#17130E', panel: '#2A2118', text: '#F2E7D3', accent: '#C9A227' },
      defaults: {
        ornament: { preset: 'royal', center: '♛', motif: '♜ ༺ ✧ 👑 ✦ ⚜ ✦', frame: true },
        deviceTheme: 'case_file',
        tagPills: { style: 'outline', alignment: 'left' },
        gallery: { layout: 'grid', aspect: 'landscape', cropPosition: 'center', enlargeImages: true },
        divider: { style: 'rule', size: 'medium' }
      }
    }, { builtin: true })
  ];

  function bioThemeSummary(themeInput) {
    const theme = normalizeBioTheme(themeInput);
    const d = theme.defaults;
    const ornament = d.ornament.preset === 'custom'
      ? `custom ornament ${d.ornament.center}` : `${d.ornament.preset} ornament`;
    return `${theme.name}: palette ${theme.palette.background}/${theme.palette.panel}/${theme.palette.text}, ` +
      `accent slot ${theme.palette.accent}; ${d.deviceTheme} device, ${ornament}, ` +
      `${d.tagPills.style}/${d.tagPills.alignment} pills, ${d.gallery.layout} gallery, ` +
      `${d.divider.style}/${d.divider.size} divider`;
  }

  // Most-common signature among blocks of a type (ties: first seen), so
  // capturing from a finished team bio records the identity the bio
  // actually uses, not a one-off experiment later in the draft.
  function modalSignature(blocks, type, extract) {
    const counts = new Map();
    for (const block of blocks) {
      if (!block || block.type !== type || !block.data) continue;
      const value = extract(block.data);
      if (value === undefined) continue;
      const key = JSON.stringify(value);
      const entry = counts.get(key) || { value, count: 0, first: counts.size };
      entry.count++;
      counts.set(key, entry);
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.first - b.first)[0]?.value;
  }

  function captureBioTheme(draft, name, existing) {
    const blocks = flattenBlocks((draft && draft.blocks) || []);
    const prior = draft && draft.theme ? normalizeBioTheme(draft.theme) : null;
    const generic = defaultBioThemeDefaults();
    const defaults = {
      ornament: modalSignature(blocks, 'ornament_divider', d => {
        const o = normalizeOrnamentData({ ...d, presetApplied: d.presetApplied || '' });
        return { preset: o.preset, center: o.center, motif: o.motif, frame: o.frame };
      }) || (prior && prior.defaults.ornament) || generic.ornament,
      deviceTheme: modalSignature(blocks, 'phone', d =>
        DEVICE_THEMES[d.theme] ? d.theme : 'phone') ||
        (prior && prior.defaults.deviceTheme) || generic.deviceTheme,
      tagPills: modalSignature(blocks, 'tag_pills', d => ({
        style: d.style, alignment: d.alignment
      })) || (prior && prior.defaults.tagPills) || generic.tagPills,
      gallery: modalSignature(blocks, 'gallery', d => ({
        layout: d.layout, aspect: d.aspect,
        cropPosition: d.cropPosition, enlargeImages: !!d.enlargeImages
      })) || (prior && prior.defaults.gallery) || generic.gallery,
      divider: modalSignature(blocks, 'divider', d => ({
        style: d.style, size: d.size
      })) || (prior && prior.defaults.divider) || generic.divider
    };
    return normalizeBioTheme({
      id: existing && !existing.builtin ? existing.id : undefined,
      name: name || (existing && existing.name) || (prior && prior.name) || 'Untitled theme',
      palette: { ...DEFAULT_PALETTE, ...((draft && draft.palette) || {}) },
      defaults,
      createdAt: existing && existing.createdAt
    }, { forceUser: true });
  }

  // Signature fields a theme governs, per block type. Returns
  // [field, themeValue] pairs; ornament/device handled specially.
  function themeSignatureFields(type, theme) {
    const d = theme.defaults;
    switch (type) {
      case 'tag_pills': return [['style', d.tagPills.style], ['alignment', d.tagPills.alignment]];
      case 'gallery': return [['layout', d.gallery.layout], ['aspect', d.gallery.aspect],
        ['cropPosition', d.gallery.cropPosition], ['enlargeImages', d.gallery.enlargeImages]];
      case 'divider': return [['style', d.divider.style], ['size', d.divider.size]];
      default: return [];
    }
  }

  function childBlocksOf(block) {
    const out = [];
    if (!block || !block.data) return out;
    if (Array.isArray(block.data.children)) out.push(...block.data.children);
    if (Array.isArray(block.data.apps)) {
      for (const app of block.data.apps) {
        if (app && Array.isArray(app.children)) out.push(...app.children);
      }
    }
    return out;
  }

  // mode 'new': signature fields take theme values (fresh block).
  // mode 'missing': only fields absent from explicitData (Assistant /
  // supplied data wins). mode 'generic': only fields still at the
  // generic block default (applying to an existing draft).
  function applyBioThemeDefaultsToBlock(block, themeInput, mode = 'new', explicitData = null) {
    if (!block || !BLOCK_TYPES[block.type]) return block;
    const theme = normalizeBioTheme(themeInput);
    block.data = block.data || {};
    const generic = BLOCK_TYPES[block.type].defaults();
    const shouldSet = (field) => mode === 'new' ? true
      : mode === 'missing' ? !(explicitData && field in explicitData)
      : block.data[field] === generic[field];
    if (block.type === 'ornament_divider') {
      const fields = ['preset', 'center', 'motif', 'frame'];
      const untouched = fields.every(f => block.data[f] === generic[f]);
      if (mode === 'new' || untouched ||
          (mode === 'missing' && fields.every(f => !(explicitData && f in explicitData)))) {
        Object.assign(block.data, clone(theme.defaults.ornament));
        block.data.presetApplied = theme.defaults.ornament.preset === 'custom'
          ? '' : theme.defaults.ornament.preset;
      }
    } else if (block.type === 'phone') {
      if (shouldSet('theme')) {
        block.data.theme = theme.defaults.deviceTheme;
        // Leave themeApplied at the previous skin so normalization
        // re-seeds header/rows only over untouched defaults.
        if (mode === 'new' && !block.data.themeApplied) block.data.themeApplied = 'phone';
      }
    } else {
      for (const [field, value] of themeSignatureFields(block.type, theme)) {
        if (shouldSet(field)) block.data[field] = value;
      }
    }
    for (const child of childBlocksOf(block)) {
      // Supplied children: explicit fields win; generic/untouched
      // signature fields adopt the theme.
      applyBioThemeDefaultsToBlock(child, theme, mode === 'new' ? 'generic' : mode);
    }
    return block;
  }

  function applyBioThemeToDraft(draft, themeInput, accentOverride) {
    const theme = normalizeBioTheme(themeInput);
    const accent = isHexColor(accentOverride)
      ? normalizeColor(accentOverride) : theme.palette.accent;
    const next = clone(draft || {});
    next.palette = { ...theme.palette, accent };
    next.blocks = Array.isArray(next.blocks) ? next.blocks : [];
    for (const block of next.blocks) {
      applyBioThemeDefaultsToBlock(block, theme, 'generic');
      normalizeBlock(block);
    }
    next.theme = {
      ...theme,
      palette: { ...theme.palette, accent },
      ...(accent !== theme.palette.accent ? { accentOverride: accent } : {})
    };
    delete next.theme.createdAt;
    delete next.theme.updatedAt;
    return next;
  }

  function serializeBioTheme(themeInput) {
    const theme = normalizeBioTheme(themeInput, { forceUser: true });
    delete theme.createdAt;
    delete theme.updatedAt;
    return JSON.stringify({ kind: 'anansi-bio-theme', version: BIO_THEME_VERSION, theme }, null, 2);
  }

  function parseBioThemeImport(text) {
    let parsed;
    try { parsed = JSON.parse(String(text ?? '')); }
    catch (e) { throw new Error('Theme file is not valid JSON.'); }
    const raw = parsed && parsed.kind === 'anansi-bio-theme' ? parsed.theme : parsed;
    if (!raw || typeof raw !== 'object' || !raw.palette || !raw.defaults) {
      throw new Error('Theme file does not contain a Bio Theme (palette + defaults).');
    }
    return normalizeBioTheme(raw, { freshId: true, forceUser: true });
  }

  // ─── Draft construction & operations ────────────────────────────────────
  // Every edit — UI or future AI proposal — goes through applyOperation,
  // which validates and returns a new draft. Invalid operations throw
  // with field-level errors and leave the draft untouched.

  function newBlock(type, theme) {
    const def = BLOCK_TYPES[type];
    if (!def) throw new Error(`Unknown block type: ${type}`);
    const data = def.defaults();
    // Seed repeatable lists that declare itemDefaults via defaults already;
    // ensure every list item carries a stable id.
    for (const field of def.fields) {
      if (field.type === 'list' && Array.isArray(data[field.key])) {
        data[field.key] = data[field.key].map(item => ensureItemIds(field, item));
      }
    }
    const block = { id: generateId(), type, data, overrides: {} };
    if (theme) {
      applyBioThemeDefaultsToBlock(block, theme, 'new');
      normalizeBlock(block);
    }
    return block;
  }

  function ensureItemIds(field, item) {
    const out = { id: item.id || generateId(), ...clone(item) };
    if (!out.id) out.id = generateId();
    for (const sub of field.itemFields || []) {
      if (sub.type === 'list' && Array.isArray(out[sub.key])) {
        out[sub.key] = out[sub.key].map(child => ensureItemIds(sub, child));
      }
    }
    return out;
  }

  function newItem(field) {
    const item = field.itemDefaults ? field.itemDefaults() : {};
    return ensureItemIds(field, item);
  }

  // Normalize a block's data in place: defaults merged, list item ids
  // present, section children normalized recursively. Unknown blocks
  // pass through opaquely.
  function normalizeBlock(block) {
    const def = BLOCK_TYPES[block.type];
    if (!def) return block;
    block.data = { ...def.defaults(), ...(block.data || {}) };
    // Repair drafts polluted by the map(blockHTML) prefix bug
    // (2026-12-22..24): top-level scalar edits autosaved under
    // "[object Object],…<field>" keys. No legit key contains that.
    for (const key of Object.keys(block.data)) {
      if (key.includes('[object Object]')) delete block.data[key];
    }
    if (block.type === 'ornament_divider') normalizeOrnamentData(block.data);
    if (block.type === 'vitals' && Array.isArray(block.data.facts)) {
      block.data.facts = block.data.facts.slice(0, VITALS_MAX).map(f => ({
        ...f,
        label: String(f.label || '').trim().slice(0, 32),
        value: String(f.value || '').trim().slice(0, 96)
      }));
    }
    if (block.type === 'timeline' && Array.isArray(block.data.entries)) {
      block.data.entries = block.data.entries.slice(0, TIMELINE_MAX).map(e => ({
        ...e,
        marker: String(e.marker || '').trim().slice(0, 32),
        title: String(e.title || '').trim().slice(0, 96)
      }));
    }
    if (block.type === 'content_warning' &&
        String(block.data.customItems || '').split(/\r?\n/).filter(l => l.trim()).length > CONTENT_WARNING_CUSTOM_MAX) {
      errors.push({ path: pathPrefix + 'customItems', message: `At most ${CONTENT_WARNING_CUSTOM_MAX} additional warning lines — specific, not exhaustive.` });
    }
    if (block.type === 'tag_pills' && Array.isArray(block.data.pills)) {
      block.data.pills = block.data.pills.slice(0, TAG_PILLS_MAX).map(pl => ({
        ...pl,
        label: String(pl.label || '').trim().slice(0, 48),
        icon: parseGlyphs(pl.icon || '').slice(0, 1).join(''),
        link: String(pl.link || '').trim()
      }));
    }
    block.overrides = block.overrides || {};
    for (const field of def.fields) {
      if (field.type === 'list' && Array.isArray(block.data[field.key])) {
        // Merge item defaults under existing items so legacy drafts
        // gain newer fields (e.g. imagePosition) with legacy values;
        // rendering treats absent values the same way.
        block.data[field.key] = block.data[field.key].map(item =>
          ensureItemIds(field, { ...(field.itemDefaults ? field.itemDefaults() : {}), ...(item || {}) }));
      }
      if (field.type === 'blocks') {
        const children = Array.isArray(block.data[field.key]) ? block.data[field.key] : [];
        block.data[field.key] = children.map(child => normalizeBlock({
          overrides: {}, ...child, id: child.id || generateId(), data: child.data || {}
        }));
      }
    }
    if (block.type === 'content_warning') {
      // Known ids dedupe into catalog order; unknown ids are kept so
      // validation rejects them loudly instead of a warning silently
      // vanishing (render/title helpers filter to known ids).
      const rawChecked = Array.isArray(block.data.checked) ? block.data.checked : [];
      block.data.checked = [...normalizeCheckedWarnings(rawChecked),
        ...rawChecked.filter(id => !CONTENT_WARNING_ITEM_IDS.has(id))];
      if (!['parchment', 'palette', 'dark'].includes(block.data.style)) block.data.style = 'parchment';
      if (!['auto', 'dead_dove', 'content_warning'].includes(block.data.titleMode)) block.data.titleMode = 'auto';
    }
    if (block.type === 'phone') normalizePhoneData(block.data);
    return block;
  }

  // All blocks in a draft, container children included (parent first):
  // section children, and phone app children (which may themselves be
  // sections holding more blocks).
  function flattenBlocks(blocks) {
    const out = [];
    for (const block of blocks || []) {
      out.push(block);
      if (!block.data) continue;
      if (block.type === 'section' && Array.isArray(block.data.children)) {
        out.push(...flattenBlocks(block.data.children));
      }
      if (block.type === 'phone' && Array.isArray(block.data.apps)) {
        for (const app of block.data.apps) {
          if (app && Array.isArray(app.children)) out.push(...flattenBlocks(app.children));
        }
      }
    }
    return out;
  }

  function emptyDraft() {
    return { palette: { ...DEFAULT_PALETTE }, blocks: [] };
  }

  function validateFieldValue(field, value, path, errors) {
    if (value === undefined || value === null || value === '') return;
    if (field.type === 'url' && !isValidHttpUrl(value)) {
      const isImageField = /Url$/.test(field.key || '');
      if (!(isImageField && (isPlaceholderUrl(value) || isAssetRef(value)))) {
        errors.push({ path, message: isImageField
          ? `${field.label} must be an http(s) URL, a placeholder:<slug>, or an asset:<slug> from the trusted manifest.`
          : `${field.label} must be an http(s) URL.` });
      }
    }
    if (field.type === 'color' && !isHexColor(value)) {
      errors.push({ path, message: `${field.label} must be a hex color.` });
    }
    if (field.type === 'checklist') {
      if (!Array.isArray(value)) {
        errors.push({ path, message: `${field.label} must be a list of checked item ids.` });
      } else {
        for (const id of value) {
          if (!CONTENT_WARNING_ITEM_IDS.has(id)) {
            errors.push({ path, message: `${field.label} contains an unknown warning item id: ${id}. Use ids from the criteria list.` });
          }
        }
      }
    }
    if (field.type === 'choice' && field.options && !field.options.includes(value)) {
      errors.push({ path, message: `${field.label} must be one of: ${field.options.join(', ')}.` });
    }
    if (field.type === 'number' && !Number.isInteger(Number(value))) {
      errors.push({ path, message: `${field.label} must be a whole number.` });
    }
    if (field.type === 'money' && parseMoneyToCents(value) === null) {
      errors.push({ path, message: `${field.label} must be a number.` });
    }
  }

  function validateBlock(block, pathPrefix = '') {
    const errors = [];
    const def = BLOCK_TYPES[block.type];
    if (!def) return errors; // unknown blocks are preserved opaquely
    const walk = (fields, data, prefix) => {
      for (const field of fields) {
        const value = data ? data[field.key] : undefined;
        if (field.type === 'list') {
          if (value !== undefined && !Array.isArray(value)) {
            errors.push({ path: prefix + field.key, message: `${field.label} must be a list.` });
            continue;
          }
          (value || []).forEach((item, i) => walk(field.itemFields || [], item, `${prefix}${field.key}[${i}].`));
        } else {
          validateFieldValue(field, value, prefix + field.key, errors);
        }
      }
    };
    walk(def.fields, block.data || {}, pathPrefix);
    for (const token of PALETTE_TOKENS) {
      const v = block.overrides && block.overrides[token];
      if (v && !isHexColor(v)) errors.push({ path: pathPrefix + 'overrides.' + token, message: `Override ${token} must be a hex color.` });
    }
    // Section children validate recursively; no section in a section.
    if (block.type === 'section') {
      const children = block.data.children;
      if (children !== undefined && !Array.isArray(children)) {
        errors.push({ path: pathPrefix + 'children', message: 'Section children must be a list of blocks.' });
      }
      (Array.isArray(children) ? children : []).forEach((child, ci) => {
        if (!child || typeof child !== 'object' || !child.type) {
          errors.push({ path: `${pathPrefix}children[${ci}]`, message: 'Section child must be a block object with a type.' });
          return;
        }
        if (child.type === 'section') {
          errors.push({ path: `${pathPrefix}children[${ci}]`, message: 'Sections cannot contain other sections.' });
          return;
        }
        errors.push(...validateBlock(child, `${pathPrefix}children[${ci}].`));
      });
    }
    // Device rows validate recursively; no device in a device.
    // Sections inside rows are fine, as is a device in a section.
    if (block.type === 'phone') {
      const apps = block.data.apps;
      if (apps !== undefined && !Array.isArray(apps)) {
        errors.push({ path: pathPrefix + 'apps', message: 'Phone apps must be a list.' });
      }
      if (Array.isArray(apps) && apps.length > PHONE_MAX_APPS) {
        errors.push({ path: pathPrefix + 'apps', message: `A device holds at most ${PHONE_MAX_APPS} rows.` });
      }
      (Array.isArray(apps) ? apps : []).forEach((app, ai) => {
        const children = app && app.children;
        if (children !== undefined && !Array.isArray(children)) {
          errors.push({ path: `${pathPrefix}apps[${ai}].children`, message: 'App children must be a list of blocks.' });
          return;
        }
        (Array.isArray(children) ? children : []).forEach((child, ci) => {
          if (!child || typeof child !== 'object' || !child.type) {
            errors.push({ path: `${pathPrefix}apps[${ai}].children[${ci}]`, message: 'App child must be a block object with a type.' });
            return;
          }
          if (child.type === 'phone') {
            errors.push({ path: `${pathPrefix}apps[${ai}].children[${ci}]`, message: 'A device cannot contain another device.' });
            return;
          }
          errors.push(...validateBlock(child, `${pathPrefix}apps[${ai}].children[${ci}].`));
        });
      });
    }
    if (block.type === 'tag_pills' && Array.isArray(block.data.pills) && block.data.pills.length > TAG_PILLS_MAX) {
      errors.push({ path: pathPrefix + 'pills', message: `At most ${TAG_PILLS_MAX} pills — tags are promises, keep them few and true.` });
    }
    if (block.type === 'timeline' && Array.isArray(block.data.entries) && block.data.entries.length > TIMELINE_MAX) {
      errors.push({ path: pathPrefix + 'entries', message: `At most ${TIMELINE_MAX} beats — turning points, not a summary.` });
    }
    if (block.type === 'vitals' && Array.isArray(block.data.facts) && block.data.facts.length > VITALS_MAX) {
      errors.push({ path: pathPrefix + 'facts', message: `At most ${VITALS_MAX} facts — scannable, not a dossier.` });
    }
    // Foldout group rule: at most one default-open per group (checked at draft level).
    // Chat rule: messages must reference an existing speaker.
    if (block.type === 'chat_thread') {
      const ids = new Set((block.data.speakers || []).map(s => s.id));
      (block.data.messages || []).forEach((m, i) => {
        if (m.speakerId && !ids.has(m.speakerId)) {
          errors.push({ path: `${pathPrefix}messages[${i}].speakerId`, message: 'Message references a speaker who no longer exists.' });
        }
      });
    }
    return errors;
  }

  function validateDraft(draft) {
    const errors = [];
    for (const token of PALETTE_TOKENS) {
      const v = draft.palette && draft.palette[token];
      if (v && !isHexColor(v)) errors.push({ path: 'palette.' + token, message: `Palette ${token} must be a hex color.` });
    }
    (draft.blocks || []).forEach((block, i) => {
      errors.push(...validateBlock(block, `blocks[${i}].`));
    });
    // One default-open foldout/section per exclusive group (children too).
    const openGroups = new Map();
    for (const block of flattenBlocks(draft.blocks || [])) {
      if ((block.type === 'foldout' || block.type === 'section') && block.data && block.data.defaultOpen && String(block.data.group || '').trim()) {
        const g = block.data.group.trim().toLowerCase();
        if (openGroups.has(g)) {
          errors.push({ path: 'blocks', message: `Group "${block.data.group}" has more than one default-open foldout.` });
        }
        openGroups.set(g, block.id);
      }
    }
    return errors;
  }

  function regenerateIds(value) {
    if (Array.isArray(value)) return value.map(regenerateIds);
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        out[k] = k === 'id' ? generateId() : regenerateIds(v);
      }
      return out;
    }
    return value;
  }

  /**
   * Apply one edit operation to a draft. Returns a NEW draft.
   * Ops: addBlock{type,index?} updateBlock{id,patch} moveBlock{id,toIndex}
   *      duplicateBlock{id} deleteBlock{id} setPalette{palette}
   *      setOverride{id,token,value|null} replaceDraft{draft}
   *      applyTheme{theme,accent?} setDraftTheme{theme|null}
   */
  function applyOperation(draft, op) {
    const next = clone(draft);
    next.blocks = next.blocks || [];
    next.palette = { ...DEFAULT_PALETTE, ...(next.palette || {}) };
    if (next.theme) next.theme = normalizeBioTheme(next.theme);
    const findIdx = (id) => next.blocks.findIndex(b => b.id === id);

    switch (op.kind) {
      case 'addBlock': {
        const block = newBlock(op.type);
        if (op.id) block.id = String(op.id);
        if (op.data && typeof op.data === 'object') {
          block.data = { ...block.data, ...clone(op.data) };
          if (next.theme) applyBioThemeDefaultsToBlock(block, next.theme, 'missing', op.data);
        } else if (next.theme) {
          applyBioThemeDefaultsToBlock(block, next.theme, 'new');
        }
        normalizeBlock(block);
        if (op.overrides && typeof op.overrides === 'object') block.overrides = clone(op.overrides);
        if (op.label) block.label = String(op.label).trim().slice(0, 80);
        const at = op.index === undefined ? next.blocks.length : Math.max(0, Math.min(op.index, next.blocks.length));
        next.blocks.splice(at, 0, block);
        break;
      }
      case 'updateBlock': {
        const i = findIdx(op.id);
        if (i < 0) throw new Error('Block not found.');
        const block = next.blocks[i];
        if (!BLOCK_TYPES[block.type]) throw new Error('Unknown blocks cannot be edited in this version.');
        block.data = { ...block.data, ...clone(op.patch || {}) };
        // Keep list item ids stable/present; normalize section children.
        normalizeBlock(block);
        break;
      }
      case 'moveBlock': {
        const i = findIdx(op.id);
        if (i < 0) throw new Error('Block not found.');
        const [block] = next.blocks.splice(i, 1);
        const to = Math.max(0, Math.min(op.toIndex, next.blocks.length));
        next.blocks.splice(to, 0, block);
        break;
      }
      case 'duplicateBlock': {
        const i = findIdx(op.id);
        if (i < 0) throw new Error('Block not found.');
        const copy = regenerateIds(clone(next.blocks[i]));
        // Chat speaker references must follow the regenerated speaker
        // ids, including chat threads inside a duplicated section.
        const remapChat = (orig, dup) => {
          if (!orig || !dup) return;
          if (dup.type === 'chat_thread') {
            const speakers = orig.data.speakers || [];
            const dupSpeakers = dup.data.speakers || [];
            const idMap = new Map(speakers.map((s, si) => [s.id, dupSpeakers[si] && dupSpeakers[si].id]));
            (dup.data.messages || []).forEach(m => { if (idMap.has(m.speakerId)) m.speakerId = idMap.get(m.speakerId); });
          }
          const oc = (orig.data && orig.data.children) || [];
          const dc = (dup.data && dup.data.children) || [];
          dc.forEach((child, ci) => remapChat(oc[ci], child));
          const oa = (orig.data && orig.data.apps) || [];
          const da = (dup.data && dup.data.apps) || [];
          da.forEach((app, ai) => {
            const oac = (oa[ai] && oa[ai].children) || [];
            ((app && app.children) || []).forEach((child, ci) => remapChat(oac[ci], child));
          });
        };
        remapChat(next.blocks[i], copy);
        // A duplicated default-open grouped foldout/section would break
        // the one-open-per-group rule; the copy starts closed.
        for (const b of flattenBlocks([copy])) {
          if ((b.type === 'foldout' || b.type === 'section') && b.data &&
              b.data.defaultOpen && String(b.data.group || '').trim()) {
            b.data.defaultOpen = false;
          }
        }
        next.blocks.splice(i + 1, 0, copy);
        break;
      }
      case 'deleteBlock': {
        const i = findIdx(op.id);
        if (i < 0) throw new Error('Block not found.');
        next.blocks.splice(i, 1);
        break;
      }
      case 'setBlockLabel': {
        const i = findIdx(op.id);
        if (i < 0) throw new Error('Block not found.');
        const label = String(op.label || '').trim().slice(0, 80);
        if (label) next.blocks[i].label = label;
        else delete next.blocks[i].label;
        break;
      }
      case 'setPalette': {
        next.palette = { ...next.palette, ...clone(op.palette || {}) };
        break;
      }
      case 'setOverride': {
        const i = findIdx(op.id);
        if (i < 0) throw new Error('Block not found.');
        next.blocks[i].overrides = next.blocks[i].overrides || {};
        if (op.value === null || op.value === undefined || op.value === '') delete next.blocks[i].overrides[op.token];
        else next.blocks[i].overrides[op.token] = op.value;
        break;
      }
      case 'applyTheme': {
        const themed = applyBioThemeToDraft(next, op.theme, op.accent);
        next.palette = themed.palette;
        next.blocks = themed.blocks;
        next.theme = themed.theme;
        break;
      }
      case 'setDraftTheme': {
        if (op.theme) next.theme = normalizeBioTheme(op.theme);
        else delete next.theme;
        break;
      }
      case 'replaceDraft': {
        const incoming = clone(op.draft || {});
        next.palette = { ...DEFAULT_PALETTE, ...(incoming.palette || {}) };
        if (incoming.theme) next.theme = normalizeBioTheme(incoming.theme);
        // No incoming theme: preserve the applied identity across a
        // rebuild; signature defaults fill only absent fields.
        next.blocks = (Array.isArray(incoming.blocks) ? incoming.blocks : []).map(b => {
          const block = { overrides: {}, ...b, id: b.id || generateId(), data: b.data || {} };
          if (next.theme) applyBioThemeDefaultsToBlock(block, next.theme, 'missing', b.data || {});
          return normalizeBlock(block);
        });
        break;
      }
      default:
        throw new Error(`Unknown operation: ${op.kind}`);
    }

    const errors = validateDraft(next);
    if (errors.length) {
      const err = new Error(errors.map(e => e.message).join(' '));
      err.validationErrors = errors;
      throw err;
    }
    return next;
  }

  // ─── Rendering a whole bio ──────────────────────────────────────────────

  function renderDraft(draft) {
    const palette = { ...DEFAULT_PALETTE, ...(draft.palette || {}) };
    const bg = normalizeColor(palette.background, DEFAULT_PALETTE.background);
    const text = normalizeColor(palette.text, DEFAULT_PALETTE.text);
    const inner = (draft.blocks || []).map(block => {
      const def = BLOCK_TYPES[block.type];
      if (!def) return ''; // unknown block: omitted from export, warned elsewhere
      return def.render(block, resolvePalette(palette, block));
    }).filter(Boolean).join('<div style="height:14px"></div>');
    return `<div style="box-sizing:border-box;max-width:760px;margin:0 auto;padding:14px 16px;border-radius:14px;background:${bg};color:${text};font-family:system-ui,sans-serif">${inner}</div>`;
  }

  // Preview-only simulation of JanitorAI's ID rewrite: element IDs gain
  // the user-content- prefix so popovertarget buttons resolve in preview.
  // Never applied to the export.
  function previewHtml(exportHtml) {
    return String(exportHtml).replace(/id="(bb-exhibit-[^"]+)"/g, 'id="user-content-$1"');
  }

  // ─── Warnings (never blocking) ──────────────────────────────────────────

  function collectWarnings(draft) {
    const warnings = [];
    const checkImage = (url, alt, decorative, where, hidden) => {
      if (hidden) return; // position none: slot retained on purpose
      if (isPlaceholderUrl(url)) {
        warnings.push({ kind: 'placeholder', message: `${where} still has an unresolved image placeholder (${url.trim()}) — plug in a real URL in Bio Builder.` });
      }
      if (isAssetRef(url)) {
        warnings.push({ kind: 'asset', message: `${where} still has an unresolved asset reference (${url.trim()}) — it was not in the session manifest when applied; plug in a real URL in Bio Builder.` });
      }
      if ((isValidHttpUrl(url) || isPlaceholderUrl(url) || isAssetRef(url)) && !decorative && !String(alt || '').trim()) {
        warnings.push({ kind: 'alt', message: `${where} has an image with no alt text and is not marked decorative.` });
      }
    };
    const walkBlocks = (blocks, where) => {
      for (const block of blocks || []) {
        const def = BLOCK_TYPES[block.type];
        if (!def) {
          warnings.push({ kind: 'unknown', message: `Unknown block (${block.type})${where} is preserved in the draft but omitted from the export.` });
          continue;
        }
        const d = block.data || {};
        if (block.type === 'section') {
          const label = d.heading ? `Section "${d.heading}"` : 'Section';
          if (!(d.children || []).length) {
            warnings.push({ kind: 'empty-section', message: `${label} has no blocks inside it.` });
          }
          walkBlocks(d.children, ` in ${label}`);
          continue;
        }
        if (block.type === 'phone') {
          const label = d.owner ? `Phone "${d.owner}"` : 'Phone';
          checkImage(d.photoUrl, d.photoAlt, d.photoDecorative, label + where, d.photoPosition === 'none');
          if (!(d.apps || []).length) {
            warnings.push({ kind: 'empty-phone', message: `${label} has no rows.` });
          }
          (d.apps || []).forEach(app => {
            if (!((app && app.children) || []).length) {
              warnings.push({ kind: 'empty-app', message: `${label} row "${(app && app.name) || 'App'}" has no blocks inside it.` });
            }
            walkBlocks(app && app.children, ` in ${label} app "${(app && app.name) || 'App'}"`);
          });
          continue;
        }
        if (block.type === 'content_warning') {
          const checked = normalizeCheckedWarnings(d.checked);
          if (!checked.length && !customWarningLines(d).length) {
            warnings.push({ kind: 'empty-content-warning', message: `Content Warning${where} has no items checked and will not render. Check the themes hard-coded in the bot, add additional warnings, or remove the block.` });
          } else if (d.titleMode === 'dead_dove' && !hasDeadDoveItems(checked)) {
            warnings.push({ kind: 'warning-title', message: `Content Warning${where} is titled DEAD DOVE WARNING but no Dead Dove items are checked — the title overstates the bot. Auto title would read CONTENT WARNING.` });
          } else if (d.titleMode === 'content_warning' && hasDeadDoveItems(checked)) {
            warnings.push({ kind: 'warning-title', message: `Content Warning${where} is titled CONTENT WARNING but Dead Dove items are checked — the title understates the bot. Auto title would read DEAD DOVE WARNING.` });
          }
        }
        if (block.type === 'tag_pills' && !(d.pills || []).some(pl => String(pl.label || '').trim())) {
          warnings.push({ kind: 'empty-pills', message: `Tag Pills${where} has no labeled pills and will not render.` });
        }
        if (block.type === 'timeline') {
          if (!(d.entries || []).length) {
            warnings.push({ kind: 'empty-timeline', message: `Timeline${where} has no beats and will not render.` });
          }
          (d.entries || []).forEach((e, i) => checkImage(e.imageUrl, e.imageAlt, e.imageDecorative, `Timeline beat ${i + 1}${where}`, e.imagePosition === 'none'));
        }
        if (block.type === 'vitals' && !(d.facts || []).some(f => String(f.value || '').trim())) {
          warnings.push({ kind: 'empty-vitals', message: `Vitals Grid${where} has no fact values yet.` });
        }
        if (block.type === 'text_panel' || block.type === 'image_exhibit' || block.type === 'stat_meters') {
          checkImage(d.imageUrl, d.imageAlt, d.imageDecorative, def.name + where, d.imagePosition === 'none');
        }
        if (block.type === 'tracklist') checkImage(d.coverUrl, d.coverAlt, d.coverDecorative, def.name + where, d.coverPosition === 'none');
        if (block.type === 'gallery') (d.cards || []).forEach((c, i) => checkImage(c.imageUrl, c.imageAlt, c.imageDecorative, `Gallery card ${i + 1}${where}`, c.imagePosition === 'none'));
        if (block.type === 'nested_selector') (d.items || []).forEach((it, i) => checkImage(it.imageUrl, it.imageAlt, it.imageDecorative, `Selector item ${i + 1}${where}`, it.imagePosition === 'none'));
        if (block.type === 'chat_thread') (d.speakers || []).forEach(sp => checkImage(sp.avatarUrl, sp.avatarAlt, sp.avatarDecorative, `Speaker ${sp.name || ''}`.trim() + where, sp.avatarPosition === 'none'));
      }
    };
    walkBlocks(draft.blocks, '');
    return warnings;
  }

  // ─── First-open plain-text import ───────────────────────────────────────
  // One Text & Panel with the whole Bio text; light normalization only.

  function draftFromPlainTextBio(content) {
    const src = String(content ?? '').replace(/\r\n/g, '\n');
    const lines = src.split('\n');
    let heading = '';
    const bodyLines = [];
    let headingTaken = false;
    for (const line of lines) {
      const h = line.match(/^\s*(#{1,6})\s+(.*\S)\s*$/);
      if (h && !headingTaken && bodyLines.every(l => l.trim() === '')) {
        heading = h[2].trim();
        headingTaken = true;
        continue;
      }
      if (h) { bodyLines.push(`**${h[2].trim()}**`); continue; }
      bodyLines.push(line);
    }
    const block = newBlock('text_panel');
    block.data.heading = heading;
    block.data.body = bodyLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    return { palette: { ...DEFAULT_PALETTE }, blocks: [block] };
  }

  function looksLikeHtml(content) {
    return /<\/?(div|p|span|details|summary|img|a|strong|em|hr|br|button|table|ul|ol|li|h[1-6])\b[^>]*>/i.test(String(content ?? ''));
  }


  // ─── Bio Assistant proposals (spec v1.2 §5) ─────────────────────────────
  // Pure helpers: parse a model reply, validate/apply its operations to a
  // clone, and summarize the diff. The draft is never touched on failure.

  const PROPOSAL_OPS = ['addBlock', 'updateBlock', 'moveBlock', 'duplicateBlock',
    'deleteBlock', 'setPalette', 'setOverride', 'setBlockLabel', 'replaceDraft', 'applyTheme'];

  function contrastWarnings(palette) {
    const warnings = [];
    const pal = { ...DEFAULT_PALETTE, ...(palette || {}) };
    const pairs = [['text', 'panel', 'Text on panel'], ['accent', 'panel', 'Accent on panel']];
    for (const [fg, bg, label] of pairs) {
      const ratio = contrastRatio(pal[fg], pal[bg]);
      if (ratio !== null && ratio < 4.5) {
        warnings.push({ kind: 'contrast', message: `${label} contrast is ${ratio.toFixed(2)}:1 (${normalizeColor(pal[fg], pal[fg])} on ${normalizeColor(pal[bg], pal[bg])}) — below 4.5:1, may be hard to read.` });
      }
    }
    return warnings;
  }

  // Extract a build proposal from a model reply. Returns null for a
  // planning (prose-only) reply; throws on malformed build attempts.
  function parseProposal(text) {
    const src = String(text ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
    const fences = [...src.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)];
    if (!fences.length) return null;
    // Models sometimes add a stray fence (example, echo, trailing code
    // block). Accept the one fence that parses to an operations object;
    // only multiple operations blocks are ambiguous.
    const candidates = [];
    let parseError = null;
    for (const fence of fences) {
      try {
        const parsed = JSON.parse(fence[1].trim());
        if (parsed && Array.isArray(parsed.operations)) candidates.push({ fence, parsed });
      } catch (e) { parseError = e; }
    }
    if (!candidates.length) {
      throw new Error('Proposal JSON did not parse: ' + (parseError ? parseError.message : 'no operations array found'));
    }
    if (candidates.length > 1) throw new Error('Proposal must contain exactly one JSON operations block.');
    const { fence, parsed } = candidates[0];
    const summary = src.replace(fence[0], '').trim();
    return { summary, operations: parsed.operations };
  }

  function collectImageUrls(draft) {
    const urls = new Set();
    const walk = (v) => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === 'object') {
        for (const [k, val] of Object.entries(v)) {
          if (/Url$/.test(k) && isValidHttpUrl(val)) urls.add(val.trim());
          else walk(val);
        }
      }
    };
    walk((draft && draft.blocks) || []);
    return urls;
  }

  // Validate + apply proposal operations to a clone of draft.
  // opts.existingPlaceholders: { 'placeholder:existing-1': 'https://…' }
  //   redaction map — real URLs the model never saw, restored on apply.
  // opts.assets: { '<slug>': 'https://…' } trusted manifest; the model
  //   references asset:<slug>, restored here. Unknown asset refs error.
  // Throws with .validationErrors on any failure; draft untouched.
  function applyProposal(draft, operations, opts = {}) {
    if (!Array.isArray(operations) || !operations.length) {
      throw new Error('Proposal has no operations.');
    }
    const errors = [];
    const existingUrls = collectImageUrls(draft);
    const assetMap = {};
    for (const [slug, url] of Object.entries(opts.assets || {})) {
      if (isValidHttpUrl(url)) assetMap['asset:' + slugifyAssetLabel(slug)] = url.trim();
    }
    const redaction = { ...(opts.existingPlaceholders || {}), ...assetMap };
    const ops = clone(operations);

    const scan = (value, path, key) => {
      if (typeof value === 'string') {
        if (/<\/?[a-zA-Z][^>]*>/.test(value)) {
          errors.push({ path, message: 'Raw HTML is not allowed in a proposal; use markdown-lite in body fields.' });
        }
        if (key && /Url$/.test(key) && value.trim()) {
          const v = value.trim();
          if (isPlaceholderUrl(v)) { /* ok, restored below if redacted */ }
          else if (isAssetRef(v)) {
            if (!assetMap[v.toLowerCase()]) {
              errors.push({ path, message: `Unknown asset reference "${v}" — only asset:<slug> labels from the trusted manifest may be used.` });
            }
          }
          else if (isValidHttpUrl(v) && !existingUrls.has(v)) {
            errors.push({ path, message: `Image fields must use placeholder:<slug>, never a real URL (${v}).` });
          } else if (!isValidHttpUrl(v)) {
            errors.push({ path, message: `Image field must be placeholder:<slug> or a manifest asset:<slug> (got "${v}").` });
          }
        }
      } else if (Array.isArray(value)) {
        value.forEach((v, i) => scan(v, `${path}[${i}]`, null));
      } else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) scan(v, path ? path + '.' + k : k, k);
      }
    };
    ops.forEach((op, i) => {
      if (!op || !PROPOSAL_OPS.includes(op.kind)) {
        errors.push({ path: `operations[${i}]`, message: `Unknown operation kind: ${op && op.kind}. Allowed: ${PROPOSAL_OPS.join(', ')}.` });
      }
      scan(op, `operations[${i}]`, null);
    });
    if (errors.length) {
      const err = new Error(errors.map(e => e.message).join(' '));
      err.validationErrors = errors;
      throw err;
    }

    // Restore redacted existing-image placeholders to their real URLs.
    const restore = (value) => {
      if (Array.isArray(value)) return value.map(restore);
      if (value && typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
          out[k] = (typeof v === 'string' && redaction[v.trim()]) ? redaction[v.trim()] : restore(v);
        }
        return out;
      }
      return value;
    };

    // Temporary ids for new blocks map to fresh real ids; later ops
    // referencing a temp id are rewritten.
    const tempIds = new Map();
    let next = clone(draft);
    const themeCatalog = [...BUILTIN_BIO_THEMES,
      ...((opts.bioThemes || []).map(t => normalizeBioTheme(t)))];
    for (let rawOp of ops) {
      let op = restore(rawOp);
      if (op.kind === 'applyTheme') {
        // The model names a saved/built-in theme; it cannot invent a
        // theme object. Resolution happens here against the catalog
        // the Assistant tab supplied, accent is the character slot.
        const wantedId = String(op.themeId || (op.theme && op.theme.id) || '');
        const wantedName = String(op.themeName || (typeof op.theme === 'string' ? op.theme : '') || '')
          .trim().toLowerCase();
        const found = themeCatalog.find(t =>
          (wantedId && t.id === wantedId) ||
          (wantedName && t.name.toLowerCase() === wantedName));
        if (!found) {
          const err = new Error(`Unknown Bio Theme "${op.themeName || op.theme || op.themeId || ''}" — only saved or built-in themes can be applied.`);
          err.validationErrors = [{ path: 'operations.applyTheme', message: err.message }];
          throw err;
        }
        if (op.accent !== undefined && op.accent !== null && op.accent !== '' && !isHexColor(op.accent)) {
          const err = new Error('applyTheme accent must be a hex color.');
          err.validationErrors = [{ path: 'operations.applyTheme.accent', message: err.message }];
          throw err;
        }
        op = { kind: 'applyTheme', theme: found, accent: op.accent || undefined };
      }
      if (op.kind === 'addBlock' && (op.tempId || op.id)) {
        const temp = String(op.tempId || op.id);
        if (!tempIds.has(temp)) tempIds.set(temp, generateId());
        op = { ...op, id: tempIds.get(temp) };
        delete op.tempId;
      } else if (op.id && tempIds.has(String(op.id))) {
        op = { ...op, id: tempIds.get(String(op.id)) };
      }
      // Container children get fresh ids: no operation can target a
      // child directly, and model-supplied child ids could collide.
      // Covers section children and phone app children, recursively.
      const freshChildIds = (blocks) => (blocks || []).forEach(b => {
        if (!b || !b.data) return;
        if (Array.isArray(b.data.children)) {
          b.data.children = b.data.children.map(c => ({ ...c, id: generateId() }));
          freshChildIds(b.data.children);
        }
        if (Array.isArray(b.data.apps)) {
          b.data.apps.forEach(app => {
            if (app && Array.isArray(app.children)) {
              app.children = app.children.map(c => ({ ...c, id: generateId() }));
              freshChildIds(app.children);
            }
          });
        }
      });
      if (op.data && (Array.isArray(op.data.children) || Array.isArray(op.data.apps))) { op = clone(op); freshChildIds([{ data: op.data }]); }
      if (op.patch && (Array.isArray(op.patch.children) || Array.isArray(op.patch.apps))) { op = clone(op); freshChildIds([{ data: op.patch }]); }
      if (op.kind === 'replaceDraft' && op.draft && Array.isArray(op.draft.blocks)) {
        op = clone(op);
        const seen = new Set();
        op.draft.blocks = op.draft.blocks.map(b => {
          let id = generateId();
          while (seen.has(id)) id = generateId();
          seen.add(id);
          return { ...b, id };
        });
        freshChildIds(op.draft.blocks);
      }
      next = applyOperation(next, op);
    }
    return { draft: next, diff: diffSummary(draft, next, ops) };
  }

  function blockName(block) {
    const def = BLOCK_TYPES[block.type];
    const base = def ? def.name : block.type;
    return block.label ? `${base} - "${block.label}"` : base;
  }

  function diffSummary(before, after, operations) {
    const beforeFlat = flattenBlocks(before.blocks || []);
    const afterFlat = flattenBlocks(after.blocks || []);
    const beforeById = new Map(beforeFlat.map(b => [b.id, b]));
    const afterById = new Map(afterFlat.map(b => [b.id, b]));
    const comparable = (b) => {
      if (b.type === 'section') {
        const { children, ...rest } = b.data || {};
        return JSON.stringify({ ...b, data: rest });
      }
      if (b.type === 'phone') {
        // App children are flattened and compared individually; the
        // phone itself compares on chrome + app rows.
        const data = clone(b.data || {});
        (data.apps || []).forEach(app => { if (app) delete app.children; });
        return JSON.stringify({ ...b, data });
      }
      return JSON.stringify(b);
    };
    const added = [], removed = [], edited = [];
    for (const b of afterFlat) {
      const prev = beforeById.get(b.id);
      if (!prev) added.push(blockName(b));
      else if (comparable(prev) !== comparable(b)) edited.push(blockName(b));
    }
    for (const b of beforeFlat) if (!afterById.has(b.id)) removed.push(blockName(b));
    const paletteChanges = [];
    for (const token of PALETTE_TOKENS) {
      const from = normalizeColor((before.palette || {})[token], DEFAULT_PALETTE[token]);
      const to = normalizeColor((after.palette || {})[token], DEFAULT_PALETTE[token]);
      if (from !== to) paletteChanges.push(`${token}: ${from} → ${to}`);
    }
    const lines = [];
    if (added.length) lines.push(`Added: ${added.join(', ')}`);
    if (removed.length) lines.push(`Removed: ${removed.join(', ')}`);
    if (edited.length) lines.push(`Edited: ${edited.join(', ')}`);
    if (paletteChanges.length) lines.push(`Palette: ${paletteChanges.join('; ')}`);
    const themeBefore = before.theme ? normalizeBioTheme(before.theme) : null;
    const themeAfter = after.theme ? normalizeBioTheme(after.theme) : null;
    if ((themeBefore && themeBefore.id) !== (themeAfter && themeAfter.id) ||
        (themeBefore && themeBefore.palette.accent) !== (themeAfter && themeAfter.palette.accent)) {
      lines.push(themeAfter
        ? `Bio Theme applied: ${themeAfter.name} (accent ${themeAfter.palette.accent})`
        : 'Bio Theme removed');
    }
    if (!lines.length) lines.push('No changes.');
    // Completeness check (Daedalus post-mortem): flag content a
    // proposal drops without an explicit delete, whole-draft
    // replacement of a non-empty bio, and lost image slots — the
    // truncation/partial-replacement failure modes of large builds.
    const completeness = [];
    const ops = Array.isArray(operations) ? operations : [];
    const explicitDeletes = new Set(ops.filter(o => o && o.kind === 'deleteBlock').map(o => String(o.id)));
    const usedReplaceDraft = ops.some(o => o && o.kind === 'replaceDraft');
    if (usedReplaceDraft && beforeFlat.length) {
      completeness.push({ kind: 'completeness', message:
        `This proposal replaces the ENTIRE draft (${beforeFlat.length} existing blocks including section children: ${(before.blocks || []).map(blockName).join(', ')}). Verify nothing agreed is missing before accepting.` });
    } else {
      const unexpected = beforeFlat.filter(b => !afterById.has(b.id) && !explicitDeletes.has(String(b.id)));
      if (unexpected.length) {
        completeness.push({ kind: 'completeness', message:
          `Proposal drops ${unexpected.length} existing block(s) without an explicit delete: ${unexpected.map(blockName).join(', ')}. Confirm this is intended.` });
      }
    }
    const countImageSlots = (blocks) => {
      let n = 0;
      const walk = (v) => {
        if (Array.isArray(v)) return v.forEach(walk);
        if (v && typeof v === 'object') {
          for (const [k, val] of Object.entries(v)) {
            if (/Url$/.test(k) && typeof val === 'string' && val.trim()) n++;
            else walk(val);
          }
        }
      };
      walk(blocks || []);
      return n;
    };
    const imagesBefore = countImageSlots(before.blocks);
    const imagesAfter = countImageSlots(after.blocks);
    if (imagesAfter < imagesBefore) {
      completeness.push({ kind: 'completeness', message:
        `Image slots drop from ${imagesBefore} to ${imagesAfter} — ${imagesBefore - imagesAfter} image(s)/placeholder(s) would be lost.` });
    }
    return {
      added, removed, edited, paletteChanges, lines,
      warnings: [...completeness, ...contrastWarnings(after.palette),
        ...collectWarnings(after).filter(w => w.kind === 'placeholder' || w.kind === 'empty-section' || w.kind === 'empty-phone' || w.kind === 'empty-app' || w.kind === 'asset')]
    };
  }

  const api = {
    RECORD_VERSION,
    DEFAULT_PALETTE,
    PALETTE_PRESETS,
    PALETTE_TOKENS,
    BLOCK_TYPES,
    BLOCK_ORDER,
    BLOCK_GROUPS,
    menuBlockGroups,
    registerBlock,
    generateId,
    esc,
    clone,
    hashString,
    contentFingerprint,
    isValidHttpUrl,
    isHexColor,
    normalizeColor,
    contrastRatio,
    renderMarkdownLite,
    resolvePalette,
    newBlock,
    newItem,
    emptyDraft,
    validateBlock,
    validateDraft,
    applyOperation,
    renderDraft,
    previewHtml,
    collectWarnings,
    flattenBlocks,
    draftFromPlainTextBio,
    looksLikeHtml,
    isPlaceholderUrl,
    isAssetRef,
    assetSlug,
    slugifyAssetLabel,
    parseAssetManifest,
    placeholderSlug,
    placeholderVariant,
    placeholderImageUrl,
    imageSrc,
    PLACEHOLDER_VARIANTS,
    IMAGE_POSITIONS,
    contrastWarnings,
    parseProposal,
    applyProposal,
    diffSummary,
    receiptTotals,
    CONTENT_WARNING_GROUPS,
    contentWarningTitle,
    hasDeadDoveItems,
    ORNAMENT_PRESETS,
    ORNAMENT_GLYPH_GROUPS,
    parseGlyphs,
    mirrorMotif,
    normalizeOrnamentData,
    normalizePhoneData,
    PHONE_MAX_APPS,
    DEVICE_THEMES,
    DEVICE_THEME_IDS,
    phoneAppDefaults,
    BIO_THEME_VERSION,
    BUILTIN_BIO_THEMES,
    normalizeBioTheme,
    captureBioTheme,
    applyBioThemeToDraft,
    applyBioThemeDefaultsToBlock,
    bioThemeSummary,
    serializeBioTheme,
    parseBioThemeImport,
    parseMoneyToCents,
    formatMoney
  };

  if (typeof window !== 'undefined') window.BioBuilderCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
