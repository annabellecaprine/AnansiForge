/** after_action.js — lightweight findings, not perfect tracking. */
(() => {
  const TRACTION = Object.freeze({
    friction: ['wheelspin', 'traction', 'stalling'],
    momentum: ['stalls', 'builds', 'runs-away'],
    cast: ['distinct', 'blending', 'one-voice-dominates'],
    lorebook: ['missed', 'clean', 'over-firing'],
    agency: ['respected', 'crowded', 'dictated']
  });

  function clean(value) { return String(value || '').trim(); }

  function normalize(input = {}) {
    const traction = {};
    for (const [key, allowed] of Object.entries(TRACTION)) {
      if (allowed.includes(input.traction?.[key])) traction[key] = input.traction[key];
    }
    return {
      environment: clean(input.environment) || 'Forge playtest',
      model: clean(input.model),
      workedWell: clean(input.workedWell),
      couldBeBetter: clean(input.couldBeBetter),
      performance: clean(input.performance),
      nextChange: clean(input.nextChange),
      traction
    };
  }

  function hasFinding(note) {
    return !!(note.workedWell || note.couldBeBetter || note.performance || note.nextChange || Object.keys(note.traction || {}).length);
  }

  function summarize(note) {
    const bits = [];
    if (note.traction?.friction) bits.push(note.traction.friction);
    if (note.traction?.momentum) bits.push(`momentum ${note.traction.momentum}`);
    if (note.workedWell) bits.push(`worked: ${note.workedWell}`);
    if (note.couldBeBetter) bits.push(`better: ${note.couldBeBetter}`);
    if (note.performance) bits.push(`performance: ${note.performance}`);
    return bits.join(' · ');
  }

  const api = { TRACTION, normalize, hasFinding, summarize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.AfterAction = api;
})();
