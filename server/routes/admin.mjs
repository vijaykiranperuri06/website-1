import express from 'express';
import { db } from '../db.mjs';
import { requireAuth, requireRole } from '../auth.mjs';
import {
  creditLoyaltyPoints,
  getLoyaltyRules,
  getSetting,
  logActivity,
  setSetting,
} from '../automation.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

// Executive CEO Overview
router.get('/overview', (_req, res) => {
  const kpis = db
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(grand_total), 0) FROM bills WHERE date(generated_at) = date('now') AND payment_status = 'Paid') AS today_revenue,
         (SELECT COALESCE(SUM(grand_total), 0) FROM bills WHERE strftime('%Y-%m', generated_at) = strftime('%Y-%m', 'now') AND payment_status = 'Paid') AS month_revenue,
         (SELECT COALESCE(SUM(grand_total), 0) FROM bills WHERE payment_status = 'Paid') AS total_revenue,
         (SELECT COUNT(*) FROM orders WHERE date(opened_at) = date('now')) AS today_orders,
         (SELECT COUNT(*) FROM customers) AS total_customers,
         (SELECT COALESCE(SUM(loyalty_points), 0) FROM customers) AS total_loyalty_points,
         (SELECT ROUND(AVG(overall_rating), 2) FROM feedbacks) AS avg_rating,
         (SELECT COUNT(*) FROM feedbacks) AS total_feedbacks,
         (SELECT COUNT(*) FROM activity_logs WHERE is_manager_action = 1 AND date(created_at) = date('now')) AS manager_actions_today,
         (SELECT COUNT(*) FROM activity_logs WHERE action = 'table_closed_no_bill') AS no_bill_closures,
         (SELECT COUNT(*) FROM bills WHERE pos_synced = 1) AS pos_synced_bills`
    )
    .get();

  const dailySales = db
    .prepare(
      `SELECT date(generated_at) AS day, ROUND(SUM(grand_total), 2) AS revenue, COUNT(*) AS bills
       FROM bills
       WHERE payment_status = 'Paid'
       GROUP BY date(generated_at)
       ORDER BY day DESC
       LIMIT 14`
    )
    .all()
    .reverse();

  const deptSales = db
    .prepare(
      `SELECT d.name AS department, d.color, ROUND(SUM(oi.total_price), 2) AS revenue, SUM(oi.quantity) AS qty
       FROM order_items oi
       JOIN kitchen_departments d ON d.id = oi.department_id
       GROUP BY d.id
       ORDER BY revenue DESC`
    )
    .all();

  const recentManagerActions = db
    .prepare(
      `SELECT * FROM activity_logs WHERE is_manager_action = 1 ORDER BY id DESC LIMIT 20`
    )
    .all();

  res.json({ kpis, dailySales, deptSales, recentManagerActions });
});

// Live customer directory + loyalty stats
router.get('/customers', (req, res) => {
  const search = String(req.query.search || '').trim();
  const where = search ? 'WHERE name LIKE ? OR phone LIKE ? OR email LIKE ?' : '';
  const params = search ? [`%${search}%`, `%${search}%`, `%${search}%`] : [];

  const customers = db
    .prepare(`SELECT * FROM customers ${where} ORDER BY total_spent DESC, id DESC LIMIT 200`)
    .all(...params);

  res.json({ customers });
});

router.get('/customers/:id/transactions', (req, res) => {
  const cid = Number(req.params.id);
  const rows = db
    .prepare(
      `SELECT lt.*, b.bill_number
       FROM loyalty_transactions lt
       LEFT JOIN bills b ON b.id = lt.bill_id
       WHERE lt.customer_id = ?
       ORDER BY lt.id DESC
       LIMIT 60`
    )
    .all(cid);
  res.json({ transactions: rows });
});

router.post('/customers/:id/adjust-points', (req, res) => {
  const cid = Number(req.params.id);
  const { points, description = 'Manual admin adjustment' } = req.body || {};
  const pts = parseInt(points, 10);
  if (!Number.isFinite(pts) || pts === 0) {
    return res.status(400).json({ error: 'Provide a non-zero integer point adjustment' });
  }
  const resObj = creditLoyaltyPoints({
    customerId: cid,
    type: 'Adjust',
    points: pts,
    description: String(description).trim(),
    actorId: req.user.id,
  });
  if (!resObj) return res.status(404).json({ error: 'Customer not found' });

  logActivity({
    actor: req.user,
    action: 'loyalty_points_adjusted',
    module: 'loyalty',
    entityType: 'customer',
    entityId: cid,
    summary: `Adjusted customer #${cid} loyalty points by ${pts > 0 ? '+' : ''}${pts}`,
    details: { description, balanceAfter: resObj.balanceAfter },
  });
  res.json(resObj);
});

