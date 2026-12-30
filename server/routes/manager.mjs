import crypto from 'node:crypto';
import express from 'express';
import { db, withTransaction } from '../db.mjs';
import { getStaffProfile, hashPassword, requireAuth, requireRole } from '../auth.mjs';
import { logActivity, logTableActivity } from '../automation.mjs';
import { broadcastEvent } from '../events.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('manager', 'admin'));

// Reference metadata (sections & departments)
router.get('/meta', (_req, res) => {
  const sections = db.prepare('SELECT * FROM sections ORDER BY id').all().map((s) => ({ ...s, is_open: Boolean(s.is_open) }));
  const departments = db.prepare('SELECT * FROM kitchen_departments ORDER BY display_order').all();
  const categories = db.prepare('SELECT * FROM menu_categories ORDER BY display_order').all();
  res.json({ sections, departments, categories });
});

// Live restaurant monitoring snapshot
router.get('/overview', (_req, res) => {
  const todayStats = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM restaurant_tables) AS total_tables,
         (SELECT COUNT(*) FROM restaurant_tables WHERE status != 'Available') AS active_tables,
         (SELECT COUNT(*) FROM restaurant_tables WHERE is_locked = 1) AS locked_tables,
         (SELECT COUNT(*) FROM orders WHERE status NOT IN ('Completed','ClosedNoBill')) AS live_orders,
         (SELECT COUNT(*) FROM kots WHERE status IN ('Pending','Preparing')) AS active_kots,
         (SELECT COUNT(*) FROM order_items WHERE status = 'Ready') AS awaiting_pickup,
         (SELECT COUNT(*) FROM order_items WHERE status = 'Delivered') AS awaiting_serve,
         (SELECT COALESCE(SUM(grand_total), 0) FROM bills WHERE date(generated_at) = date('now') AND payment_status = 'Paid') AS today_revenue,
         (SELECT COUNT(*) FROM bills WHERE payment_status = 'Pending') AS pending_bills,
         (SELECT COUNT(*) FROM staff WHERE is_active = 1 AND is_available = 1) AS staff_on_duty`
    )
    .get();

  const liveOrders = db
    .prepare(
      `SELECT o.*, t.table_number, s.name AS section_name, cap.full_name AS captain_name, stw.full_name AS steward_name,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id AND oi.status = 'Served') AS served_count,
              (SELECT COALESCE(SUM(oi.total_price), 0) FROM order_items oi WHERE oi.order_id = o.id) AS subtotal
       FROM orders o
       JOIN restaurant_tables t ON t.id = o.table_id
       JOIN sections s ON s.id = o.section_id
       JOIN staff cap ON cap.id = o.captain_id
       LEFT JOIN staff stw ON stw.id = o.steward_id
       WHERE o.status NOT IN ('Completed','ClosedNoBill')
       ORDER BY o.opened_at ASC`
    )
    .all();

  const departmentQueue = db
    .prepare(
      `SELECT d.id, d.name, d.color, d.sla_minutes,
              SUM(CASE WHEN oi.status = 'Pending' THEN 1 ELSE 0 END) AS pending_items,
              SUM(CASE WHEN oi.status = 'Preparing' THEN 1 ELSE 0 END) AS preparing_items,
              SUM(CASE WHEN oi.status = 'Ready' THEN 1 ELSE 0 END) AS ready_items,
              ROUND(AVG(CASE WHEN date(oi.created_at) = date('now') AND oi.prep_seconds IS NOT NULL THEN oi.prep_seconds / 60.0 END), 1) AS avg_prep_mins
       FROM kitchen_departments d
       LEFT JOIN order_items oi ON oi.department_id = d.id
       GROUP BY d.id
       ORDER BY d.display_order`
    )
    .all();

  const recentKots = db
    .prepare(
      `SELECT k.id, k.kot_number, k.status, k.created_at, k.prep_seconds, t.table_number, d.name AS department_name, d.color AS department_color,
              (SELECT COUNT(*) FROM order_items oi WHERE oi.kot_id = k.id) AS item_count
       FROM kots k
       JOIN restaurant_tables t ON t.id = k.table_id
       JOIN kitchen_departments d ON d.id = k.department_id
       ORDER BY k.id DESC
       LIMIT 16`
    )
    .all();

  const activeBills = db
    .prepare(
      `SELECT b.*, t.table_number, s.name AS section_name, cap.full_name AS captain_name
       FROM bills b
       JOIN restaurant_tables t ON t.id = b.table_id
       JOIN sections s ON s.id = b.section_id
       JOIN staff cap ON cap.id = b.captain_id
       ORDER BY b.id DESC
       LIMIT 20`
    )
    .all();

  res.json({ stats: todayStats, liveOrders, departmentQueue, recentKots, activeBills });
});

// ========== STAFF MANAGEMENT ==========
router.get('/staff', (_req, res) => {
  const rows = db.prepare('SELECT id FROM staff ORDER BY role, id').all();
  res.json({ staff: rows.map((r) => getStaffProfile(r.id)) });
});

router.post('/staff', (req, res) => {
  const {
    full_name,
    email,
    phone = '',
    username,
    password = 'Welcome@123',
    role,
    department_id = null,
    section_ids = [],
    shift = 'Full Day',
  } = req.body || {};

  if (!full_name || !email || !username || !role) {
    return res.status(400).json({ error: 'Name, email, username, and role are required' });
  }
  if (!['manager', 'captain', 'steward', 'kitchen', 'pickup', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  if (role === 'admin' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only Admin/CEO can create Admin accounts' });
  }
  if (role === 'kitchen' && !department_id) {
    return res.status(400).json({ error: 'Kitchen staff must be assigned a department' });
  }

  try {
    const staffId = withTransaction(() => {
      const code = `EMP-${Math.floor(500 + Math.random() * 499)}-${Date.now().toString().slice(-3)}`;
      const info = db
        .prepare(
          `INSERT INTO staff (employee_code, full_name, email, phone, username, password_hash, role, department_id, shift)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          String(full_name).trim(),
          String(email).trim().toLowerCase(),
          String(phone || '').trim(),
          String(username).trim().toLowerCase(),
          hashPassword(String(password)),
          role,
          role === 'kitchen' ? Number(department_id) : null,
          shift
        );
      const id = Number(info.lastInsertRowid);
      if (['captain', 'steward'].includes(role) && Array.isArray(section_ids)) {
        const insSS = db.prepare('INSERT OR IGNORE INTO staff_sections (staff_id, section_id) VALUES (?, ?)');
        for (const sid of section_ids) insSS.run(id, Number(sid));
      }
      logActivity({
        actor: req.user,
        action: 'staff_created',
        module: 'staff',
        entityType: 'staff',
        entityId: id,
        summary: `Added staff member ${full_name} (${role})`,
        details: { username, role, shift, section_ids, department_id },
      });
      return id;
    });
    res.status(201).json({ staff: getStaffProfile(staffId) });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Username or email already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

