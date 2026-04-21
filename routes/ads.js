const express = require('express');
const fetch = require('node-fetch');
const db = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

function getIntegration(userId) {
  let row = db.prepare('SELECT * FROM integrations WHERE user_id = ?').get(userId);
  if (!row) {
    db.prepare('INSERT INTO integrations (user_id) VALUES (?)').run(userId);
    row = db.prepare('SELECT * FROM integrations WHERE user_id = ?').get(userId);
  }
  return row;
}

router.get('/status', (req, res) => {
  const integ = getIntegration(req.user.id);
  res.json({
    meta: { connected: !!integ.meta_connected, accountId: integ.meta_account_id },
    google: { connected: !!integ.google_connected, accountId: integ.google_account_id },
  });
});

router.post('/meta/connect', async (req, res) => {
  const { access_token, account_id } = req.body;
  if (!access_token || !account_id) {
    return res.status(400).json({ error: 'access_token e account_id obrigatórios' });
  }
  try {
    const url = `https://graph.facebook.com/v19.0/${account_id}?fields=name,currency,account_status&access_token=${access_token}`;
    const resp = await fetch(url);
    const data = await resp.json();
    if (data.error) return res.status(400).json({ error: 'Token Meta inválido: ' + data.error.message });
    db.prepare(
      'UPDATE integrations SET meta_access_token=?, meta_account_id=?, meta_connected=1, updated_at=CURRENT_TIMESTAMP WHERE user_id=?'
    ).run(access_token, account_id, req.user.id);
    res.json({ ok: true, account: data });
  } catch (e) {
    res.status(500).json({ error: 'Erro ao conectar Meta Ads: ' + e.message });
  }
});

router.get('/meta/metrics', async (req, res) => {
  const integ = getIntegration(req.user.id);
  if (!integ.meta_connected) return res.status(400).json({ error: 'Meta Ads não conectado' });
  try {
    const since = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];
    const until = new Date().toISOString().split('T')[0];
    const url = `https://graph.facebook.com/v19.0/${integ.meta_account_id}/insights?fields=impressions,clicks,spend,actions,cost_per_action_type&date_preset=last_30d&access_token=${integ.meta_access_token}`;
    const resp = await fetch(url);
    const data = await resp.json();
    if (data.error) return res.status(400).json({ error: data.error.message });
    const insights = data.data?.[0] || {};
    const leads = insights.actions?.find(a => a.action_type === 'lead')?.value || 0;
    const spend = parseFloat(insights.spend || 0);
    res.json({
      impressions: parseInt(insights.impressions || 0),
      clicks: parseInt(insights.clicks || 0),
      spend: spend,
      leads: parseInt(leads),
      costPerLead: leads > 0 ? (spend / leads).toFixed(2) : 0,
      ctr: insights.clicks && insights.impressions
        ? ((insights.clicks / insights.impressions) * 100).toFixed(2)
        : 0,
      since,
      until,
    });
  } catch (e) {
    res.status(500).json({ error: 'Erro ao buscar métricas Meta: ' + e.message });
  }
});

router.post('/meta/disconnect', (req, res) => {
  db.prepare(
    'UPDATE integrations SET meta_access_token=NULL, meta_account_id=NULL, meta_connected=0 WHERE user_id=?'
  ).run(req.user.id);
  res.json({ ok: true });
});

router.get('/google/auth-url', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return res.status(500).json({ error: 'GOOGLE_CLIENT_ID não configurado' });
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/ads/google/callback';
  const scope = encodeURIComponent('https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/userinfo.email');
  const url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scope}&access_type=offline&prompt=consent`;
  res.json({ url });
});

router.get('/google/callback', async (req, res) => {
  const { code } = req.query;
  const userId = req.user.id;
  if (!code) return res.status(400).json({ error: 'Código ausente' });
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/ads/google/callback',
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await tokenRes.json();
    if (tokens.error) return res.status(400).json({ error: tokens.error_description });
    db.prepare(
      'UPDATE integrations SET google_access_token=?, google_refresh_token=?, google_connected=1 WHERE user_id=?'
    ).run(tokens.access_token, tokens.refresh_token, userId);
    res.redirect(process.env.FRONTEND_URL || 'http://localhost:5173/ads?google=connected');
  } catch (e) {
    res.status(500).json({ error: 'Erro Google OAuth: ' + e.message });
  }
});

router.get('/google/metrics', async (req, res) => {
  const integ = getIntegration(req.user.id);
  if (!integ.google_connected) return res.status(400).json({ error: 'Google Ads não conectado' });
  try {
    const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: integ.google_refresh_token,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        grant_type: 'refresh_token',
      }),
    });
    const { access_token } = await refreshRes.json();
    const query = `SELECT campaign.name, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE segments.date DURING LAST_30_DAYS`;
    const gaRes = await fetch(
      `https://googleads.googleapis.com/v16/customers/${integ.google_account_id}/googleAds:search`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${access_token}`,
          'developer-token': process.env.GOOGLE_DEVELOPER_TOKEN || '',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query }),
      }
    );
    const data = await gaRes.json();
    if (data.error) return res.status(400).json({ error: data.error.message });
    const rows = data.results || [];
    const totals = rows.reduce((acc, r) => ({
      impressions: acc.impressions + (parseInt(r.metrics?.impressions) || 0),
      clicks: acc.clicks + (parseInt(r.metrics?.clicks) || 0),
      spend: acc.spend + ((parseInt(r.metrics?.cost_micros) || 0) / 1e6),
      conversions: acc.conversions + (parseFloat(r.metrics?.conversions) || 0),
    }), { impressions: 0, clicks: 0, spend: 0, conversions: 0 });
    res.json({
      ...totals,
      spend: totals.spend.toFixed(2),
      costPerConversion: totals.conversions > 0 ? (totals.spend / totals.conversions).toFixed(2) : 0,
      ctr: totals.impressions > 0 ? ((totals.clicks / totals.impressions) * 100).toFixed(2) : 0,
      campaigns: rows.length,
    });
  } catch (e) {
    res.status(500).json({ error: 'Erro ao buscar métricas Google: ' + e.message });
  }
});

router.post('/google/disconnect', (req, res) => {
  db.prepare(
    'UPDATE integrations SET google_access_token=NULL, google_refresh_token=NULL, google_account_id=NULL, google_connected=0 WHERE user_id=?'
  ).run(req.user.id);
  res.json({ ok: true });
});

module.exports = router;
