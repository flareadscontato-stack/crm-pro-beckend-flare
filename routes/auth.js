const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');

const router = express.Router();
const SECRET = process.env.JWT_SECRET || 'crm-pro-secret-2025';

router.post('/register', (req, res) => {
  const { name, email, password, company } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Nome, email e senha são obrigatórios' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: 'E-mail já cadastrado' });

  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare(
    'INSERT INTO users (name, email, password, company) VALUES (?, ?, ?, ?)'
  ).run(name, email, hash, company || '');

  const userId = result.lastInsertRowid;

  const sampleDeals = [
    { name: 'João Silva', company: 'TechBrasil', email: 'joao@techbrasil.com', phone: '(48) 99123-4567', value: 18000, stage: 0, tag: 'Quente', source: 'Meta Ads', date: '18/04' },
    { name: 'Maria Fernanda', company: 'LogiSul', email: 'mf@logisul.com.br', phone: '(48) 98765-1234', value: 32000, stage: 1, tag: 'Qualificado', source: 'Meta Ads', date: '15/04' },
    { name: 'Ana Lima', company: 'Grupo Lima', email: 'ana@grupolima.com', phone: '(48) 99887-6543', value: 55000, stage: 1, tag: 'Qualificado', source: 'Meta Ads', date: '20/04' },
    { name: 'Pedro Costa', company: 'Costa Distribuidora', email: 'pedro@costadist.com', phone: '(48) 97654-3210', value: 12000, stage: 3, tag: 'Morno', source: 'Google Ads', date: '12/04' },
  ];
  const insertDeal = db.prepare(
    'INSERT INTO deals (user_id, name, company, email, phone, value, stage, tag, source, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertHist = db.prepare('INSERT INTO deal_history (deal_id, text, date) VALUES (?, ?, ?)');
  sampleDeals.forEach(d => {
    const r = insertDeal.run(userId, d.name, d.company, d.email, d.phone, d.value, d.stage, d.tag, d.source, d.date);
    insertHist.run(r.lastInsertRowid, 'Negócio criado', d.date);
  });

  const sampleTasks = [
    { title: 'Ligar para João Silva', contact: 'João Silva', due: 'Hoje', priority: 'hot' },
    { title: 'Enviar proposta revisada — Pedro Costa', contact: 'Pedro Costa', due: 'Amanhã', priority: 'warm' },
    { title: 'Follow-up com Maria Fernanda', contact: 'Maria Fernanda', due: '22/04', priority: 'warm' },
  ];
  const insertTask = db.prepare(
    'INSERT INTO tasks (user_id, title, contact, due, priority) VALUES (?, ?, ?, ?, ?)'
  );
  sampleTasks.forEach(t => insertTask.run(userId, t.title, t.contact, t.due, t.priority));

  const token = jwt.sign({ id: userId, email, name }, SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: userId, name, email, company } });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) return res.status(401).json({ error: 'E-mail ou senha incorretos' });
  if (!bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'E-mail ou senha incorretos' });
  }
  const token = jwt.sign(
    { id: user.id, email: user.email, name: user.name },
    SECRET,
    { expiresIn: '30d' }
  );
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, company: user.company } });
});

module.exports = router;
