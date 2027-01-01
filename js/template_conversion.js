(() => {
  'use strict';

  const SCHEMA_VERSION = 1;
  const TEMPLATE_VERSION = 1;
  const RAW_ID = 'ACS-RAW';

  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const text = value => value === null || value === undefined ? '' : String(value);
  const cleanBody = value => text(value).replace(/\r\n?/g, '\n').trim();

  function normalizeHeading(value) {
    return text(value)
      .replace(/[*_`~]/g, '')
      .replace(/^\s*(?:section\s+)?\d+\s*[.)\]:-]\s*/i, '')
      .replace(/:\s*$/, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/\{\{\s*user\s*\}\}/g, 'user')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  // Alias keys and targets are normalized heading text. Targets resolve
  // against the supplied template by label first, then by special type.
  const ALIASES = {
    character: {
      'identity': 'identity and background',
      'background': 'identity and background',
      'portrayal guardrails': 'guardrails',
      'portrayal guardrail': 'guardrails',
      'guardrail': 'guardrails',
      'strengths flaws and friction': 'strengths flaws and friction',
      'habits interests and preferences': 'habits interests and preferences'
    },
    companion: {
      'communication and voice': 'communication',
      'agency and control': 'agency',
      'manifestation and expression': 'manifestation',
      'capabilities and limitations': 'capabilities',
      'initiative and restraint': 'initiative',
      'bond and host relationship': 'bond defaults',
      'bond defaults': 'bond defaults',
      'host relationship': 'bond defaults'
    },
    scenario: {
      'setting the world': 'setting',
      'the world': 'setting',
      'premise': 'opening situation',
      'current situation': 'opening situation',
      'situation': 'opening situation',
      'user': 'user role',
      'user role': 'user role',
      'character dynamics': 'group dynamics',
      'group dynamic': 'group dynamics',
      'social dynamics': 'group dynamics',
      'household dynamics': 'group dynamics',
      'relationship progression': 'relationships',
      'relationship development': 'relationships',
      'narrative rules': 'scenario rules',
      'rules': 'scenario rules',
      'tone and narrative direction': 'tone',
      'narrative direction': 'tone',
      'story expectation': 'story expectations',
      'expectations': 'story expectations',
      'overview': 'opening situation',
      'background': 'setting',
      'user s role': 'user role',
      'central tone': 'tone',
      'interaction rules': 'scenario rules'
    },
    institution: {
      'people here': 'associated characters',
      'associated character': 'associated characters',
      'overview': 'identity',
      'guardrails': 'guardrail',
      'narrative tone': 'tone',
      'notes special instructions': 'notes',
      'special instructions': 'notes'
    },
    ensemble: {
      'overview': 'summary',
      'identity and background': 'summary',
      'organizational purpose': 'summary',
      'crew': 'members',
      'relationships and conflicts': 'relationships',
      'portrayal guardrails': 'guardrails',
      'guardrail': 'guardrails'
    }
  };

  function entryTypeFor(component, template) {
    if (template && template.entryType) return template.entryType;
    const category = text(component && component.category).toLowerCase();
    if (category === 'organization' || category === 'org') {
      return component.orgKind === 'ensemble' ? 'ensemble' : 'institution';
    }
    return category || 'character';
  }

  function splitSections(content) {
    const source = text(content).replace(/\r\n?/g, '\n');
    const lines = source.split('\n');
    const sections = [];
    let preamble = [];
    let current = null;
    lines.forEach(line => {
      const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (match) {
        if (current) sections.push(current);
        current = { heading: match[2].trim(), level: match[1].length, bodyLines: [] };
      } else if (current) current.bodyLines.push(line);
      else preamble.push(line);
    });
    if (current) sections.push(current);
    return {
      preamble: preamble.join('\n'),
      sections: sections.map(section => ({
        heading: section.heading,
        level: section.level,
        body: section.bodyLines.join('\n'),
        verbatim: `${'#'.repeat(section.level)} ${section.heading}\n${section.bodyLines.join('\n')}`.trimEnd()
      }))
    };
  }

  function fieldIndex(template) {
    const byLabel = new Map();
    const byType = new Map();
    const elements = template && Array.isArray(template.elements) ? template.elements : [];
    elements.filter(el => el && el.kind === 'field').forEach(el => {
      byLabel.set(normalizeHeading(el.label), el);
      if (!byType.has(el.type)) byType.set(el.type, el);
    });
    // Renamed labels still parse legacy/default headings by stable field ID.
    try {
      const defaults = defaultTemplate(template.entryType).elements;
      defaults.forEach(def => {
        const current = elements.find(el => el && el.kind === 'field' && el.id === def.id);
        if (current && !byLabel.has(normalizeHeading(def.label))) {
          byLabel.set(normalizeHeading(def.label), current);
        }
      });
    } catch (e) { /* Raw-only / unknown entry types have no defaults. */ }
    return { byLabel, byType, elements };
  }

  function resolveField(heading, entryType, index) {
    const normalized = normalizeHeading(heading);
    if (index.byLabel.has(normalized)) return { field: index.byLabel.get(normalized), alias: null };
    const target = (ALIASES[entryType] || {})[normalized];
    if (target && index.byLabel.has(target)) {
      return { field: index.byLabel.get(target), alias: heading };
    }
    if (target && index.byType.has(target)) return { field: index.byType.get(target), alias: heading };
    return { field: null, alias: null };
  }

  function appendText(existing, addition) {
    const next = cleanBody(addition);
    if (!next) return existing;
    if (!existing) return next;
    if (typeof existing === 'string') return `${existing}\n\n${next}`;
    if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
      return { ...existing, text: existing.text ? `${existing.text}\n\n${next}` : next };
    }
    return { structured: clone(existing), text: next };
  }

  function structuredValue(component, type) {
    if (type === 'members') {
      if (Array.isArray(component.members) && component.members.length) return clone(component.members);
      if (Array.isArray(component.memberIds) && component.memberIds.length) {
        return component.memberIds.map(id => ({ id }));
      }
    }
    if (type === 'relationships') {
      const boxes = component.relationshipBoxes || component.relationships;
      if (Array.isArray(boxes) && boxes.length) return clone(boxes);
      if (boxes && typeof boxes === 'object' && Object.keys(boxes).length) return clone(boxes);
    }
    return null;
  }

  function parseLegacyComponent(component, template) {
    const original = clone(component || {});
    const entryType = entryTypeFor(original, template);
    const content = text(original.content);
    const diagnostics = {
      clean: true,
      unknownHeadings: [],
      noHeadings: false,
      aliasesUsed: [],
      versionTag: null,
      nameHeadings: [],
      preambleToRaw: false,
      structuredFields: [],
      sections: [],
      accountedSections: 0,
      totalSections: 0,
      originalChars: content.length,
      accountedChars: 0,
      failures: []
    };
    const record = {
      schemaVersion: SCHEMA_VERSION,
      templateVersion: TEMPLATE_VERSION,
      entryType,
      fields: {},
      raw: '',
      notes: {},
      rawPopulated: false,
      metadata: {
        id: original.id || null,
        name: original.name || null,
        category: original.category || entryType,
        versionTag: null
      },
      diagnostics,
      original
    };

    if (entryType === 'bio' || entryType === 'initial_message' || entryType === 'initial-message') {
      record.entryType = entryType === 'initial-message' ? 'initial_message' : entryType;
      record.raw = content;
      record.rawPopulated = Boolean(cleanBody(content));
      diagnostics.noHeadings = !/^#{1,6}\s+/m.test(content);
      diagnostics.totalSections = cleanBody(content) ? 1 : 0;
      diagnostics.accountedSections = diagnostics.totalSections;
      diagnostics.accountedChars = content.length;
      diagnostics.sections.push({ heading: null, disposition: 'raw-only', chars: content.length });
      return record;
    }

    const index = fieldIndex(template);
    const { preamble, sections } = splitSections(content);
    diagnostics.noHeadings = sections.length === 0;
    diagnostics.totalSections = sections.length + (cleanBody(preamble) ? 1 : 0);

    const rawParts = [];
    const addRaw = (verbatim, heading, chars) => {
      if (cleanBody(verbatim)) rawParts.push(text(verbatim).trimEnd());
      diagnostics.sections.push({ heading: heading || null, disposition: 'raw', chars });
      diagnostics.accountedSections += 1;
      diagnostics.accountedChars += chars;
    };

    if (cleanBody(preamble)) {
      diagnostics.preambleToRaw = true;
      diagnostics.clean = false;
      addRaw(preamble, null, preamble.length);
    }
    if (diagnostics.noHeadings && cleanBody(content) && !cleanBody(preamble)) {
      addRaw(content, null, content.length);
    }

    const identityField = index.byLabel.get('identity and background') || index.byLabel.get('identity') || index.byLabel.get('summary') || index.byLabel.get('overview') || index.byLabel.get('opening situation');
    let sawIdentity = false;

    sections.forEach((section, sectionIndex) => {
      const normalized = normalizeHeading(section.heading);
      const body = cleanBody(section.body);
      const chars = section.verbatim.length;

      if (normalized === 'version tag' || normalized === 'version') {
        diagnostics.versionTag = body || section.heading;
        record.metadata.versionTag = diagnostics.versionTag;
        diagnostics.sections.push({ heading: section.heading, disposition: 'metadata', chars });
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }
      if (normalized === 'component name') {
        diagnostics.nameHeadings.push(section.heading);
        if (identityField && body) {
          record.fields[identityField.id] = appendText(record.fields[identityField.id], body);
        } else if (body) rawParts.push(section.verbatim);
        diagnostics.sections.push({ heading: section.heading, disposition: 'name-heading', chars });
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }

      const resolved = resolveField(section.heading, entryType, index);
      if (resolved.field) {
        const field = resolved.field;
        if (field.id === (identityField && identityField.id)) sawIdentity = true;
        if (resolved.alias) diagnostics.aliasesUsed.push({ heading: section.heading, fieldId: field.id, label: field.label });
        if (field.type === 'notes') {
          if (body) record.notes[field.id] = appendText(record.notes[field.id], body);
          diagnostics.sections.push({ heading: section.heading, disposition: 'notes', fieldId: field.id, chars });
        } else {
          if (body) record.fields[field.id] = appendText(record.fields[field.id], body);
          diagnostics.sections.push({ heading: section.heading, disposition: 'field', fieldId: field.id, chars });
        }
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }

      // Character name headings sit immediately before Identity or
      // immediately after it (before Version Tag) in the legacy corpus.
      const next = sections[sectionIndex + 1];
      const nextNormalized = next ? normalizeHeading(next.heading) : '';
      const componentName = normalizeHeading(text(original.name).replace(/\([^)]*\)/g, ''));
      const titleHeading = sectionIndex <= 1 && componentName && identityField &&
        (normalized.includes(componentName) || componentName.includes(normalized) ||
         normalized.replace(/^scenario /, '').includes(componentName));
      const looksLikeNameHeading = titleHeading ||
        (entryType === 'character' && identityField && sectionIndex <= 1 &&
        (nextNormalized === 'identity and background' || nextNormalized === 'version tag' || sawIdentity));
      if (looksLikeNameHeading) {
        diagnostics.nameHeadings.push(section.heading);
        const merged = body ? `${section.heading}\n\n${body}` : section.heading;
        record.fields[identityField.id] = appendText(record.fields[identityField.id], merged);
        diagnostics.sections.push({ heading: section.heading, disposition: 'name-heading', fieldId: identityField.id, chars });
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }

      diagnostics.unknownHeadings.push(section.heading);
      diagnostics.clean = false;
      addRaw(section.verbatim, section.heading, chars);
    });

    // Structured legacy data is preserved in its special field. If prose
    // also exists for that field, both are kept; neither overwrites.
    ['members', 'relationships'].forEach(type => {
      const field = index.byType.get(type);
      const structured = structuredValue(original, type);
      if (!field || structured === null) return;
      const existing = record.fields[field.id];
      record.fields[field.id] = existing
        ? { structured, text: typeof existing === 'string' ? existing : existing.text || '' }
        : structured;
      diagnostics.structuredFields.push(field.id);
    });

    // Phase C institution fields and private component notes, when a
    // backup carries them, fold into fields/notes without silent loss.
    const phaseC = [
      ['setting', 'identity'], ['culture', 'what matters here'],
      ['rules', 'rules of the place'], ['facilities', 'canon facts'],
      ['atmosphere', 'tone']
    ];
    phaseC.forEach(([key, label]) => {
      const field = index.byLabel.get(label);
      if (!field || !cleanBody(original[key])) return;
      record.fields[field.id] = appendText(record.fields[field.id], `${key}: ${cleanBody(original[key])}`);
      diagnostics.structuredFields.push(field.id);
    });
    if (cleanBody(original.notes)) {
      const notesField = index.byType.get('notes');
      const notesId = notesField ? notesField.id : 'AF-LEGACY-NOTES';
      record.notes[notesId] = appendText(record.notes[notesId], original.notes);
      diagnostics.structuredFields.push(notesId);
    }

    record.raw = rawParts.join('\n\n');
    record.rawPopulated = Boolean(cleanBody(record.raw));
    if (diagnostics.noHeadings && cleanBody(content)) diagnostics.clean = false;
    if (diagnostics.unknownHeadings.length || diagnostics.preambleToRaw) diagnostics.clean = false;
    if (diagnostics.accountedSections !== diagnostics.totalSections) {
      diagnostics.failures.push(`Accounted ${diagnostics.accountedSections}/${diagnostics.totalSections} sections.`);
      diagnostics.clean = false;
    }
    return record;
  }

  function renderStructured(value) {
    if (Array.isArray(value)) {
      return value.map(item => {
        if (item === null || item === undefined) return '';
        if (typeof item !== 'object') return `- ${item}`;
        const name = item.name || item.label || item.id || item.characterId || item.memberId || '';
        const role = item.role ? ` — ${item.role}` : '';
        const from = item.fromName || item.from || item.sourceName || item.sourceId || '';
        const to = item.toName || item.to || item.targetName || item.targetId || '';
        const body = item.text || item.body || item.content || item.description || '';
        if (from || to) return `- ${from}${to ? ` → ${to}` : ''}${body ? `: ${body}` : ''}`;
        if (name) return `- ${name}${role}${body ? `: ${body}` : ''}`;
        return `- ${JSON.stringify(item)}`;
      }).filter(Boolean).join('\n');
    }
    if (value && typeof value === 'object') {
      const parts = [];
      if (value.structured !== undefined) parts.push(renderStructured(value.structured));
      if (cleanBody(value.text)) parts.push(cleanBody(value.text));
      if (!parts.length) {
        Object.keys(value).sort().forEach(key => {
          const item = value[key];
          parts.push(typeof item === 'object' ? `- ${key}: ${JSON.stringify(item)}` : `- ${key}: ${item}`);
        });
      }
      return parts.filter(Boolean).join('\n\n');
    }
    return cleanBody(value);
  }

  function generateMarkdown(record, template, options = {}) {
    if (!record) return '';
    if (!template || !Array.isArray(template.elements)) {
      return text(record.raw).trimEnd();
    }
    const parts = [];
    template.elements.forEach(element => {
      if (!element) return;
      if (element.kind === 'divider') {
        if (element.includeHeading || element.includeInOutput) parts.push(`## ${element.label}`);
        return;
      }
      if (element.kind !== 'field' || element.type === 'notes' || element.type === 'raw') return;
      const value = record.fields ? record.fields[element.id] : undefined;
      const excludeStructured = (options.excludeStructuredFieldIds || []).includes(element.id);
      const rendered = excludeStructured
        ? (typeof value === 'string' ? cleanBody(value)
          : value && typeof value === 'object' && !Array.isArray(value) ? cleanBody(value.text) : '')
        : renderStructured(value);
      if (cleanBody(rendered)) parts.push(`## ${element.label}\n\n${rendered.trim()}`);
    });
    // Version Tag is record metadata (templateData.versionTag), never generated
    // content: emitting it here duplicated it in the mirror/export while the
    // Raw field correctly did not show it.
    if (cleanBody(record.raw)) parts.push(text(record.raw).trimEnd());
    return parts.join('\n\n');
  }

  function coverageDiagnostics(record, template) {
    const generated = generateMarkdown(record, template);
    const diagnostics = record.diagnostics || {};
    return {
      generatedChars: generated.length,
      originalChars: diagnostics.originalChars || 0,
      accountedSections: diagnostics.accountedSections || 0,
      totalSections: diagnostics.totalSections || 0,
      unknownHeadings: clone(diagnostics.unknownHeadings || []),
      rawPopulated: Boolean(record.rawPopulated),
      notesExcluded: !Object.values(record.notes || {}).some(note => cleanBody(note) && generated.includes(cleanBody(note))),
      failures: clone(diagnostics.failures || [])
    };
  }

  const SHAPE_SCHEMA = 'anansi-template-shape';
  const SHAPE_VERSION = 1;
  const SAVED_SHAPE_KEY = 'anansi-template-shapes-draft-v1';
  const DRAFT_SHAPE_KEY = 'anansi-template-builder-draft-v1';
  const SHAPES_BACKUP_SCHEMA = 'anansi-template-shapes-backup';
  const ENTRY_TYPES = ['character', 'companion', 'scenario', 'institution', 'ensemble'];
  const SPECIAL_TYPES = ['appearance', 'relationships', 'members', 'guardrails'];
  const FIELD_TYPES = ['text', ...SPECIAL_TYPES, 'notes', 'raw'];
  const SIZES = ['small', 'medium', 'large', 'extra-large'];
  const makeField = (id, label, type = 'text', size = 'medium', guidance = '', delphiApproved = true) =>
    ({ kind: 'field', id, label, type, size, guidance, delphiApproved });
  const rawField = () => ({ kind: 'field', id: RAW_ID, label: 'Raw', type: 'raw', size: 'large',
    guidance: 'Verbatim markdown. Always available, always at the bottom.', delphiApproved: true, locked: true });

  // Built-in defaults mirror Dashboard Template Builder exactly (IDs,
  // labels, types, sizes, guidance) so Forge remains usable alone.
  function defaultTemplate(entryType) {
    const templates = {
      character: [
        makeField('ACS-CHAR-IDENTITY','Identity & Background','text','large','Who they are, where they come from, and what shaped them.'),
        makeField('ACS-CHAR-CORE-PSYCHOLOGY','Core Psychology','text','large','What drives them when nobody is watching?'),
        makeField('ACS-CHAR-INTERPRETIVE-LENS','Interpretive Lens','text','medium','How do they read a room, a threat, or a kindness?'),
        makeField('ACS-CHAR-BEHAVIOR','Behavior & Decision-Making','text','large','What do they do under pressure, and how do they choose?'),
        makeField('ACS-CHAR-VOICE','Voice & Expression','text','medium','How do they sound, joke, argue, and go quiet?'),
        makeField('ACS-CHAR-STRENGTHS-FLAWS','Strengths, Flaws & Friction','text','large','Where are they capable, where do they rub, and what costs them?'),
        makeField('ACS-CHAR-RELATIONSHIPS','Relationships','relationships','large','The people who matter and how those bonds actually work.'),
        makeField('ACS-CHAR-ABILITIES','Abilities & Limitations','text','medium','What can they do, and where are the hard edges?'),
        makeField('ACS-CHAR-HABITS','Habits, Interests & Preferences','text','medium','The ordinary details that make them feel lived-in.'),
        makeField('ACS-CHAR-APPEARANCE','Appearance','appearance','medium','What your eyeballs see first.'),
        makeField('ACS-CHAR-GUARDRAILS','Guardrails','guardrails','medium','Portrayal boundaries that keep the character true.'),
        makeField('ACS-CHAR-NOTES','Notes','notes','medium','Private working notes. Never compiled.',false)
      ],
      companion: [
        makeField('ACS-COMP-OVERVIEW','Overview','text','large','What this companion is and why it exists.'),
        makeField('ACS-COMP-PERSONALITY','Personality','text','large','Temperament, values, and emotional shape.'),
        makeField('ACS-COMP-PERCEPTION','Perception','text','medium','How it notices and interprets the world.'),
        makeField('ACS-COMP-COMMUNICATION','Communication','text','medium','How it speaks, signals, and stays silent.'),
        makeField('ACS-COMP-AGENCY','Agency','text','medium','What it can choose, refuse, or initiate.'),
        makeField('ACS-COMP-MANIFESTATION','Manifestation','text','medium','How it appears or makes itself known.'),
        makeField('ACS-COMP-CAPABILITIES','Capabilities','text','medium','What it can do and where it stops.'),
        makeField('ACS-COMP-INITIATIVE','Initiative','text','medium','When it acts without being asked.'),
        makeField('ACS-COMP-COMBINED-IDENTITY','Combined Identity','text','large','How companion and host change one another.'),
        makeField('ACS-COMP-BOND-DEFAULTS','Bond Defaults','text','medium','Starting bond assumptions; variants fill these in.'),
        makeField('ACS-COMP-NOTES','Notes','notes','medium','Private working notes. Never compiled.',false)
      ],
      scenario: [
        makeField('ACS-SCEN-SETTING','Setting','text','large','Where and when this happens.'),
        makeField('ACS-SCEN-USER-ROLE','User Role','text','medium','Who the user is in this situation.'),
        makeField('ACS-SCEN-SITUATION','Opening Situation','text','large','The circumstance that starts play.'),
        makeField('ACS-SCEN-DYNAMICS','Group Dynamics','text','medium','How the people present pull on one another.'),
        makeField('ACS-SCEN-EXPECTATIONS','Story Expectations','text','medium','What kind of story this invites.'),
        makeField('ACS-SCEN-RELATIONSHIPS','Relationships','relationships','medium','Bonds and tensions already in motion.'),
        makeField('ACS-SCEN-RULES','Scenario Rules','guardrails','medium','Rules of the situation and portrayal boundaries.'),
        makeField('ACS-SCEN-TONE','Tone','text','small','The feeling to protect.'),
        makeField('ACS-SCEN-NOTES','Notes','notes','medium','Private working notes. Never compiled.',false)
      ],
      institution: [
        makeField('ACS-INST-IDENTITY','Identity','text','large','What this place or institution is.'),
        makeField('ACS-INST-RULE','The Rule','text','medium','The principle that governs life here.'),
        makeField('ACS-INST-TONE','Tone','text','small','How it feels to be here.'),
        makeField('ACS-INST-WHAT-MATTERS','What Matters Here','text','medium','Values, status, and unspoken priorities.'),
        makeField('ACS-INST-RULES','Rules of the Place','text','medium','Formal and informal rules people live by.'),
        makeField('ACS-INST-GUARDRAIL','Guardrail','guardrails','medium','Portrayal boundaries for this place.'),
        makeField('ACS-INST-ENTRY','Entry / Consequences','text','medium','How people arrive, belong, leave, or pay.'),
        makeField('ACS-INST-ASSOCIATED','Associated Characters','members','medium','Characters associated with this institution.'),
        makeField('ACS-INST-RELATIONSHIPS','Relationships','relationships','medium','Each member’s relationship to the group as a whole.'),
        makeField('ACS-INST-CANON','Canon Facts','text','medium','Facts that must stay true.'),
        makeField('ACS-INST-NOTES','Notes','notes','medium','Private working notes. Never compiled.',false)
      ],
      ensemble: [
        makeField('ACS-ENS-SUMMARY','Summary','text','large','What this team is and why it holds together.'),
        makeField('ACS-ENS-FACTS','Facts','text','medium','Shared facts, history, and operating assumptions.'),
        makeField('ACS-ENS-GUARDRAILS','Guardrails','guardrails','medium','Portrayal boundaries for the ensemble.'),
        makeField('ACS-ENS-MEMBERS','Members','members','medium','Characters who belong to this ensemble.'),
        makeField('ACS-ENS-RELATIONSHIPS','Relationships','relationships','large','Nuanced member-to-member connections.'),
        makeField('ACS-ENS-NOTES','Notes','notes','medium','Private working notes. Never compiled.',false)
      ]
    };
    if (!templates[entryType]) throw new Error(`Unknown entry type: ${entryType}`);
    return { entryType, elements: clone(templates[entryType]), raw: rawField() };
  }

  function defaultShapeState() {
    const templates = {};
    ENTRY_TYPES.forEach(type => { templates[type] = defaultTemplate(type); });
    return { schema: SHAPE_SCHEMA, version: SHAPE_VERSION, status: 'draft', savedAt: null, templates };
  }

  function validateTemplateShape(template) {
    const errors = [];
    if (!template || typeof template !== 'object') return ['Template must be an object.'];
    if (!ENTRY_TYPES.includes(template.entryType)) errors.push(`Unknown entry type: ${template.entryType || '(missing)'}`);
    if (!Array.isArray(template.elements)) errors.push('Template elements must be an array.');
    const ids = new Set(), special = {};
    (Array.isArray(template.elements) ? template.elements : []).forEach((el, i) => {
      if (!el || typeof el !== 'object') { errors.push(`Element ${i + 1} must be an object.`); return; }
      if (!['field','divider'].includes(el.kind)) errors.push(`Element ${i + 1} has unknown kind.`);
      if (!el.id || ids.has(el.id)) errors.push(`Element ${i + 1} has a missing or duplicate ID.`);
      ids.add(el.id);
      if (!text(el.label).trim()) errors.push(`Element ${i + 1} is missing a label.`);
      if (el.kind === 'field') {
        if (!FIELD_TYPES.includes(el.type) || el.type === 'raw') errors.push(`${el.label || el.id} has an invalid field type.`);
        if (!SIZES.includes(el.size)) errors.push(`${el.label || el.id} has an invalid size.`);
        if (SPECIAL_TYPES.includes(el.type)) special[el.type] = (special[el.type] || 0) + 1;
      }
    });
    Object.entries(special).forEach(([type, count]) => {
      if (count > 1) errors.push(`${type} is once-only (${count} present).`);
    });
    if (!template.raw || template.raw.type !== 'raw' || template.raw.locked !== true) {
      errors.push('Raw must be present and locked at the bottom.');
    }
    return errors;
  }

  function resolveShapeState(rawValue) {
    const fallback = defaultShapeState();
    if (rawValue === null || rawValue === undefined || rawValue === '') {
      return { state: fallback, source: 'built-in defaults', warnings: [] };
    }
    let parsed = rawValue;
    try { if (typeof rawValue === 'string') parsed = JSON.parse(rawValue); }
    catch (error) { return { state: fallback, source: 'built-in defaults', warnings: [`Saved template shape could not be read (${error.message}); using built-in defaults.`] }; }
    if (!parsed || parsed.schema !== SHAPE_SCHEMA || parsed.version !== SHAPE_VERSION || !parsed.templates) {
      return { state: fallback, source: 'built-in defaults', warnings: ['Saved template shape had an unsupported schema/version; using built-in defaults.'] };
    }
    const warnings = [];
    ENTRY_TYPES.forEach(type => {
      const template = parsed.templates[type];
      const errors = template ? validateTemplateShape({ ...template, entryType: type }) : ['Missing template.'];
      if (errors.length) {
        warnings.push(`${type} shape was invalid (${errors.join(' ')}); using its built-in default.`);
        fallback.templates[type] = defaultTemplate(type);
      } else {
        fallback.templates[type] = { ...clone(template), entryType: type };
      }
    });
    fallback.savedAt = parsed.savedAt || null;
    return { state: fallback, source: warnings.length ? 'saved shape with defaults' : 'saved Dashboard shape', warnings };
  }

  // --- Backup/restore parity: template shapes travel with the backup ---
  // Strict validation for restore: unlike resolveShapeState (which falls
  // back to defaults for display), a backup shape either validates whole
  // or is refused, so restore never silently overwrites current shapes
  // with a half-valid state.
  function validateShapeState(value) {
    let parsed = value;
    if (typeof value === 'string') {
      try { parsed = JSON.parse(value); } catch (e) { return { state: null, errors: [`Unreadable JSON (${e.message}).`] }; }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { state: null, errors: ['Shape state must be an object.'] };
    }
    const errors = [];
    if (parsed.schema !== SHAPE_SCHEMA) errors.push(`Unsupported shape schema: ${parsed.schema || '(missing)'}.`);
    if (parsed.version !== SHAPE_VERSION) errors.push(`Unsupported shape version: ${parsed.version ?? '(missing)'}.`);
    if (!parsed.templates || typeof parsed.templates !== 'object') errors.push('Shape templates missing.');
    else ENTRY_TYPES.forEach(type => {
      const template = parsed.templates[type];
      if (!template) { errors.push(`${type} template missing.`); return; }
      validateTemplateShape({ ...template, entryType: type })
        .forEach(e => errors.push(`${type}: ${e}`));
    });
    return errors.length ? { state: null, errors } : { state: clone(parsed), errors: [] };
  }

  function buildTemplateShapesEnvelope(input = {}) {
    const saved = input.saved === null || input.saved === undefined || input.saved === ''
      ? { state: null, errors: [] } : validateShapeState(input.saved);
    const draft = input.draft === null || input.draft === undefined || input.draft === ''
      ? { state: null, errors: [] } : validateShapeState(input.draft);
    return {
      schema: SHAPES_BACKUP_SCHEMA, version: 1,
      exportedAt: input.exportedAt || null,
      saved: saved.state, draft: draft.state,
      warnings: [
        ...saved.errors.map(e => `saved shape not exported: ${e}`),
        ...draft.errors.map(e => `draft shape not exported: ${e}`)
      ]
    };
  }

  // Decide what a restore may write. Absent envelope (legacy backup) =
  // leave current shapes untouched. Present but invalid = refuse that
  // half, keep current, report. Never partial-overwrite.
  function planTemplateShapesRestore(envelope) {
    if (envelope === undefined || envelope === null) {
      return { present: false,
        saved: { action: 'absent', state: null, errors: [] },
        draft: { action: 'absent', state: null, errors: [] } };
    }
    if (typeof envelope !== 'object' || Array.isArray(envelope) ||
        envelope.schema !== SHAPES_BACKUP_SCHEMA || envelope.version !== 1) {
      const errors = ['Unsupported template-shapes envelope.'];
      return { present: true,
        saved: { action: 'invalid', state: null, errors },
        draft: { action: 'invalid', state: null, errors } };
    }
    const plan = value => {
      if (value === null || value === undefined) return { action: 'absent', state: null, errors: [] };
      const checked = validateShapeState(value);
      return checked.state
        ? { action: 'restore', state: checked.state, errors: [] }
        : { action: 'invalid', state: null, errors: checked.errors };
    };
    return { present: true, saved: plan(envelope.saved), draft: plan(envelope.draft) };
  }

  function entryTypeForCategory(category, component) {
    const cat = text(category).toLowerCase();
    if (cat === 'organization' || cat === 'org') {
      return component && component.orgKind === 'ensemble' ? 'ensemble' : 'institution';
    }
    return cat || 'character';
  }

  function knownFieldIds(template) {
    const ids = new Set([RAW_ID]);
    (template && template.elements || []).forEach(el => { if (el && el.kind === 'field') ids.add(el.id); });
    return ids;
  }

  function fieldText(value) {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object' && !Array.isArray(value)) return text(value.text);
    return '';
  }

  function updateFieldValue(existing, nextText) {
    const value = text(nextText);
    if (Array.isArray(existing)) return value ? { structured: clone(existing), text: value } : clone(existing);
    if (existing && typeof existing === 'object' && existing.structured !== undefined) {
      return value ? { structured: clone(existing.structured), text: value } : clone(existing.structured);
    }
    return value;
  }

  function validTemplateData(value) {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
      value.schemaVersion === SCHEMA_VERSION &&
      value.fields && typeof value.fields === 'object' && !Array.isArray(value.fields) &&
      (value.notes === undefined || (value.notes && typeof value.notes === 'object' && !Array.isArray(value.notes))) &&
      (value.raw === undefined || typeof value.raw === 'string'));
  }

  function mergeStructuredFromComponent(state, component, template) {
    const index = fieldIndex(template);
    ['members','relationships'].forEach(type => {
      const field = index.byType.get(type);
      const structured = structuredValue(component || {}, type);
      if (!field || structured === null) return;
      const existing = state.fields[field.id];
      if (existing === undefined || existing === '') state.fields[field.id] = structured;
      else if (typeof existing === 'string') state.fields[field.id] = { structured, text: existing };
      else if (existing && typeof existing === 'object' && !Array.isArray(existing) && existing.structured === undefined) {
        state.fields[field.id] = { structured, text: fieldText(existing) };
      }
      if (!state.structuredFieldIds.includes(field.id)) state.structuredFieldIds.push(field.id);
    });
  }

  function finishState(state, template) {
    const known = knownFieldIds(template);
    state.unknownFieldIds = Object.keys(state.fields || {}).filter(id => !known.has(id));
    state.unknownNoteIds = Object.keys(state.notes || {}).filter(id => !known.has(id));
    state.rawPopulated = Boolean(cleanBody(state.raw) || state.unknownFieldIds.length || state.unknownNoteIds.length);
    return state;
  }

  function createEditorState(component, template) {
    const source = component || {};
    const entryType = template ? template.entryType : entryTypeForCategory(source.category, source);
    if (entryType === 'bio' || entryType === 'initial_message') {
      const td = validTemplateData(source.templateData) ? source.templateData : null;
      return finishState({
        schemaVersion: SCHEMA_VERSION, templateVersion: TEMPLATE_VERSION, entryType,
        fields: td ? clone(td.fields) : {}, notes: td ? clone(td.notes || {}) : {},
        raw: td && typeof td.raw === 'string' ? td.raw : text(source.content),
        versionTag: td ? (td.versionTag || null) : null,
        structuredFieldIds: [], diagnostics: { source: td ? 'templateData' : 'legacy-raw-only' }
      }, template || { elements: [] });
    }
    if (validTemplateData(source.templateData)) {
      const td = source.templateData;
      const state = {
        schemaVersion: SCHEMA_VERSION,
        templateVersion: td.templateVersion || TEMPLATE_VERSION,
        entryType,
        fields: clone(td.fields), notes: clone(td.notes || {}),
        raw: text(td.raw), versionTag: td.versionTag || null,
        structuredFieldIds: [], diagnostics: { source: 'templateData' }
      };
      mergeStructuredFromComponent(state, source, template);
      if (cleanBody(source.notes) && !Object.values(state.notes).some(v => cleanBody(fieldText(v)))) {
        const notesField = fieldIndex(template).byType.get('notes');
        state.notes[notesField ? notesField.id : 'AF-LEGACY-NOTES'] = text(source.notes);
      }
      return finishState(state, template);
    }
    const parsed = parseLegacyComponent(source, template);
    const state = {
      schemaVersion: SCHEMA_VERSION, templateVersion: TEMPLATE_VERSION, entryType,
      fields: clone(parsed.fields), notes: clone(parsed.notes), raw: parsed.raw,
      versionTag: parsed.metadata.versionTag || parsed.diagnostics.versionTag || null,
      structuredFieldIds: [], diagnostics: { ...parsed.diagnostics, source: 'legacy-shadow-parse' }
    };
    mergeStructuredFromComponent(state, source, template);
    return finishState(state, template);
  }

  function reparseRawState(component, category, rawContent, template, priorState) {
    const source = { ...(component || {}), category, content: text(rawContent) };
    delete source.templateData;
    const state = createEditorState(source, template);
    if (priorState) {
      // Notes and unknown IDs are deliberately absent from the generated
      // mirror; carry them across a Raw reparse instead of dropping them.
      Object.entries(priorState.notes || {}).forEach(([id, value]) => {
        if (state.notes[id] === undefined) state.notes[id] = clone(value);
      });
      const known = knownFieldIds(template);
      Object.entries(priorState.fields || {}).forEach(([id, value]) => {
        if (!known.has(id) && state.fields[id] === undefined) state.fields[id] = clone(value);
      });
      if (!state.versionTag && priorState.versionTag) state.versionTag = priorState.versionTag;
      (priorState.structuredFieldIds || []).forEach(id => {
        if (!state.structuredFieldIds.includes(id)) state.structuredFieldIds.push(id);
      });
    }
    return finishState(state, template);
  }

  function buildTemplateData(state, template) {
    const known = knownFieldIds(template);
    const fields = {};
    Object.entries(state.fields || {}).forEach(([id, value]) => {
      if (known.has(id) && value === '') return;
      if (value !== undefined) fields[id] = clone(value);
    });
    const notes = {};
    Object.entries(state.notes || {}).forEach(([id, value]) => {
      if (known.has(id) && value === '') return;
      if (value !== undefined) notes[id] = clone(value);
    });
    const data = {
      schemaVersion: SCHEMA_VERSION,
      templateVersion: state.templateVersion || TEMPLATE_VERSION,
      entryType: state.entryType,
      fields, raw: text(state.raw), notes,
      rawPopulated: Boolean(cleanBody(state.raw) ||
        Object.keys(fields).some(id => !known.has(id)) ||
        Object.keys(notes).some(id => !known.has(id)))
    };
    if (state.versionTag) data.versionTag = state.versionTag;
    return data;
  }

  function generatedMirror(state, template) {
    if (!template) return text(state.raw).trimEnd();
    // Structured members/boxes are reference data, never mirror prose:
    // exclude them by field type (ensemble/institution relationships
    // included) as well as by the legacy structuredFieldIds marks, so
    // members added in the picker do not duplicate into content.
    // Legacy prose riding in {structured, text} still renders.
    const exclude = new Set(state.structuredFieldIds || []);
    const entryType = template.entryType || state.entryType;
    (template.elements || []).forEach(el => {
      if (!el || el.kind !== 'field') return;
      if (el.type === 'members') exclude.add(el.id);
      if (el.type === 'relationships' &&
          (entryType === 'ensemble' || entryType === 'institution')) exclude.add(el.id);
    });
    return generateMarkdown(state, template, {
      excludeStructuredFieldIds: [...exclude]
    });
  }

  // Consumer parity (Phase E cutover Phase 1): model-facing content for
  // compile/assemble/export/Delphi. Valid templateData generates markdown
  // from the saved/default shape (Notes and Version Tag metadata excluded,
  // Raw verbatim, structured members/boxes not duplicated). Legacy records
  // use their content unchanged. Unknown field/note IDs fall back to the
  // legacy mirror rather than inventing rendering, so nothing is lost.
  function consumerContentInfo(component, shapeState) {
    const source = component || {};
    const legacy = text(source.content);
    const entryType = entryTypeForCategory(source.category, source);
    let shape = null;
    if (shapeState && typeof shapeState === 'object' && shapeState.templates &&
        shapeState.schema === undefined) {
      shape = shapeState;
    } else {
      shape = resolveShapeState(shapeState === undefined ? null : shapeState).state;
    }
    const template = ENTRY_TYPES.includes(entryType) ? shape.templates[entryType] : null;
    const base = {
      content: legacy, source: 'legacy', entryType,
      unknownFieldIds: [], unknownNoteIds: [], unknownFieldFallback: false,
      missingDelphiApproved: [], emptyDelphiApproved: [], rawPopulated: false
    };
    const hasTemplateData = validTemplateData(source.templateData);
    const state = createEditorState(source, template);
    if (hasTemplateData) {
      base.unknownFieldIds = state.unknownFieldIds || [];
      base.unknownNoteIds = state.unknownNoteIds || [];
      base.rawPopulated = Boolean(state.rawPopulated);
    }
    if (template) {
      const present = new Map(template.elements
        .filter(el => el && el.kind === 'field').map(el => [el.id, el]));
      defaultTemplate(entryType).elements
        .filter(el => el.kind === 'field' && el.delphiApproved && el.type !== 'notes')
        .forEach(el => {
          if (!present.has(el.id)) {
            base.missingDelphiApproved.push({ id: el.id, label: el.label });
          } else if (!cleanBody(renderStructured(state.fields[el.id])) &&
                     !cleanBody(fieldText(state.fields[el.id]))) {
            base.emptyDelphiApproved.push({ id: el.id, label: present.get(el.id).label });
          }
        });
    }
    if (!hasTemplateData) return base;
    if (base.unknownFieldIds.length || base.unknownNoteIds.length) {
      base.source = 'legacy-unknown-fields';
      base.unknownFieldFallback = true;
      return base;
    }
    base.content = generatedMirror(state, template);
    base.source = 'templateData';
    return base;
  }

  function consumerContent(component, shapeState) {
    return consumerContentInfo(component, shapeState).content;
  }

  // Search/token parity: searchable text is exactly the model-facing
  // consumer content. Private Notes are never searchable by default and
  // Version Tag metadata is not content; name/tags stay the caller's job.
  // Unknown-ID records fall back to the legacy mirror via consumerContent.
  function searchableText(component, shapeState) {
    return consumerContent(component, shapeState);
  }

  function consumerTokenCount(component, shapeState) {
    return Math.round(searchableText(component, shapeState).length / 4);
  }

  // Delphi standard-box completeness for a templateData record, exposed
  // outside the content snapshot so snapshot hashes/prompts stay identical
  // for complete records. "Missing" = standard box absent from the shape;
  // "empty" = present but unfilled.
  function delphiCompleteness(component, shapeState) {
    const info = consumerContentInfo(component, shapeState);
    return {
      complete: info.missingDelphiApproved.length === 0,
      templateIncomplete: info.missingDelphiApproved.length > 0,
      missing: info.missingDelphiApproved,
      empty: info.emptyDelphiApproved,
      source: info.source
    };
  }

  // Pure UI text for completeness. UI-only this slice: never enters the
  // Delphi snapshot/prompt, so verdicts and hashes cannot drift.
  // Missing (deleted from shape) and empty (present, unfilled) stay
  // separate; complete is silent unless caller asks for the subtle line.
  function templateCompletenessNotice(completeness, options = {}) {
    const labels = list => (Array.isArray(list) ? list : [])
      .map(item => typeof item === 'string' ? item : (item && item.label) || '')
      .filter(Boolean);
    const missing = labels(completeness && completeness.missing);
    const empty = labels(completeness && completeness.empty);
    if (missing.length) {
      let notice = `⚠ Template incomplete: missing Delphi Approved boxes: ${missing.join(', ')}. ` +
        'Delphi will do its best with what it sees.';
      if (empty.length) notice += ` Empty Delphi Approved boxes: ${empty.join(', ')}.`;
      return notice;
    }
    if (empty.length) {
      return `ℹ Delphi Approved boxes present but empty: ${empty.join(', ')}.`;
    }
    return options.includeComplete
      ? '✓ Template complete: all Delphi Approved boxes present.'
      : '';
  }

  function buildSavePayload(existingComponent, state, template, patch = {}) {
    const existing = existingComponent || {};
    const payload = { ...clone(existing), ...clone(patch) };
    // Structured/Phase C surfaces own these top-level fields. The editor
    // preserves them unless a patch explicitly supplies a replacement.
    ['members','memberIds','relationshipBoxes','relationships','setting','culture','rules','facilities','atmosphere','notes']
      .forEach(key => {
        if (patch[key] === undefined && existing[key] !== undefined) payload[key] = clone(existing[key]);
      });
    // Structured editor sync: when the template carries a members field
    // (or ensemble/institution relationships) and the editor state holds
    // structured data for it, the top-level reference fields follow the
    // editor — members/memberIds/relationshipBoxes are the UUID
    // interface assembly reads. Prose-only legacy values never sync
    // (top-level preserved above); an explicit empty structured array
    // syncs as empty so removing the last member sticks.
    if (template && state && state.fields) {
      const entryType = template.entryType || state.entryType;
      const structuredOf = field => {
        if (!field || !(field.id in state.fields)) return null;
        const value = state.fields[field.id];
        if (Array.isArray(value)) return value;
        if (value && typeof value === 'object' && Array.isArray(value.structured)) return value.structured;
        return null;
      };
      const index = fieldIndex(template);
      const members = structuredOf(index.byType.get('members'));
      if (members) {
        const seen = new Set();
        payload.members = members.filter(m => m && typeof m === 'object')
          .map(m => ({ ...clone(m), componentId: m.componentId || m.id || '', role: m.role || '' }))
          .filter(m => {
            if (!m.componentId || seen.has(m.componentId)) return false;
            seen.add(m.componentId);
            return true;
          });
        payload.memberIds = payload.members.map(m => m.componentId);
      }
      if (entryType === 'ensemble' || entryType === 'institution') {
        const boxes = structuredOf(index.byType.get('relationships'));
        if (boxes) {
          payload.relationshipBoxes = boxes.filter(b => b && typeof b === 'object')
            .map(b => ({ ...clone(b), fromId: b.fromId || '', toId: b.toId || '', text: b.text || '' }));
        }
      }
    }
    payload.templateData = buildTemplateData(state, template);
    payload.content = generatedMirror(state, template);
    return payload;
  }



  // --- E7: Delphi field map + AI Forge field guidance/draft mapping ---
  function templateFromShape(shape, entryType) {
    if (!shape) return ENTRY_TYPES.includes(entryType) ? defaultTemplate(entryType) : null;
    if (Array.isArray(shape.elements)) return shape;
    const state = shape.templates ? resolveShapeState(shape).state : null;
    const type = entryType || shape.entryType;
    return state && ENTRY_TYPES.includes(type) ? state.templates[type] : null;
  }

  function shapeForCategory(category, shapeState, component) {
    const entryType = entryTypeForCategory(category, component);
    const state = resolveShapeState(shapeState === undefined ? null : shapeState).state;
    return { entryType, template: ENTRY_TYPES.includes(entryType) ? state.templates[entryType] : null, state };
  }

  // Field map for Delphi: every shape field plus missing standard boxes,
  // keyed by stable ID so renamed labels still map. Status is present
  // (value), empty (in shape, unfilled), or missing (standard box deleted
  // from the shape). Notes/Raw included; delphiApproved flags standard.
  function templateFieldMap(component, shapeState) {
    const source = component || {};
    const { entryType, template } = shapeForCategory(source.category, shapeState, source);
    if (!template) {
      return [{ id: RAW_ID, label: 'Raw', type: 'raw', delphiApproved: true,
        status: cleanBody(source.content) ? 'present' : 'empty', standardLabel: 'Raw', renamed: false, custom: false }];
    }
    const state = createEditorState(source, template);
    const defaults = new Map(defaultTemplate(entryType).elements
      .filter(el => el.kind === 'field').map(el => [el.id, el]));
    const valueOf = el => el.type === 'notes' ? state.notes[el.id]
      : el.type === 'raw' ? state.raw : state.fields[el.id];
    const hasValue = value => Boolean(cleanBody(renderStructured(value)) || cleanBody(fieldText(value)));
    const map = template.elements.filter(el => el && el.kind === 'field').map(el => {
      const def = defaults.get(el.id);
      return {
        id: el.id, label: el.label, type: el.type,
        delphiApproved: Boolean(el.delphiApproved),
        status: hasValue(valueOf(el)) ? 'present' : 'empty',
        standardLabel: def ? def.label : null,
        renamed: Boolean(def && def.label !== el.label),
        custom: !def
      };
    });
    map.push({ id: RAW_ID, label: (template.raw && template.raw.label) || 'Raw', type: 'raw',
      delphiApproved: true, status: cleanBody(state.raw) ? 'present' : 'empty',
      standardLabel: 'Raw', renamed: false, custom: false });
    const presentIds = new Set(map.map(f => f.id));
    defaults.forEach(def => {
      if (def.delphiApproved && def.type !== 'notes' && !presentIds.has(def.id)) {
        map.push({ id: def.id, label: def.label, type: def.type, delphiApproved: true,
          status: 'missing', standardLabel: def.label, renamed: false, custom: false });
      }
    });
    return map;
  }

  // Prompt context for Delphi. Empty string when the template is complete
  // with default labels and no custom fields, so complete-record prompts
  // (calibration pair) stay byte-identical. Otherwise lists standard
  // boxes by ID+label; missing = Template incomplete, do your best.
  function delphiFieldMapContext(component, shapeState) {
    const map = templateFieldMap(component, shapeState);
    const missing = map.filter(f => f.status === 'missing');
    const renamed = map.filter(f => f.renamed);
    const custom = map.filter(f => f.custom);
    if (!missing.length && !renamed.length && !custom.length) return '';
    const lines = ['[TEMPLATE FIELD MAP]',
      'Fields are identified by stable ID; labels may be renamed by the author. ' +
      'Map each heading in the definition to its field ID below before judging what is present or absent.'];
    map.forEach(f => {
      const standard = f.delphiApproved ? 'Delphi Approved' : 'custom/private';
      const renamedNote = f.renamed ? ` (standard label: ${f.standardLabel})` : '';
      lines.push(`- ${f.id} "${f.label}"${renamedNote} [${f.type}, ${standard}] — ${f.status}`);
    });
    if (missing.length) {
      lines.push(`Template incomplete: missing Delphi Approved boxes: ${missing.map(f => `${f.label} (${f.id})`).join(', ')}. ` +
        'Do your best with what you see; do not treat a missing standard box as a character defect by itself.');
    }
    lines.push('Private Notes are never part of the definition and their absence is not a finding.');
    return lines.join('\n');
  }

  // Guidance summary for AI Forge: current shape fields with IDs, types,
  // guidance, special-type rules, Raw/Notes rules, Delphi Approved marks.
  function buildFieldGuidanceSummary(shape, entryType) {
    const template = templateFromShape(shape, entryType);
    if (!template) {
      return 'This asset type is Raw-only: draft verbatim markdown in "draft.fields" under "ACS-RAW".';
    }
    const lines = [
      `Template shape for "${template.entryType}" — draft JSON keyed by field ID in "draft.fields". ` +
      'Use these exact IDs; labels are the author\'s current names for each box.',
      'Omit a field entirely when it adds nothing; never invent filler. ' +
      'Unknown IDs are preserved verbatim in Raw, so do not invent IDs.'
    ];
    template.elements.forEach(el => {
      if (!el) return;
      if (el.kind === 'divider') { lines.push(`(divider: ${el.label})`); return; }
      if (el.kind !== 'field') return;
      const marks = [];
      if (el.delphiApproved) marks.push('Delphi Approved');
      if (SPECIAL_TYPES.includes(el.type)) marks.push(`special type: ${el.type}`);
      if (el.type === 'notes') marks.push('private Notes: never compiled or exported');
      if (el.type === 'members') marks.push('structured member references; draft prose names only, UUIDs are picked by the author');
      lines.push(`- "${el.id}" ${el.label} [${el.type}${marks.length ? '; ' + marks.join('; ') : ''}]` +
        (el.guidance ? `: ${el.guidance}` : ''));
    });
    lines.push(`- "${RAW_ID}" Raw [raw; Delphi Approved]: verbatim markdown escape hatch, always at the bottom; ` +
      'use only for material that fits no field.');
    lines.push('Notes fields are private working notes and are excluded from the compiled content.');
    return lines.join('\n');
  }

  // Map an AI Forge draft into templateData + generated mirror.
  // Draft shapes: {fields:{id:value}, raw, notes:{id:value}}, a flat
  // id->value object, or legacy {content: markdown headings}. Unknown
  // field IDs dump to Raw verbatim; Notes-type values go to notes and
  // stay out of the mirror. Legacy heading drafts parse as before.
  function mapDraftToTemplateData(draft, shape, entryType) {
    const template = templateFromShape(shape, entryType);
    const source = draft || {};
    const type = template ? template.entryType : (entryType || 'character');
    if (!template) {
      const raw = text(source.raw || source.content ||
        (source.fields && source.fields[RAW_ID]) || '');
      const state = { entryType: type, fields: {}, notes: {}, raw, structuredFieldIds: [] };
      return { templateData: buildTemplateData(state, null), content: raw.trimEnd(),
        unknownFieldIds: [], rawPopulated: Boolean(cleanBody(raw)), source: 'raw-only' };
    }
    const hasFields = source.fields && typeof source.fields === 'object' && !Array.isArray(source.fields);
    if (!hasFields && cleanBody(source.content)) {
      const parsed = parseLegacyComponent(
        { category: type, name: source.name || '', content: text(source.content) }, template);
      const state = { entryType: type, fields: clone(parsed.fields), notes: clone(parsed.notes),
        raw: parsed.raw, versionTag: parsed.metadata.versionTag || null, structuredFieldIds: [] };
      const templateData = buildTemplateData(state, template);
      return { templateData, content: generatedMirror(state, template),
        unknownFieldIds: [], rawPopulated: templateData.rawPopulated, source: 'legacy-headings' };
    }
    const draftFields = hasFields ? source.fields : source;
    const byId = new Map(template.elements.filter(el => el && el.kind === 'field').map(el => [el.id, el]));
    const state = { entryType: type, fields: {}, notes: {}, raw: text(source.raw), structuredFieldIds: [] };
    const unknownFieldIds = [];
    const rawParts = cleanBody(state.raw) ? [text(state.raw).trimEnd()] : [];
    const put = (id, value) => {
      if (value === undefined || value === null || value === '') return;
      if (id === RAW_ID) { rawParts.push(text(value).trimEnd()); return; }
      // Label-keyed fallback: current/default labels map to their field.
      const field = byId.get(id) || fieldIndex(template).byLabel.get(normalizeHeading(id));
      if (!field) {
        unknownFieldIds.push(id);
        const rendered = typeof value === 'string' ? value : renderStructured(value);
        if (cleanBody(rendered)) rawParts.push(`## Unknown field ${id}\n\n${cleanBody(rendered)}`);
        return;
      }
      if (field.type === 'notes') state.notes[field.id] = clone(value);
      else state.fields[field.id] = clone(value);
    };
    Object.entries(draftFields || {}).forEach(([id, value]) => {
      if (['name', 'content', 'raw', 'notes', 'fields'].includes(id) && hasFields) return;
      put(id, value);
    });
    if (source.notes && typeof source.notes === 'object') {
      Object.entries(source.notes).forEach(([id, value]) => put(id, value));
    }
    state.raw = rawParts.filter(part => cleanBody(part)).join('\n\n');
    const templateData = buildTemplateData(state, template);
    return { templateData, content: generatedMirror(state, template),
      unknownFieldIds, rawPopulated: templateData.rawPopulated,
      source: hasFields ? 'field-ids' : 'flat-field-ids' };
  }

  const api = {
    SCHEMA_VERSION, TEMPLATE_VERSION, RAW_ID, ALIASES,
    normalizeHeading, splitSections, parseLegacyComponent,
    generateMarkdown, coverageDiagnostics, renderStructured,
    SHAPE_SCHEMA, SHAPE_VERSION, SAVED_SHAPE_KEY, DRAFT_SHAPE_KEY, SHAPES_BACKUP_SCHEMA, ENTRY_TYPES,
    defaultTemplate, defaultShapeState, validateTemplateShape, resolveShapeState,
    validateShapeState, buildTemplateShapesEnvelope, planTemplateShapesRestore,
    entryTypeForCategory, fieldText, updateFieldValue, validTemplateData,
    createEditorState, reparseRawState, buildTemplateData, generatedMirror, buildSavePayload,
    consumerContent, consumerContentInfo, delphiCompleteness, templateCompletenessNotice,
    templateFieldMap, delphiFieldMapContext, buildFieldGuidanceSummary, mapDraftToTemplateData, shapeForCategory,
    searchableText, consumerTokenCount
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.AnansiTemplateConversion = api;
})();
