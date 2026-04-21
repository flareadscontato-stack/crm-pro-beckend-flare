const express = require('express');
const db = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

function getDeals(userId) {
  const deals = db.prepare('SELECT * FROM deals WHERE user_id = ? ORDER BY created_at DESC').all(userId);
  const histStmt = db.prepare('SELECT * FROM deal_history WHERE deal_id = ? ORDER BY created_at ASC');
  return deals.map(d => ({ ...d, history: histStmt.all(d.id) }));
}

router.get('/', (req, res) => {
  res.json(getDeals(req.user.id));
});

router.post('/', (req, res) => {
  const { name, company, email, phone, value, stage, tag, source, date } = req.body;
  if (!name || !company) return res.status(400).json({ error: 'Nome e empresa obrigatórios' });
  const today = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const r = db.prepare(
    'INSERT INTO deals (user_id, name, company, email, phone, value, stage, tag, source, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(req.user.id, name, company, email || '', phone || '', value || 0, stage || 0, tag || 'Frio', source || 'Orgânico', date || today);
  db.prepare('INSERT INTO deal_history (deal_id, text, date) VALUES (?, ?, ?)').run(r.lastInsertRowid, 'Negócio criado', today);
  const deal = db.prepare('SELECT * FROM deals WHERE id = ?').get(r.lastInsertRowid);
  const history = db.prepare('SELECT * FROM deal_history WHERE deal_id = ?').all(r.lastInsertRowid);
  res.json({ ...deal, history });
});

router.put('/:id', (req, res) => {
  const deal = db.prepare('SELECT * FROM deals WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!deal) return res.status(404).json({ error: 'Negócio não encontrado' });
  const { name, company, email, phone, value, stage, tag, source } = req.body;
  db.prepare(
    'UPDATE deals SET name=?, company=?, email=?, phone=?, value=?, stage=?, tag=?, source=? WHERE id=?'
  ).run(
    name ?? deal.name, company ?? deal.company, email ?? deal.email,
    phone ?? deal.phone, value ?? deal.value, stage ?? deal.stage,
    tag ?? deal.tag, source ?? deal.source, deal.id
  );
  res.json({ ok: true });
});

router.post('/:id/history', (req, res) => {
  const deal = db.prepare('SELECT * FROM deals WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!deal) return res.status(404).json({ error: 'Negócio não encontrado' });
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Texto obrigatório' });
  const today = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const r = db.prepare('INSERT INTO deal_history (deal_id, text, date) VALUES (?, ?, ?)').run(deal.id, text, today);
  res.json({ id: r.lastInsertRowid, deal_id: deal.id, text, date: today });
});

router.delete('/:id', (req, res) => {
  const deal = db.prepare('SELECT * FROM deals WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!deal) return res.status(404).json({ error: 'Negócio não encontrado' });
  db.prepare('DELETE FROM deals WHERE id = ?').run(deal.id);
  res.json({ ok: true });
});

module.exports = router;
