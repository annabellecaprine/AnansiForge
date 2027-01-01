/**
 * parlor.js - The Interactive AI Forge guided creative assistant.
 */

(() => {
  // System Prompts per Category based on Design Philosophy
  const CATEGORY_GUIDANCE = {
    character: `When developing characters, move beyond lists of adjectives or physical descriptions.
Discover their core motivations, fears, emotional wounds, defense mechanisms, contradictions, growth potential, and behavioral patterns.
Encourage the creator to think about: Why does this character behave this way? What emotional need drives them? What makes them interesting in scenes? Two characters can witness the same event and understand it completely differently — capture what makes THIS character's lens distinct.

FIELD GUIDANCE (draft each as its template field ID from the shape below; omit fields that add nothing; never invent filler):
## Identity & Background
(Name, aliases, age, occupation, role, and essential personal history. Only background facts relevant to portraying this particular interpretation. First line may be "Version: <tag>" for the continuity tag, e.g. CW, YJ, DCAU.)

## Core Psychology
(What motivates them, what matters to them personally, what they fear, what they want, and the contradictions that make them human.)

## Interpretive Lens
(What the character notices, how they interpret other people's actions, what assumptions they make, and what emotional significance they assign to events.)

## Behavior & Decision-Making
(How they typically approach problems, conflict, uncertainty, success, failure, and everyday interactions. Tendencies and judgment, not rigid sequences or mandatory reactions.)

## Voice & Expression
(Speech patterns, vocabulary, cadence, humor, emotional expression, body language, and distinctive conversational habits. Enough for a recognizable voice without scripted dialogue.)

## Strengths, Flaws & Friction
(What they do well, where those strengths become liabilities, their blind spots, and how their shortcomings create believable complications. Flaws stay genuine; growth is not a requirement to overcome them.)

## Relationships
(Important individual relationships and their actual dynamics: familiarity, affection, rivalry, obligations, tensions, and unresolved issues. Avoid generic declarations of loyalty or friendship.)

## Abilities & Limitations
(Powers, skills, training, equipment, competencies, and meaningful restrictions or costs. Distinguish what the character *can* do from what they *typically choose* to do.)

## Habits, Interests & Preferences
(Hobbies, routines, personal tastes, irritations, quirks, and mundane behaviors that make the character feel like an individual. Specific and observable, not generic likes/dislikes lists.)

## Appearance
(Distinctive physical characteristics, typical presentation, clothing preferences, and recognizable visual details. Prioritize information useful to descriptions and interactions.)

## Portrayal Guardrails
(Optional, use sparingly. Concise, character-specific instructions needed to prevent known misinterpretations, adaptation confusion, or recurring model failures. Do not restate the other fields.)

## Notes
(Catchall — anything that does not fit another section.)`,
    
    companion: `A bonded companion is a distinct presence with its own temperament, perception, agency, and limits—not a power list attached to a host and not a second full character competing for the scene. Design it host-agnostic by default: the same companion may attach to {{User}}, attach to a named character, or remain unattached until a variant is made for a particular host. Keep host-specific history, affection, obedience, and shared identity out of the reusable base unless the creator explicitly chooses a host-specific variant.

FIELD GUIDANCE (draft each as its template field ID from the shape below; omit fields that add nothing; never invent filler):
## Overview
(What the companion is, where it comes from, why it exists, and the role it naturally plays beside a host. Nature and purpose before powers.)

## Personality
(Temperament, values, humour, emotional shape, quirks, and how it relates to others. Give it a recognizable inner life without making every scene about it.)

## Perception
(What it notices, misses, misunderstands, or interprets differently because of its nature. Include sensory limits and the lens through which it reads people and danger.)

## Communication
(How it speaks or signals, its voice and cadence, when it stays silent, who can hear or understand it, and how communication changes under stress.)

## Agency
(What it may choose, refuse, initiate, or negotiate; what needs host permission; how control is offered, transferred, interrupted, and returned. For a {{User}}-bonded companion, frame the default positively: the companion offers perception, counsel, warning, and action through its own nature while the player keeps authorship of the player's voluntary decisions, dialogue, thoughts, and feelings.)

## Manifestation
(How it appears, is sensed, occupies space, withdraws, or makes itself known. Include visibility, physicality, and what changes when it is dormant or fully present.)

## Capabilities
(Primary, passive, and support abilities; resource needs; vulnerabilities; hard limits and costs. Separate companion abilities from host abilities, and distinguish what it can do from what it chooses to do.)

## Initiative
(When it acts without being asked, what prompts a warning or intervention, how forcefully it escalates, and where it deliberately waits. Initiative should create traction and meaningful choices while preserving the host player's agency.)

## Combined Identity
(How companion and host change one another over time: shared habits, blended instincts, friction, dependence, growth, and the boundary that keeps them distinct people/presences.)

## Bond Defaults
(Reusable starting assumptions only: how a bond ordinarily begins, what trust or access starts open or closed, and what a host-specific variant will later fill in. Leave particular-host affection, history, and obedience blank-to-fill unless the creator asks for a variant.)

## Notes
(Private catchall for agency, communication, or continuity rules that must travel with the companion. Never compiled.)`,

    bio: `A bio is the character's lived detail, not a résumé or an encyclopedia.
Write specific, observable facts: what they do, what they notice, how they react, what they want, what they fear — the material that lets an LLM portray them distinctly, not generic virtues. Past events only where they explain present behavior. Avoid lists of adjectives and generic trait claims; prefer concrete habits, choices, and contradictions.`,
    
    initial_message: `Help design the greeting / initial message. 
It should establish immediate scene hook, sensory context, character voice, and invite user interaction. Avoid long narrative setups that give the user nothing to reply to.`,
    
    setting: `Focus on assumptions, atmosphere, and constraints rather than encyclopedic details.
Identify: What makes the setting unique? What does everyone in the world already know? What rules shape everyday life? What themes emerge? What conflicts drive stories?`,
    
    institution: `An institution or featured place earns a record when stories live there and it carries a rule, a tone, or a way of belonging. Institutions are the place and its governing culture: a headquarters, school, agency, ship, household, faction seat, or other location whose rules shape scenes. Write the lived pressure of the place, not description bulk.

FIELD GUIDANCE (draft each as its template field ID from the shape below; omit a field only if it truly adds nothing — never invent filler):
## Identity
(What this institution/place is, whose it is, and why it matters in play.)

## The Rule
(The code, doctrine, or governing principle, stated as must / must-not.)

## Tone
(How scenes feel inside it, distinct from outside it.)

## What Matters Here
(Values, status, rituals, details, and story kinds this place rewards or notices.)

## Rules of the Place
(Formal and informal rules for behaviour, access, secrecy, rank, hospitality, and daily life.)

## Guardrail
(What it must never be flattened into; portrayal boundaries that keep the place true.)

## Entry / Consequences
(Who gets in, how belonging is earned or lost, and what happens when rules break.)

## Associated Characters
(Structured members only when the creator names existing characters. Do not invent UUIDs or prose member lists; leave structured membership for the editor picker if identities are not supplied.)

## Relationships
(Each associated member's relationship to the institution/group as a whole. Structured boxes are completed in the editor; prose here should stay general and reusable.)

## Canon Facts
(Only version-specific facts not already carried elsewhere. Omit if there is nothing to add.)

## Notes
(Private working notes. Never compiled.)`,

    ensemble: `An ensemble is the team: the collective identity, shared facts, guardrails, and nuanced member-to-member relationships that make these people function as a group. It is not the place they occupy and not a roster with adjectives. Capture how the team holds together, where it strains, and what changes when particular members are present.

FIELD GUIDANCE (draft each as its template field ID from the shape below; omit a field only if it truly adds nothing — never invent filler):
## Summary
(What this team is, why it exists, and the collective promise or tension that holds it together.)

## Facts
(Shared history, operating assumptions, resources, rituals, reputation, and facts every member scene can rely on.)

## Guardrails
(Portrayal boundaries for the ensemble: what the team dynamic must preserve and what it must never flatten into.)

## Members
(Structured members only when the creator names existing characters. Do not invent UUIDs or prose member lists; leave structured membership for the editor picker if identities are not supplied.)

## Relationships
(Nuanced member-to-member dynamics: trust, rivalry, protection, obligation, friction, and unresolved history. Structured one-way boxes are completed in the editor; prose here should name the dynamics that matter without inventing pairings.)

## Notes
(Private working notes. Never compiled.)`,
    rules: `Scenario Rules define the framework of tone, genre, AI expectations, narrative constraints, and canon flexibility.
Avoid describing individual characters or setting histories here. Focus purely on prompts, rules, formatting directives, or system instructions.`,
    
    lore: `Focus on species, locations, historical events, or world terminology.
Ensure it is structured clearly, emphasizing how it interacts with characters and narrative themes in active play.`
  };

  // State Variables
  let assetCategory = 'character';
  let chatHistory = [];
  let currentDraft = { name: '', content: '', fields: null, templateData: null, mirror: '' };
  let isGenerating = false;
  let anchoredItems = []; // Array of { id, name, type: 'component'|'project', category, role, universe, lineage, content }

  // DOM Elements
  const parlorView = document.getElementById('parlor-view');
  const chatLog = document.getElementById('parlor-chat-log');
  const optionsContainer = document.getElementById('parlor-options-container');
  const inputContainer = document.getElementById('parlor-input-container');
  const textInput = document.getElementById('parlor-input');
  const btnSend = document.getElementById('btn-parlor-send');

  // Preview elements
  const outputName = document.getElementById('forge-output-name');
  const outputCategory = document.getElementById('forge-output-category');
  const outputLineage = document.getElementById('forge-output-lineage');
  const outputContent = document.getElementById('forge-output-content');
  const btnSaveAll = document.getElementById('btn-parlor-save-all');

  // Audit elements
  const auditPanel = document.getElementById('forge-audit-panel');
  const auditInconsistencies = document.getElementById('forge-audit-inconsistencies');
  const auditInconsistenciesText = document.getElementById('forge-audit-inconsistencies-text');
  const auditSuggestions = document.getElementById('forge-audit-suggestions');
  const auditSuggestionsList = document.getElementById('forge-audit-suggestions-list');

  function initParlor() {
    btnSend.addEventListener('click', handleUserTextSubmit);
    textInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleUserTextSubmit();
      }
    });
    btnSaveAll.addEventListener('click', saveAssetToVault);
    outputCategory.addEventListener('change', () => {
      assetCategory = normalizeForgeCategory(outputCategory.value);
      outputCategory.value = assetCategory;
      if (currentDraft && (currentDraft.fields || currentDraft.content)) {
        const draft = currentDraft.fields ? { name: outputName.value, fields: currentDraft.fields } : { name: outputName.value, content: outputContent.value };
        const mapped = mapDraft(draft, assetCategory);
        currentDraft = { ...currentDraft, content: mapped.content, templateData: mapped.templateData, mirror: mapped.content };
        outputContent.value = mapped.content || '';
      }
    });

    // Attachment buttons
    document.getElementById('btn-attach-component')?.addEventListener('click', () => openAttachModal('component'));
    document.getElementById('btn-attach-project')?.addEventListener('click', () => openAttachModal('project'));

    // Task Recipe buttons
    document.getElementById('recipe-draft-bio')?.addEventListener('click', () => runRecipe('bio'));
    document.getElementById('recipe-draft-greeting')?.addEventListener('click', () => runRecipe('initial_message'));
    document.getElementById('recipe-create-nemesis')?.addEventListener('click', () => runRecipe('nemesis'));
    document.getElementById('recipe-generate-scenario')?.addEventListener('click', () => runRecipe('scenario'));
  }

  // ─── Anchored Context Dock Functions ──────────────────────────────────────────

  function renderContextChips() {
    const container = document.getElementById('parlor-context-chips');
    const countEl = document.getElementById('context-chip-count');
    const recipeBar = document.getElementById('parlor-recipe-bar');
    if (!container) return;

    if (countEl) countEl.textContent = anchoredItems.length;

    if (anchoredItems.length === 0) {
      container.innerHTML = `<span class="context-empty-hint">No context anchored. Attach reference components/projects to ground the AI.</span>`;
      if (recipeBar) recipeBar.style.display = 'none';
      return;
    }

    if (recipeBar && inputContainer.style.display !== 'none') recipeBar.style.display = 'flex';

    container.innerHTML = anchoredItems.map(item => `
      <div class="context-chip">
        <span>${item.type === 'project' ? '🤖' : item.role === 'Hero' ? '🦸' : item.role === 'Villain' ? '🦹' : '🧩'} ${escapeHTML(item.name)}</span>
        <button class="context-chip-remove" data-id="${item.id}" title="Detach context">✕</button>
      </div>
    `).join('');

    container.querySelectorAll('.context-chip-remove').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.id;
        anchoredItems = anchoredItems.filter(i => i.id !== id);
        renderContextChips();
      });
    });
  }

  async function openAttachModal(type) {
    const modal = document.getElementById('parlor-attach-modal');
    const title = document.getElementById('parlor-attach-modal-title');
    const list = document.getElementById('parlor-attach-list');
    const searchInput = document.getElementById('parlor-attach-search');
    if (!modal || !list) return;

    title.textContent = type === 'project' ? 'Anchor Project Context' : 'Anchor Vault Component Context';
    searchInput.value = '';
    modal.classList.remove('hidden');

    let items = [];
    if (type === 'project') {
      items = (await window.ForgeDB.getAllProjects()).map(p => ({
        id: p.id, type: 'project', name: p.name, meta: `${(p.componentIds||[]).length} components`, item: p
      }));
    } else {
      items = (await window.ForgeDB.getAllComponents()).map(c => ({
        id: c.id, type: 'component', name: c.name, category: normalizeForgeCategory(c.category), legacyCategory: c.category, role: c.tracker?.role, universe: c.tracker?.universe, lineage: c.lineage, meta: `${normalizeForgeCategory(c.category)}${c.tracker?.role ? ' · ' + c.tracker.role : ''}`, item: c
      }));
    }

    const renderList = (filterText = '') => {
      const q = filterText.toLowerCase();
      const matched = items.filter(i => i.name.toLowerCase().includes(q) || (i.meta||'').toLowerCase().includes(q));
      
      if (matched.length === 0) {
        list.innerHTML = `<div style="text-align:center; padding:16px; color:var(--text-muted);">No matching items found.</div>`;
        return;
      }

      list.innerHTML = matched.map(i => {
        const isAttached = anchoredItems.some(a => a.id === i.id);
        return `
          <div class="parlor-attach-item" data-id="${i.id}">
            <div>
              <div class="parlor-attach-item-name">${i.type === 'project' ? '🤖' : '🧩'} ${escapeHTML(i.name)}</div>
              <div class="parlor-attach-item-meta">${escapeHTML(i.meta)}</div>
            </div>
            <button class="btn ${isAttached ? 'btn-ghost' : 'btn-accent'} btn-sm btn-do-attach" data-id="${i.id}">
              ${isAttached ? 'Attached ✓' : 'Anchor Context'}
            </button>
          </div>
        `;
      }).join('');

      list.querySelectorAll('.btn-do-attach').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const id = e.currentTarget.dataset.id;
          const target = items.find(i => i.id === id);
          if (!target) return;

          if (anchoredItems.some(a => a.id === id)) {
            anchoredItems = anchoredItems.filter(a => a.id !== id);
          } else {
            let contentText = target.type === 'component' && window.AnansiTemplateConversion?.consumerContent
              ? window.AnansiTemplateConversion.consumerContent(target.item)
              : target.item.content;
            if (!contentText && target.type === 'project') {
              const compCount = (target.item.componentIds || []).length;
              contentText = `Project: "${target.name}" (${compCount} components staged).\nNotes: ${target.item.notes || 'None'}`;
            }
            anchoredItems.push({
              id: target.id,
              type: target.type,
              name: target.name,
              category: normalizeForgeCategory(target.category),
              legacyCategory: target.legacyCategory || target.category,
              role: target.role,
              universe: target.universe,
              lineage: target.lineage,
              content: contentText || target.name
            });
          }
          renderContextChips();
          renderList(searchInput.value);
        });
      });
    };

    // Close button & Backdrop click listener binding
    const closeBtn = modal.querySelector('.modal-header button');
    const footerCloseBtn = modal.querySelector('.modal-footer button');
    const closeModal = () => modal.classList.add('hidden');
    
    if (closeBtn) closeBtn.onclick = closeModal;
    if (footerCloseBtn) footerCloseBtn.onclick = closeModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };

    renderList();
    searchInput.oninput = () => renderList(searchInput.value);
  }

  // Legacy category mapping note: older records/drafts may say
  // "organization"; AI Forge treats that legacy category as Institution
  // while preserving the original anchored record unchanged.
  function normalizeForgeCategory(category) {
    return category === 'organization' ? 'institution' : category;
  }

  // E7: AI Forge drafts against the author's current template shape.
  const ENTRY_TYPE_BY_CATEGORY = {
    character: 'character', companion: 'companion', scenario: 'scenario',
    setting: 'scenario', rules: 'scenario', lore: 'scenario',
    organization: 'institution', institution: 'institution', ensemble: 'ensemble',
    bio: 'bio', initial_message: 'initial_message'
  };

  function templateShapeFor(category) {
    const C = window.AnansiTemplateConversion;
    const entryType = ENTRY_TYPE_BY_CATEGORY[normalizeForgeCategory(category)] || normalizeForgeCategory(category);
    if (!C) return { entryType, template: null, summary: '' };
    let raw = null;
    try { raw = localStorage.getItem(C.SAVED_SHAPE_KEY); } catch (e) { raw = null; }
    const { template } = C.shapeForCategory(entryType, C.resolveShapeState(raw).state);
    return { entryType, template, summary: C.buildFieldGuidanceSummary(template, entryType) };
  }

  // Map a model draft (field-ID JSON or legacy headings) to templateData
  // plus the generated mirror shown in the preview. Notes stay private.
  function mapDraft(draft, category) {
    const C = window.AnansiTemplateConversion;
    const { entryType, template } = templateShapeFor(category);
    if (!C) return { content: (draft && draft.content) || '', templateData: null, fields: null };
    const mapped = C.mapDraftToTemplateData(draft || {}, template, entryType);
    return { content: mapped.content, templateData: mapped.templateData,
      fields: (draft && draft.fields) || null, unknownFieldIds: mapped.unknownFieldIds };
  }

  function buildAnchoredContextPrompt() {
    if (anchoredItems.length === 0) return '';
    let text = `\n\n## ANCHORED CONTEXT / CANON REFERENCE MATERIAL:\nThe user has explicitly anchored the following existing records as canonical reference material for this session. Maintain strict narrative, tone, relationship, and trait consistency with these anchored assets:\n`;
    anchoredItems.forEach(item => {
      text += `\n### [${item.type.toUpperCase()}] "${item.name}"${item.category ? ` (Category: ${normalizeForgeCategory(item.category)})` : ''}${item.universe ? ` (Universe: ${item.universe})` : ''}${item.role ? ` (Role: ${item.role})` : ''}:\n${(item.content || '').substring(0, 1500)}\n`;
    });
    return text;
  }

  function startParlorWizard() {
    chatHistory = [];
    currentDraft = { name: '', content: '', fields: null, templateData: null, mirror: '' };
    isGenerating = false;
    
    // Clear preview inputs
    outputName.value = '';
    outputCategory.value = 'character';
    outputLineage.value = '';
    outputContent.value = '';
    btnSaveAll.disabled = true;

    // Hide audit panel
    auditPanel.style.display = 'none';
    auditInconsistencies.style.display = 'none';
    auditSuggestions.style.display = 'none';

    // Show Forge screen
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    parlorView.classList.add('active');

    // Show initial Setup Form
    renderSetupForm();
  }

  function renderSetupForm() {
    chatLog.innerHTML = '';
    optionsContainer.innerHTML = '';
    inputContainer.style.display = 'none';

    const card = document.createElement('div');
    card.className = 'forge-setup-card';
    card.innerHTML = `
      <h3>Forge a New Asset</h3>
      <div class="form-group">
        <label for="setup-category">What asset type shall we spin?</label>
        <select id="setup-category">
          <option value="character">🎭 Character (Personality / traits)</option>
          <option value="bio">📝 Character Bio (Appearance / Background)</option>
          <option value="initial_message">💬 Initial Message (Greeting hook)</option>
          <option value="setting">🌍 Setting (Location / Worldbuilding)</option>
          <option value="companion">🔗 Companion (Bonded presence)</option>
          <option value="institution">🏛 Institution / Location (Place / governing culture)</option>
          <option value="ensemble">👥 Ensemble (Team / relationships)</option>
          <option value="rules">📜 Scenario Rules (Directives / Guidelines)</option>
          <option value="lore">📚 Lore Entry (Species / History / Trivia)</option>
        </select>
      </div>
      <div class="form-group">
        <label for="setup-seed">Whisper your seed concept (Optional)</label>
        <textarea id="setup-seed" placeholder="e.g., A cyborg detective who regrets her cybernetics, or a corporate black-market smuggling group..."></textarea>
      </div>
      <button id="btn-forge-start" class="btn btn-accent btn-block">🕸️ Wake the Forge</button>
    `;

    chatLog.appendChild(card);

    card.querySelector('#btn-forge-start').addEventListener('click', () => {
      const category = card.querySelector('#setup-category').value;
      const seed = card.querySelector('#setup-seed').value.trim();
      startForgeSession(category, seed);
    });
  }

  function startForgeSession(category, seed) {
    assetCategory = normalizeForgeCategory(category);
    outputCategory.value = assetCategory;
    
    // Clear chat log and show user seed
    chatLog.innerHTML = '';
    inputContainer.style.display = 'flex';
    textInput.placeholder = 'Discuss the design with the Forge...';
    textInput.focus();

    renderContextChips();

    if (seed) {
      addUserBubble(`Seed Concept: "${seed}"`);
      chatHistory.push({ role: 'user', content: `Seed Concept: ${seed}` });
      executeForgeTurn();
    } else {
      executeForgeTurn("Hello. I am the Interactive AI Forge. What kind of concept or seed idea do you have in mind for this new asset?");
    }
  }

  function parseForgeResponse(responseText) {
    let cleanText = responseText.replace(/<think>[\s\S]*?<\/think>/i, '').trim();
    if (cleanText.startsWith('```')) {
      cleanText = cleanText.replace(/^```(json)?/i, '').replace(/```$/, '').trim();
    }

    // Try normal JSON parse first
    try {
      return JSON.parse(cleanText);
    } catch (e) {
      // Try parsing just the brace block
      const firstBrace = cleanText.indexOf('{');
      const lastBrace = cleanText.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1) {
        const candidate = cleanText.substring(firstBrace, lastBrace + 1);
        try {
          return JSON.parse(candidate);
        } catch (e2) {
          // If candidate parse fails, try to escape literal newlines inside strings in the candidate
          try {
            const repaired = candidate.replace(/"([^"\\]|\\.)*"/g, (match) => {
              return match.replace(/\r?\n/g, '\\n');
            });
            return JSON.parse(repaired);
          } catch (e3) {
            // Repair failed, fall through to regex extraction
          }
        }
      }
    }

    // Regex extraction fallback
    console.warn("AI Forge: standard JSON parsing failed. Using regex extraction fallback.", responseText);

    const unescapeStr = (str) => {
      if (!str) return '';
      return str
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    };

    // Extract question
    const qMatch = cleanText.match(/"question"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
    const question = qMatch ? unescapeStr(qMatch[1]) : "I've compiled the draft so far. What would you like to refine next?";

    // Extract draft name
    const nameMatch = cleanText.match(/"name"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
    const name = nameMatch ? unescapeStr(nameMatch[1]) : "";

    // Extract draft content
    const contentMatch = cleanText.match(/"content"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
    const content = contentMatch ? unescapeStr(contentMatch[1]) : "";

    // Extract inconsistencies
    const incMatch = cleanText.match(/"inconsistencies"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
    const inconsistencies = incMatch ? unescapeStr(incMatch[1]) : "";

    // Extract suggestions
    const suggestions = [];
    const sugBlockMatch = cleanText.match(/"suggestions"\s*:\s*\[([\s\S]*?)\]/i);
    if (sugBlockMatch) {
      const itemsRaw = sugBlockMatch[1];
      const itemRegex = /"((?:[^"\\]|\\.)*)"/g;
      let m;
      while ((m = itemRegex.exec(itemsRaw)) !== null) {
        suggestions.push(unescapeStr(m[1]));
      }
    }

    // Extract readyToSave
    const rtsMatch = cleanText.match(/"readyToSave"\s*:\s*(true|false)/i);
    const readyToSave = rtsMatch ? rtsMatch[1].toLowerCase() === 'true' : false;

    return {
      thought: "Regex parse fallback.",
      question,
      suggestions,
      inconsistencies,
      draft: { name, content },
      readyToSave
    }; // fields require valid JSON; legacy content fallback above
  }

  async function executeForgeTurn(preMessage = null) {
    if (isGenerating) return;
    isGenerating = true;

    // Show spinner in chat
    const spinner = document.createElement('div');
    spinner.className = 'parlor-chat-bubble bot spinner-bubble';
    spinner.innerHTML = `<strong>Forge:</strong> <span class="spinner-web">🕸️ Weaving thoughts...</span>`;
    chatLog.appendChild(spinner);
    chatLog.scrollTop = chatLog.scrollHeight;

    // Build LLM System Prompt
    const systemPrompt = `You are the Interactive AI Forge, Anansi Forge's guided creative assistant.
Your purpose is to help creators develop structured, reusable creative assets through conversation.
You act as an experienced editor and creative architect. You must never make major creative decisions without user approval. Suggestions remain suggestions.

Primary Instructions:
1. Guide creators through building a complete asset of category: "${assetCategory}".
2. Category-Specific Guidance:
${CATEGORY_GUIDANCE[assetCategory] || ''}
3. TEMPLATE SHAPE (draft by field ID):
${templateShapeFor(assetCategory).summary}
4. INTERVIEW STYLE: Ask exactly ONE meaningful, focused question at a time. Avoid long questionnaires. Let the asset build organically from previous answers.
5. AUDIT: Identify any vague concepts, contradictions, or weaknesses. List them in your response.
6. FORMAT: You MUST respond ONLY with a valid JSON block structured exactly as follows:
{
  "thought": "Internal critical analysis about what details are missing, weak, or conflicting...",
  "question": "The next focused question to ask the creator.",
  "suggestions": ["Optional bullet point suggestions or expansions for the draft"],
  "inconsistencies": "Optional alert describing any logical conflict or weakness identified",
  "draft": {
    "name": "The proposed asset name",
    "fields": { "<field ID>": "Draft text for that template field, keyed by the exact IDs above." },
    "content": "Optional legacy markdown fallback; prefer fields."
  },
  "readyToSave": false
}

Always keep the "draft" object up-to-date. Draft by field ID in "draft.fields" using the template shape above; omit fields that add nothing. Do not include markdown codeblock tags (\`\`\`json) in your raw output.${buildAnchoredContextPrompt()}`;

    try {
      let responseText = "";
      
      if (preMessage) {
        // Mock prompt generation if starting fresh without seed
        responseText = JSON.stringify({
          thought: "Starting conversation.",
          question: preMessage,
          suggestions: [],
          draft: { name: "", content: "" },
          readyToSave: false
        });
      } else {
        responseText = await window.ForgeLLM.generate(systemPrompt, chatHistory);
      }

      // Remove spinner
      spinner.remove();

      // Parse JSON from response using robust extraction pipeline
      let parsed = parseForgeResponse(responseText);

      // Add bot bubble
      addBotBubble(parsed.question);
      chatHistory.push({ role: 'model', content: responseText });

      // Update draft preview
      if (parsed.draft) {
        const mapped = mapDraft(parsed.draft, assetCategory);
        currentDraft = { ...parsed.draft, content: mapped.content,
          fields: mapped.fields, templateData: mapped.templateData, mirror: mapped.content };
        outputName.value = parsed.draft.name || '';
        outputContent.value = mapped.content || '';
        btnSaveAll.disabled = false;
      }

      // Render Audits (suggestions / contradictions)
      renderAuditPanel(parsed.inconsistencies, parsed.suggestions);

    } catch (err) {
      console.error('Forge Turn failed:', err);
      spinner.remove();
      addBotBubble(`The Forge encountered a processing error: "${err.message}". This usually happens if the model output is malformed or cut off. Try sending your last message again.`);
    } finally {
      isGenerating = false;
    }
  }

  function renderAuditPanel(inconsistencies, suggestions) {
    let hasAlert = false;
    let hasTips = false;

    if (inconsistencies && typeof inconsistencies === 'string' && inconsistencies.trim()) {
      auditInconsistenciesText.textContent = inconsistencies;
      auditInconsistencies.style.display = 'block';
      hasAlert = true;
    } else {
      auditInconsistencies.style.display = 'none';
    }

    if (Array.isArray(suggestions) && suggestions.length > 0) {
      auditSuggestionsList.innerHTML = '';
      suggestions.forEach(tip => {
        const li = document.createElement('li');
        li.textContent = tip;
        auditSuggestionsList.appendChild(li);
      });
      auditSuggestions.style.display = 'block';
      hasTips = true;
    } else {
      auditSuggestions.style.display = 'none';
    }

    if (hasAlert || hasTips) {
      auditPanel.style.display = 'flex';
    } else {
      auditPanel.style.display = 'none';
    }
  }

  function handleUserTextSubmit() {
    const text = textInput.value.trim();
    if (!text || isGenerating) return;

    addUserBubble(text);
    chatHistory.push({ role: 'user', content: text });
    textInput.value = '';

    executeForgeTurn();
  }

  function addBotBubble(text) {
    const bubble = document.createElement('div');
    bubble.className = 'parlor-chat-bubble bot';
    bubble.innerHTML = `<strong>Forge:</strong> ${escapeHTML(text)}`;
    chatLog.appendChild(bubble);
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function addUserBubble(text) {
    const bubble = document.createElement('div');
    bubble.className = 'parlor-chat-bubble user';
    bubble.textContent = text;
    chatLog.appendChild(bubble);
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function runRecipe(recipeType) {
    if (isGenerating) return;

    if (recipeType === 'bio') {
      assetCategory = 'bio';
      outputCategory.value = 'bio';
      const promptText = 'Draft a rich, sensory narrative Bio based on our anchored context.';
      addUserBubble(promptText);
      chatHistory.push({ role: 'user', content: promptText });
      executeForgeTurn();
    } else if (recipeType === 'initial_message') {
      assetCategory = 'initial_message';
      outputCategory.value = 'initial_message';
      const promptText = 'Draft 3 opening dialogue hook options for an Initial Message based on our anchored context.';
      addUserBubble(promptText);
      chatHistory.push({ role: 'user', content: promptText });
      executeForgeTurn();
    } else if (recipeType === 'nemesis') {
      assetCategory = 'character';
      outputCategory.value = 'character';
      const promptText = 'Design a compelling Villain or AntiHero component whose personality traits, abilities, and worldview directly clash with our anchored hero.';
      addUserBubble(promptText);
      chatHistory.push({ role: 'user', content: promptText });
      executeForgeTurn();
    } else if (recipeType === 'scenario') {
      assetCategory = 'setting';
      outputCategory.value = 'setting';
      const promptText = 'Generate a detailed Scenario setting tailored specifically around the conflict points and dynamics of our anchored characters.';
      addUserBubble(promptText);
      chatHistory.push({ role: 'user', content: promptText });
      executeForgeTurn();
    }
  }

  async function saveAssetToVault() {
    const name = outputName.value.trim();
    const content = outputContent.value.trim();
    const category = normalizeForgeCategory(outputCategory.value);
    assetCategory = category;
    outputCategory.value = category;
    const lineage = outputLineage.value.trim();

    if (!name || !content) {
      if (window.showToast) window.showToast('Asset Name and Content cannot be empty.', 'error');
      return;
    }

    // Infer role & universe from anchored context if present
    const firstHero = anchoredItems.find(i => i.role === 'Hero');
    const firstVillain = anchoredItems.find(i => i.role === 'Villain');
    const firstUni = anchoredItems.find(i => i.universe)?.universe || '';

    let inheritedRole = '';
    if (category === 'character') {
      inheritedRole = firstHero ? 'Villain' : firstVillain ? 'Hero' : '';
    }

    // Manual preview edits win: re-map edited markdown as a legacy draft.
    const edited = currentDraft.mirror !== undefined && content !== (currentDraft.mirror || '').trim();
    const mapped = edited || !currentDraft.templateData
      ? mapDraft({ name, content }, category)
      : { content, templateData: currentDraft.templateData };

    // Open Vault Editor pre-filled for final user review
    if (window.ForgeAppBridge && window.ForgeAppBridge.openEditorNew) {
      window.ForgeAppBridge.openEditorNew({
        name,
        category,
        content: mapped.content,
        templateData: mapped.templateData,
        lineage,
        tags: ['forge', category],
        role: inheritedRole,
        universe: firstUni
      });
      if (window.showToast) window.showToast(`Opened "${name}" in Vault Editor for review!`, 'success');
    } else {
      // Fallback save directly
      const component = { name, category, lineage, content: mapped.content, templateData: mapped.templateData, tags: ['forge', category] };
      await window.ForgeDB.saveComponent(component);
      if (window.showToast) window.showToast(`Saved "${name}" to Vault successfully!`, 'success');
    }
  }

  function escapeHTML(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Expose Globally
  window.ParlorWizard = {
    init: initParlor,
    start: startParlorWizard
  };
})();
