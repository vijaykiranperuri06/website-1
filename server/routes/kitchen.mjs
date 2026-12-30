import express from 'express';
import { db, withTransaction } from '../db.mjs';
import { assertDepartmentAccess, requireAuth, requireRole } from '../auth.mjs';
import {
  createNotification,
  logActivity,
  recalculateOrderAndTableStatus,
} from '../automation.mjs';
import { broadcastEvent } from '../events.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('kitchen', 'manager', 'admin'));

// List departments (admin/manager sees all 5, kitchen sees assigned dept only)
router.get('/departments', (req, res) => {
  const rows = db.prepare('SELECT * FROM kitchen_departments ORDER BY display_order').all();
  if (req.user.role === 'kitchen') {
    return res.json({ departments: rows.filter((d) => d.id === req.user.department_id) });
  }
  res.json({ departments: rows });
});

// Active KOT queue isolated strictly to department
router.get('/kots', (req, res) => {
  const requestedDept = req.query.department_id ? Number(req.query.department_id) : null;
  let deptId = req.user.role === 'kitchen' ? req.user.department_id : requestedDept;

  if (req.user.role === 'kitchen' && requestedDept && requestedDept !== req.user.department_id) {
    return res.status(403).json({ error: 'Access denied to other kitchen departments' });
  }

  const where = deptId ? 'AND k.department_id = ?' : '';
  const params = deptId ? [deptId] : [];

  const kots = db
    .prepare(
      `SELECT k.*, t.table_number, s.name AS section_name, d.name AS department_name, d.color AS department_color, d.sla_minutes,
              cap.full_name AS captain_name, o.order_number, o.notes AS order_notes
       FROM kots k
       JOIN orders o ON o.id = k.order_id
       JOIN restaurant_tables t ON t.id = k.table_id
       JOIN sections s ON s.id = t.section_id
       JOIN kitchen_departments d ON d.id = k.department_id
       JOIN staff cap ON cap.id = k.captain_id
       WHERE k.status IN ('Pending','Preparing','Ready') ${where}
       ORDER BY CASE k.status WHEN 'Pending' THEN 1 WHEN 'Preparing' THEN 2 WHEN 'Ready' THEN 3 END, k.created_at ASC`
    )
    .all(...params);

  const itemsStmt = db.prepare(
    `SELECT * FROM order_items WHERE kot_id = ? ORDER BY id`
  );
  const enriched = kots.map((k) => ({
    ...k,
    items: itemsStmt.all(k.id),
  }));

  res.json({ kots: enriched });
});

