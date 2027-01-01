(() => {
  'use strict';

  const ROWS = { small: 3, medium: 6, large: 10, 'extra-large': 16 };
  const escapeHTML = value => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function ensureStyles() {
    if (typeof document === 'undefined' || document.getElementById('template-editor-styles')) return;
    const style = document.createElement('style');
    style.id = 'template-editor-styles';
    style.textContent = `
      .template-editor-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}
      @media (max-width:900px){.template-editor-grid{grid-template-columns:minmax(0,1fr)}}
      .template-editor-field{display:flex;flex-direction:column;gap:6px;min-width:0}
      .template-editor-field.wide{grid-column:1/-1}
      .template-editor-label{display:flex;flex-wrap:nowrap;gap:6px;align-items:center;font-weight:600;min-height:1.6em}
      .template-editor-label>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .template-editor-badge{font-size:.72rem;border:1px solid currentColor;border-radius:999px;padding:1px 7px;white-space:nowrap;flex:none}
      .template-editor-help,.template-editor-summary{font-size:.8rem;color:var(--text-muted,#aaa);line-height:1.4}
      .template-editor-divider{grid-column:1/-1;border-top:1px solid var(--border-color,#555);padding-top:10px;font-size:1.05rem;font-weight:700}
      .template-editor-notice{grid-column:1/-1;border:1px solid currentColor;border-radius:10px;padding:10px 12px;line-height:1.45}
      .template-editor-field textarea{width:100%;box-sizing:border-box;resize:vertical}
    `;
    document.head.appendChild(style);
  }

  function structuredSummary(value, component, type) {
    const structured = Array.isArray(value) ? value
      : value && typeof value === 'object' ? value.structured : undefined;
    let count = Array.isArray(structured) ? structured.length
      : structured && typeof structured === 'object' ? Object.keys(structured).length : 0;
    if (!count && component) {
      if (type === 'members') count = (component.members || component.memberIds || []).length;
      if (type === 'relationships') count = (component.relationshipBoxes || []).length;
    }
    if (!count) return '';
    const noun = type === 'members' ? 'structured member' : 'structured relationship box';
    return `<div class="template-editor-summary">🔒 ${count} ${noun}${count === 1 ? '' : 'es'} preserved read-only here; edit them in their existing management surface.</div>`;
  }

  function fieldHTML(element, state, component, conversion) {
    const isNotes = element.type === 'notes';
    const value = isNotes ? (state.notes || {})[element.id] : (state.fields || {})[element.id];
    const rows = ROWS[element.size] || ROWS.medium;
    const wide = isNotes || element.size === 'large' || element.size === 'extra-large' ? ' wide' : '';
    const badge = element.delphiApproved ? '<span class="template-editor-badge">✓ Delphi Approved</span>' : '';
    const typeBadge = element.type !== 'text'
      ? `<span class="template-editor-badge">${escapeHTML(element.type)}</span>` : '';
    const summary = ['members', 'relationships'].includes(element.type)
      ? structuredSummary(value, component, element.type) : '';
    const dataAttr = isNotes ? `data-template-notes="${escapeHTML(element.id)}"`
      : `data-template-field="${escapeHTML(element.id)}"`;
    return `<div class="template-editor-field${wide}">
      <label class="template-editor-label" for="template-field-${escapeHTML(element.id)}">
        <span>${escapeHTML(element.label)}</span>${badge}${typeBadge}
      </label>
      ${element.guidance ? `<div class="template-editor-help">${escapeHTML(element.guidance)}</div>` : ''}
      ${summary}
      <textarea id="template-field-${escapeHTML(element.id)}" ${dataAttr} rows="${rows}"
        placeholder="${escapeHTML(element.guidance || '')}">${escapeHTML(conversion.fieldText(value))}</textarea>
      ${element.type === 'appearance' ? `<div><button type="button" class="secondary small" id="template-cross-pollinator-export">🌸 Send appearance to Gallery (trait proposal)</button></div>
      <p class="template-editor-help" id="template-cross-pollinator-status" role="status">Cross-pollinator tags Age/Skin/Face/Eyes/Hair/Build/Signature/Palette/Actor anchor from Appearance and sends directly to Gallery inbox on shared origin. Forge keeps personality; Gallery keeps art.</p>` : ''}
    </div>`;
  }

  function render(mount, options) {
    if (!mount) throw new Error('Template editor mount is missing.');
    const conversion = options.conversion ||
      (typeof window !== 'undefined' ? window.AnansiTemplateConversion : null);
    if (!conversion) throw new Error('Template conversion module is unavailable.');
    ensureStyles();
    const { template, state, component, onChange } = options;
    mount._templateEditor = { template, state, component, onChange, conversion };

    if (!mount._templateEditorBound) {
      mount._templateEditorBound = true;
      mount.addEventListener('input', event => {
        const session = mount._templateEditor;
        if (!session) return;
        const target = event.target;
        const fieldId = target.dataset && target.dataset.templateField;
        const notesId = target.dataset && target.dataset.templateNotes;
        const isRaw = target.dataset && target.dataset.templateRaw;
        if (fieldId) {
          session.state.fields[fieldId] = session.conversion.updateFieldValue(
            session.state.fields[fieldId], target.value);
        } else if (notesId) {
          session.state.notes[notesId] = session.conversion.updateFieldValue(
            session.state.notes[notesId], target.value);
        } else if (isRaw) {
          session.state.raw = target.value;
        } else return;
        session.state.rawPopulated = Boolean(String(session.state.raw || '').trim() ||
          (session.state.unknownFieldIds || []).length ||
          (session.state.unknownNoteIds || []).length);
        if (session.onChange) session.onChange(session.state);
      });
    }

    const unknown = [...(state.unknownFieldIds || []), ...(state.unknownNoteIds || [])];
    const notices = [];
    if (unknown.length) {
      notices.push(`<div class="template-editor-notice" role="status">⚠ Raw populated / unknown fields preserved: ${unknown.map(escapeHTML).join(', ')}. They are not in the current template shape, so they stay in template data and are not silently dropped.</div>`);
    } else if (state.rawPopulated) {
      notices.push('<div class="template-editor-notice" role="status">⚠ Raw field populated. Unmapped legacy content is preserved verbatim at the bottom.</div>');
    }
    if (state.versionTag) {
      notices.push(`<div class="template-editor-notice" role="status">ℹ Version tag: ${escapeHTML(state.versionTag)}</div>`);
    }

    let body = '';
    if (!template) {
      body = `<div class="template-editor-field wide">
        <label class="template-editor-label" for="template-field-ACS-RAW"><span>Raw</span><span class="template-editor-badge">🔒 locked bottom</span></label>
        <div class="template-editor-help">Raw-only entry type. Verbatim markdown.</div>
        <textarea id="template-field-ACS-RAW" data-template-raw="true" rows="16"
          placeholder="Verbatim markdown.">${escapeHTML(state.raw || '')}</textarea>
      </div>`;
    } else {
      body = template.elements.map(element => element.kind === 'divider'
        ? `<div class="template-editor-divider">${escapeHTML(element.label)}</div>`
        : fieldHTML(element, state, component, conversion)).join('');
      const raw = template.raw || { label: 'Raw', guidance: 'Verbatim markdown. Always available, always at the bottom.', size: 'large' };
      body += `<div class="template-editor-field wide">
        <label class="template-editor-label" for="template-field-ACS-RAW"><span>${escapeHTML(raw.label || 'Raw')}</span><span class="template-editor-badge">🔒 locked bottom</span></label>
        <div class="template-editor-help">${escapeHTML(raw.guidance || '')}</div>
        <textarea id="template-field-ACS-RAW" data-template-raw="true" rows="${ROWS[raw.size] || 10}"
          placeholder="${escapeHTML(raw.guidance || '')}">${escapeHTML(state.raw || '')}</textarea>
      </div>`;
    }
    mount.innerHTML = `<div class="template-editor-grid">${notices.join('')}${body}</div>`;
    mount.style.display = 'block';
    if (typeof window !== 'undefined' && window.AnansiCrossPollinator) {
      window.AnansiCrossPollinator.wire();
    }
  }

  const api = { render, ROWS, escapeHTML, structuredSummary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.AnansiTemplateEditor = api;
})();
