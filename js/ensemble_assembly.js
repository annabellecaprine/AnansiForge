/* E6: Ensemble/Institution assembly planner + compile helpers.
 *
 * Slice 2 wires these pure helpers into assembler compile; UI is next. Given attached ensembles/institutions and the
 * staged cast, planDistribution decides which relationship boxes inject
 * into which member, in what priority order, what is held back and why,
 * which same-pair boxes conflict, and the wrapped ensemble section text.
 *
 * Bradley's rulings (Dec 31, 2026):
 * - Ensemble section is wrapped: [character("Team Name") { ... }]
 * - Endpoint requirement defaults to both members present; the assembler
 *   toggle can loosen to either endpoint.
 * - Priority order: character's own Relationships prose, then Institution
 *   member-to-group, then Ensemble member-to-member (adjustable).
 * - Institution boxes are member -> group: toId equals the institution's
 *   own component id. Ensemble boxes are member -> member.
 * - Conflicts are project-scoped: overrides never mutate source records.
 * - Character prose stays where compile already puts it; the planner
 *   emits a placeholder block (kind 'character', text null) so ordering
 *   metadata is explicit without duplicating prose.
 */
(function (root) {
  'use strict';

  var DEFAULT_PRIORITY = ['character', 'institution', 'ensemble'];

  var ENSEMBLE_FIELDS = [
    ['ACS-ENS-SUMMARY', 'Summary'],
    ['ACS-ENS-FACTS', 'Facts'],
    ['ACS-ENS-GUARDRAILS', 'Guardrails']
  ];
  var INSTITUTION_FIELDS = [
    ['ACS-INST-IDENTITY', 'Identity'],
    ['ACS-INST-RULE', 'The Rule'],
    ['ACS-INST-TONE', 'Tone'],
    ['ACS-INST-WHAT-MATTERS', 'What Matters Here'],
    ['ACS-INST-RULES', 'Rules of the Place'],
    ['ACS-INST-GUARDRAIL', 'Guardrail'],
    ['ACS-INST-ENTRY', 'Entry / Consequences'],
    ['ACS-INST-CANON', 'Canon Facts']
  ];
  var MEMBERS_FIELD_IDS = ['ACS-ENS-MEMBERS', 'ACS-INST-ASSOCIATED'];
  var RELATIONSHIPS_FIELD_IDS = ['ACS-ENS-RELATIONSHIPS', 'ACS-INST-RELATIONSHIPS'];

  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  function text(v) { return typeof v === 'string' ? v.trim() : ''; }

  function fieldValue(component, ids) {
    var fields = component && component.templateData && component.templateData.fields;
    if (!fields || typeof fields !== 'object') return undefined;
    for (var i = 0; i < ids.length; i++) {
      if (fields[ids[i]] !== undefined) return fields[ids[i]];
    }
    return undefined;
  }

  function structuredArray(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object' && Array.isArray(value.structured)) return value.structured;
    return null;
  }

  function normalizeMembers(component) {
    var fromTemplate = structuredArray(fieldValue(component, MEMBERS_FIELD_IDS));
    var raw = fromTemplate;
    if (!raw && Array.isArray(component.members) && component.members.length) raw = component.members;
    if (!raw && Array.isArray(component.memberIds) && component.memberIds.length) {
      raw = component.memberIds.map(function (id) { return { componentId: id }; });
    }
    if (!raw) raw = [];
    var seen = {};
    var members = [];
    raw.forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      var id = m.componentId || m.id;
      if (!id || seen[id]) return;
      seen[id] = true;
      members.push({ componentId: id, role: text(m.role) });
    });
    return members;
  }

  function normalizeBoxes(component) {
    var fromTemplate = structuredArray(fieldValue(component, RELATIONSHIPS_FIELD_IDS));
    var raw = fromTemplate;
    if (!raw) {
      var top = component.relationshipBoxes || component.relationships;
      if (Array.isArray(top) && top.length) raw = top;
    }
    if (!raw) raw = [];
    return raw.filter(function (b) {
      return b && typeof b === 'object' && b.fromId && b.toId && text(b.text);
    }).map(function (b) {
      return { fromId: b.fromId, toId: b.toId, text: text(b.text) };
    });
  }

  /* Section body from templateData fields; legacy records fall back to
   * consumer content headings (## Summary etc.) when fields are absent. */
  function sectionBody(component, fieldDefs) {
    var parts = [];
    fieldDefs.forEach(function (def) {
      var v = fieldValue(component, [def[0]]);
      var body = typeof v === 'string' ? text(v) : '';
      if (body) parts.push('## ' + def[1] + '\n' + body);
    });
    if (parts.length) return parts.join('\n\n');
    var content = typeof component.content === 'string' ? component.content : '';
    if (!content.trim()) return '';
    var wanted = {};
    fieldDefs.forEach(function (def) { wanted[def[1].toLowerCase()] = def[1]; });
    var sections = content.split(/^##\s+/m).slice(1);
    sections.forEach(function (section) {
      var nl = section.indexOf('\n');
      var heading = (nl === -1 ? section : section.slice(0, nl)).trim();
      var body = nl === -1 ? '' : section.slice(nl + 1).trim();
      var label = wanted[heading.toLowerCase()];
      if (label && body) parts.push('## ' + label + '\n' + body);
    });
    if (parts.length) return parts.join('\n\n');
    /* No recognized headings: whole consumer content is the section,
     * structured members/boxes are never in it (mirror excludes them). */
    return content.trim();
  }

  function wrappedSection(name, body) {
    var safeName = String(name || 'Unnamed').replace(/"/g, "'");
    return '[character("' + safeName + '") {\n' + body + '\n}]';
  }

  function normalizeEnsembleRecord(component) {
    var c = component || {};
    var category = c.category || (c.templateData && c.templateData.entryType) || 'ensemble';
    var kind = category === 'institution' ? 'institution' : 'ensemble';
    var members = normalizeMembers(c);
    var boxes = normalizeBoxes(c);
    var memberBoxes = [];
    var groupBoxes = [];
    boxes.forEach(function (b) {
      if (kind === 'institution' && b.toId === c.id) groupBoxes.push(b);
      else memberBoxes.push(b);
    });
    var body = sectionBody(c, kind === 'institution' ? INSTITUTION_FIELDS : ENSEMBLE_FIELDS);
    return {
      id: c.id || '',
      name: c.name || 'Unnamed',
      kind: kind,
      members: members,
      memberIds: members.map(function (m) { return m.componentId; }),
      boxes: memberBoxes,
      groupBoxes: groupBoxes,
      sectionText: body,
      wrapped: body ? wrappedSection(c.name, body) : ''
    };
  }

  function overrideKey(fromId, toId, ensembleIds) {
    return fromId + '->' + toId + '|' + ensembleIds.slice().sort().join(',');
  }

  function planDistribution(input) {
    input = input || {};
    var ensembles = (input.ensembles || []).map(normalizeEnsembleRecord);
    var institutions = (input.institutions || []).map(normalizeEnsembleRecord);
    var staged = {};
    (input.stagedIds || []).forEach(function (id) { staged[id] = true; });
    var endpointMode = input.endpointMode === 'either' ? 'either' : 'both';
    var priority = Array.isArray(input.priorityOrder) && input.priorityOrder.length
      ? input.priorityOrder.filter(function (k) { return DEFAULT_PRIORITY.indexOf(k) !== -1; })
      : DEFAULT_PRIORITY.slice();
    DEFAULT_PRIORITY.forEach(function (k) { if (priority.indexOf(k) === -1) priority.push(k); });
    var overrides = input.overrides || {};
    var hasRelationships = input.hasRelationships || {};

    var perMember = {};
    var heldBack = [];
    var conflicts = [];
    var injectCount = 0;

    function memberEntry(id) {
      if (!perMember[id]) {
        perMember[id] = {
          blocks: [{ source: 'character', kind: 'character', text: null, fromId: id, toId: null, ensembleId: null }],
          rawFallback: hasRelationships[id] === false
        };
      }
      return perMember[id];
    }

    /* Institution member->group boxes: inject when the member is staged.
     * The group endpoint is the institution itself, always "present"
     * because it is attached. */
    institutions.forEach(function (inst) {
      inst.groupBoxes.forEach(function (box) {
        if (!staged[box.fromId]) {
          heldBack.push({ fromId: box.fromId, toId: box.toId, ensembleId: inst.id,
            ensembleName: inst.name, kind: 'institution', reason: 'member not staged' });
          return;
        }
        memberEntry(box.fromId).blocks.push({
          source: inst.name, kind: 'institution', text: box.text,
          fromId: box.fromId, toId: box.toId, ensembleId: inst.id
        });
        injectCount++;
      });
    });

    /* Ensemble member->member boxes with conflict detection. */
    var pairSources = {};
    ensembles.forEach(function (ens) {
      ens.boxes.forEach(function (box) {
        var key = box.fromId + '->' + box.toId;
        if (!pairSources[key]) pairSources[key] = [];
        pairSources[key].push({ ensembleId: ens.id, ensembleName: ens.name, text: box.text,
          fromId: box.fromId, toId: box.toId });
      });
    });

    Object.keys(pairSources).forEach(function (key) {
      var sources = pairSources[key];
      var fromId = sources[0].fromId;
      var toId = sources[0].toId;
      var fromStaged = Boolean(staged[fromId]);
      var toStaged = Boolean(staged[toId]);
      var injectable = endpointMode === 'both' ? (fromStaged && toStaged) : (fromStaged || toStaged);
      /* Boxes distribute to the from-member; in either mode a staged
       * to-member with unstaged from-member has nobody to receive it. */
      if (!fromStaged) injectable = false;

      var distinctTexts = [];
      sources.forEach(function (s) { if (distinctTexts.indexOf(s.text) === -1) distinctTexts.push(s.text); });
      var isConflict = sources.length > 1 && distinctTexts.length > 1;
      var ensembleIds = sources.map(function (s) { return s.ensembleId; });
      var override = overrides[overrideKey(fromId, toId, ensembleIds)];

      if (isConflict) {
        conflicts.push({
          fromId: fromId, toId: toId,
          sources: sources.map(function (s) {
            return { ensembleId: s.ensembleId, ensembleName: s.ensembleName, text: s.text };
          }),
          resolved: Boolean(override),
          resolution: override ? clone(override) : null
        });
      }

      if (!injectable) {
        sources.forEach(function (s) {
          heldBack.push({ fromId: fromId, toId: toId, ensembleId: s.ensembleId,
            ensembleName: s.ensembleName, kind: 'ensemble',
            reason: !fromStaged ? 'member not staged' : 'member not staged' });
        });
        return;
      }

      if (isConflict && override) {
        var chosen = null;
        if (override.choice === 'merged') {
          chosen = { source: 'merged', ensembleId: null, text: text(override.text) };
        } else {
          /* Checker writes {choice: ensembleId}; legacy {ensembleId} and
           * {choice:'A'|'B'} shapes keep working. */
          var pick = sources.filter(function (s) {
            return s.ensembleId === override.ensembleId || s.ensembleId === override.choice;
          })[0] || (override.choice === 'A' ? sources[0] : sources[1]);
          if (pick) chosen = { source: pick.ensembleName, ensembleId: pick.ensembleId, text: pick.text };
        }
        if (chosen && chosen.text) {
          memberEntry(fromId).blocks.push({
            source: chosen.source, kind: 'ensemble', text: chosen.text,
            fromId: fromId, toId: toId, ensembleId: chosen.ensembleId, override: true
          });
          injectCount++;
        }
        return;
      }

      if (isConflict) {
        /* Unresolved: inject nothing for this pair until Bradley chooses.
         * Checker warns; export is never blocked by the planner. */
        sources.forEach(function (s) {
          heldBack.push({ fromId: fromId, toId: toId, ensembleId: s.ensembleId,
            ensembleName: s.ensembleName, kind: 'ensemble', reason: 'unresolved conflict' });
        });
        return;
      }

      /* Single source, or duplicate pair with identical text: inject once. */
      var first = sources[0];
      memberEntry(fromId).blocks.push({
        source: first.ensembleName, kind: 'ensemble', text: first.text,
        fromId: fromId, toId: toId, ensembleId: first.ensembleId
      });
      injectCount++;
    });

    /* Priority ordering per member; stable within a kind. */
    Object.keys(perMember).forEach(function (id) {
      var blocks = perMember[id].blocks;
      perMember[id].blocks = blocks
        .map(function (b, i) { return { b: b, i: i }; })
        .sort(function (a, b2) {
          var d = priority.indexOf(a.b.kind) - priority.indexOf(b2.b.kind);
          return d !== 0 ? d : a.i - b2.i;
        })
        .map(function (x) { return x.b; });
    });

    var ensembleSections = ensembles.concat(institutions)
      .filter(function (r) { return r.wrapped; })
      .map(function (r) {
        return { id: r.id, name: r.name, kind: r.kind, text: r.sectionText, wrapped: r.wrapped };
      });

    return {
      perMember: perMember,
      ensembleSections: ensembleSections,
      conflicts: conflicts,
      counts: { inject: injectCount, heldBack: heldBack.length },
      heldBack: heldBack,
      endpointMode: endpointMode,
      priorityOrder: priority
    };
  }


  /* --- Slice 2 compile helpers (pure; assembler supplies records) --- */

  function isEnsembleCategory(category) {
    return category === 'ensemble' || category === 'institution';
  }

  /* Gather planner inputs from staged components + attached ensembleRefs,
   * deduped by id. Staged wins on duplicate (same record either way). */
  function collectEnsembleInputs(input) {
    input = input || {};
    var seen = {};
    var ensembles = [];
    var institutions = [];
    function add(comp) {
      if (!comp || !comp.id || seen[comp.id] || !isEnsembleCategory(comp.category)) return;
      seen[comp.id] = true;
      if (comp.category === 'institution') institutions.push(comp);
      else ensembles.push(comp);
    }
    (input.stagedComponents || []).forEach(add);
    (input.attachedComponents || []).forEach(add);
    return { ensembles: ensembles, institutions: institutions, ids: Object.keys(seen) };
  }

  /* Project ensemble settings with defaults; unknown project fields are
   * the caller's to preserve (mergeProjectRecord), this only normalizes
   * the three E6 fields. */
  function projectEnsembleSettings(project) {
    var p = project || {};
    var priority = Array.isArray(p.relationshipPriority)
      ? p.relationshipPriority.filter(function (k) { return DEFAULT_PRIORITY.indexOf(k) !== -1; })
      : [];
    DEFAULT_PRIORITY.forEach(function (k) { if (priority.indexOf(k) === -1) priority.push(k); });
    return {
      ensembleEndpointMode: p.ensembleEndpointMode === 'either' ? 'either' : 'both',
      relationshipPriority: priority,
      ensembleOverrides: (p.ensembleOverrides && typeof p.ensembleOverrides === 'object' && !Array.isArray(p.ensembleOverrides))
        ? clone(p.ensembleOverrides) : {}
    };
  }

  function escapeRegExp(v) {
    return String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* Does generated character text carry a Relationships section? Template
   * field presence counts even before heading search; headingLabel is the
   * (possibly renamed) shape label for ACS-CHAR-RELATIONSHIPS. */
  function hasRelationshipsSection(content, headingLabel) {
    var labels = [headingLabel, 'Relationships'].filter(Boolean);
    return labels.some(function (label) {
      return new RegExp('^##\\s+' + escapeRegExp(label) + '\\s*$', 'mi').test(content || '');
    });
  }

  function formatBlock(block, nameForId) {
    var target = (nameForId && nameForId(block.toId)) || block.toId || '';
    var suffix = '';
    if (block.kind === 'ensemble' && block.source && block.source !== 'merged') {
      suffix = ' (' + block.source + ')';
    } else if (block.source === 'merged') {
      suffix = ' (merged)';
    }
    return '- Toward ' + target + suffix + ': ' + block.text;
  }

  /* Append distributed institution/ensemble blocks inside the member's
   * Relationships section when its heading is present (character prose
   * stays in place; blocks follow it in planner priority order), else at
   * the end under a fresh Relationships heading (Raw fallback). Manual
   * Cast Relationships rows are injected by the assembler after this. */
  function appendDistributedBlocks(content, blocks, options) {
    options = options || {};
    var distributed = (blocks || []).filter(function (b) { return b && b.kind !== 'character' && text(b.text); });
    var raw = String(content || '').trim();
    if (!distributed.length) return raw;
    var lines = distributed.map(function (b) { return formatBlock(b, options.nameForId); });

    if (/\[character\(/i.test(raw) && /\}\]\s*$/.test(raw)) {
      var relLines = distributed.map(function (b) {
        var target = (options.nameForId && options.nameForId(b.toId)) || b.toId || '';
        return 'Relationship("' + String(target).replace(/"/g, "'") + '"="' +
          String(b.text).replace(/"/g, "'") + '")';
      });
      return raw.replace(/\s*\}\]\s*$/, '\n' + relLines.join('\n') + '\n}]');
    }

    var labels = [options.headingLabel, 'Relationships'].filter(Boolean);
    for (var i = 0; i < labels.length; i++) {
      var heading = new RegExp('^##\\s+' + escapeRegExp(labels[i]) + '\\s*$', 'mi');
      var match = heading.exec(raw);
      if (!match) continue;
      var sectionStart = match.index + match[0].length;
      var rest = raw.slice(sectionStart);
      var next = rest.search(/\n##\s+/);
      if (next === -1) {
        return raw + '\n' + lines.join('\n');
      }
      var insertAt = sectionStart + next;
      return raw.slice(0, insertAt).replace(/\s+$/, '') + '\n' + lines.join('\n') + '\n' + raw.slice(insertAt + 1);
    }
    return (raw ? raw + '\n\n' : '') + '## Relationships\n' + lines.join('\n');
  }

  /* Character-length of everything the plan adds to compiled personality:
   * wrapped sections + distributed block lines. Token estimate divides
   * by 4 like the rest of the assembler. */
  function plannedTextLength(plan, nameForId) {
    if (!plan) return 0;
    var total = 0;
    (plan.ensembleSections || []).forEach(function (s) { total += (s.wrapped || '').length + 2; });
    Object.keys(plan.perMember || {}).forEach(function (id) {
      (plan.perMember[id].blocks || []).forEach(function (b) {
        if (b.kind !== 'character' && text(b.text)) total += formatBlock(b, nameForId).length + 1;
      });
    });
    return total;
  }

  /* --- Slices 3+4 UI helpers (pure; assembler renders) --- */

  var PRIORITY_LABELS = {
    character: "Character's own Relationships",
    institution: 'Institution — member to group',
    ensemble: 'Ensemble — member to member'
  };

  function conflictKey(conflict) {
    return overrideKey(conflict.fromId, conflict.toId,
      (conflict.sources || []).map(function (s) { return s.ensembleId; }));
  }

  /* Move one priority kind up (-1) or down (+1); returns a new order,
   * never mutates the input. Unknown kind / edge move = unchanged copy. */
  function movePriority(order, kind, dir) {
    var next = (Array.isArray(order) ? order : DEFAULT_PRIORITY).slice();
    var i = next.indexOf(kind);
    var j = i + (dir < 0 ? -1 : 1);
    if (i === -1 || j < 0 || j >= next.length) return next;
    next[i] = next[j];
    next[j] = kind;
    return next;
  }

  /* Apply a Checker resolution to an overrides map, returning a new map.
   * resolution: {choice: ensembleId} | {choice:'merged', text} | null
   * (null clears back to unresolved). Source ensembles never mutated. */
  function applyOverride(overrides, conflict, resolution) {
    var next = clone(overrides || {});
    var key = conflictKey(conflict);
    if (!resolution) delete next[key];
    else if (resolution.choice === 'merged') {
      next[key] = { choice: 'merged', text: text(resolution.text) };
    } else {
      next[key] = { choice: resolution.choice };
    }
    return next;
  }

  function mergePrefill(conflict) {
    return (conflict.sources || []).map(function (s) { return s.text; }).join(' — ');
  }

  /* Freeze conflict order while editing: known keys keep their place,
   * new conflicts append in plan order, vanished ones drop. Returns
   * {conflicts: ordered, keys: frozen order for next render}. */
  function orderConflicts(conflicts, frozenKeys) {
    var byKey = {};
    (conflicts || []).forEach(function (c) { byKey[conflictKey(c)] = c; });
    var keys = (frozenKeys || []).filter(function (k) { return byKey[k]; });
    (conflicts || []).forEach(function (c) {
      var k = conflictKey(c);
      if (keys.indexOf(k) === -1) keys.push(k);
    });
    return { conflicts: keys.map(function (k) { return byKey[k]; }), keys: keys };
  }

  function planSummary(plan) {
    if (!plan) return { inject: 0, heldBack: 0, memberNotStaged: 0, unresolved: 0,
      text: '0 boxes will inject · 0 held back' };
    var memberNotStaged = 0;
    var unresolved = 0;
    (plan.heldBack || []).forEach(function (h) {
      if (h.reason === 'unresolved conflict') unresolved++;
      else memberNotStaged++;
    });
    var parts = [plan.counts.inject + ' boxes will inject'];
    if (memberNotStaged) parts.push(memberNotStaged + ' held back — member not staged');
    if (unresolved) parts.push(unresolved + ' held back — unresolved conflict');
    if (!memberNotStaged && !unresolved) parts.push('0 held back');
    return { inject: plan.counts.inject, heldBack: plan.counts.heldBack,
      memberNotStaged: memberNotStaged, unresolved: unresolved, text: parts.join(' · ') };
  }

  function resolutionLabel(conflict) {
    if (!conflict || !conflict.resolved || !conflict.resolution) return '';
    var r = conflict.resolution;
    if (r.choice === 'merged') return 'merged text';
    var idx = (conflict.sources || []).findIndex(function (s) {
      return s.ensembleId === r.choice || s.ensembleId === r.ensembleId;
    });
    if (idx === -1 && (r.choice === 'A' || r.choice === 'B')) idx = r.choice === 'A' ? 0 : 1;
    if (idx === -1) return 'a chosen source';
    return String.fromCharCode(65 + idx) + ' (' + conflict.sources[idx].ensembleName + ')';
  }

  var api = {
    normalizeEnsembleRecord: normalizeEnsembleRecord,
    planDistribution: planDistribution,
    overrideKey: overrideKey,
    isEnsembleCategory: isEnsembleCategory,
    collectEnsembleInputs: collectEnsembleInputs,
    projectEnsembleSettings: projectEnsembleSettings,
    hasRelationshipsSection: hasRelationshipsSection,
    formatBlock: formatBlock,
    appendDistributedBlocks: appendDistributedBlocks,
    plannedTextLength: plannedTextLength,
    conflictKey: conflictKey,
    movePriority: movePriority,
    applyOverride: applyOverride,
    mergePrefill: mergePrefill,
    orderConflicts: orderConflicts,
    planSummary: planSummary,
    resolutionLabel: resolutionLabel,
    PRIORITY_LABELS: clone(PRIORITY_LABELS),
    DEFAULT_PRIORITY: DEFAULT_PRIORITY.slice()
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AnansiEnsembleAssembly = api;
})(typeof window !== 'undefined' ? window : globalThis);
