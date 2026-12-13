/**
 * js/janitor.js - JanitorAI public metrics fetch for Anansi Forge
 *
 * JanitorAI's web client reads character stats from a JSON API at
 * https://janitorai.com/hampter/... Two facts originally made this
 * usable here:
 *   1. GET /hampter/characters/{uuid} needs NO login and returns
 *      stats.chat (unique chats) and stats.message (total messages).
 *   2. That endpoint sent `Access-Control-Allow-Origin: *`, so a plain
 *      fetch() from this page worked — no backend or proxy needed.
 *
 * Fact 2 stopped being true in Dec 2026: cross-origin fetches are now
 * blocked (verified from two origins; direct navigation still returns
 * JSON). fetchMetrics therefore tries direct first — self-healing if
 * JanitorAI restores the header — and falls back to a CORS proxy
 * prefix (default allorigins, editable on the Metrics tab; clear the
 * field to disable the fallback). The proxy only ever sees public
 * character UUIDs. Note the proxy cannot distinguish a private/deleted
 * character from an upstream error (allorigins answers 522), so that
 * case reports as unreachable rather than not-found.
 *
 * NOT covered: favorites. GET /hampter/favorites/character/{uuid}/count
 * returns 401 without a logged-in JanitorAI session, so favorites stay a
 * manual entry (see the snapshot modal note).
 *
 * UUID rule (mirrors JanitorAI's own client): the page URL looks like
 *   https://janitorai.com/characters/<uuid>_character-the-slug
 * and the API id is everything before the first underscore.
 */