// Monitor all managers + morning review dashboard
router.get('/managers', (_req, res) => {
  const managers = db
    .prepare(
      `SELECT s.id, s.employee_code, s.full_name, s.email, s.phone, s.shift, s.is_active, s.is_available,
              (SELECT COUNT(*) FROM activity_logs al WHERE al.actor_id = s.id AND al.is_manager_action = 1) AS total_actions,
              (SELECT COUNT(*) FROM activity_logs al WHERE al.actor_id = s.id AND date(al.created_at) = date('now')) AS actions_today,
              (SELECT COUNT(*) FROM activity_logs al WHERE al.actor_id = s.id AND al.action = 'table_closed_no_bill') AS no_bill_closures,
              (SELECT MAX(al.created_at) FROM activity_logs al WHERE al.actor_id = s.id) AS last_action_at,
              (SELECT ROUND(AVG(mr.rating), 2) FROM manager_reviews mr WHERE mr.manager_id = s.id) AS avg_review_rating
       FROM staff s
       WHERE s.role = 'manager'
       ORDER BY s.id`
    )
    .all();

  const reviews = db
    .prepare(
      `SELECT mr.*, m.full_name AS manager_name, r.full_name AS reviewer_name
       FROM manager_reviews mr
       JOIN staff m ON m.id = mr.manager_id
       JOIN staff r ON r.id = mr.reviewed_by
       ORDER BY mr.id DESC
       LIMIT 30`
    )
    .all();

  res.json({ managers, reviews });
});

router.post('/managers/:id/review', (req, res) => {
  const managerId = Number(req.params.id);
  const { rating, notes = '', review_date } = req.body || {};
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5' });
  }
  const dateStr = review_date || new Date().toISOString().slice(0, 10);
  const metrics = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM activity_logs WHERE actor_id = ? AND date(created_at) = ?) AS actions_count,
         (SELECT COUNT(*) FROM activity_logs WHERE actor_id = ? AND action = 'table_closed_no_bill' AND date(created_at) = ?) AS no_bill_closures`
    )
    .get(managerId, dateStr, managerId, dateStr);

  const info = db
    .prepare(
      `INSERT INTO manager_reviews (manager_id, review_date, reviewed_by, rating, notes, metrics_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(managerId, dateStr, req.user.id, r, String(notes).trim(), JSON.stringify(metrics));

  logActivity({
    actor: req.user,
    action: 'manager_morning_review',
    module: 'admin',
    entityType: 'manager_review',
    entityId: Number(info.lastInsertRowid),
    summary: `Completed morning review for manager #${managerId} (${r}/5)`,
  });

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

// Complete activity & manager action logs
router.get('/activity-logs', (req, res) => {
  const managerOnly = req.query.manager_only === 'true';
  const moduleFilter = req.query.module ? String(req.query.module) : '';
  const clauses = [];
  const params = [];
  if (managerOnly) clauses.push('is_manager_action = 1');
  if (moduleFilter) {
    clauses.push('module = ?');
    params.push(moduleFilter);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const logs = db
    .prepare(`SELECT * FROM activity_logs ${where} ORDER BY id DESC LIMIT 200`)
    .all(...params);
  res.json({ logs });
});

// Loyalty rules config
router.get('/loyalty-rules', (_req, res) => {
  res.json({ rules: getLoyaltyRules() });
});

router.put('/loyalty-rules', (req, res) => {
  const curr = getLoyaltyRules();
  const {
    points_per_unit = curr.points_per_unit,
    currency_per_unit = curr.currency_per_unit,
    min_bill_amount = curr.min_bill_amount,
    feedback_bonus_points = curr.feedback_bonus_points,
    point_value_in_currency = curr.point_value_in_currency,
    silver_threshold = curr.silver_threshold,
    gold_threshold = curr.gold_threshold,
    platinum_threshold = curr.platinum_threshold,
    is_active = curr.is_active,
  } = req.body || {};

  db.prepare(
    `UPDATE loyalty_rules
     SET points_per_unit = ?, currency_per_unit = ?, min_bill_amount = ?, feedback_bonus_points = ?,
         point_value_in_currency = ?, silver_threshold = ?, gold_threshold = ?, platinum_threshold = ?,
         is_active = ?, updated_by = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    Number(points_per_unit),
    Number(currency_per_unit),
    Number(min_bill_amount),
    Number(feedback_bonus_points),
    Number(point_value_in_currency),
    Number(silver_threshold),
    Number(gold_threshold),
    Number(platinum_threshold),
    is_active ? 1 : 0,
    req.user.id
  );

  logActivity({
    actor: req.user,
    action: 'loyalty_rules_updated',
    module: 'loyalty',
    entityType: 'loyalty_rules',
    entityId: 1,
    summary: `Updated loyalty rules: ${points_per_unit} pts / ₹${currency_per_unit}, feedback bonus ${feedback_bonus_points} pts`,
  });

  res.json({ rules: getLoyaltyRules() });
});

// Integrations: POS sync logs + WhatsApp notification logs + Settings
router.get('/integrations', (_req, res) => {
  res.json({
    restaurant: getSetting('restaurant', {}),
    whatsapp: getSetting('whatsapp', {}),
    pos: getSetting('pos', {}),
    pos_logs: db.prepare('SELECT * FROM pos_sync_logs ORDER BY id DESC LIMIT 40').all(),
    whatsapp_logs: db.prepare("SELECT * FROM notifications WHERE channel = 'whatsapp' ORDER BY id DESC LIMIT 40").all(),
  });
});

router.put('/settings/:key', (req, res) => {
  const key = req.params.key;
  if (!['restaurant', 'whatsapp', 'pos'].includes(key)) {
    return res.status(400).json({ error: 'Invalid settings key' });
  }
  setSetting(key, req.body || {});
  logActivity({
    actor: req.user,
    action: 'settings_updated',
    module: 'settings',
    entityType: 'settings',
    summary: `Updated ${key} configuration`,
  });
  res.json({ ok: true, value: getSetting(key) });
});

export default router;
