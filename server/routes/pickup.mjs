import express from 'express';
import { db, withTransaction } from '../db.mjs';
import { requireAuth, requireRole } from '../auth.mjs';
import {
  createNotification,
  logActivity,
  recalculateOrderAndTableStatus,
} from '../automation.mjs';
import { broadcastEvent } from '../events.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('pickup', 'manager', 'admin'));

// Queue of ready-to-pick-up items & currently collected in-transit items
router.get('/queue', (_req, res) => {
  const readyItems = db
    .prepare(
      `SELECT oi.*, k.kot_number, t.table_number, s.name AS section_name, s.id AS section_id,
              d.name AS department_name, d.color AS department_color,
              cap.full_name AS captain_name, p.full_name AS pickup_boy_name
       FROM order_items oi
       JOIN kots k ON k.id = oi.kot_id
       JOIN restaurant_tables t ON t.id = k.table_id
       JOIN sections s ON s.id = t.section_id
       JOIN kitchen_departments d ON d.id = oi.department_id
       JOIN orders o ON o.id = oi.order_id
       JOIN staff cap ON cap.id = o.captain_id
       LEFT JOIN staff p ON p.id = oi.pickup_boy_id
       WHERE oi.status IN ('Ready','PickedUp')
       ORDER BY CASE oi.status WHEN 'Ready' THEN 1 WHEN 'PickedUp' THEN 2 END, oi.ready_at ASC`
    )
    .all();

  res.json({ items: readyItems });
});

// Collect prepared item from kitchen pass
router.post('/items/:itemId/collect', (req, res) => {
  const itemId = Number(req.params.itemId);
  try {
    withTransaction(() => {
      const item = db
        .prepare(
          `SELECT oi.*, k.kot_number, t.id AS table_id, t.table_number, t.section_id, d.name AS department_name
           FROM order_items oi
           JOIN kots k ON k.id = oi.kot_id
           JOIN restaurant_tables t ON t.id = k.table_id
           JOIN kitchen_departments d ON d.id = oi.department_id
           WHERE oi.id = ?`
        )
        .get(itemId);
      if (!item) throw Object.assign(new Error('Item not found'), { status: 404 });
      if (item.status !== 'Ready') {
        throw Object.assign(new Error('Only Ready items can be collected'), { status: 400 });
      }

      db.prepare(
        "UPDATE order_items SET status = 'PickedUp', pickup_boy_id = ?, picked_up_at = datetime('now') WHERE id = ?"
      ).run(req.user.id, itemId);

      db.prepare(
        `INSERT INTO pickup_deliveries (order_item_id, kot_id, order_id, table_id, department_id, pickup_boy_id, status)
         VALUES (?, ?, ?, ?, ?, ?, 'Collected')`
      ).run(item.id, item.kot_id, item.order_id, item.table_id, item.department_id, req.user.id);

      recalculateOrderAndTableStatus(item.order_id, req.user);

      logActivity({
        actor: req.user,
        action: 'pickup_collected',
        module: 'pickup',
        entityType: 'order_item',
        entityId: item.id,
        summary: `${req.user.full_name} collected ${item.quantity}x ${item.item_name} (${item.department_name}) for ${item.table_number}`,
      });

      broadcastEvent('pickup_updated', { itemId, status: 'PickedUp', tableNumber: item.table_number });
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Mark item delivered to table / steward station
router.post('/items/:itemId/deliver', (req, res) => {
  const itemId = Number(req.params.itemId);
  const { notes = '' } = req.body || {};

  try {
    withTransaction(() => {
      const item = db
        .prepare(
          `SELECT oi.*, k.kot_number, t.id AS table_id, t.table_number, t.section_id, d.name AS department_name
           FROM order_items oi
           JOIN kots k ON k.id = oi.kot_id
           JOIN restaurant_tables t ON t.id = k.table_id
           JOIN kitchen_departments d ON d.id = oi.department_id
           WHERE oi.id = ?`
        )
        .get(itemId);
      if (!item) throw Object.assign(new Error('Item not found'), { status: 404 });
      if (!['Ready', 'PickedUp'].includes(item.status)) {
        throw Object.assign(new Error('Item must be Ready or PickedUp to deliver'), { status: 400 });
      }

      db.prepare(
        `UPDATE order_items
         SET status = 'Delivered',
             pickup_boy_id = COALESCE(pickup_boy_id, ?),
             picked_up_at = COALESCE(picked_up_at, datetime('now')),
             delivered_at = datetime('now')
         WHERE id = ?`
      ).run(req.user.id, itemId);

      const existing = db
        .prepare('SELECT id FROM pickup_deliveries WHERE order_item_id = ? ORDER BY id DESC LIMIT 1')
        .get(itemId);
      if (existing) {
        db.prepare(
          `UPDATE pickup_deliveries
           SET status = 'Delivered',
               delivered_at = datetime('now'),
               delivery_seconds = MAX(5, CAST((julianday('now') - julianday(collected_at)) * 86400 AS INTEGER)),
               notes = ?
           WHERE id = ?`
        ).run(String(notes || '').trim(), existing.id);
      } else {
        db.prepare(
          `INSERT INTO pickup_deliveries (order_item_id, kot_id, order_id, table_id, department_id, pickup_boy_id, status, delivered_at, delivery_seconds, notes)
           VALUES (?, ?, ?, ?, ?, ?, 'Delivered', datetime('now'), 5, ?)`
        ).run(item.id, item.kot_id, item.order_id, item.table_id, item.department_id, req.user.id, String(notes || '').trim());
      }

      recalculateOrderAndTableStatus(item.order_id, req.user);

      createNotification({
        targetRole: 'steward',
        targetSectionId: item.section_id,
        title: `Delivered to Table — ${item.table_number}`,
        message: `${item.quantity}x ${item.item_name} (${item.kot_number}) delivered by ${req.user.full_name}. Ready to serve.`,
        entityType: 'order_item',
        entityId: item.id,
      });

      logActivity({
        actor: req.user,
        action: 'pickup_delivered',
        module: 'pickup',
        entityType: 'order_item',
        entityId: item.id,
        summary: `${req.user.full_name} delivered ${item.quantity}x ${item.item_name} to ${item.table_number}`,
      });

      broadcastEvent('pickup_updated', { itemId, status: 'Delivered', tableNumber: item.table_number }, {
        sectionId: item.section_id,
      });
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Pickup & delivery history records
router.get('/history', (req, res) => {
  const mineOnly = req.user.role === 'pickup' && req.query.scope !== 'all';
  const where = mineOnly ? 'WHERE pd.pickup_boy_id = ?' : '';
  const params = mineOnly ? [req.user.id] : [];
  const rows = db
    .prepare(
      `SELECT pd.*, t.table_number, s.name AS section_name, d.name AS department_name,
              k.kot_number, oi.item_name, oi.quantity, st.full_name AS pickup_boy_name
       FROM pickup_deliveries pd
       JOIN restaurant_tables t ON t.id = pd.table_id
       JOIN sections s ON s.id = t.section_id
       JOIN kitchen_departments d ON d.id = pd.department_id
       JOIN kots k ON k.id = pd.kot_id
       JOIN order_items oi ON oi.id = pd.order_item_id
       JOIN staff st ON st.id = pd.pickup_boy_id
       ${where}
       ORDER BY pd.id DESC
       LIMIT 80`
    )
    .all(...params);
  res.json({ deliveries: rows });
});

export default router;
