/** bot_receipts.js — pure helpers for Bot freeze/update receipts. */
(() => {
  function phaseFor(release, receipt) {
    const visibility = release?.visibility || null;
    if (!release && !receipt) return 'project';
    if (!release && receipt) return 'snapshot-only';
    if (visibility === 'Private') return receipt ? 'private-testing-frozen' : 'private-testing';
    if (visibility === 'Pre-Release') return receipt ? 'pre-release-bot' : 'legacy-bot-unknown';
    if (visibility === 'Public') return receipt ? 'released-bot' : 'legacy-bot-unknown';
    if (visibility === 'Unlisted') return receipt ? 'unlisted-bot' : 'legacy-bot-unknown';
    return receipt ? 'snapshot-only' : 'project';
  }

  function nextVersion(receipts) {
    return (receipts || []).reduce((max, r) => Math.max(max, Number(r.version) || 0), 0) + 1;
  }

  function collectBioAssets(value, path = 'bio', out = []) {
    if (!value || typeof value !== 'object') return out;
    if (Array.isArray(value)) {
      value.forEach((item, i) => collectBioAssets(item, `${path}[${i}]`, out));
      return out;
    }
    for (const [key, child] of Object.entries(value)) {
      const childPath = `${path}.${key}`;
      if ((key === 'imageUrl' || key === 'url' || key === 'src') && typeof child === 'string' && child.trim()) {
        out.push({
          role: 'bio-image',
          placement: path,
          url: child.trim(),
          alt: typeof value.imageAlt === 'string' ? value.imageAlt : '',
          title: typeof value.title === 'string' ? value.title : ''
        });
      } else {
        collectBioAssets(child, childPath, out);
      }
    }
    return out;
  }

  const api = { phaseFor, nextVersion, collectBioAssets };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.BotReceipts = api;
})();
