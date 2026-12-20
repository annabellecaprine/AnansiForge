# AnansiForge Bio Assistant — Build Specification v1.2

Add an AI assistant at **AnansiForge → Mission Control → Bio Assistant**, immediately right of Bio Builder. It plans and builds JanitorAI bios conversationally, working with the **same editable blocks** the user edits by hand — never a separate pile of HTML.

**Status:** v1.2, 2026-12-20. Implements §13 of the Bio Builder spec (v1.1) with the design decisions from the 2026-12-20 review. Bio Builder v1 is live on main and full-cycle accepted on JanitorAI. This spec supersedes §13 where they differ (assets, diff acceptance, sessions).

**Vision is optional, never assumed.** The user's configured model (GLM-5.1-TEE via Chutes) is text-only. The assistant must work fully text-only: color from sampled palette hexes + contrast ratios + user description; images via placeholders (§6). A future vision model is an enhancement, never a requirement.

---

## 1. Placement and shared state

- New Mission Control subtab **Bio Assistant** immediately right of Bio Builder.
- Shares the bot picker and selected bot with Bio Builder. Switching tabs keeps the same bot.
- Shares the **same builder record/draft**. There is no assistant-side copy. Anything applied is immediately editable in Bio Builder; manual edits are visible to the assistant on its next turn because context is rebuilt from the current draft on every send.
- Layout: chat left, live preview right (same renderer, same JanitorAI ID-prefix simulation, desktop/phone widths).
- Stateful mount/unmount lifecycle like Bio Builder; generic Mission Control re-renders must not wipe a chat session.

## 2. Sessions

- Sessions are per-bot: message history, model profile id used, context selections, chat context notes, timestamps.
- Saved in their own IndexedDB store (`bio_assistant_sessions`, DB v14), keyed by session id with a projectId index.
- Session list per bot: reopen, rename not required, **delete** supported.
- **Sessions are not in backups** (decided 2026-12-20): the durable artifact is the bio, which is backed up; the conversation is scaffolding. No backup/import/orphan machinery for sessions. Deleting a project deletes its sessions.
- Full session history is kept and sent; no trimming in v1.2 (target models have ~200K context).

## 3. Model and budget

- Model picker defaulting to the **standard active configured model**; choice stored per session. Storage shape must allow later upgrade (per-session choice, dedicated assistant slot, vision model) without migration.
- Generation goes through existing `ForgeLLM.generate()` with a config override: **maxTokens 16384** (normal-chat thinking + output budget), regardless of the profile's stored value.
- No whole-response timeout (standing llm.js rule). UI shows elapsed time while waiting; cancel abandons the wait (response discarded if it later arrives).
- Nothing leaves the browser until the user sends a message in a session.

## 4. Context assembly

Rebuilt fresh on every send, shown to the user in a context panel with per-item token estimates before first send:

- **Characters (selectable):** staged character components, each toggleable; default all staged characters on.
- **Scenario** and **First Message** staged components, where present.
- **Existing Bio** text, where applicable.
- **Chat context notes:** freeform per-session text (cover description, palette intent, tone direction). This is where the text-only model's eyes live.
- **Palette:** current draft palette hexes + text-on-panel and accent-on-panel contrast ratios.
- **Toolbox:** block registry schemas, descriptions, usage guidance, export constraints — generated from the registry so new blocks teach themselves.
- **Current draft:** full serializable block data including ids and editor labels.
- Sessions never pull other bots' material.

## 5. Modes, proposals, acceptance

- **Planning mode:** prose only, no draft changes. Default.
- **Build mode:** short summary + exactly one fenced JSON block: `{"operations": [...]}` using the §9.2 operations vocabulary (addBlock, updateBlock, moveBlock, duplicateBlock, deleteBlock, setPalette, setOverride, setBlockLabel, replaceDraft for from-scratch builds).
- Trigger: both natural language (model declares mode) and a **Build it** button forcing build mode on the next reply. Iterations expected: plan → build → preview → redirect → build again.
- Existing blocks referenced by real id; new blocks use temporary ids mapped on accept. List items carry stable ids as in manual editing.
- **Strict parser + validation:** extract the JSON block, apply operations to a clone through the same validation as manual edits. Any failure (malformed JSON, unknown type, bad hex, dangling speaker, raw HTML in a field) leaves the draft untouched and returns field-level errors to the model for **one automatic repair attempt**. Second failure is shown plainly; draft untouched.
- **All-or-nothing acceptance** (decided 2026-12-20): diff summary (blocks added/removed/edited, palette changes) + proposed-state preview; Accept applies whole, Reject discards. No per-operation cherry-picking — single-item tweaks are manual work. Accept takes one undo snapshot first, autosaves as draft.
- The assistant never triggers Save to Bio, Copy, or publish. Save stays the user's call.

## 6. Images: placeholders ("data security")

- The model **never sees, invents, or handles real image URLs**. It designs with placeholders; the user plugs in actual URLs afterward in Bio Builder.
- Placeholder syntax in image URL fields: `placeholder:<slug>` (e.g. `placeholder:cover-hero`), with model-written alt text and description of what belongs there.
- Branded placeholder images ship in the repo under `assets/` and serve from GitHub Pages: landscape 3:2, portrait 2:3, square, banner — AnansiForge name + web motif + orientation labeled. Renderer exports the hosted placeholder image matching the slot's aspect where known, else landscape.
- Preview shows the placeholder image with its description as caption/alt so layout reads true before real art exists.
- Builder highlights unresolved placeholder fields for scanning; Save/Copy warn on unresolved placeholders (warn, never block), same class as missing alt.
- When the user replaces a placeholder with a real URL, the model's description becomes the alt-text draft (editable); nothing written is silently discarded.
- Validation: placeholders accepted in image URL fields only; all other URL rules unchanged.

## 6.1 Palette colors

- The assistant receives the current palette, any colors the user sampled from the reference cover in Bio Builder, the named presets, and contrast ratios — and may propose palette changes via `setPalette` / `setOverride` operations in build mode.
- Proposed palettes are validated like manual ones (hex format) and additionally checked for readability: text-on-panel and accent-on-panel contrast below 4.5:1 is flagged in the diff summary as a warning (the eyebrow lesson: accent on a same-hue panel measured 1.13:1). Warning, never a hard block — the user may intend a low-contrast accent for borders only.
- Palette direction from chat context notes (cover description, mood) is a planning input; when no sampled colors exist, the assistant proposes from presets or described colors and says which.
- Placeholder images stay palette-neutral (dark, branded) so they read against any proposed palette.

## 7. Guardrails

- No new block types, no raw HTML, no inline styles, no real URLs from the model.
- Context visible before sending; per-bot sessions; no silent cross-bot material.
- Failed/malformed proposals never partially apply.
- Model choice from the existing configured-models registry; no new provider machinery.

## 8. Acceptance tests

1. Plan a bio for a scratch bot from character+scenario+first message+notes; build; preview matches proposal; accept; draft identical in Bio Builder; hand-tweak; ask for a restructure; assistant's proposal reflects the hand-tweak.
2. Reject leaves draft byte-identical. Accept then Undo restores prior draft.
3. Malformed proposal (bad JSON, invented URL, unknown block) → repair attempt → draft untouched on second failure.
4. Placeholder slots render branded images in preview and export; warnings fire on Save/Copy; replacing with a real URL keeps description as alt draft.
5. Sessions: save, reopen, delete; absent from full/slim/auto backups; deleted with project.
6. Bot isolation: session/context/draft never leak across bots.
7. Long session: history retained; elapsed indicator; cancel discards late response.