router.put('/staff/:id', (req, res) => {
  const staffId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM staff WHERE id = ?').get(staffId);
  if (!existing) return res.status(404).json({ error: 'Staff member not found' });

  const {
    full_name = existing.full_name,
    phone = existing.phone,
    role = existing.role,
    department_id = existing.department_id,
    section_ids,
    shift = existing.shift,
    is_available = existing.is_available,
    is_active = existing.is_active,
    password,
  } = req.body || {};

  if (existing.role === 'admin' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Managers cannot modify Admin accounts' });
  }

  withTransaction(() => {
    db.prepare(
      `UPDATE staff
       SET full_name = ?, phone = ?, role = ?, department_id = ?, shift = ?, is_available = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      String(full_name).trim(),
      String(phone || '').trim(),
      role,
      role === 'kitchen' ? Number(department_id) || null : null,
      shift,
      is_available ? 1 : 0,
      is_active ? 1 : 0,
      staffId
    );

    if (password && String(password).length >= 6) {
      db.prepare('UPDATE staff SET password_hash = ? WHERE id = ?').run(hashPassword(String(password)), staffId);
    }

    if (Array.isArray(section_ids)) {
      db.prepare('DELETE FROM staff_sections WHERE staff_id = ?').run(staffId);
      const insSS = db.prepare('INSERT OR IGNORE INTO staff_sections (staff_id, section_id) VALUES (?, ?)');
      for (const sid of section_ids) insSS.run(staffId, Number(sid));
    }

    logActivity({
      actor: req.user,
      action: is_active ? 'staff_updated' : 'staff_deactivated',
      module: 'staff',
      entityType: 'staff',
      entityId: staffId,
      summary: `Updated staff ${full_name} (role: ${role}, shift: ${shift}, active: ${Boolean(is_active)})`,
      details: { role, shift, is_available: Boolean(is_available), is_active: Boolean(is_active), section_ids },
    });
  });

  res.json({ staff: getStaffProfile(staffId) });
});

// ========== TABLE & SECTION MANAGEMENT ==========
router.get('/tables', (_req, res) => {
  const tables = db
    .prepare(
      `SELECT t.*, s.name AS section_name, s.floor, s.is_open AS section_open,
              o.order_number AS active_order_number,
              (SELECT b.id FROM bills b WHERE b.order_id = t.active_order_id LIMIT 1) AS active_bill_id,
              (SELECT b.payment_status FROM bills b WHERE b.order_id = t.active_order_id LIMIT 1) AS active_bill_status,
              tc.label AS club_label,
              lk.full_name AS locked_by_name
       FROM restaurant_tables t
       JOIN sections s ON s.id = t.section_id
       LEFT JOIN orders o ON o.id = t.active_order_id
       LEFT JOIN table_clubs tc ON tc.id = t.club_group_id AND tc.is_active = 1
       LEFT JOIN staff lk ON lk.id = t.locked_by
       ORDER BY t.section_id, t.id`
    )
    .all()
    .map((t) => ({ ...t, is_locked: Boolean(t.is_locked), section_open: Boolean(t.section_open) }));

  const clubs = db
    .prepare("SELECT * FROM table_clubs WHERE is_active = 1 ORDER BY id DESC")
    .all()
    .map((c) => ({ ...c, table_ids: JSON.parse(c.table_ids_json) }));

  const sections = db.prepare('SELECT * FROM sections ORDER BY id').all().map((s) => ({ ...s, is_open: Boolean(s.is_open) }));

  res.json({ tables, clubs, sections });
});

// Regenerate table QR code
router.post('/tables/:id/regenerate-qr', (req, res) => {
  const tableId = Number(req.params.id);
  const table = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(tableId);
  if (!table) return res.status(404).json({ error: 'Table not found' });
  const newToken = `QR-${table.table_number.replace('-', '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  db.prepare("UPDATE restaurant_tables SET qr_token = ?, updated_at = datetime('now') WHERE id = ?").run(newToken, tableId);
  logTableActivity({ tableId, action: 'qr_regenerated', reason: `New QR ${newToken}`, actor: req.user });
  logActivity({
    actor: req.user,
    action: 'qr_regenerated',
    module: 'tables',
    entityType: 'table',
    entityId: tableId,
    summary: `Regenerated QR code for table ${table.table_number}`,
  });
  res.json({ qr_token: newToken });
});

// Lock / Unlock table
router.patch('/tables/:id/lock', (req, res) => {
  const tableId = Number(req.params.id);
  const { is_locked, reason = '' } = req.body || {};
  const table = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(tableId);
  if (!table) return res.status(404).json({ error: 'Table not found' });

  db.prepare(
    "UPDATE restaurant_tables SET is_locked = ?, locked_reason = ?, locked_by = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(is_locked ? 1 : 0, is_locked ? String(reason || 'Locked by manager').trim() : '', is_locked ? req.user.id : null, tableId);

  logTableActivity({
    tableId,
    action: is_locked ? 'table_locked' : 'table_unlocked',
    reason: is_locked ? reason : 'Unlocked',
    actor: req.user,
  });
  logActivity({
    actor: req.user,
    action: is_locked ? 'table_locked' : 'table_unlocked',
    module: 'tables',
    entityType: 'table',
    entityId: tableId,
    summary: `${is_locked ? 'Locked' : 'Unlocked'} table ${table.table_number}${reason ? ` — ${reason}` : ''}`,
    details: { reason },
  });
  broadcastEvent('table_updated', { tableId, is_locked: Boolean(is_locked) });
  res.json({ ok: true });
});

// Close table WITHOUT bill (MANDATORY reason, forbidden if bill already generated!)
router.post('/tables/:id/close-without-bill', (req, res) => {
  const tableId = Number(req.params.id);
  const { reason } = req.body || {};
  if (!reason || String(reason).trim().length < 5) {
    return res.status(400).json({ error: 'A detailed reason (at least 5 characters) is mandatory to close a table without a bill' });
  }

  try {
    withTransaction(() => {
      const table = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(tableId);
      if (!table) throw Object.assign(new Error('Table not found'), { status: 404 });

      if (table.active_order_id) {
        const bill = db.prepare('SELECT * FROM bills WHERE order_id = ?').get(table.active_order_id);
        if (bill) {
          throw Object.assign(
            new Error(`Cannot close ${table.table_number} without a bill because ${bill.bill_number} has already been generated. Complete payment instead.`),
            { status: 400 }
          );
        }
        db.prepare(
          "UPDATE orders SET status = 'ClosedNoBill', close_reason = ?, closed_by = ?, closed_at = datetime('now') WHERE id = ?"
        ).run(String(reason).trim(), req.user.id, table.active_order_id);
      }

      db.prepare(
        "UPDATE restaurant_tables SET status = 'Available', active_order_id = NULL, updated_at = datetime('now') WHERE id = ?"
      ).run(tableId);

      logTableActivity({
        tableId,
        orderId: table.active_order_id,
        action: 'closed_without_bill',
        fromStatus: table.status,
        toStatus: 'Available',
        reason: String(reason).trim(),
        actor: req.user,
      });

      logActivity({
        actor: req.user,
        action: 'table_closed_no_bill',
        module: 'tables',
        entityType: 'table',
        entityId: tableId,
        summary: `Closed table ${table.table_number} WITHOUT bill — Reason: ${String(reason).trim()}`,
        details: { table_number: table.table_number, order_id: table.active_order_id, reason: String(reason).trim() },
        isManagerAction: true,
      });

      broadcastEvent('table_released', { tableId, closedWithoutBill: true });
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Club multiple tables together
router.post('/tables/club', (req, res) => {
  const { table_ids, label } = req.body || {};
  if (!Array.isArray(table_ids) || table_ids.length < 2) {
    return res.status(400).json({ error: 'Select at least 2 tables to club together' });
  }
  const uniqueIds = [...new Set(table_ids.map(Number))];
  try {
    const club = withTransaction(() => {
      const ph = uniqueIds.map(() => '?').join(',');
      const tables = db.prepare(`SELECT * FROM restaurant_tables WHERE id IN (${ph})`).all(...uniqueIds);
      if (tables.length !== uniqueIds.length) throw Object.assign(new Error('Some tables not found'), { status: 404 });
      const sectionIds = new Set(tables.map((t) => t.section_id));
      if (sectionIds.size > 1) {
        throw Object.assign(new Error('Only tables within the same section can be clubbed together'), { status: 400 });
      }
      const sectionId = tables[0].section_id;
      const clubLabel = String(label || tables.map((t) => t.table_number).join(' + ')).trim();
      const info = db
        .prepare('INSERT INTO table_clubs (label, section_id, table_ids_json, created_by) VALUES (?, ?, ?, ?)')
        .run(clubLabel, sectionId, JSON.stringify(uniqueIds), req.user.id);
      const clubId = Number(info.lastInsertRowid);

      const upd = db.prepare("UPDATE restaurant_tables SET club_group_id = ?, updated_at = datetime('now') WHERE id = ?");
      for (const t of tables) {
        upd.run(clubId, t.id);
        logTableActivity({ tableId: t.id, action: 'table_clubbed', reason: `Clubbed into ${clubLabel}`, actor: req.user });
      }

      logActivity({
        actor: req.user,
        action: 'tables_clubbed',
        module: 'tables',
        entityType: 'table_club',
        entityId: clubId,
        summary: `Clubbed tables: ${clubLabel}`,
        details: { table_ids: uniqueIds },
      });

      return { id: clubId, label: clubLabel, table_ids: uniqueIds };
    });

    broadcastEvent('table_updated', { club });
    res.status(201).json({ club });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Disband clubbed tables
router.post('/tables/club/:clubId/disband', (req, res) => {
  const clubId = Number(req.params.clubId);
  const club = db.prepare('SELECT * FROM table_clubs WHERE id = ? AND is_active = 1').get(clubId);
  if (!club) return res.status(404).json({ error: 'Active club group not found' });

  withTransaction(() => {
    db.prepare("UPDATE table_clubs SET is_active = 0, disbanded_at = datetime('now') WHERE id = ?").run(clubId);
    db.prepare("UPDATE restaurant_tables SET club_group_id = NULL, updated_at = datetime('now') WHERE club_group_id = ?").run(clubId);
    logActivity({
      actor: req.user,
      action: 'tables_unclubbed',
      module: 'tables',
      entityType: 'table_club',
      entityId: clubId,
      summary: `Disbanded table club: ${club.label}`,
    });
  });

  broadcastEvent('table_updated', { clubId, disbanded: true });
  res.json({ ok: true });
});

// Open or close an entire section
router.patch('/sections/:id/toggle', (req, res) => {
  const sectionId = Number(req.params.id);
  const { is_open, reason = '' } = req.body || {};
  const sec = db.prepare('SELECT * FROM sections WHERE id = ?').get(sectionId);
  if (!sec) return res.status(404).json({ error: 'Section not found' });

  db.prepare(
    "UPDATE sections SET is_open = ?, closed_reason = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(is_open ? 1 : 0, is_open ? '' : String(reason || 'Closed by manager').trim(), sectionId);

  logActivity({
    actor: req.user,
    action: is_open ? 'section_opened' : 'section_closed',
    module: 'tables',
    entityType: 'section',
    entityId: sectionId,
    summary: `${is_open ? 'Opened' : 'Closed'} section ${sec.name}${reason ? ` — ${reason}` : ''}`,
    details: { is_open: Boolean(is_open), reason },
  });

  broadcastEvent('section_updated', { sectionId, is_open: Boolean(is_open) });
  res.json({ ok: true });
});

// Table activity history
router.get('/table-history', (req, res) => {
  const tableId = req.query.table_id ? Number(req.query.table_id) : null;
  const where = tableId ? 'WHERE tal.table_id = ?' : '';
  const params = tableId ? [tableId] : [];
  const rows = db
    .prepare(
      `SELECT tal.*, t.table_number, s.name AS section_name
       FROM table_activity_logs tal
       JOIN restaurant_tables t ON t.id = tal.table_id
       JOIN sections s ON s.id = t.section_id
       ${where}
       ORDER BY tal.id DESC
       LIMIT 100`
    )
    .all(...params);
  res.json({ history: rows });
});

// Menu item availability toggle & creation
router.get('/menu', (_req, res) => {
  const items = db
    .prepare(
      `SELECT m.*, d.name AS department_name, c.name AS category_name
       FROM menu_items m
       JOIN kitchen_departments d ON d.id = m.department_id
       JOIN menu_categories c ON c.id = m.category_id
       ORDER BY c.display_order, m.name`
    )
    .all()
    .map((m) => ({
      ...m,
      is_veg: Boolean(m.is_veg),
      is_bestseller: Boolean(m.is_bestseller),
      is_available: Boolean(m.is_available),
    }));
  res.json({ items });
});

router.patch('/menu/:id/availability', (req, res) => {
  const id = Number(req.params.id);
  const { is_available } = req.body || {};
  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  if (!item) return res.status(404).json({ error: 'Menu item not found' });
  db.prepare("UPDATE menu_items SET is_available = ?, updated_at = datetime('now') WHERE id = ?").run(is_available ? 1 : 0, id);
  logActivity({
    actor: req.user,
    action: 'menu_availability_updated',
    module: 'menu',
    entityType: 'menu_item',
    entityId: id,
    summary: `Marked ${item.name} as ${is_available ? 'Available' : 'Unavailable'}`,
  });
  res.json({ ok: true });
});

router.post('/menu', (req, res) => {
  const { category_id, department_id, name, code, description = '', price, is_veg = true, prep_time_mins = 12, spice_level = 'Medium' } = req.body || {};
  if (!category_id || !department_id || !name || !code || price === undefined) {
    return res.status(400).json({ error: 'Category, department, name, code, and price are required' });
  }
  try {
    const info = db
      .prepare(
        `INSERT INTO menu_items (category_id, department_id, name, code, description, price, is_veg, prep_time_mins, spice_level, image_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '/food/north.svg')`
      )
      .run(Number(category_id), Number(department_id), name, String(code).toUpperCase(), description, Number(price), is_veg ? 1 : 0, Number(prep_time_mins), spice_level);
    logActivity({
      actor: req.user,
      action: 'menu_item_created',
      module: 'menu',
      entityType: 'menu_item',
      entityId: Number(info.lastInsertRowid),
      summary: `Added new menu item ${name} (₹${price})`,
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
