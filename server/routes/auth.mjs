import express from 'express';
import { db } from '../db.mjs';
import {
  COOKIE_NAME,
  getStaffProfile,
  requireAuth,
  signToken,
  verifyPassword,
} from '../auth.mjs';
import { addSseClient } from '../events.mjs';
import { logActivity } from '../automation.mjs';

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  const cleanUser = String(username).trim().toLowerCase();
  const row = db
    .prepare(
      'SELECT id, username, password_hash, is_active FROM staff WHERE LOWER(username) = ? OR LOWER(email) = ?'
    )
    .get(cleanUser, cleanUser);

  if (!row || !verifyPassword(String(password), row.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  if (!row.is_active) {
    return res.status(403).json({ error: 'This account has been deactivated. Contact your manager.' });
  }

  const profile = getStaffProfile(row.id);
  const token = signToken({ sub: profile.id, role: profile.role });

  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 16}`
  );

  logActivity({
    actor: profile,
    action: 'login',
    module: 'auth',
    entityType: 'staff',
    entityId: profile.id,
    summary: `${profile.full_name} (${profile.role}) signed in`,
  });

  res.json({ token, user: profile });
});

router.post('/logout', requireAuth, (req, res) => {
  logActivity({
    actor: req.user,
    action: 'logout',
    module: 'auth',
    entityType: 'staff',
    entityId: req.user.id,
    summary: `${req.user.full_name} (${req.user.role}) signed out`,
  });
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  addSseClient(res, req.user);
});

router.get('/notifications', requireAuth, (req, res) => {
  const u = req.user;
  let rows = [];
  if (u.role === 'admin' || u.role === 'manager') {
    rows = db
      .prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 40')
      .all();
  } else if (u.role === 'kitchen') {
    rows = db
      .prepare(
        `SELECT * FROM notifications
         WHERE channel = 'in_app' AND (target_staff_id = ? OR target_department_id = ? OR (target_role = 'kitchen' AND target_department_id IS NULL))
         ORDER BY id DESC LIMIT 30`
      )
      .all(u.id, u.department_id);
  } else if (u.role === 'captain' || u.role === 'steward') {
    const secIds = u.section_ids.length ? u.section_ids : [-1];
    const placeholders = secIds.map(() => '?').join(',');
    rows = db
      .prepare(
        `SELECT * FROM notifications
         WHERE channel = 'in_app' AND (
           target_staff_id = ?
           OR (target_role = ? AND (target_section_id IS NULL OR target_section_id IN (${placeholders})))
         )
         ORDER BY id DESC LIMIT 30`
      )
      .all(u.id, u.role, ...secIds);
  } else {
    rows = db
      .prepare(
        `SELECT * FROM notifications
         WHERE channel = 'in_app' AND (target_staff_id = ? OR target_role = ?)
         ORDER BY id DESC LIMIT 30`
      )
      .all(u.id, u.role);
  }
  res.json({
    notifications: rows.map((n) => ({ ...n, is_read: Boolean(n.is_read) })),
    unread_count: rows.filter((n) => !n.is_read).length,
  });
});

router.post('/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

router.post('/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
  res.json({ ok: true });
});

// Public demo directory (names/usernames/roles ONLY — no secrets, helps reviewers explore every role!)
router.get('/demo-accounts', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT s.username, s.full_name, s.role, d.name AS department_name,
              GROUP_CONCAT(sec.name, ', ') AS section_names
       FROM staff s
       LEFT JOIN kitchen_departments d ON d.id = s.department_id
       LEFT JOIN staff_sections ss ON ss.staff_id = s.id
       LEFT JOIN sections sec ON sec.id = ss.section_id
       WHERE s.is_active = 1
       GROUP BY s.id
       ORDER BY CASE s.role
         WHEN 'admin' THEN 1
         WHEN 'manager' THEN 2
         WHEN 'captain' THEN 3
         WHEN 'kitchen' THEN 4
         WHEN 'pickup' THEN 5
         WHEN 'steward' THEN 6
       END, s.id`
    )
    .all();
  res.json({ accounts: rows });
});

export default router;
