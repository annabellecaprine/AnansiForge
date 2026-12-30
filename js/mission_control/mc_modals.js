/**
 * js/mission_control/mc_modals.js
 * Anansi Forge Mission Control - Modal Dialog Renderers & Handlers
 */

(() => {
  const getS = () => window.MissionControlState;
  const getC = () => window.MissionControlCharts;

  // #30: Link Vault modal filter state. Lives at module scope so the
  // search / sort / filters survive the full modal rebuild that the
  // Link/Unlink handlers trigger (they save, reload, and re-open the
  // modal — which used to wipe the search on every click).
  const linkVaultModalState = {
    search: '',
    sort: 'name-asc',
    category: 'all',
    universe: 'all',
    role: 'all'
  };

  async function openBotAnalyticsModal(recordId) {
    const S = getS();
    const C = getC();
    if (!S || !C) return;

    const rec = S.state.allTrackerRecords.find(r => r.id === recordId) || S.state.allComponents.find(c => c.id === recordId);
    if (!rec) return;

    const name = rec.name;
    const universe = rec.universe || (rec.tracker?.universe) || '';
    const m = rec.metrics || {};
    const prev = rec.previousMetrics || {};

    const totalMsgs = m.messages || 0;
    const totalChats = m.uniqueChats || 0;
    const mpc = totalChats > 0 ? (totalMsgs / totalChats).toFixed(2) : '—';

    const botEvents = [...(rec.lifecycleEvents || [])];
    if (!botEvents.some(e => e.type === 'private_testing' || (e.label && e.label.includes('Private')))) {
      const createTime = rec.createdAt || (rec.tracker && rec.tracker.createdAt);
      if (createTime) {
        botEvents.push({ type: 'private_testing', label: 'Private Testing', icon: '🧪', timestamp: createTime });
      }
    }
    if ((rec.visibility === 'Pre-Release' || rec.scheduledDate) && !botEvents.some(e => e.type === 'pre_release' || e.type === 'scheduled_release')) {
      const scheduledTime = rec.lifecycleEvents?.find(e => e.type === 'pre_release' || e.type === 'scheduled_release')?.timestamp || rec.createdAt || (rec.tracker && rec.tracker.createdAt);
      if (scheduledTime) {
        botEvents.push({ type: 'pre_release', label: 'Scheduled', icon: '⏰', timestamp: scheduledTime });
      }
    }
    if (!botEvents.some(e => e.type === 'public_release' || (e.label && (e.label.includes('Release') || e.label.includes('Launch'))))) {
      const releaseTime = rec.publishedDate || rec.scheduledDate;
      if (releaseTime) {
        botEvents.push({ type: 'public_release', label: 'Public Release', icon: '🚀', timestamp: releaseTime });
      }
    }
    if (rec.status === 'Archived' && !botEvents.some(e => e.type === 'archived' || (e.label && e.label.includes('Archive')))) {
      botEvents.push({ type: 'archived', label: 'Archived', icon: '📦', timestamp: rec.archivedAt || rec.updatedAt || new Date().toISOString() });
    }
    botEvents.sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));

    const dataPoints = [];
    const mpcPoints = [];
    const allSnaps = [];

    if (rec.metricSnapshots && rec.metricSnapshots.length > 0) {
      rec.metricSnapshots.forEach(s => {
        const d = new Date(s.timestamp || Date.now());
        const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        allSnaps.push({ label, messages: s.messages || 0, mpc: s.mpc || 0, timestamp: s.timestamp || d.toISOString() });
      });
    } else {
      if (prev && (prev.messages > 0 || prev.uniqueChats > 0)) {
        const prevMpc = prev.uniqueChats > 0 ? parseFloat((prev.messages / prev.uniqueChats).toFixed(2)) : 0;
        const prevDate = prev.updatedAt ? new Date(prev.updatedAt) : null;
        const prevLabel = (prevDate && !isNaN(prevDate)) ? prevDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Previous';
        allSnaps.push({ label: prevLabel, messages: prev.messages || 0, mpc: prevMpc, timestamp: prev.updatedAt || new Date().toISOString() });
      }
      if (m && (m.messages > 0 || m.uniqueChats > 0)) {
        const curMpc = totalChats > 0 ? parseFloat((totalMsgs / totalChats).toFixed(2)) : 0;
        const curDateStr = m.date ? (m.time ? `${m.date} ${m.time}` : m.date) : 'Current';
        const curDate = new Date(curDateStr);
        const curLabel = (curDate && !isNaN(curDate)) ? curDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : (m.date || 'Current');
        allSnaps.push({ label: curLabel, messages: totalMsgs, mpc: curMpc, timestamp: m.lastUpdated || (curDate && !isNaN(curDate) ? curDate.toISOString() : new Date().toISOString()) });
      }
    }

    allSnaps.forEach(s => {
      dataPoints.push({ label: s.label, value: s.messages, timestamp: s.timestamp });
      mpcPoints.push({ label: s.label, value: s.mpc, timestamp: s.timestamp });
    });

    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');

    const noLaunchDate = rec.assetType === 'release' && !rec.scheduledDate && !rec.publishedDate;
    const limitedData = allSnaps.length < 2;

    title.innerHTML = `📊 Analytics &amp; Trajectory — ${S.esc(name)}`;
    body.innerHTML = `
      <div style="display:flex; justify-space-between; align-items:center; margin-bottom:14px;">
        <div style="display:flex; gap:8px; align-items:center;">
          ${S.universeBadge(universe)}
          ${rec.priority ? S.priorityBadge(rec.priority) : ''}
          ${rec.iterationLabel ? `<span class="mc-badge mc-iteration-badge">🏷️ ${S.esc(rec.iterationLabel)}</span>` : ''}
        </div>
        <span style="font-size:0.8rem; color:var(--text-muted);">Last Snapshot: ${m.date ? m.date : 'No date set'}</span>
      </div>

      <div class="mc-kpi-grid" style="margin-bottom:18px;">
        <div class="mc-kpi-card">
          <div class="mc-kpi-icon" style="color:var(--accent);">💬</div>
          <div class="mc-kpi-body">
            <div class="mc-kpi-value">${totalMsgs.toLocaleString()}</div>
            <div class="mc-kpi-label">Total Messages</div>
          </div>
        </div>
        <div class="mc-kpi-card">
          <div class="mc-kpi-icon" style="color:var(--success);">👥</div>
          <div class="mc-kpi-body">
            <div class="mc-kpi-value">${totalChats.toLocaleString()}</div>
            <div class="mc-kpi-label">Unique Chats</div>
          </div>
        </div>
        <div class="mc-kpi-card">
          <div class="mc-kpi-icon" style="color:#f59e0b;">⭐</div>
          <div class="mc-kpi-body">
            <div class="mc-kpi-value">${(m.favorites || 0).toLocaleString()}</div>
            <div class="mc-kpi-label">Total Favorites</div>
          </div>
        </div>
        <div class="mc-kpi-card">
          <div class="mc-kpi-icon" style="color:var(--warning);">📐</div>
          <div class="mc-kpi-body">
            <div class="mc-kpi-value">${mpc}</div>
            <div class="mc-kpi-label">Avg Msg / Chat</div>
          </div>
        </div>
        <div class="mc-kpi-card">
          <div class="mc-kpi-icon" style="color:#ec4899;">💝</div>
          <div class="mc-kpi-body">
            <div class="mc-kpi-value">${totalChats > 0 ? ((m.favorites || 0) / totalChats).toFixed(3) : '—'}</div>
            <div class="mc-kpi-label">Fav / Chat</div>
          </div>
        </div>
      </div>

      ${(() => {
        const snaps = rec.metricSnapshots && rec.metricSnapshots.length > 0
          ? rec.metricSnapshots
          : (rec.previousMetrics && rec.previousMetrics.uniqueChats > 0
            ? [rec.previousMetrics, m]
            : (m.uniqueChats > 0 ? [m] : []));

        const mpcValues = snaps
          .map(s => s.uniqueChats > 0 ? parseFloat((s.messages / s.uniqueChats).toFixed(2)) : null)
          .filter(v => v !== null && v > 0);

        if (totalChats > 0 && mpcValues.length === 0) mpcValues.push(parseFloat(mpc));

        const buckets = [
          { label: '0 – 10', min: 0, max: 10, color: '#6366f1' },
          { label: '10 – 15', min: 10, max: 15, color: '#10b981' },
          { label: '15 – 20', min: 15, max: 20, color: '#f59e0b' },
          { label: '20 – 30', min: 20, max: 30, color: '#ec4899' },
          { label: '30+', min: 30, max: Infinity, color: '#ef4444' }
        ];

        const counts = buckets.map(b => mpcValues.filter(v => v >= b.min && v < b.max).length);
        const maxCount = Math.max(...counts, 1);
        const barW = 60, gap = 18, svgW = buckets.length * (barW + gap) + 20;
        const svgH = 120;
        const labelH = 20;
        const chartH = svgH - labelH - 24;

        const bars = buckets.map((b, i) => {
          const h = counts[i] > 0 ? Math.max(4, Math.round((counts[i] / maxCount) * chartH)) : 2;
          const x = 10 + i * (barW + gap);
          const y = svgH - labelH - h;
          return `
            <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="${b.color}" opacity="0.85"/>
            ${counts[i] > 0 ? `<text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" font-size="11" fill="#e2e8f0">${counts[i]}</text>` : ''}
            <text x="${x + barW / 2}" y="${svgH - 4}" text-anchor="middle" font-size="10" fill="#94a3b8">${b.label}</text>
          `;
        }).join('');

        return mpcValues.length > 0 ? `
        <div class="mc-overview-panel" style="margin-bottom:14px;">
          <h4 class="mc-panel-title" style="margin-bottom:8px;">📊 MpC Distribution by Snapshot</h4>
          <p style="font-size:0.78rem; color:var(--text-muted); margin:0 0 10px;">How often this bot's Msg/Chat ratio fell into each range across recorded snapshots.</p>
          <svg width="100%" viewBox="0 0 ${svgW} ${svgH}" style="overflow:visible; max-width:520px; display:block; margin:0 auto;">
            ${bars}
          </svg>
          ${mpcValues.length < 3 ? '<p style="text-align:center; font-size:0.78rem; color:var(--text-muted); margin-top:4px;">⚠️ Record more snapshots over time for a meaningful distribution.</p>' : ''}
        </div>` : '';
      })()}

      ${noLaunchDate ? `
      <div style="background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.4); border-radius:8px; padding:12px 16px; margin-bottom:14px; color:var(--warning); font-size:0.85rem;">
        📅 <strong>No Live / Launch Date set.</strong> Open the edit modal and set a <em>Live / Launch Date</em> to anchor the growth timeline.
      </div>` : ''}

      <div class="mc-overview-panel" style="margin-bottom:14px;">
        <h4 class="mc-panel-title" style="margin-bottom:8px;">📈 Messages Growth Trajectory</h4>
        ${C.wrapChart(C.renderSVGLineChart(dataPoints, 520, 180, '#6366f1', botEvents), '📈 Messages Growth Trajectory')}
        ${limitedData ? `<p style="text-align:center; font-size:0.78rem; color:var(--text-muted); margin-top:6px;">⚠️ Limited Data Available — update snapshots over time to build the trajectory</p>` : ''}
      </div>

      <div class="mc-overview-panel">
        <h4 class="mc-panel-title" style="margin-bottom:8px;">🎯 MpC Engagement Trajectory (Msg / Chat)</h4>
        ${C.wrapChart(C.renderSVGLineChart(mpcPoints, 520, 180, '#10b981', botEvents), '🎯 MpC Engagement Trajectory (Msg / Chat)')}
        ${limitedData ? `<p style="text-align:center; font-size:0.78rem; color:var(--text-muted); margin-top:6px;">⚠️ Limited Data Available — update snapshots over time to build the trajectory</p>` : ''}
      </div>

      <div style="margin-top:16px; text-align:right;">
        <button type="button" class="mc-btn mc-btn-primary" onclick="document.getElementById('mc-modal-overlay').classList.add('hidden')">Close Analytics</button>
      </div>
    `;

    modal.classList.remove('hidden');
  }

  function openQuickMetricsModal(botId) {
    const S = getS();
    if (!S) return;

    const releases = S.state.allTrackerRecords.filter(r => r.assetType === 'release');
    if (releases.length === 0) {
      if (typeof showToast === 'function') showToast('No release bots found to record metrics for.', 'warning');
      return;
    }

    let bot = releases.find(r => r.id === botId) || releases.find(r => r.status !== 'Archived') || releases[0];

    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');

    title.innerHTML = `⚡ Record Metric Snapshot`;

    const renderModalBody = (targetBot) => {
      bot = targetBot;
      const last = bot.metrics || {};

      body.innerHTML = `
        <div class="form-group" style="margin-bottom:14px;">
          <label style="font-size:0.8rem; color:var(--text-secondary); margin-bottom:4px; display:block;">Select Bot / Release</label>
          <select id="mc-snap-bot-select" class="mc-modal-input" style="width:100%;">
            ${releases.map(r => `<option value="${S.esc(r.id)}" ${r.id === bot.id ? 'selected' : ''}>${S.esc(r.name)}${r.status === 'Archived' ? ' [Archived]' : ''}${r.universe ? ` (${S.esc(r.universe)})` : ''}</option>`).join('')}
          </select>
        </div>
        <div style="margin-bottom:12px; font-size:0.85rem; color:var(--text-secondary);">
          Metric updates create an immutable, append-only performance snapshot with an automatic timestamp.
        </div>
        <div style="display:flex; align-items:center; gap:10px; margin-bottom:4px;">
          <button type="button" class="mc-btn mc-btn-secondary" id="mc-btn-fetch-janitor" style="white-space:nowrap;">🔄 Fetch from JanitorAI</button>
          <span id="mc-janitor-status" style="font-size:0.8rem; color:var(--text-secondary);"></span>
        </div>
        <div style="font-size:0.75rem; color:var(--text-secondary); opacity:0.8; margin-bottom:12px;">
          Fills Messages + Unique Chats from the bot's JanitorAI page (uses the publish URL saved on the release record). Favorites need a JanitorAI login, so enter those by hand.
        </div>
        <div class="mc-form-row" style="display:grid; grid-template-columns: 1fr 1fr 1fr; gap:12px; margin-bottom:16px;">
          <div class="form-group"><label>Messages</label>
            <input type="number" id="mc-snap-msgs" value="${last.messages || 0}" class="mc-modal-input" min="0">
          </div>
          <div class="form-group"><label>Unique Chats</label>
            <input type="number" id="mc-snap-chats" value="${last.uniqueChats || 0}" class="mc-modal-input" min="0">
          </div>
          <div class="form-group"><label>Favorites</label>
            <input type="number" id="mc-snap-favs" value="${last.favorites || 0}" class="mc-modal-input" min="0">
          </div>
        </div>
        <div style="padding:10px; background:var(--bg-secondary); border-radius:6px; font-size:0.8rem; margin-bottom:16px;">
          <div><strong>Live Derived Preview:</strong></div>
          <div id="mc-snap-preview" style="display:flex; gap:16px; margin-top:6px; color:var(--accent);">
            <span>MpC: <strong id="mc-prev-mpc">—</strong></span>
            <span>Fav / Chat: <strong id="mc-prev-favchat">—</strong></span>
            <span>Fav / 100 Msg: <strong id="mc-prev-favmsg">—</strong></span>
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button class="mc-btn mc-btn-secondary" onclick="document.getElementById('mc-modal-overlay').classList.add('hidden')">Cancel</button>
          <button class="mc-btn mc-btn-primary" id="mc-btn-submit-snapshot" data-bot-id="${S.esc(bot.id)}">📈 Record Snapshot</button>
        </div>
      `;

      const updatePreview = () => {
        const msgs = parseInt(document.getElementById('mc-snap-msgs')?.value) || 0;
        const chats = parseInt(document.getElementById('mc-snap-chats')?.value) || 0;
        const favs = parseInt(document.getElementById('mc-snap-favs')?.value) || 0;

        const calc = window.MissionControlMath ? window.MissionControlMath.calculateSnapshotMetrics(msgs, chats, favs) : null;
        if (calc) {
          document.getElementById('mc-prev-mpc').textContent = calc.mpc;
          document.getElementById('mc-prev-favchat').textContent = calc.favPerChat;
          document.getElementById('mc-prev-favmsg').textContent = calc.favPer100Msg;
        }
      };

      document.getElementById('mc-snap-bot-select')?.addEventListener('change', (e) => {
        const selected = releases.find(r => r.id === e.target.value);
        if (selected) renderModalBody(selected);
      });

      document.getElementById('mc-snap-msgs')?.addEventListener('input', updatePreview);
      document.getElementById('mc-snap-chats')?.addEventListener('input', updatePreview);
      document.getElementById('mc-snap-favs')?.addEventListener('input', updatePreview);

      document.getElementById('mc-btn-fetch-janitor')?.addEventListener('click', async () => {
        const btn = document.getElementById('mc-btn-fetch-janitor');
        const statusEl = document.getElementById('mc-janitor-status');
        const setStatus = (msg, color) => {
          if (statusEl) { statusEl.textContent = msg; statusEl.style.color = color || ''; }
        };
        if (!window.JanitorAPI) {
          setStatus('⚠ Metrics module did not load. Refresh the page and try again.', 'var(--error, #f87171)');
          return;
        }
        if (!bot.janitorUrl) {
          setStatus('⚠ No publish link on this bot — add it via the ✏️ Edit Record button.', 'var(--error, #f87171)');
          return;
        }
        btn.disabled = true;
        setStatus('Fetching from JanitorAI…', 'var(--text-secondary)');
        try {
          const m = await window.JanitorAPI.fetchMetrics(bot.janitorUrl);
          const msgsEl = document.getElementById('mc-snap-msgs');
          const chatsEl = document.getElementById('mc-snap-chats');
          if (msgsEl) msgsEl.value = m.messages;
          if (chatsEl) chatsEl.value = m.uniqueChats;
          updatePreview();
          setStatus(`✓ ${m.messages.toLocaleString()} messages · ${m.uniqueChats.toLocaleString()} chats${m.name ? ` — ${m.name}` : ''}`, 'var(--success, #22c55e)');
        } catch (e) {
          setStatus(`⚠ ${e && e.message ? e.message : 'Fetch failed.'}`, 'var(--error, #f87171)');
        } finally {
          btn.disabled = false;
        }
      });

      updatePreview();
    };

    renderModalBody(bot);
    modal.classList.remove('hidden');
  }

  async function submitMetricSnapshot(botId) {
    const msgs = parseInt(document.getElementById('mc-snap-msgs')?.value) || 0;
    const chats = parseInt(document.getElementById('mc-snap-chats')?.value) || 0;
    const favs = parseInt(document.getElementById('mc-snap-favs')?.value) || 0;

    const rec = await recordMetricSnapshot(botId, { messages: msgs, uniqueChats: chats, favorites: favs });
    if (!rec) return;

    const S = getS();
    await S.loadAll();
    if (window.MissionControl && window.MissionControl.renderCurrentTab) {
      await window.MissionControl.renderCurrentTab();
    }
    document.getElementById('mc-modal-overlay')?.classList.add('hidden');
    if (typeof showToast === 'function') showToast(`Metric snapshot recorded for ${rec.bot.name}!`, 'success');
  }

  /**
   * Record one metric snapshot for a bot. Shared by the manual snapshot modal
   * and the bulk "Run Metrics" update. Appends to metricSnapshots, updates
   * bot.metrics, persists, and logs activity. Does NOT reload state or
   * re-render — the caller does that once (bulk records many).
   * Returns {bot, calc} or null when the bot is not found.
   */
  async function recordMetricSnapshot(botId, vals) {
    const S = getS();
    if (!S) return null;

    const bot = S.state.allTrackerRecords.find(r => r.id === botId);
    if (!bot) return null;

    const msgs = Math.max(0, parseInt(vals.messages) || 0);
    const chats = Math.max(0, parseInt(vals.uniqueChats) || 0);
    const favs = Math.max(0, parseInt(vals.favorites) || 0);

    const prevSnap = (bot.metricSnapshots && bot.metricSnapshots.length > 0)
      ? bot.metricSnapshots[bot.metricSnapshots.length - 1]
      : null;

    const now = new Date();
    const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

    const calc = window.MissionControlMath ? window.MissionControlMath.calculateSnapshotMetrics(msgs, chats, favs, prevSnap) : {
      messages: msgs, chats, favorites: favs, mpc: chats > 0 ? parseFloat((msgs / chats).toFixed(2)) : 0, timestamp: now.toISOString()
    };
    calc.date = dateStr;
    calc.time = timeStr;

    bot.metricSnapshots = bot.metricSnapshots || [];
    bot.metricSnapshots.push(calc);

    bot.previousMetrics = bot.metrics ? { ...bot.metrics } : null;
    bot.metrics = {
      messages: msgs,
      uniqueChats: chats,
      favorites: favs,
      msgPerChat: calc.mpc,
      date: dateStr,
      time: timeStr,
      lastUpdated: now.toISOString()
    };
    bot.latestSnapshotReference = now.toISOString();

    await window.ForgeDB.saveTrackerRecord(bot);

    if (window.AnansiEvents) {
      await window.AnansiEvents.logActivity('Metrics Updated', 'bot', bot.id, `Recorded snapshot: ${msgs} msgs, ${chats} chats, ${favs} favs`);
    }

    return { bot, calc };
  }

  let bulkMetricsRunning = false;

  /**
   * "Run Metrics": fetch fresh numbers for every non-archived release that has
   * a JanitorAI publish URL, and record a snapshot for each. Favorites are
   * carried forward from the previous snapshot (the fetch only covers messages
   * + chats; favorites stay a manual entry). One bot failing never stops the
   * rest. `silent` suppresses the no-bots-configured notice (used by the
   * daily auto-pull).
   * Returns {updated, failed, total}.
   */
  async function runBulkMetricsUpdate({ silent = false } = {}) {
    const S = getS();
    if (!S) return { updated: 0, failed: [], total: 0 };
    if (bulkMetricsRunning) return { updated: 0, failed: [], total: 0 };
    if (!window.JanitorAPI) {
      if (!silent && typeof showToast === 'function') showToast('Metrics module did not load. Refresh the page.', 'error');
      return { updated: 0, failed: [], total: 0 };
    }

    const bots = S.state.allTrackerRecords.filter(r =>
      r.assetType === 'release' && r.status !== 'Archived' && r.janitorUrl);
    if (bots.length === 0) {
      if (!silent && typeof showToast === 'function') {
        showToast('No release bots have a JanitorAI publish URL yet — add one via ✏️ Edit Record.', 'warning');
      }
      return { updated: 0, failed: [], total: 0 };
    }

    bulkMetricsRunning = true;
    const statusEl = document.getElementById('mc-bulk-metrics-status');
    const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };
    let updated = 0;
    const failed = [];
    try {
      const results = await window.JanitorAPI.fetchMetricsForBots(bots, {
        onProgress: (i, n, b) => setStatus(`Fetching ${i}/${n} — ${b.name}…`)
      });
      for (const res of results) {
        if (!res.ok) { failed.push(res); continue; }
        const bot = S.state.allTrackerRecords.find(r => r.id === res.id);
        const favs = (bot && bot.metrics && bot.metrics.favorites) || 0;
        const rec = await recordMetricSnapshot(res.id, {
          messages: res.messages, uniqueChats: res.uniqueChats, favorites: favs
        });
        if (rec) updated++;
        else failed.push({ ...res, ok: false, error: 'Bot record not found.' });
      }
      // Only stamp the daily-pull clock when something actually updated.
      // Stamping on total failure (the old behavior) hid a broken fetch
      // for weeks: each day's auto-pull failed, stamped, and waited 24h.
      if (updated > 0) window.JanitorAPI.setLastPullNow();
      window.JanitorAPI.setLastPullResult(updated, failed.length);
    } finally {
      bulkMetricsRunning = false;
    }

    setStatus('');
    await S.loadAll();
    if (window.MissionControl && window.MissionControl.renderCurrentTab) {
      await window.MissionControl.renderCurrentTab();
    }

    // The daily auto-pull reports its own toast; don't double up.
    if (!silent && typeof showToast === 'function') {
      if (failed.length === 0) {
        showToast(`📊 Metrics updated for ${updated} bot${updated === 1 ? '' : 's'}.`, 'success', 8000);
      } else {
        // Sticky: a partial/total failure must not pop and vanish unread.
        showToast(`📊 Metrics updated for ${updated}; ${failed.length} failed (${failed.map(f => f.name).join(', ')}). Click to dismiss.`, 'warning', 0);
      }
    }
    return { updated, failed, total: bots.length };
  }

  let dailyPullFiredThisSession = false;

  /**
   * Daily auto-pull: if enabled and no pull in the last 24h, run the bulk
   * update once. Fire-and-forget safe — guarded against re-entry and double
   * runs within a session. Called after the Metrics tab renders.
   */
  function maybeDailyMetricsPull() {
    if (dailyPullFiredThisSession) return;
    if (!window.JanitorAPI || !window.JanitorAPI.isPullDue()) return;
    dailyPullFiredThisSession = true;
    runBulkMetricsUpdate({ silent: true }).then(res => {
      if (res.total === 0 || (res.updated === 0 && res.failed.length === 0)) return;
      if (typeof showToast === 'function') {
        if (res.failed.length) {
          showToast(`☀️ Daily metrics pull: ${res.updated} bot${res.updated === 1 ? '' : 's'} updated, ${res.failed.length} failed. Click to dismiss.`, 'warning', 0);
        } else {
          showToast(`☀️ Daily metrics pull: ${res.updated} bot${res.updated === 1 ? '' : 's'} updated.`, 'info', 8000);
        }
      }
    }).catch(e => console.error('Daily metrics pull failed:', e));
  }

  function openStoryHubModal(storyId) {
    const S = getS();
    if (!S) return;

    const story = S.state.allTrackerRecords.find(r => r.id === storyId);
    if (!story) return;

    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');

    title.innerHTML = `📖 Story Hub: ${S.esc(story.name)}`;

    const linkedIds = story.linkedVaultIds || [];
    const linkedComps = [];
    const missingIds = [];

    linkedIds.forEach(id => {
      const c = S.state.compMap.get(id);
      if (c) linkedComps.push(c);
      else missingIds.push(id);
    });

    const storyStubs = window.AnansiStubCarryover?.storyStubAssets
      ? window.AnansiStubCarryover.storyStubAssets(S.state.allTrackerRecords, S.state.allComponents, story.id)
      : [];
    const openStoryStubs = storyStubs.filter(stub => stub.status === 'open');
    const builtUnlinkedStubs = storyStubs.filter(stub =>
      stub.status === 'built' && stub.promotedToVaultId && !linkedIds.includes(stub.promotedToVaultId)
    );
    const relatedAssetCount = linkedIds.length + openStoryStubs.length + builtUnlinkedStubs.length;
    const stubCategoryLabels = {
      character: 'Character', companion: 'Companion', scenario: 'Scenario', bio: 'Bio',
      initial_message: 'Initial Message', organization: 'Organization',
      institution: 'Institution / Location', ensemble: 'Ensemble'
    };

    const chars = linkedComps.filter(c => c.category === 'character');
    const scenarios = linkedComps.filter(c => c.category === 'scenario');
    const bios = linkedComps.filter(c => c.category === 'bio');
    const initMsgs = linkedComps.filter(c => c.category === 'initial_message');

    const releases = S.state.allTrackerRecords.filter(r =>
      r.assetType === 'release' && r.status !== 'Archived' && (r.sourceStoryId === story.id || (story.releaseIds || []).includes(r.id))
    );

    const totalMsgs = releases.reduce((s, r) => s + (r.metrics?.messages || 0), 0);
    const totalChats = releases.reduce((s, r) => s + (r.metrics?.uniqueChats || 0), 0);
    const avgMPC = totalChats > 0 ? (totalMsgs / totalChats).toFixed(2) : '—';

    body.innerHTML = `
      <div class="mc-hub-header">
        <div class="mc-hub-header-meta">
          ${S.storyStatusBadge(story.status)}
          ${S.universeBadge(story.universe)}
          ${S.priorityBadge(story.priority)}
          ${story.project ? `<span class="mc-linked-proj-tag">📁 ${S.esc(story.project)}</span>` : ''}
        </div>
        <div class="mc-hub-header-actions" style="margin-top:10px; display:flex; gap:8px;">
          <button class="mc-btn mc-btn-primary mc-spawn-release" data-story-id="${S.esc(story.id)}">🚀 Spawn New Release</button>
          <button class="mc-btn mc-btn-accent mc-create-project-from-story" data-story-id="${S.esc(story.id)}">🤖 Create Project</button>
          <button class="mc-btn mc-btn-ghost mc-edit-record" data-record-id="${story.id}">✏️ Edit Metadata</button>
          <button class="mc-btn mc-btn-primary mc-add-story-stub" data-story-id="${S.esc(story.id)}" data-story-title="${S.esc(story.name)}">💡 + Concept</button>
          <button class="mc-btn mc-btn-secondary mc-export-story-brief" data-story-id="${S.esc(story.id)}">📄 Export Brief</button>
          <button class="mc-btn mc-btn-secondary mc-ensemble-story" data-story-id="${S.esc(story.id)}" ${linkedIds.length === 0 ? 'disabled title="No linked assets yet — link some in Manage Linked Vault Assets first."' : ''}>🎭 Ensemble: this Story (${linkedIds.length})</button>
        </div>
        ${linkedIds.length === 0 ? `<div style="margin-top:6px; font-size:0.76rem; color:var(--text-muted);">Ensemble is disabled — no linked assets yet. Link some in "Manage Linked Vault Assets" first.</div>` : ''}
      </div>

      ${story.notes ? `<div class="mc-hub-notes" style="margin-top:12px; font-size:0.85rem; background:var(--bg-secondary); padding:10px; border-radius:6px; color:var(--text-secondary); white-space:pre-wrap;">${S.esc(story.notes)}</div>` : ''}

      <hr class="mc-modal-divider">

      <div class="mc-hub-section">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h4 class="mc-modal-section-label" style="margin:0;">🔗 Related Assets (${relatedAssetCount})</h4>
          <button type="button" class="mc-btn mc-btn-secondary mc-btn-sm mc-open-link-vault-modal" data-story-id="${S.esc(story.id)}">🔗 Manage Linked Vault Assets</button>
        </div>

        ${missingIds.length > 0 ? `
        <div class="mc-hub-missing-banner" style="margin-bottom:10px; padding:8px 12px; background:rgba(239, 68, 68, 0.15); border:1px solid rgba(239, 68, 68, 0.35); border-radius:6px; color:#fca5a5; font-size:0.8rem; display:flex; justify-content:space-between; align-items:center;">
          <span>⚠️ Warning: ${missingIds.length} linked Vault asset(s) no longer exist in the vault.</span>
          <button class="mc-hub-clean-missing mc-btn mc-btn-ghost mc-btn-sm" data-story-id="${S.esc(story.id)}" style="color:#fca5a5; border-color:rgba(239,68,68,0.4);">Clean References</button>
        </div>` : ''}
        <div class="mc-hub-assets-grid">
          <div class="mc-hub-asset-group">
            <span class="mc-hub-group-title">👤 Characters (${chars.length})</span>
            ${chars.length === 0 ? '<span class="mc-empty-stub">None linked</span>' : chars.map(c => `
              <div class="mc-hub-asset-chip">
                <span>✓ ${S.esc(c.name)} ${linkedIds.filter(id => id === c.id).length > 1 ? `<span class="mc-badge" style="background:rgba(16,185,129,0.2); color:#10b981;">x${linkedIds.filter(id => id === c.id).length}</span>` : ''}</span>
                <button class="mc-hub-unlink-asset" data-story-id="${S.esc(story.id)}" data-comp-id="${S.esc(c.id)}" title="Unlink one instance">&times;</button>
              </div>`).join('')}
          </div>

          <div class="mc-hub-asset-group">
            <span class="mc-hub-group-title">🎭 Scenarios (${scenarios.length})</span>
            ${scenarios.length === 0 ? '<span class="mc-empty-stub">None linked</span>' : scenarios.map(c => `
              <div class="mc-hub-asset-chip">
                <span>✓ ${S.esc(c.name)}</span>
                <button class="mc-hub-unlink-asset" data-story-id="${S.esc(story.id)}" data-comp-id="${S.esc(c.id)}" title="Unlink">&times;</button>
              </div>`).join('')}
          </div>

          <div class="mc-hub-asset-group">
            <span class="mc-hub-group-title">📋 Bios (${bios.length})</span>
            ${bios.length === 0 ? '<span class="mc-empty-stub">None linked</span>' : bios.map(c => `
              <div class="mc-hub-asset-chip">
                <span>✓ ${S.esc(c.name)}</span>
                <button class="mc-hub-unlink-asset" data-story-id="${S.esc(story.id)}" data-comp-id="${S.esc(c.id)}" title="Unlink">&times;</button>
              </div>`).join('')}
          </div>

          <div class="mc-hub-asset-group">
            <span class="mc-hub-group-title">💬 Initial Msgs (${initMsgs.length})</span>
            ${initMsgs.length === 0 ? '<span class="mc-empty-stub">None linked</span>' : initMsgs.map(c => `
              <div class="mc-hub-asset-chip">
                <span>✓ ${S.esc(c.name)}</span>
                <button class="mc-hub-unlink-asset" data-story-id="${S.esc(story.id)}" data-comp-id="${S.esc(c.id)}" title="Unlink">&times;</button>
              </div>`).join('')}
          </div>
          <div class="mc-hub-asset-group">
            <span class="mc-hub-group-title">💡 Stubs (${storyStubs.length})</span>
            ${storyStubs.length === 0 ? '<span class="mc-empty-stub">None ordered</span>' : storyStubs.map(stub => {
              const category = stubCategoryLabels[stub.intendedCategory] || stub.intendedCategory || 'Asset';
              const task = stub.task ? ` · ${S.esc(stub.task)}` : '';
              if (stub.status === 'built' && stub.promotedToVaultId) {
                const builtName = stub.componentName || stub.name;
                const builtCategory = stubCategoryLabels[stub.componentCategory] || stub.componentCategory || category;
                return `<button type="button" class="mc-hub-asset-chip" data-vault-id="${S.esc(stub.promotedToVaultId)}" title="Built from stub ${S.esc(stub.id)} — open Vault object" style="width:100%; text-align:left; cursor:pointer; font:inherit;">✓ ${S.esc(builtName)} → Vault ${S.esc(builtCategory)}${task}</button>`;
              }
              return `<button type="button" class="mc-hub-asset-chip mc-open-stub-detail" data-stub-id="${S.esc(stub.id)}" title="Open stub ${S.esc(stub.id)}${stub.notes ? ` — ${S.esc(stub.notes)}` : ''}" style="width:100%; text-align:left; cursor:pointer; font:inherit; background:rgba(245,158,11,0.10); border-color:rgba(245,158,11,0.35); color:#fcd34d;">💡 ${S.esc(stub.name)} · ${S.esc(category)}${task} · Open</button>`;
            }).join('')}
          </div>
        </div>
      </div>

      <hr class="mc-modal-divider">

      <div class="mc-hub-section">
        <h4 class="mc-modal-section-label">🚀 Spawned Releases (${releases.length})</h4>
        ${releases.length === 0 ? '<p class="mc-empty-state">No releases spawned yet. Click "Spawn New Release" above to start building towards Launch.</p>' : `
          <div class="mc-hub-releases-list">
            ${releases.map(r => {
      const readiness = S.calcReadinessForRecord(r);
      return `<div class="mc-hub-release-row">
                <div style="flex:1;">
                  <strong>${S.esc(r.name)}</strong>
                  ${S.releaseSourceBadge(r.releaseSource)}
                  <span style="font-size:0.75rem; color:var(--text-muted); margin-left:8px;">${S.readinessPct(readiness)} ready</span>
                </div>
                ${r.projectId ? `
                  <button class="mc-action-btn mc-open-assembler" data-project-id="${S.esc(r.projectId)}">✏️ Assembler</button>
                  <button class="mc-action-btn mc-open-sandbox" data-project-id="${S.esc(r.projectId)}">🧪 Playtest</button>
                ` : ''}
              </div>`;
    }).join('')}
          </div>`}
      </div>

      ${totalMsgs > 0 || totalChats > 0 ? `
      <hr class="mc-modal-divider">
      <div class="mc-hub-section">
        <h4 class="mc-modal-section-label">📈 Aggregated Performance Metrics</h4>
        <div style="display:flex; gap:16px; margin-top:8px;">
          <div class="mc-kpi-subcard"><strong>${totalChats}</strong> unique chats</div>
          <div class="mc-kpi-subcard"><strong>${totalMsgs}</strong> messages</div>
          <div class="mc-kpi-subcard"><strong>${avgMPC}</strong> msg/chat avg</div>
        </div>
      </div>` : ''}
    `;

    modal.classList.remove('hidden');
  }

  function openLinkVaultModal(storyId) {
    const S = getS();
    if (!S) return;

    const story = S.state.allTrackerRecords.find(r => r.id === storyId);
    if (!story) return;

    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');

    title.innerHTML = `🔗 Manage Linked Vault Assets: ${S.esc(story.name)}`;

    const linkedIds = new Set(story.linkedVaultIds || []);
    const comps = S.state.allComponents || [];
    const st = linkVaultModalState;

    const categoryGroups = {
      character: { label: '👤 Characters', items: [] },
      scenario: { label: '🎭 Scenarios', items: [] },
      bio: { label: '📋 Bios', items: [] },
      initial_message: { label: '💬 Initial Messages', items: [] },
      organization: { label: '🏢 Organizations', items: [] },
      institution: { label: '🏛 Institutions / Locations', items: [] },
      ensemble: { label: '👥 Ensembles', items: [] }
    };

    comps.forEach(c => {
      const cat = c.category || 'character';
      if (!categoryGroups[cat]) {
        categoryGroups[cat] = { label: cat, items: [] };
      }
      categoryGroups[cat].items.push(c);
    });

    // #30: sort within each group (by name at minimum).
    const sortItems = (items) => {
      const sorted = [...items];
      if (st.sort === 'name-desc') sorted.sort((a, b) => b.name.localeCompare(a.name));
      else if (st.sort === 'modified-desc') sorted.sort((a, b) => new Date(b.modifiedAt || 0) - new Date(a.modifiedAt || 0));
      else sorted.sort((a, b) => a.name.localeCompare(b.name));
      return sorted;
    };

    const roleOptions = ['', 'Hero', 'Villain', 'AntiHero', 'Support', 'Other'];

    body.innerHTML = `
      <div style="margin-bottom:12px; display:flex; flex-direction:column; gap:8px;">
        <input type="search" id="mc-link-vault-search" name="link-vault-search" class="mc-search" placeholder="Search Vault components to link..." style="width:100%;" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true" value="${S.esc(st.search)}">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <select id="mc-link-vault-sort" class="mc-filter-select" title="Sort">
            <option value="name-asc" ${st.sort === 'name-asc' ? 'selected' : ''}>Name (A – Z)</option>
            <option value="name-desc" ${st.sort === 'name-desc' ? 'selected' : ''}>Name (Z – A)</option>
            <option value="modified-desc" ${st.sort === 'modified-desc' ? 'selected' : ''}>Recently Modified</option>
          </select>
          <select id="mc-link-vault-category" class="mc-filter-select" title="Filter by category">
            <option value="all">All Categories</option>
            ${Object.keys(categoryGroups).map(k => `<option value="${S.esc(k)}" ${st.category === k ? 'selected' : ''}>${S.esc(categoryGroups[k].label)}</option>`).join('')}
          </select>
          <select id="mc-link-vault-universe" class="mc-filter-select" title="Filter by universe">
            ${S.universeFilterOptionsHTML(st.universe)}
          </select>
          <select id="mc-link-vault-role" class="mc-filter-select" title="Filter by role">
            <option value="all">All Roles</option>
            ${roleOptions.filter(Boolean).map(r => `<option value="${r}" ${st.role === r ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </div>
      </div>
      <div id="mc-link-vault-list" style="max-height:420px; overflow-y:auto; display:flex; flex-direction:column; gap:16px;">
        ${Object.keys(categoryGroups).map(catKey => {
      const group = categoryGroups[catKey];
      if (!group.items.length) return '';
      const items = sortItems(group.items);
      return `
            <div class="mc-vault-link-group" data-category="${S.esc(catKey)}">
              <h4 class="mc-vault-link-group-header" data-label="${S.esc(group.label)}" data-total="${group.items.length}" style="margin:0 0 8px 0; font-size:0.9rem; color:var(--accent);">${group.label} (${group.items.length})</h4>
              <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap:8px;">
                ${items.map(c => {
        const isLinked = linkedIds.has(c.id);
        const uni = c.tracker?.universe || c.universe || '';
        const role = c.tracker?.role || '';
        return `
                    <div class="mc-vault-link-card" data-name="${S.esc(c.name).toLowerCase()}" data-universe="${S.esc(String(uni)).toLowerCase()}" data-role="${S.esc(String(role)).toLowerCase()}" data-category="${S.esc(catKey)}" style="padding:8px 12px; background:var(--bg-secondary); border:1px solid ${isLinked ? 'var(--accent)' : 'var(--border-color)'}; border-radius:6px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                      <span style="font-size:0.85rem; font-weight:500; min-width:0;">
                        <span style="display:block; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;" title="${S.esc(c.name)}">${S.esc(c.name)}</span>
                        <span style="display:flex; gap:4px; margin-top:3px; flex-wrap:wrap;">
                          ${uni ? S.universeBadge(uni) : ''}
                          ${role ? S.roleBadge(role) : ''}
                        </span>
                      </span>
                      <button class="mc-btn mc-btn-sm ${isLinked ? 'mc-btn-danger mc-unlink-vault-item' : 'mc-btn-primary mc-link-vault-item'}" data-story-id="${S.esc(story.id)}" data-comp-id="${S.esc(c.id)}">
                        ${isLinked ? '✓ Unlink' : '+ Link'}
                      </button>
                    </div>
                  `;
      }).join('')}
              </div>
            </div>
          `;
    }).join('')}
      </div>
      <div style="margin-top:16px; display:flex; justify-content:flex-end;">
        <button class="mc-btn mc-btn-secondary" id="mc-btn-return-hub-link">← Return to Story Hub</button>
      </div>
    `;

    modal.classList.remove('hidden');

    // "Return to Story Hub" — wired by id so the story id never goes through
    // an inline onclick JS string (entity-escaping can't protect that context).
    document.getElementById('mc-btn-return-hub-link')?.addEventListener('click', () => openStoryHubModal(story.id));
    // #30: one filter pass over search + category + universe + role.
    // Re-applied on every input/change and once after render, so the
    // restored state (search included) actually takes effect — and so
    // groups with no visible cards hide instead of showing an empty
    // "Characters (62)" header.
    const applyLinkVaultFilters = () => {
      const q = (st.search || '').toLowerCase();
      const cards = document.querySelectorAll('.mc-vault-link-card');
      cards.forEach(card => {
        const haystack = `${card.dataset.name || ''} ${card.dataset.universe || ''} ${card.dataset.role || ''}`;
        const matchesSearch = !q || haystack.includes(q);
        const matchesCategory = st.category === 'all' || card.dataset.category === st.category;
        const matchesUniverse = st.universe === 'all' || S.isMatchingUniverse(card.dataset.universe, st.universe);
        const matchesRole = st.role === 'all' || (card.dataset.role || '') === st.role.toLowerCase();
        card.style.display = (matchesSearch && matchesCategory && matchesUniverse && matchesRole) ? 'flex' : 'none';
      });
      document.querySelectorAll('.mc-vault-link-group').forEach(group => {
        const visible = [...group.querySelectorAll('.mc-vault-link-card')].filter(c => c.style.display !== 'none').length;
        const header = group.querySelector('.mc-vault-link-group-header');
        const total = header ? Number(header.dataset.total || 0) : 0;
        group.style.display = visible === 0 ? 'none' : '';
        if (header) header.textContent = `${header.dataset.label} (${visible}${visible === total ? '' : ` of ${total}`})`;
      });
    };

    const searchInput = document.getElementById('mc-link-vault-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        st.search = e.target.value;
        applyLinkVaultFilters();
      });
    }
    const sortSelect = document.getElementById('mc-link-vault-sort');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        st.sort = e.target.value;
        // Sort needs a re-render (group order), state survives it.
        openLinkVaultModal(storyId);
      });
    }
    const categorySelect = document.getElementById('mc-link-vault-category');
    if (categorySelect) {
      categorySelect.addEventListener('change', (e) => {
        st.category = e.target.value;
        applyLinkVaultFilters();
      });
    }
    const universeSelect = document.getElementById('mc-link-vault-universe');
    if (universeSelect) {
      universeSelect.addEventListener('change', (e) => {
        st.universe = e.target.value;
        applyLinkVaultFilters();
      });
    }
    const roleSelect = document.getElementById('mc-link-vault-role');
    if (roleSelect) {
      roleSelect.addEventListener('change', (e) => {
        st.role = e.target.value;
        applyLinkVaultFilters();
      });
    }

    applyLinkVaultFilters();
  }

  function openRecordModal(rec, assetType) {
    const S = getS();
    if (!S) return;
    const isNew = !rec;
    const r = rec || { assetType, name: '', universe: '', project: '', priority: null, tags: [], notes: '', linkedVaultIds: [], pipeline: window.ForgeDB.defaultTrackerPipeline(assetType) };
    S.state.editingRecord = r;

    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');

    title.textContent = isNew ? `New ${assetType === 'story' ? 'Story' : 'Release'}` : `Edit: ${r.name}`;
    body.innerHTML = `
      <div class="form-group"><label>Name</label>
        <input type="text" id="mc-rec-name" value="${S.esc(r.name)}" placeholder="Name…" class="mc-modal-input" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </div>
      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group"><label>Universe</label>
          <select id="mc-rec-universe" class="mc-modal-input">
            ${S.universeSelectOptionsHTML(r.universe, '—')}
          </select>
        </div>
        <div class="form-group"><label>Priority</label>
          <select id="mc-rec-priority" class="mc-modal-input">
            <option value="">—</option>
            ${['P1', 'P2', 'P3', 'P4'].map(p => `<option value="${p}" ${r.priority === p ? 'selected' : ''}>${p}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group"><label>Project / Group</label>
        <input type="text" id="mc-rec-project" value="${S.esc(r.project || '')}" class="mc-modal-input" placeholder="e.g. Young Justice" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </div>
      <div class="form-group"><label>Tags (comma separated)</label>
        <input type="text" id="mc-rec-tags" value="${S.esc((r.tags || []).join(', '))}" class="mc-modal-input" placeholder="e.g. hero, DC, tested" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </div>
      <div class="form-group"><label>Notes</label>
        <textarea id="mc-rec-notes" class="mc-modal-input" rows="3">${S.esc(r.notes || '')}</textarea>
      </div>
      ${assetType === 'story' ? `
      <div class="form-group"><label>Status</label>
        <select id="mc-rec-status" class="mc-modal-input">
          ${['Active', 'Promoted', 'Archived'].map(s => `<option value="${s}" ${(r.status || 'Active') === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </div>` : ''}
      ${assetType === 'release' ? `
      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group"><label>Visibility</label>
          <select id="mc-rec-visibility" class="mc-modal-input">
            <option value="">—</option>
            ${['Private', 'Pre-Release', 'Unlisted', 'Public'].map(v => `<option value="${v}" ${r.visibility === v ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Scheduled Date</label>
          <input type="date" id="mc-rec-date" value="${r.scheduledDate || ''}" class="mc-modal-input">
        </div>
      </div>
      <div class="form-group"><label>JanitorAI Publish URL <span style="font-weight:400; color:var(--text-secondary);">(for one-click metric fetch)</span></label>
        <input type="url" id="mc-rec-janitor-url" value="${S.esc(r.janitorUrl || '')}" placeholder="https://janitorai.com/characters/…_character-…" class="mc-modal-input" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </div>
      <hr class="mc-modal-divider">
      <p class="mc-modal-section-label" style="font-weight:600; margin:10px 0 6px;">📈 Post-Release Metrics</p>
      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group"><label>Snapshot Date</label>
          <input type="date" id="mc-rec-metrics-date" value="${r.metrics?.date || ''}" class="mc-modal-input">
        </div>
        <div class="form-group"><label>Snapshot Time</label>
          <input type="time" id="mc-rec-metrics-time" value="${r.metrics?.time || ''}" class="mc-modal-input">
        </div>
      </div>
      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group"><label>Unique Chats</label>
          <input type="number" id="mc-rec-unique-chats" value="${r.metrics?.uniqueChats || 0}" class="mc-modal-input" min="0">
        </div>
        <div class="form-group"><label>Messages</label>
          <input type="number" id="mc-rec-messages" value="${r.metrics?.messages || 0}" class="mc-modal-input" min="0">
        </div>
      </div>
      <div class="mc-metrics-derived" style="margin-top:8px; font-size:0.82rem; color:var(--accent);">
        <span class="mc-metrics-derived-label">Derived Msg / Chat: </span>
        <span class="mc-metrics-derived-value" id="mc-derived-mpc">${r.metrics?.uniqueChats > 0 ? (r.metrics.messages / r.metrics.uniqueChats).toFixed(2) : '—'}</span>
      </div>` : ''}
      <div style="margin-top:16px; display:flex; justify-content:flex-end; gap:8px;">
        <button class="mc-btn mc-btn-secondary" id="mc-modal-cancel">Cancel</button>
        <button class="mc-btn mc-btn-primary" id="mc-modal-save">Save Record</button>
      </div>
    `;

    modal.classList.remove('hidden');
    document.getElementById('mc-rec-name')?.focus();
  }

  function stubOriginLabel(stub) {
    return window.AnansiStubCarryover?.stubOriginLabel(stub) || stub?.originLabel || 'Forge';
  }

  function stubTask(stub) {
    return window.AnansiStubCarryover?.stubTask(stub) || stub?.task || stub?.project || '';
  }

  function setModalFooterVisible(visible) {
    const overlay = document.getElementById('mc-modal-overlay');
    const footer = overlay?.querySelector('.modal-footer');
    if (footer) footer.style.display = visible ? '' : 'none';
  }

  function openStubDetailModal(stubId) {
    const S = getS();
    if (!S) return;
    const stub = S.state.allTrackerRecords.find(r => r.id === stubId && r.assetType === 'concept_stub');
    if (!stub) return;

    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');
    const categoryLabels = {
      character: 'Character', companion: 'Companion', scenario: 'Scenario', bio: 'Bio',
      initial_message: 'Initial Message', organization: 'Organization',
      institution: 'Institution / Location', ensemble: 'Ensemble'
    };
    const category = categoryLabels[stub.intendedCategory] || stub.intendedCategory || 'Character';
    const task = stubTask(stub);
    const origin = stubOriginLabel(stub);

    S.state.editingRecord = null;
    setModalFooterVisible(false);
    const builtComponent = stub.promotedToVaultId ? S.state.compMap.get(stub.promotedToVaultId) : null;
    title.textContent = stub.promotedToVaultId ? `✅ Built Stub: ${stub.name}` : `💡 Concept Stub: ${stub.name}`;
    body.innerHTML = `
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:0.9rem;">
        <div><div style="color:var(--text-muted);">Category</div><strong>${S.esc(category)}</strong></div>
        <div><div style="color:var(--text-muted);">Universe</div><strong>${S.esc(stub.universe || '—')}</strong></div>
        <div><div style="color:var(--text-muted);">Task</div><strong>${S.esc(task || '—')}</strong></div>
        <div><div style="color:var(--text-muted);">Priority</div><strong>${S.esc(stub.priority || '—')}</strong></div>
        <div><div style="color:var(--text-muted);">Tags</div><strong>${S.esc((stub.tags || []).map(t => `#${t}`).join(' ') || '—')}</strong></div>
        <div><div style="color:var(--text-muted);">Origin</div><strong>${S.esc(origin)}</strong></div>
      </div>
      ${stub.promotedToVaultId ? `<div style="margin-top:14px; padding:10px; border:1px solid rgba(16,185,129,0.35); border-radius:8px; background:rgba(16,185,129,0.10);">✓ Built in Vault${builtComponent ? `: <strong>${S.esc(builtComponent.name)}</strong> (${S.esc(categoryLabels[builtComponent.category] || builtComponent.category)})` : ' — Vault object is missing'}<div style="color:var(--text-muted); font-size:0.78rem; margin-top:4px;">Stub UUID ${S.esc(stub.id)} → Vault UUID ${S.esc(stub.promotedToVaultId)}</div></div>` : ''}
      <div style="margin-top:14px;">
        <div style="color:var(--text-muted); margin-bottom:6px;">Notes</div>
        <div style="background:var(--bg-secondary); border:1px solid var(--border-color); border-radius:8px; padding:10px; white-space:pre-wrap;">${S.esc(stub.notes || 'No notes saved for this stub.')}</div>
      </div>
      <div style="margin-top:16px; display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap;">
        ${stub.promotedToVaultId
          ? `<button class="mc-btn mc-btn-primary" data-vault-id="${S.esc(stub.promotedToVaultId)}">🗄️ Open Vault Object</button>`
          : `<button class="mc-btn mc-btn-ghost mc-delete-stub-btn" data-stub-id="${S.esc(stub.id)}">Delete</button>
             <button class="mc-btn mc-btn-secondary mc-edit-stub" data-stub-id="${S.esc(stub.id)}">Edit</button>
             <button class="mc-btn mc-btn-primary mc-build-btn" data-stub-id="${S.esc(stub.id)}">🗄️ Build in Vault</button>`}
      </div>`;
    modal.classList.remove('hidden');
  }

  function openStubModal(options = {}) {
    const S = getS();
    if (!S) return;
    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');
    const existing = options.stub || (options.stubId
      ? S.state.allTrackerRecords.find(r => r.id === options.stubId && r.assetType === 'concept_stub')
      : null);
    const originKind = existing?.originKind || options.originKind || 'forge';
    const originLabel = existing ? stubOriginLabel(existing) : (options.originLabel || (originKind === 'story' ? 'Story' : 'Forge'));
    const originStoryId = existing?.originStoryId || options.originStoryId || null;
    const category = existing?.intendedCategory || options.intendedCategory || 'character';
    const categories = [
      ['character', 'Character'],
      ['companion', 'Companion'],
      ['scenario', 'Scenario'],
      ['bio', 'Bio'],
      ['initial_message', 'Initial Message'],
      ['organization', 'Organization']
    ];
    if (!categories.some(([value]) => value === category)) {
      categories.push([category, category]);
    }

    S.state.editingRecord = existing
      ? { ...existing }
      : { assetType: 'concept_stub', originKind, originLabel, originStoryId };
    setModalFooterVisible(true);
    title.textContent = existing ? `💡 Edit Concept Stub: ${existing.name}` : '💡 New Concept Stub';
    body.innerHTML = `
      <div class="form-group"><label>Name</label>
        <input type="text" id="mc-rec-name" class="mc-modal-input" value="${S.esc(existing?.name || options.name || '')}" placeholder="e.g. Kamala Khan" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </div>
      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
        <div class="form-group"><label>Category</label>
          <select id="mc-stub-category" class="mc-modal-input">
            ${categories.map(([value, label]) => `<option value="${value}" ${category === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Universe</label>
          <select id="mc-rec-universe" class="mc-modal-input">
            ${S.universeSelectOptionsHTML(existing?.universe || options.universe || '', '—')}
          </select>
        </div>
        <div class="form-group"><label>Priority</label>
          <select id="mc-rec-priority" class="mc-modal-input">
            <option value="">—</option>
            ${['P1', 'P2', 'P3', 'P4'].map(p => `<option value="${p}" ${(existing?.priority || options.priority) === p ? 'selected' : ''}>${p}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group"><label>Task</label>
          <input type="text" id="mc-rec-project" class="mc-modal-input" value="${S.esc(existing ? stubTask(existing) : (options.task || ''))}" placeholder="e.g. ExpandedCast, ArtIdea" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
        </div>
        <div class="form-group"><label>Origin</label>
          <input type="text" class="mc-modal-input" value="${S.esc(originLabel)}" readonly title="Set automatically from where Concept was clicked">
        </div>
      </div>
      <div class="form-group"><label>Tags (comma separated)</label>
        <input type="text" id="mc-rec-tags" class="mc-modal-input" value="${S.esc((existing?.tags || options.tags || []).join(', '))}" placeholder="e.g. hero, Marvel" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </div>
      <div class="form-group"><label>Notes</label>
        <textarea id="mc-rec-notes" class="mc-modal-input" rows="4">${S.esc(existing?.notes || options.notes || '')}</textarea>
      </div>
      <div style="margin-top:16px; display:flex; justify-content:flex-end; gap:8px;">
        <button class="mc-btn mc-btn-secondary" id="mc-modal-cancel">Cancel</button>
        <button class="mc-btn mc-btn-primary" id="mc-modal-save">Save Stub</button>
      </div>`;
    modal.classList.remove('hidden');
    document.getElementById('mc-rec-name')?.focus();
  }

  function openCastModal(options = {}) {
    const S = getS();
    if (!S) return;
    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');

    setModalFooterVisible(true);
    title.textContent = '🎬 Cast — Bulk Concept Stubs';
    const originKind = options.originKind || 'forge';
    const originLabel = options.originLabel || (originKind === 'story' ? 'Story' : 'Forge');
    S.state.editingRecord = { assetType: 'concept_cast_bulk', originKind, originLabel, originStoryId: options.originStoryId || null };

    body.innerHTML = `
      <p style="font-size:0.82rem; color:var(--text-muted); margin:0 0 14px;">
        Set shared metadata once, then list every character name below — one per line (or comma-separated).
        Each name becomes its own Concept Stub.
      </p>

      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group"><label>Universe</label>
          <select id="mc-cast-universe" class="mc-modal-input">
            ${S.universeSelectOptionsHTML(options.universe || '', 'No Universe')}
          </select>
        </div>
        <div class="form-group"><label>Category</label>
          <select id="mc-cast-category" class="mc-modal-input">
            <option value="character" selected>Character</option>
            <option value="companion">Companion</option>
            <option value="scenario">Scenario</option>
            <option value="bio">Bio</option>
            <option value="initial_message">Initial Message</option>
            <option value="organization">Organization</option>
          </select>
        </div>
      </div>

      <div class="mc-form-row" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group"><label>Task</label>
          <input type="text" id="mc-cast-project" class="mc-modal-input" value="${S.esc(options.task || '')}" placeholder="e.g. ExpandedCast" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
        </div>
        <div class="form-group"><label>Priority</label>
          <select id="mc-cast-priority" class="mc-modal-input">
            <option value="">—</option>
            ${['P1', 'P2', 'P3', 'P4'].map(p => `<option value="${p}">${p}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="form-group"><label>Origin</label>
        <input type="text" class="mc-modal-input" value="${S.esc(originLabel)}" readonly title="Set automatically from where Concept was clicked">
      </div>

      <div class="form-group"><label>Tags (shared, comma separated)</label>
        <input type="text" id="mc-cast-tags" class="mc-modal-input" placeholder="e.g. hero, DC, tested" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </div>

      <div class="form-group"><label>Character Names (one per line or comma-separated)</label>
        <textarea id="mc-cast-names" class="mc-modal-input" rows="6" placeholder="Robin&#10;Superboy&#10;Aqualad&#10;Kid Flash&#10;Artemis"></textarea>
      </div>
      <div style="margin-top:16px; display:flex; justify-content:flex-end; gap:8px;">
        <button class="mc-btn mc-btn-secondary" id="mc-modal-cancel">Cancel</button>
        <button class="mc-btn mc-btn-primary" id="mc-modal-save">Create Cast Stubs</button>
      </div>`;

    modal.classList.remove('hidden');
    document.getElementById('mc-cast-names')?.focus();
  }

  async function saveModalRecord() {
    const S = getS();
    if (!S) return;
    const r = S.state.editingRecord;

    if (r && r.assetType === 'concept_cast_bulk') {
      const category = document.getElementById('mc-cast-category')?.value || 'character';
      const universe = document.getElementById('mc-cast-universe')?.value || '';
      const project = document.getElementById('mc-cast-project')?.value?.trim() || '';
      const priority = document.getElementById('mc-cast-priority')?.value || null;
      const tags = (document.getElementById('mc-cast-tags')?.value || '').split(',').map(t => t.trim()).filter(Boolean);
      const namesRaw = document.getElementById('mc-cast-names')?.value || '';

      const names = namesRaw.split(/[\n,]/).map(n => n.trim()).filter(Boolean);
      if (names.length === 0) {
        if (typeof showToast === 'function') showToast('Please enter at least one character name.', 'error');
        return;
      }

      const promises = names.map(name => window.ForgeDB.saveTrackerRecord({
        assetType: 'concept_stub',
        name,
        universe,
        project,
        task: project,
        priority,
        intendedCategory: category,
        tags,
        originKind: r.originKind || 'forge',
        originLabel: r.originLabel || 'Forge',
        originStoryId: r.originStoryId || null,
        createdAt: new Date().toISOString()
      }));

      await Promise.all(promises);
      await S.loadAll();
      closeModal();
      if (window.MissionControl && window.MissionControl.renderCurrentTab) {
        await window.MissionControl.renderCurrentTab();
      }
      if (typeof showToast === 'function') showToast(`Cast saved: ${names.length} Concept Stubs created!`, 'success');
      return;
    }

    if (!r) return;

    const name = document.getElementById('mc-rec-name')?.value?.trim();
    if (!name) {
      if (typeof showToast === 'function') showToast('Name is required.', 'error');
      return;
    }

    const universe = document.getElementById('mc-rec-universe')?.value || '';
    const priority = document.getElementById('mc-rec-priority')?.value || null;
    const project = document.getElementById('mc-rec-project')?.value?.trim() || '';
    const tags = (document.getElementById('mc-rec-tags')?.value || '').split(',').map(t => t.trim()).filter(Boolean);
    const notes = document.getElementById('mc-rec-notes')?.value || '';

    const updated = {
      ...r, name, universe, priority, project, tags, notes,
      pipeline: r.pipeline || window.ForgeDB.defaultTrackerPipeline(r.assetType)
    };

    if (r.assetType === 'story') {
      const statusEl = document.getElementById('mc-rec-status');
      if (statusEl) updated.status = statusEl.value;
    }
    if (r.assetType === 'concept_stub') {
      updated.intendedCategory = document.getElementById('mc-stub-category')?.value || 'character';
      updated.task = project;
      updated.originKind = r.originKind || 'forge';
      updated.originLabel = r.originLabel || stubOriginLabel(r);
      updated.originStoryId = r.originStoryId || null;
    }
    if (r.assetType === 'release') {
      updated.visibility = document.getElementById('mc-rec-visibility')?.value || null;
      updated.scheduledDate = document.getElementById('mc-rec-date')?.value || null;
      updated.janitorUrl = document.getElementById('mc-rec-janitor-url')?.value?.trim() || null;
      const uniqueChats = parseInt(document.getElementById('mc-rec-unique-chats')?.value) || 0;
      const messages = parseInt(document.getElementById('mc-rec-messages')?.value) || 0;
      updated.metrics = {
        date: document.getElementById('mc-rec-metrics-date')?.value || null,
        time: document.getElementById('mc-rec-metrics-time')?.value || null,
        uniqueChats,
        messages,
        msgPerChat: uniqueChats > 0 ? parseFloat((messages / uniqueChats).toFixed(2)) : null,
        favorites: (r.metrics && typeof r.metrics.favorites === 'number') ? r.metrics.favorites : 0
      };
    }

    await window.ForgeDB.saveTrackerRecord(updated);
    await S.loadAll();
    closeModal();
    if (window.MissionControl && window.MissionControl.renderCurrentTab) {
      await window.MissionControl.renderCurrentTab();
    }
    if (typeof showToast === 'function') showToast(`${updated.name} saved.`, 'success');
  }

  function closeModal() {
    const S = getS();
    setModalFooterVisible(true);
    document.getElementById('mc-modal-overlay')?.classList.add('hidden');
    if (S) S.state.editingRecord = null;
  }

  async function promoteStub(stubId) {
    const S = getS();
    if (!S) return;
    const stub = S.state.allTrackerRecords.find(r => r.id === stubId);
    if (!stub) return;

    closeModal();
    if (window.ForgeAppBridge && window.ForgeAppBridge.openEditorNew) {
      const prefill = window.AnansiStubCarryover?.buildStubVaultPrefill(stub) || {
        name: stub.name,
        category: stub.intendedCategory || 'character',
        tags: stub.tags || [],
        content: stub.notes || '',
        _stubId: stub.id
      };
      window.ForgeAppBridge.openEditorNew(prefill);
    } else {
      document.getElementById('btn-new-component')?.click();
      if (typeof showToast === 'function') showToast(`Building "${stub.name}" — fill out the editor and save to Vault.`, 'info');
    }
  }

  function exportStoryBrief(storyId) {
    const S = getS();
    if (!S) return;

    const story = S.state.allTrackerRecords.find(r => r.id === storyId);
    if (!story) {
      if (typeof showToast === 'function') showToast('Story not found.', 'error');
      return;
    }

    const linkedIds = story.linkedVaultIds || [];
    const linkedComps = linkedIds.map(id => S.state.compMap.get(id)).filter(Boolean);

    const chars = linkedComps.filter(c => c.category === 'character');
    const scenarios = linkedComps.filter(c => c.category === 'scenario');
    const bios = linkedComps.filter(c => c.category === 'bio');
    const initMsgs = linkedComps.filter(c => c.category === 'initial_message');
    const orgs = linkedComps.filter(c => ['organization','institution','ensemble'].includes(c.category));

    const releases = S.state.allTrackerRecords.filter(r =>
      r.assetType === 'release' && r.status !== 'Archived' && (r.sourceStoryId === story.id || (story.releaseIds || []).includes(r.id))
    );

    const score = S.calcReadinessForRecord(story);
    const readinessText = S.readinessPct(score);

    let md = `# 📖 Story Brief: ${story.name}\n\n`;
    md += `**Universe:** ${story.universe || 'None'}\n`;
    md += `**Status:** ${story.status || 'Active'}\n`;
    md += `**Priority:** ${story.priority || 'Unassigned'}\n`;
    if (story.project) md += `**Project / Group:** ${story.project}\n`;
    if (story.tags && story.tags.length) md += `**Tags:** ${story.tags.join(', ')}\n`;
    md += `**Readiness Score:** ${readinessText}\n`;
    if (story.createdAt) md += `**Created:** ${new Date(story.createdAt).toLocaleDateString()}\n`;
    md += `\n---\n\n`;

    if (story.notes) {
      md += `## 📝 Premise & Notes\n\n${story.notes}\n\n---\n\n`;
    }

    md += `## 🔗 Linked Vault Assets (${linkedComps.length})\n\n`;

    const formatCompGroup = (title, items) => {
      if (!items.length) return '';
      let section = `### ${title} (${items.length})\n\n`;
      items.forEach(c => {
        section += `#### ${c.name}\n`;
        if (c.tags && c.tags.length) section += `*Tags: ${c.tags.join(', ')}*\n\n`;
        if (c.content) section += `${c.content.trim()}\n\n`;
        section += `---\n\n`;
      });
      return section;
    };

    md += formatCompGroup('👤 Characters', chars);
    md += formatCompGroup('🎭 Scenarios', scenarios);
    md += formatCompGroup('📋 Bios', bios);
    md += formatCompGroup('💬 Initial Messages', initMsgs);
    md += formatCompGroup('🏢 Organizations', orgs);

    if (releases.length > 0) {
      md += `## 🚀 Spawned Releases (${releases.length})\n\n`;
      releases.forEach(r => {
        const m = r.metrics || {};
        md += `- **${r.name}** [${r.status || 'Active'}]\n`;
        if (r.releaseSource) md += `  - Source: ${r.releaseSource}\n`;
        if (m.messages || m.uniqueChats) {
          md += `  - Messages: ${m.messages || 0} | Unique Chats: ${m.uniqueChats || 0} | MpC: ${m.msgPerChat || '—'}\n`;
        }
      });
      md += `\n`;
    }

    md += `*Exported from AnansiForge Mission Control on ${new Date().toLocaleDateString()}*\n`;

    const modal = document.getElementById('mc-modal-overlay');
    const body = document.getElementById('mc-modal-body');
    const title = document.getElementById('mc-modal-title');

    title.innerHTML = `📄 Story Brief: ${S.esc(story.name)}`;
    body.innerHTML = `
      <div style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:0.85rem; color:var(--text-secondary);">Markdown format ready for export or documentation</span>
        <div style="display:flex; gap:8px;">
          <button type="button" id="mc-btn-copy-brief" class="mc-btn mc-btn-primary mc-btn-sm">📋 Copy to Clipboard</button>
          <button type="button" id="mc-btn-download-brief" class="mc-btn mc-btn-secondary mc-btn-sm">💾 Download .md</button>
        </div>
      </div>
      <textarea id="mc-brief-textarea" class="mc-modal-input" rows="16" readonly style="font-family:var(--font-mono); font-size:0.78rem; line-height:1.5; white-space:pre-wrap;">${S.esc(md)}</textarea>
      <div style="margin-top:14px; display:flex; justify-content:space-between; align-items:center;">
        <button type="button" class="mc-btn mc-btn-secondary" id="mc-btn-return-hub-brief">← Return to Story Hub</button>
        <button type="button" class="mc-btn mc-btn-ghost" onclick="document.getElementById('mc-modal-overlay').classList.add('hidden')">Close</button>
      </div>
    `;

    const fileName = `${(story.name || 'story').toLowerCase().replace(/[^a-z0-9]/g, '_')}_brief.md`;

    body.querySelector('#mc-btn-copy-brief')?.addEventListener('click', () => {
      navigator.clipboard.writeText(md).then(() => {
        if (typeof showToast === 'function') showToast('📄 Story Brief copied to clipboard!', 'success');
      });
    });

    body.querySelector('#mc-btn-download-brief')?.addEventListener('click', () => {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (typeof showToast === 'function') showToast(`💾 Downloaded ${fileName}`, 'success');
    });

    // "Return to Story Hub" — wired by id so the story id never goes through
    // an inline onclick JS string (entity-escaping can't protect that context).
    body.querySelector('#mc-btn-return-hub-brief')?.addEventListener('click', () => openStoryHubModal(story.id));

    modal.classList.remove('hidden');
  }

  async function spawnReleaseFromStory(storyId) {
    const S = getS();
    if (!S) return;
    if (S.state.isSpawningRelease) return;
    S.state.isSpawningRelease = true;

    try {
      const story = S.state.allTrackerRecords.find(r => r.id === storyId) || await window.ForgeDB.getTrackerRecord(storyId);
      if (!story) throw new Error('Story record not found');

      const releaseCount = (story.releaseIds || []).length + 1;
      const defaultLabel = `Release #${releaseCount}`;
      let customLabel;
      if (typeof window.showPromptModal === 'function') {
        customLabel = await window.showPromptModal({
          title: '🚀 Spawn New Release',
          message: `Enter release iteration label for <strong>${S.esc(story.name)}</strong>:`,
          defaultValue: defaultLabel,
          okText: '🚀 Spawn Release',
          cancelText: 'Cancel'
        });
      } else {
        customLabel = prompt(`Enter release iteration label for "${story.name}":`, defaultLabel);
      }
      if (customLabel === null) return;
      const iterationLabel = customLabel.trim() || defaultLabel;
      const releaseName = `${story.name} (${iterationLabel})`;

      // Map story pipeline -> release pipeline
      const releasePipeline = window.ForgeDB.defaultTrackerPipeline('release');
      if (story.pipeline?.concept) releasePipeline.staged = true;
      if (story.pipeline?.bio) releasePipeline.bio = true;
      if (story.pipeline?.initialMessage) releasePipeline.initialMessage = true;

      const newRelease = {
        assetType: 'release',
        name: releaseName,
        iterationLabel: iterationLabel,
        universe: story.universe || '',
        project: story.project || '',
        priority: story.priority || null,
        tags: story.tags ? [...story.tags] : [],
        notes: story.notes ? `Spawned from Story "${story.name}".\n\n${story.notes}` : `Spawned from Story "${story.name}".`,
        pipeline: releasePipeline,
        releaseSource: 'story',
        sourceStoryId: story.id,
        linkedVaultIds: story.linkedVaultIds ? [...story.linkedVaultIds] : []
      };

      const savedRelease = await window.ForgeDB.saveTrackerRecord(newRelease);

      // Update story record
      const updatedReleaseIds = Array.from(new Set([...(story.releaseIds || []), savedRelease.id]));
      const updatedStory = {
        ...story,
        status: 'Promoted',
        releaseIds: updatedReleaseIds
      };

      await window.ForgeDB.saveTrackerRecord(updatedStory);

      if (window.ForgeDB?.logActivity) {
        window.ForgeDB.logActivity({
          action: 'created',
          targetType: 'release',
          targetId: savedRelease.id,
          targetName: savedRelease.name,
          details: `Spawned from story: ${story.name}`
        }).catch(e => console.error(e));
      }

      await S.loadAll();
      const modalOverlay = document.getElementById('mc-modal-overlay');
      if (modalOverlay && !modalOverlay.classList.contains('hidden')) {
        openStoryHubModal(story.id);
      }
      if (window.MissionControl && window.MissionControl.renderCurrentTab) {
        await window.MissionControl.renderCurrentTab();
      }
      if (typeof showToast === 'function') showToast(`🚀 Release "${savedRelease.name}" spawned from Story!`, 'success');
    } catch (err) {
      console.error('Failed to spawn release:', err);
      if (typeof showToast === 'function') showToast(`Failed to spawn release: ${err.message}`, 'error');
    } finally {
      S.state.isSpawningRelease = false;
    }
  }

  // Export to Global Window Namespace
  window.MissionControlModals = {
    openBotAnalyticsModal,
    openQuickMetricsModal,
    submitMetricSnapshot,
    recordMetricSnapshot,
    runBulkMetricsUpdate,
    maybeDailyMetricsPull,
    openStoryHubModal,
    openLinkVaultModal,
    openRecordModal,
    openStubModal,
    openStubDetailModal,
    openCastModal,
    saveModalRecord,
    closeModal,
    promoteStub,
    exportStoryBrief,
    spawnReleaseFromStory
  };
})();
