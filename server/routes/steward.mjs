import express from 'express';
import { db, withTransaction } from '../db.mjs';
import { assertSectionAccess, requireAuth, requireRole } from '../auth.mjs';
import {
  createNotification,
  logActivity,
  recalculateOrderAndTableStatus,
} from '../automation.mjs';
import { broadcastEvent } from '../events.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('steward', 'manager', 'admin'));

// Tables in steward's assigned sections ONLY
router.get('/tables', (req, res) => {
  const u = req.user;
  let tables = [];
  if (u.role === 'steward') {
    const secIds = u.section_ids.length ? u.section_ids : [-1];
    const ph = secIds.map(() => '?').join(',');
    tables = db
      .prepare(
        `SELECT t.*, s.name AS section_name, s.floor,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = t.active_order_id AND oi.status IN ('Ready','PickedUp','Delivered')) AS awaiting_serve_count,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = t.active_order_id AND oi.status = 'Served') AS served_count
         FROM restaurant_tables t
         JOIN sections s ON s.id = t.section_id
         WHERE t.section_id IN (${ph})
         ORDER BY t.section_id, t.id`
      )
      .all(...secIds);
  } else {
    tables = db
      .prepare(
        `SELECT t.*, s.name AS section_name, s.floor,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = t.active_order_id AND oi.status IN ('Ready','PickedUp','Delivered')) AS awaiting_serve_count,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = t.active_order_id AND oi.status = 'Served') AS served_count
         FROM restaurant_tables t
         JOIN sections s ON s.id = t.section_id
         ORDER BY t.section_id, t.id`
      )
      .all();
  }
  res.json({ tables });
});

// Queue of food items ready/delivered to steward's assigned sections
router.get('/queue', (req, res) => {
  const u = req.user;
  let rows = [];
  if (u.role === 'steward') {
    const secIds = u.section_ids.length ? u.section_ids : [-1];
    const ph = secIds.map(() => '?').join(',');
    rows = db
      .prepare(
        `SELECT oi.*, k.kot_number, t.table_number, s.name AS section_name, s.id AS section_id,
                d.name AS department_name, d.color AS department_color,
                p.full_name AS pickup_boy_name, cap.full_name AS captain_name
         FROM order_items oi
         JOIN kots k ON k.id = oi.kot_id
         JOIN orders o ON o.id = oi.order_id
         JOIN restaurant_tables t ON t.id = k.table_id
         JOIN sections s ON s.id = t.section_id
         JOIN kitchen_departments d ON d.id = oi.department_id
         JOIN staff cap ON cap.id = o.captain_id
         LEFT JOIN staff p ON p.id = oi.pickup_boy_id
         WHERE t.section_id IN (${ph}) AND oi.status IN ('Ready','PickedUp','Delivered')
         ORDER BY CASE oi.status WHEN 'Delivered' THEN 1 WHEN 'PickedUp' THEN 2 WHEN 'Ready' THEN 3 END, oi.ready_at ASC`
      )
      .all(...secIds);
  } else {
    rows = db
      .prepare(
        `SELECT oi.*, k.kot_number, t.table_number, s.name AS section_name, s.id AS section_id,
                d.name AS department_name, d.color AS department_color,
                p.full_name AS pickup_boy_name, cap.full_name AS captain_name
         FROM order_items oi
         JOIN kots k ON k.id = oi.kot_id
         JOIN orders o ON o.id = oi.order_id
         JOIN restaurant_tables t ON t.id = k.table_id
         JOIN sections s ON s.id = t.section_id
         JOIN kitchen_departments d ON d.id = oi.department_id
         JOIN staff cap ON cap.id = o.captain_id
         LEFT JOIN staff p ON p.id = oi.pickup_boy_id
         WHERE oi.status IN ('Ready','PickedUp','Delivered')
         ORDER BY CASE oi.status WHEN 'Delivered' THEN 1 WHEN 'PickedUp' THEN 2 WHEN 'Ready' THEN 3 END, oi.ready_at ASC`
      )
      .all();
  }
  res.json({ items: rows });
});