(() => {
  'use strict';

  const API_BASE = 'https://janitorai.com/hampter';
  const DEFAULT_PROXY_PREFIX = 'https://api.allorigins.win/raw?url=';
  const LS_PROXY = 'anansiForge.janitorProxy';

  /**
   * CORS proxy prefix prepended to the encoded API URL on fallback.
   * Unset = DEFAULT_PROXY_PREFIX; empty string = fallback disabled.
   */
  function getProxyPrefix() {
    const v = lsGet(LS_PROXY);
    return v === null ? DEFAULT_PROXY_PREFIX : v;
  }
  function setProxyPrefix(prefix) {
    lsSet(LS_PROXY, String(prefix == null ? '' : prefix).trim());
  }

  /**
   * Pull the character UUID out of a JanitorAI page URL or accept a bare UUID.
   * Returns null when nothing UUID-shaped is found.
   */
  function extractUuid(input) {
    if (input === null || input === undefined) return null;
    let s = String(input).trim();
    if (!s) return null;
    const m = s.match(/\/characters\/([^\/?#]+)/i);
    if (m) s = m[1];
    s = s.split(/[?#]/)[0];
    const us = s.indexOf('_');
    const uuid = (us === -1 ? s : s.substring(0, us)).trim();
    if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(uuid)) {
      return null;
    }
    return uuid.toLowerCase();
  }

  /**
   * Fetch public metrics for one character. Resolves to
   * { uuid, name, messages, uniqueChats }. Throws a human-readable Error
   * when the link is bad, the character is private/deleted, or the
   * network fails.
   */
  async function fetchMetrics(urlOrUuid) {
    const uuid = extractUuid(urlOrUuid);
    if (!uuid) {
      throw new Error('That does not look like a JanitorAI character link. Paste the page URL from janitorai.com.');
    }
    const apiUrl = `${API_BASE}/characters/${encodeURIComponent(uuid)}`;

    // Direct first: works again on its own if JanitorAI restores CORS.
    // Only a network-level failure (CORS block, offline, timeout) earns a
    // retry through the proxy; an HTTP answer is final.
    let directRes = null;
    let directError = null;
    try {
      directRes = await fetch(apiUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(15000)
      });
    } catch (e) {
      directError = (e && (e.name === 'TimeoutError' || e.name === 'AbortError'))
        ? new Error('JanitorAI request timed out after 15s. Try again in a bit.')
        : new Error('Could not reach JanitorAI. Check your connection and try again.');
    }
    if (directRes) return parseMetricsResponse(directRes, uuid, false);

    const proxyPrefix = getProxyPrefix();
    if (!proxyPrefix) throw directError;
    let res;
    try {
      res = await fetch(proxyPrefix + encodeURIComponent(apiUrl), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(25000)
      });
    } catch (e) {
      throw new Error('Could not reach JanitorAI, directly or via the CORS proxy. Check your connection and try again.');
    }
    return parseMetricsResponse(res, uuid, true);
  }

  /**
   * Turn a fetch Response into { uuid, name, messages, uniqueChats }.
   * HTTP answers are final; `viaProxy` only changes how a non-OK status
   * is worded, since the proxy masks the upstream status.
   */
  async function parseMetricsResponse(res, uuid, viaProxy) {
    if (res.status === 404) {
      throw new Error('Character not found on JanitorAI — it may be private, deleted, or the link is wrong.');
    }
    if (!res.ok) {
      if (viaProxy) {
        // The proxy masks upstream status (allorigins answers 522 for a
        // private/deleted character), so don't claim more than we know.
        throw new Error(`JanitorAI could not be read via the CORS proxy (HTTP ${res.status}). The character may be private/deleted, or the proxy is having trouble.`);
      }
      throw new Error(`JanitorAI returned HTTP ${res.status}. Try again in a bit.`);
    }
    let data;
    try {
      data = await res.json();
    } catch (e) {
      throw new Error('JanitorAI returned an unexpected response. Try again in a bit.');
    }
    if (data && data.statusCode === 404) {
      throw new Error('Character not found on JanitorAI — it may be private, deleted, or the link is wrong.');
    }
    const stats = (data && data.stats) || {};
    return {
      uuid,
      name: (data && data.name) || null,
      messages: Number(stats.message) || 0,
      uniqueChats: Number(stats.chat) || 0
    };
  }

  window.JanitorAPI = {
    API_BASE,
    DEFAULT_PROXY_PREFIX,
    extractUuid,
    fetchMetrics,
    fetchMetricsForBots,
    getProxyPrefix,
    setProxyPrefix,
    isPullDue,
    getLastPullIso,
    setLastPullNow,
    setLastPullResult,
    getLastPullResult,
    isAutoPullEnabled,
    setAutoPullEnabled
  };

  /**
   * Fetch metrics for several bots in sequence (polite: small delay between
   * calls). `bots` = [{id, name, janitorUrl}]. Resolves to an array of
   * {id, name, ok, messages?, uniqueChats?, fetchedName?, error?}.
   * One bot failing never stops the rest.
   */
  async function fetchMetricsForBots(bots, opts = {}) {
    const { onProgress = null, delayMs = 400 } = opts;
    const results = [];
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      if (typeof onProgress === 'function') {
        try { onProgress(i + 1, bots.length, b); } catch (e) { /* ignore */ }
      }
      try {
        const m = await fetchMetrics(b.janitorUrl);
        results.push({ id: b.id, name: b.name, ok: true, messages: m.messages, uniqueChats: m.uniqueChats, fetchedName: m.name });
      } catch (e) {
        results.push({ id: b.id, name: b.name, ok: false, error: (e && e.message) || 'Fetch failed.' });
      }
      if (i < bots.length - 1 && delayMs > 0) {
        await new Promise(r => setTimeout(r, delayMs));
      }
    }
    return results;
  }

  const LS_LAST_PULL = 'anansiForge.lastMetricsPull';
  const LS_AUTO_PULL = 'anansiForge.autoMetricsPull';
  const LS_LAST_RESULT = 'anansiForge.lastMetricsPullResult';

  function lsGet(k) {
    try { return window.localStorage.getItem(k); } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try { window.localStorage.setItem(k, v); } catch (e) { /* ignore */ }
  }

  function getLastPullIso() { return lsGet(LS_LAST_PULL); }
  function setLastPullNow() { lsSet(LS_LAST_PULL, new Date().toISOString()); }

  /**
   * Outcome of the most recent bulk pull ({ at, updated, failed }), kept
   * so the Metrics tab can show it durably instead of relying on a toast
   * that vanishes. Recorded on every bulk run, success or failure.
   */
  function setLastPullResult(updated, failed) {
    lsSet(LS_LAST_RESULT, JSON.stringify({ at: new Date().toISOString(), updated, failed }));
  }
  function getLastPullResult() {
    try {
      const raw = lsGet(LS_LAST_RESULT);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  /** Auto-pull defaults ON; the Metrics tab has a toggle to disable it. */
  function isAutoPullEnabled() { return lsGet(LS_AUTO_PULL) !== '0'; }
  function setAutoPullEnabled(on) { lsSet(LS_AUTO_PULL, on ? '1' : '0'); }

  /**
   * True when a daily pull is due: enabled, never pulled or last pull is at
   * least 24h ago. Pure logic — `nowMs` injectable for tests.
   */
  function isPullDue(nowMs = Date.now()) {
    if (!isAutoPullEnabled()) return false;
    const last = getLastPullIso();
    if (!last) return true;
    const t = Date.parse(last);
    if (isNaN(t)) return true;
    return (nowMs - t) >= 24 * 60 * 60 * 1000;
  }
})();
