(() => {
  'use strict';

  const ROWS = { small: 3, medium: 6, large: 10, 'extra-large': 16 };
  const escapeHTML = value => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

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
      .template-member-row,.template-member-add,.template-box-head{display:flex;gap:6px;align-items:center;margin:4px 0}
      .template-member-row .template-member-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .template-member-row input,.template-member-add select,.template-member-add input{flex:1;min-width:0}
      .template-box{border:1px solid var(--border-color,#555);border-radius:10px;padding:8px;margin:6px 0}
      .template-box-head select{flex:1;min-width:0}
      .template-legacy-text{margin-top:6px}
      .template-legacy-text summary{cursor:pointer;font-size:.85rem;color:var(--text-muted,#aaa)}
    `;
    document.head.appendChild(style);
  }

  // --- Structured members / relationship boxes (E6 follow-up) ---
  // Members and ensemble/institution Relationships are structured data
  // carrying character UUIDs. They must never render as raw text: a
  // textarea can only produce prose, and prose can never interface.
  // Legacy prose that already sits in these fields is preserved in a
  // collapsed legacy-text area and carried through save untouched
  // unless the user clears it.

  const memberIdOf = member => member && (member.componentId || member.id) || '';

  function structuredPart(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object' && Array.isArray(value.structured)) return value.structured;
    return null;
  }

  function legacyTextOf(value) {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object' && !Array.isArray(value)) return String(value.text || '');
    return '';
  }

  function normalizeMembers(value, component) {
    let list = structuredPart(value);
    if (!list && component) {
      if (Array.isArray(component.members) && component.members.length) list = component.members;
      else if (Array.isArray(component.memberIds)) list = component.memberIds.map(id => ({ componentId: id }));
    }
    const seen = new Set();
    return (list || []).filter(m => m && typeof m === 'object').map(m => {
      const id = memberIdOf(m);
      return { ...clone(m), componentId: id, role: m.role || '' };
    }).filter(m => {
      if (!m.componentId || seen.has(m.componentId)) return false;
      seen.add(m.componentId);
      return true;
    });
  }

  function normalizeBoxes(value, component) {
    let list = structuredPart(value);
    if (!list && component && Array.isArray(component.relationshipBoxes)) list = component.relationshipBoxes;
    return (list || []).filter(b => b && typeof b === 'object').map(b => ({
      ...clone(b), fromId: b.fromId || '', toId: b.toId || '', text: b.text || ''
    }));
  }

  // Field value shape: bare structured array, or {structured, text}
  // when legacy prose rides along. Empty structured stays an explicit
  // [] so save can sync "no members" over stale top-level data.
  function structuredFieldValue(structured, legacyText) {
    const text = String(legacyText || '');
    return text ? { structured: clone(structured), text } : clone(structured);
  }

  function addMember(members, componentId) {
    const list = normalizeMembers(members);
    if (!componentId || list.some(m => m.componentId === componentId)) return list;
    return [...list, { componentId, role: '' }];
  }
  function removeMember(members, index) {
    return normalizeMembers(members).filter((_, i) => i !== index);
  }
  function setMemberRole(members, index, role) {
    return normalizeMembers(members).map((m, i) => i === index ? { ...m, role: String(role || '') } : m);
  }
  function addBox(boxes, fromId, toId) {
    return [...normalizeBoxes(boxes), { fromId: fromId || '', toId: toId || '', text: '' }];
  }
  function removeBox(boxes, index) {
    return normalizeBoxes(boxes).filter((_, i) => i !== index);
  }
  function setBoxValue(boxes, index, key, value) {
    return normalizeBoxes(boxes).map((b, i) => i === index ? { ...b, [key]: String(value || '') } : b);
  }

  function isStructuredRelationships(template, component) {
    const entryType = (template && template.entryType) || (component && component.category) || '';
    return entryType === 'ensemble' || entryType === 'institution';
  }

  function nameOf(characters, id) {
    const found = (characters || []).find(c => c && c.id === id);
    return found ? found.name : null;
  }

  function legacyTextHTML(element, value) {
    const legacy = legacyTextOf(value);
    if (!legacy) return '';
    return `<details class="template-legacy-text">
      <summary>Legacy text preserved (${legacy.length} chars) — not structured, never silently dropped</summary>
      <textarea data-template-legacy-field="${escapeHTML(element.id)}" rows="4"
        aria-label="Legacy text for ${escapeHTML(element.label)}">${escapeHTML(legacy)}</textarea>
      <div class="template-editor-help">Clear this box to drop the legacy text on save. It does not create members or boxes.</div>
    </details>`;
  }

  function membersFieldHTML(element, state, component, characters) {
    const value = (state.fields || {})[element.id];
    const members = normalizeMembers(value, component);
    const memberIds = new Set(members.map(m => m.componentId));
    const options = (characters || [])
      .filter(c => c && c.id && !memberIds.has(c.id))
      .slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const rows = members.map((member, i) => {
      const name = nameOf(characters, member.componentId);
      const label = name ? escapeHTML(name)
        : `⚠ Unresolved UUID: ${escapeHTML(member.componentId)}`;
      return `<div class="template-member-row">
        <span class="template-member-name" title="${escapeHTML(member.componentId)}">${label}</span>
        <input data-member-role="${i}" data-member-field="${escapeHTML(element.id)}" value="${escapeHTML(member.role)}"
          placeholder="role" aria-label="Role for ${escapeHTML(name || member.componentId)}">
        <button type="button" class="secondary small" data-member-remove="${i}"
          data-member-field="${escapeHTML(element.id)}">Remove</button>
      </div>`;
    }).join('');
    return `<div data-members-editor="${escapeHTML(element.id)}">
      ${rows || '<div class="template-editor-help">No members yet. Add characters by reference — UUIDs are stored, not names.</div>'}
      <div class="template-member-add">
        <input data-member-search="${escapeHTML(element.id)}" placeholder="Search characters…"
          aria-label="Search characters to add">
        <select data-member-add-select="${escapeHTML(element.id)}" aria-label="Character to add">
          ${options.map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join('')}
        </select>
        <button type="button" class="secondary small" data-member-add="${escapeHTML(element.id)}"
          ${options.length ? '' : 'disabled'}>+ Add member</button>
      </div>
      ${legacyTextHTML(element, value)}
    </div>`;
  }

  function endpointOptions(members, characters, selectedId, groupOption) {
    const ids = members.map(m => m.componentId);
    let html = '';
    if (groupOption) {
      html += `<option value="${escapeHTML(groupOption.id)}"${selectedId === groupOption.id ? ' selected' : ''}>🏛 ${escapeHTML(groupOption.name)} (the group)</option>`;
    }
    html += members.map(member => {
      const name = nameOf(characters, member.componentId) || `⚠ ${member.componentId}`;
      return `<option value="${escapeHTML(member.componentId)}"${selectedId === member.componentId ? ' selected' : ''}>${escapeHTML(name)}</option>`;
    }).join('');
    if (selectedId && !ids.includes(selectedId) && !(groupOption && selectedId === groupOption.id)) {
      html += `<option value="${escapeHTML(selectedId)}" selected>⚠ Unresolved UUID: ${escapeHTML(selectedId)}</option>`;
    }
    if (!html) html = '<option value="">(add members first)</option>';
    return html;
  }

  function boxesFieldHTML(element, state, component, characters, template) {
    const value = (state.fields || {})[element.id];
    const boxes = normalizeBoxes(value, component);
    const membersField = template && (template.elements || []).find(el => el && el.type === 'members');
    const members = normalizeMembers(
      membersField ? (state.fields || {})[membersField.id] : null, component);
    const isInstitution = ((template && template.entryType) || (component && component.category)) === 'institution';
    const groupOption = isInstitution && component && component.id
      ? { id: component.id, name: component.name || 'This institution' } : null;
    const rows = boxes.map((box, i) => `<div class="template-box">
      <div class="template-box-head">
        <select data-box-from="${i}" data-box-field="${escapeHTML(element.id)}" aria-label="Relationship from">
          ${endpointOptions(members, characters, box.fromId, null)}
        </select><span>→</span>
        <select data-box-to="${i}" data-box-field="${escapeHTML(element.id)}" aria-label="Relationship to">
          ${endpointOptions(members, characters, box.toId, groupOption)}
        </select>
        <button type="button" class="secondary small" data-box-remove="${i}"
          data-box-field="${escapeHTML(element.id)}">Remove</button>
      </div>
      <textarea data-box-text="${i}" data-box-field="${escapeHTML(element.id)}" rows="2"
        placeholder="How this member relates…" aria-label="Relationship box text">${escapeHTML(box.text)}</textarea>
    </div>`).join('');
    const firstMember = members.length ? members[0].componentId : '';
    return `<div data-boxes-editor="${escapeHTML(element.id)}">
      ${rows || '<div class="template-editor-help">No relationship boxes yet. Empty boxes are acceptable; never invent every pairing.</div>'}
      <div class="template-member-add">
        <select data-box-add-from="${escapeHTML(element.id)}" aria-label="New box from">
          ${endpointOptions(members, characters, firstMember, null)}
        </select><span>→</span>
        <select data-box-add-to="${escapeHTML(element.id)}" aria-label="New box to">
          ${endpointOptions(members, characters, groupOption ? groupOption.id : firstMember, groupOption)}
        </select>
        <button type="button" class="secondary small" data-box-add="${escapeHTML(element.id)}"
          ${members.length ? '' : 'disabled'}>+ Add box</button>
      </div>
      ${legacyTextHTML(element, value)}
    </div>`;
  }

  function structuredSummary(value, component, type) {
    const structured = structuredPart(value);
    let count = Array.isArray(structured) ? structured.length : 0;
    if (!count && component) {
      if (type === 'members') count = (component.members || component.memberIds || []).length;
      if (type === 'relationships') count = (component.relationshipBoxes || []).length;
    }
    if (!count) return '';
    const noun = type === 'members' ? 'structured member' : 'structured relationship box';
    return `<div class="template-editor-summary">🔗 ${count} ${noun}${count === 1 ? '' : 'es'} by UUID reference.</div>`;
  }

  function fieldHTML(element, state, component, conversion, characters, template) {
    const isNotes = element.type === 'notes';
    const value = isNotes ? (state.notes || {})[element.id] : (state.fields || {})[element.id];
    const rows = ROWS[element.size] || ROWS.medium;
    const structuredMembers = element.type === 'members';
    const structuredBoxes = element.type === 'relationships' && isStructuredRelationships(template, component);
    const wide = isNotes || structuredMembers || structuredBoxes ||
      element.size === 'large' || element.size === 'extra-large' ? ' wide' : '';
    const badge = element.delphiApproved ? '<span class="template-editor-badge">✓ Delphi Approved</span>' : '';
    const typeBadge = element.type !== 'text'
      ? `<span class="template-editor-badge">${escapeHTML(element.type)}</span>` : '';
    const summary = structuredMembers || structuredBoxes
      ? structuredSummary(value, component, element.type) : '';
    const dataAttr = isNotes ? `data-template-notes="${escapeHTML(element.id)}"`
      : `data-template-field="${escapeHTML(element.id)}"`;
    const control = structuredMembers
      ? membersFieldHTML(element, state, component, characters)
      : structuredBoxes
        ? boxesFieldHTML(element, state, component, characters, template)
        : `<textarea id="template-field-${escapeHTML(element.id)}" ${dataAttr} rows="${rows}"
        placeholder="${escapeHTML(element.guidance || '')}">${escapeHTML(conversion.fieldText(value))}</textarea>`;
    return `<div class="template-editor-field${wide}">
      <label class="template-editor-label" for="template-field-${escapeHTML(element.id)}">
        <span>${escapeHTML(element.label)}</span>${badge}${typeBadge}
      </label>
      ${element.guidance ? `<div class="template-editor-help">${escapeHTML(element.guidance)}</div>` : ''}
      ${summary}
      ${control}
      ${element.type === 'appearance' ? `<div><button type="button" class="secondary small" id="template-cross-pollinator-export">🐝 Send appearance to Gallery</button></div>
      <p class="template-editor-help" id="template-cross-pollinator-status" role="status">🐝 Bee popup reviews Age/Skin/Face/Eyes/Hair/Build/Signature/Palette/Actor anchor from Appearance before sending to Gallery inbox on shared origin. Forge keeps personality; Gallery keeps art.</p>` : ''}
    </div>`;
  }

  function markStructured(state, fieldId) {
    state.structuredFieldIds = state.structuredFieldIds || [];
    if (!state.structuredFieldIds.includes(fieldId)) state.structuredFieldIds.push(fieldId);
  }

  function setStructuredField(session, fieldId, structured) {
    const legacy = legacyTextOf(session.state.fields[fieldId]);
    session.state.fields[fieldId] = structuredFieldValue(structured, legacy);
    markStructured(session.state, fieldId);
    if (session.onChange) session.onChange(session.state);
  }

  // Scrape every control into state before a re-render so add/remove
  // never loses in-progress edits elsewhere in the form.
  function collectFormState(mount, session) {
    if (!mount || !session) return;
    mount.querySelectorAll('[data-template-field]').forEach(el => {
      session.state.fields[el.dataset.templateField] = session.conversion.updateFieldValue(
        session.state.fields[el.dataset.templateField], el.value);
    });
    mount.querySelectorAll('[data-template-notes]').forEach(el => {
      session.state.notes[el.dataset.templateNotes] = session.conversion.updateFieldValue(
        session.state.notes[el.dataset.templateNotes], el.value);
    });
    mount.querySelectorAll('[data-template-legacy-field]').forEach(el => {
      const fieldId = el.dataset.templateLegacyField;
      const structured = structuredPart(session.state.fields[fieldId]) || [];
      session.state.fields[fieldId] = structuredFieldValue(structured, el.value);
    });
    mount.querySelectorAll('[data-member-role]').forEach(el => {
      const fieldId = el.dataset.memberField;
      const members = setMemberRole(
        normalizeMembers(session.state.fields[fieldId], session.component),
        Number(el.dataset.memberRole), el.value);
      session.state.fields[fieldId] = structuredFieldValue(
        members, legacyTextOf(session.state.fields[fieldId]));
    });
    mount.querySelectorAll('[data-box-text],[data-box-from],[data-box-to]').forEach(el => {
      const fieldId = el.dataset.boxField;
      const key = el.dataset.boxText !== undefined ? 'text'
        : el.dataset.boxFrom !== undefined ? 'fromId' : 'toId';
      const index = Number(el.dataset.boxText ?? el.dataset.boxFrom ?? el.dataset.boxTo);
      const boxes = setBoxValue(
        normalizeBoxes(session.state.fields[fieldId], session.component), index, key, el.value);
      session.state.fields[fieldId] = structuredFieldValue(
        boxes, legacyTextOf(session.state.fields[fieldId]));
    });
    const rawEl = mount.querySelector('[data-template-raw]');
    if (rawEl) session.state.raw = rawEl.value;
  }

  function render(mount, options) {
    if (!mount) throw new Error('Template editor mount is missing.');
    const conversion = options.conversion ||
      (typeof window !== 'undefined' ? window.AnansiTemplateConversion : null);
    if (!conversion) throw new Error('Template conversion module is unavailable.');
    ensureStyles();
    const { template, state, component, onChange } = options;
    const characters = options.characters || [];
    mount._templateEditor = { template, state, component, onChange, conversion, characters, options };

    if (!mount._templateEditorBound) {
      mount._templateEditorBound = true;
      mount.addEventListener('input', event => {
        const session = mount._templateEditor;
        if (!session) return;
        const target = event.target;
        const d = target.dataset || {};
        if (d.memberSearch !== undefined) {
          // Filter the add-member select in place; no re-render, no lost edits.
          const select = mount.querySelector(`[data-member-add-select="${d.memberSearch}"]`);
          if (select) {
            const query = target.value.trim().toLowerCase();
            [...select.options].forEach(option => {
              option.hidden = Boolean(query) && !option.textContent.toLowerCase().includes(query);
            });
            const firstVisible = [...select.options].find(option => !option.hidden);
            if (firstVisible) select.value = firstVisible.value;
          }
          return;
        }
        if (d.templateLegacyField) {
          const structured = structuredPart(session.state.fields[d.templateLegacyField]) || [];
          session.state.fields[d.templateLegacyField] = structuredFieldValue(structured, target.value);
          markStructured(session.state, d.templateLegacyField);
        } else if (d.memberRole !== undefined) {
          const members = setMemberRole(
            normalizeMembers(session.state.fields[d.memberField], session.component),
            Number(d.memberRole), target.value);
          setStructuredField(session, d.memberField, members);
          return;
        } else if (d.boxText !== undefined) {
          const boxes = setBoxValue(
            normalizeBoxes(session.state.fields[d.boxField], session.component),
            Number(d.boxText), 'text', target.value);
          setStructuredField(session, d.boxField, boxes);
          return;
        } else if (d.templateField) {
          session.state.fields[d.templateField] = session.conversion.updateFieldValue(
            session.state.fields[d.templateField], target.value);
        } else if (d.templateNotes) {
          session.state.notes[d.templateNotes] = session.conversion.updateFieldValue(
            session.state.notes[d.templateNotes], target.value);
        } else if (d.templateRaw) {
          session.state.raw = target.value;
        } else return;
        session.state.rawPopulated = Boolean(String(session.state.raw || '').trim() ||
          (session.state.unknownFieldIds || []).length ||
          (session.state.unknownNoteIds || []).length);
        if (session.onChange) session.onChange(session.state);
      });
      mount.addEventListener('change', event => {
        const session = mount._templateEditor;
        if (!session) return;
        const d = event.target.dataset || {};
        if (d.boxFrom !== undefined || d.boxTo !== undefined) {
          const key = d.boxFrom !== undefined ? 'fromId' : 'toId';
          const boxes = setBoxValue(
            normalizeBoxes(session.state.fields[d.boxField], session.component),
            Number(d.boxFrom ?? d.boxTo), key, event.target.value);
          setStructuredField(session, d.boxField, boxes);
        }
      });
      mount.addEventListener('click', event => {
        const session = mount._templateEditor;
        if (!session) return;
        const d = event.target.dataset || {};
        const rerender = () => render(mount, { ...session.options, state: session.state });
        if (d.memberAdd !== undefined) {
          const select = mount.querySelector(`[data-member-add-select="${d.memberAdd}"]`);
          if (!select || !select.value) return;
          collectFormState(mount, session);
          const members = addMember(
            normalizeMembers(session.state.fields[d.memberAdd], session.component), select.value);
          setStructuredField(session, d.memberAdd, members);
          rerender();
        } else if (d.memberRemove !== undefined) {
          collectFormState(mount, session);
          const members = removeMember(
            normalizeMembers(session.state.fields[d.memberField], session.component),
            Number(d.memberRemove));
          setStructuredField(session, d.memberField, members);
          rerender();
        } else if (d.boxAdd !== undefined) {
          const from = mount.querySelector(`[data-box-add-from="${d.boxAdd}"]`);
          const to = mount.querySelector(`[data-box-add-to="${d.boxAdd}"]`);
          if (!from || !from.value || !to || !to.value) return;
          collectFormState(mount, session);
          const boxes = addBox(
            normalizeBoxes(session.state.fields[d.boxAdd], session.component), from.value, to.value);
          setStructuredField(session, d.boxAdd, boxes);
          rerender();
        } else if (d.boxRemove !== undefined) {
          collectFormState(mount, session);
          const boxes = removeBox(
            normalizeBoxes(session.state.fields[d.boxField], session.component),
            Number(d.boxRemove));
          setStructuredField(session, d.boxField, boxes);
          rerender();
        }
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
        : fieldHTML(element, state, component, conversion, characters, template)).join('');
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

  const api = {
    render, ROWS, escapeHTML, structuredSummary,
    memberIdOf, structuredPart, legacyTextOf, normalizeMembers, normalizeBoxes,
    structuredFieldValue, addMember, removeMember, setMemberRole,
    addBox, removeBox, setBoxValue, isStructuredRelationships,
    membersFieldHTML, boxesFieldHTML, collectFormState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.AnansiTemplateEditor = api;
})();
