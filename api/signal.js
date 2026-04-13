// api/signal.js — Shared signal storage for all users
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

async function supa(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': opts.prefer || 'return=representation',
    },
    signal: AbortSignal.timeout(5000),
    ...opts,
  });
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }

  const nowSec = Math.floor(Date.now() / 1000);
  const windowTs = Math.floor(nowSec / 300) * 300;

  // GET — return current signal for this window
  if (req.method === 'GET') {
    try {
      if (!SUPABASE_URL) {
        // Fallback when Supabase not configured
        res.status(200).json({ windowTs, direction: null, source: 'no_db' });
        return;
      }
      const rows = await supa(`signals?window_ts=eq.${windowTs}&select=*&limit=1`);
      const signal = rows?.[0] || null;
      res.status(200).json({
        windowTs,
        direction: signal?.direction || null,
        confidence: signal?.confidence || null,
        reason: signal?.reason || null,
        lockedAt: signal?.locked_at || null,
      });
    } catch (e) {
      res.status(200).json({ windowTs, direction: null, error: e.message });
    }
    return;
  }

  // POST — save signal (called internally when signal locks)
  if (req.method === 'POST') {
    const { direction, confidence, reason, windowTs: wts } = req.body || {};
    if (!direction || !wts) { res.status(400).json({ error: 'missing fields' }); return; }
    try {
      // Upsert signal for this window
      await supa('signals', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: JSON.stringify({
          window_ts: wts,
          direction,
          confidence,
          reason,
          locked_at: new Date().toISOString(),
        }),
      });
      res.status(200).json({ saved: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
};
