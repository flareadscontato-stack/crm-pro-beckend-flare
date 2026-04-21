const express = require('express');
const db = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id));
});

router.post('/', (req, res) => {
  const { title, contact, due, priority } = req.body;
  if (!title) return res.status(400).json({ error: 'Título obrigatório' });
  const r = db.prepare(
    'INSERT INTO tasks (user_id, title, contact, due, priority) VALUES (?, ?, ?, ?, ?)'
  ).run(req.user.id, title, contact || '', due || '—', priority || 'warm');
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(r.lastInsertRowid));
});

router.put('/:id', (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!task) return res.status(404).json({ error: 'Tarefa não encontrada' });
  const { done, title, contact, due, priority } = req.body;
  db.prepare(
    'UPDATE tasks SET done=?, title=?, contact=?, due=?, priority=? WHERE id=?'
  ).run(
    done !== undefined ? (done ? 1 : 0) : task.done,
    title ?? task.title, contact ?? task.contact,
    due ?? task.due, priority ?? task.priority, task.id
  );
  res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!task) return res.status(404).json({ error: 'Tarefa não encontrada' });
  db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
  res.json({ ok: true });
});

module.exports = router;