// Confirm serving an item to the table (enforces section isolation!)
router.post('/items/:itemId/serve', (req, res) => {
  const itemId = Number(req.params.itemId);
  try {
    withTransaction(() => {
      const item = db
        .prepare(
          `SELECT oi.*, t.table_number, t.section_id, k.kot_number, o.captain_id
           FROM order_items oi
           JOIN kots k ON k.id = oi.kot_id
           JOIN orders o ON o.id = oi.order_id
           JOIN restaurant_tables t ON t.id = k.table_id
           WHERE oi.id = ?`
        )
        .get(itemId);
      if (!item) throw Object.assign(new Error('Item not found'), { status: 404 });
      if (!assertSectionAccess(req.user, item.section_id)) {
        throw Object.assign(new Error('Stewards can serve only tables in their assigned section'), { status: 403 });
      }
      if (!['Ready', 'PickedUp', 'Delivered'].includes(item.status)) {
        throw Object.assign(new Error('Item is not ready to serve yet'), { status: 400 });
      }

      db.prepare(
        `UPDATE order_items
         SET status = 'Served',
             steward_id = ?,
             served_at = datetime('now'),
             serve_seconds = MAX(10, CAST((julianday('now') - julianday(created_at)) * 86400 AS INTEGER))
         WHERE id = ?`
      ).run(req.user.id, itemId);

      // Associate steward with order for feedback attribution
      db.prepare('UPDATE orders SET steward_id = COALESCE(steward_id, ?) WHERE id = ?').run(req.user.id, item.order_id);

      recalculateOrderAndTableStatus(item.order_id, req.user);

      createNotification({
        targetRole: 'captain',
        targetSectionId: item.section_id,
        title: `Served — ${item.table_number}`,
        message: `${item.quantity}x ${item.item_name} served by ${req.user.full_name}.`,
        entityType: 'order_item',
        entityId: item.id,
      });

      logActivity({
        actor: req.user,
        action: 'item_served',
        module: 'steward',
        entityType: 'order_item',
        entityId: item.id,
        summary: `${req.user.full_name} served ${item.quantity}x ${item.item_name} to ${item.table_number}`,
      });

      broadcastEvent('item_served', { itemId, tableNumber: item.table_number }, { sectionId: item.section_id });
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Served-order history (section isolated for steward)
router.get('/history', (req, res) => {
  const u = req.user;
  let rows = [];
  if (u.role === 'steward') {
    const secIds = u.section_ids.length ? u.section_ids : [-1];
    const ph = secIds.map(() => '?').join(',');
    rows = db
      .prepare(
        `SELECT oi.id, oi.item_name, oi.quantity, oi.served_at, oi.serve_seconds,
                t.table_number, s.name AS section_name, d.name AS department_name,
                k.kot_number, stw.full_name AS steward_name
         FROM order_items oi
         JOIN kots k ON k.id = oi.kot_id
         JOIN restaurant_tables t ON t.id = k.table_id
         JOIN sections s ON s.id = t.section_id
         JOIN kitchen_departments d ON d.id = oi.department_id
         LEFT JOIN staff stw ON stw.id = oi.steward_id
         WHERE t.section_id IN (${ph}) AND oi.status = 'Served'
         ORDER BY oi.served_at DESC
         LIMIT 80`
      )
      .all(...secIds);
  } else {
    rows = db
      .prepare(
        `SELECT oi.id, oi.item_name, oi.quantity, oi.served_at, oi.serve_seconds,
                t.table_number, s.name AS section_name, d.name AS department_name,
                k.kot_number, stw.full_name AS steward_name
         FROM order_items oi
         JOIN kots k ON k.id = oi.kot_id
         JOIN restaurant_tables t ON t.id = k.table_id
         JOIN sections s ON s.id = t.section_id
         JOIN kitchen_departments d ON d.id = oi.department_id
         LEFT JOIN staff stw ON stw.id = oi.steward_id
         WHERE oi.status = 'Served'
         ORDER BY oi.served_at DESC
         LIMIT 80`
      )
      .all();
  }
  res.json({ served: rows });
});

export default router;