// Update individual item status: Pending -> Preparing -> Ready
router.patch('/items/:itemId/status', (req, res) => {
  const itemId = Number(req.params.itemId);
  const { status } = req.body || {};
  if (!['Preparing', 'Ready'].includes(status)) {
    return res.status(400).json({ error: 'Kitchen can update status to Preparing or Ready' });
  }

  try {
    const result = withTransaction(() => {
      const item = db
        .prepare(
          `SELECT oi.*, t.table_number, t.section_id, k.kot_number, d.name AS department_name
           FROM order_items oi
           JOIN kots k ON k.id = oi.kot_id
           JOIN restaurant_tables t ON t.id = k.table_id
           JOIN kitchen_departments d ON d.id = oi.department_id
           WHERE oi.id = ?`
        )
        .get(itemId);
      if (!item) throw Object.assign(new Error('Order item not found'), { status: 404 });
      if (!assertDepartmentAccess(req.user, item.department_id)) {
        throw Object.assign(new Error('You can only update items for your assigned kitchen department'), { status: 403 });
      }
      if (['PickedUp', 'Delivered', 'Served'].includes(item.status)) {
        throw Object.assign(new Error('Item has already left the kitchen'), { status: 400 });
      }

      if (status === 'Preparing') {
        db.prepare(
          "UPDATE order_items SET status = 'Preparing', started_at = COALESCE(started_at, datetime('now')) WHERE id = ?"
        ).run(itemId);
        db.prepare(
          "UPDATE kots SET started_at = COALESCE(started_at, datetime('now')) WHERE id = ?"
        ).run(item.kot_id);
      } else if (status === 'Ready') {
        db.prepare(
          `UPDATE order_items
           SET status = 'Ready',
               started_at = COALESCE(started_at, datetime('now')),
               ready_at = datetime('now'),
               prep_seconds = MAX(10, CAST((julianday('now') - julianday(COALESCE(started_at, created_at))) * 86400 AS INTEGER))
           WHERE id = ?`
        ).run(itemId);

        const remaining = db
          .prepare("SELECT COUNT(*) AS cnt FROM order_items WHERE kot_id = ? AND status IN ('Pending','Preparing')")
          .get(item.kot_id).cnt;
        if (remaining === 0) {
          db.prepare(
            `UPDATE kots
             SET ready_at = datetime('now'),
                 prep_seconds = MAX(10, CAST((julianday('now') - julianday(COALESCE(started_at, created_at))) * 86400 AS INTEGER))
             WHERE id = ?`
          ).run(item.kot_id);
        }

        // Notify pickup boys & section steward & captain
        createNotification({
          targetRole: 'pickup',
          title: `Ready for Pickup — ${item.table_number}`,
          message: `${item.quantity}x ${item.item_name} (${item.department_name}, ${item.kot_number}) is ready at pass.`,
          entityType: 'order_item',
          entityId: item.id,
        });
        createNotification({
          targetRole: 'steward',
          targetSectionId: item.section_id,
          title: `Kitchen Ready — ${item.table_number}`,
          message: `${item.quantity}x ${item.item_name} (${item.department_name}) ready for pickup.`,
          entityType: 'order_item',
          entityId: item.id,
        });
        createNotification({
          targetRole: 'captain',
          targetSectionId: item.section_id,
          title: `Item Ready — ${item.table_number}`,
          message: `${item.quantity}x ${item.item_name} prepared by ${item.department_name}.`,
          entityType: 'order_item',
          entityId: item.id,
        });

        broadcastEvent('item_ready', {
          itemId: item.id,
          tableNumber: item.table_number,
          kotNumber: item.kot_number,
          departmentId: item.department_id,
        });
      }

      recalculateOrderAndTableStatus(item.order_id, req.user);

      logActivity({
        actor: req.user,
        action: `kitchen_item_${status.toLowerCase()}`,
        module: 'kitchen',
        entityType: 'order_item',
        entityId: item.id,
        summary: `${item.department_name}: ${item.quantity}x ${item.item_name} (${item.table_number}) marked ${status}`,
      });

      return db.prepare('SELECT * FROM order_items WHERE id = ?').get(itemId);
    });

    res.json({ item: result });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Bulk update whole KOT -> Preparing or Ready
router.patch('/kots/:kotId/status', (req, res) => {
  const kotId = Number(req.params.kotId);
  const { status } = req.body || {};
  if (!['Preparing', 'Ready'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  const kot = db
    .prepare(
      `SELECT k.*, t.table_number, t.section_id, d.name AS department_name
       FROM kots k
       JOIN restaurant_tables t ON t.id = k.table_id
       JOIN kitchen_departments d ON d.id = k.department_id
       WHERE k.id = ?`
    )
    .get(kotId);
  if (!kot) return res.status(404).json({ error: 'KOT not found' });
  if (!assertDepartmentAccess(req.user, kot.department_id)) {
    return res.status(403).json({ error: 'Access denied to other kitchen departments' });
  }

  withTransaction(() => {
    if (status === 'Preparing') {
      db.prepare(
        "UPDATE order_items SET status = 'Preparing', started_at = COALESCE(started_at, datetime('now')) WHERE kot_id = ? AND status = 'Pending'"
      ).run(kotId);
      db.prepare("UPDATE kots SET started_at = COALESCE(started_at, datetime('now')) WHERE id = ?").run(kotId);
    } else {
      db.prepare(
        `UPDATE order_items
         SET status = 'Ready',
             started_at = COALESCE(started_at, datetime('now')),
             ready_at = datetime('now'),
             prep_seconds = MAX(10, CAST((julianday('now') - julianday(COALESCE(started_at, created_at))) * 86400 AS INTEGER))
         WHERE kot_id = ? AND status IN ('Pending','Preparing')`
      ).run(kotId);
      db.prepare(
        `UPDATE kots
         SET started_at = COALESCE(started_at, datetime('now')),
             ready_at = datetime('now'),
             prep_seconds = MAX(10, CAST((julianday('now') - julianday(COALESCE(started_at, created_at))) * 86400 AS INTEGER))
         WHERE id = ?`
      ).run(kotId);

      createNotification({
        targetRole: 'pickup',
        title: `KOT Ready — ${kot.table_number}`,
        message: `${kot.kot_number} (${kot.department_name}) is completely ready for pickup.`,
        entityType: 'kot',
        entityId: kotId,
      });
      createNotification({
        targetRole: 'steward',
        targetSectionId: kot.section_id,
        title: `KOT Ready — ${kot.table_number}`,
        message: `${kot.kot_number} (${kot.department_name}) is ready at kitchen pass.`,
        entityType: 'kot',
        entityId: kotId,
      });
    }

    recalculateOrderAndTableStatus(kot.order_id, req.user);

    logActivity({
      actor: req.user,
      action: `kot_${status.toLowerCase()}`,
      module: 'kitchen',
      entityType: 'kot',
      entityId: kotId,
      summary: `${kot.department_name}: ${kot.kot_number} for ${kot.table_number} marked ${status}`,
    });
  });

  res.json({ ok: true });
});

// Department order history
router.get('/history', (req, res) => {
  const requestedDept = req.query.department_id ? Number(req.query.department_id) : null;
  const deptId = req.user.role === 'kitchen' ? req.user.department_id : requestedDept;
  const where = deptId ? 'WHERE k.department_id = ?' : '';
  const params = deptId ? [deptId] : [];

  const rows = db
    .prepare(
      `SELECT k.id, k.kot_number, k.status, k.created_at, k.started_at, k.ready_at, k.prep_seconds,
              t.table_number, d.name AS department_name, d.sla_minutes,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.kot_id = k.id) AS item_count,
              (SELECT GROUP_CONCAT(oi.quantity || 'x ' || oi.item_name, ', ') FROM order_items oi WHERE oi.kot_id = k.id) AS items_summary
       FROM kots k
       JOIN restaurant_tables t ON t.id = k.table_id
       JOIN kitchen_departments d ON d.id = k.department_id
       ${where}
       ORDER BY k.id DESC
       LIMIT 60`
    )
    .all(...params);
  res.json({ history: rows });
});

export default router;
