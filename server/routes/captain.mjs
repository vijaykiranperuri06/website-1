import crypto from 'node:crypto';
import express from 'express';
import { db, getNextSequence, withTransaction } from '../db.mjs';
import { assertSectionAccess, requireAuth, requireRole } from '../auth.mjs';
import {
  createNotification,
  creditLoyaltyPoints,
  getLoyaltyRules,
  getSetting,
  logActivity,
  logTableActivity,
  recalculateOrderAndTableStatus,
  sendWhatsAppMessage,
  syncBillWithPos,
  upsertCustomer,
} from '../automation.mjs';
import { broadcastEvent } from '../events.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('captain', 'manager', 'admin'));

// Get assigned sections & tables ONLY (strict isolation for captains)
router.get('/tables', (req, res) => {
  const u = req.user;
  let tables = [];
  if (u.role === 'captain') {
    const secIds = u.section_ids.length ? u.section_ids : [-1];
    const ph = secIds.map(() => '?').join(',');
    tables = db
      .prepare(
        `SELECT t.*, s.name AS section_name, s.floor, s.is_open AS section_open,
                o.order_number AS active_order_number, o.guest_count, o.opened_at, o.status AS order_status,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = t.active_order_id) AS item_count,
                (SELECT COALESCE(SUM(oi.total_price), 0) FROM order_items oi WHERE oi.order_id = t.active_order_id) AS running_total,
                (SELECT b.id FROM bills b WHERE b.order_id = t.active_order_id LIMIT 1) AS bill_id,
                (SELECT b.payment_status FROM bills b WHERE b.order_id = t.active_order_id LIMIT 1) AS payment_status
         FROM restaurant_tables t
         JOIN sections s ON s.id = t.section_id
         LEFT JOIN orders o ON o.id = t.active_order_id
         WHERE t.section_id IN (${ph})
         ORDER BY t.section_id, t.id`
      )
      .all(...secIds);
  } else {
    tables = db
      .prepare(
        `SELECT t.*, s.name AS section_name, s.floor, s.is_open AS section_open,
                o.order_number AS active_order_number, o.guest_count, o.opened_at, o.status AS order_status,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = t.active_order_id) AS item_count,
                (SELECT COALESCE(SUM(oi.total_price), 0) FROM order_items oi WHERE oi.order_id = t.active_order_id) AS running_total,
                (SELECT b.id FROM bills b WHERE b.order_id = t.active_order_id LIMIT 1) AS bill_id,
                (SELECT b.payment_status FROM bills b WHERE b.order_id = t.active_order_id LIMIT 1) AS payment_status
         FROM restaurant_tables t
         JOIN sections s ON s.id = t.section_id
         LEFT JOIN orders o ON o.id = t.active_order_id
         ORDER BY t.section_id, t.id`
      )
      .all();
  }

  res.json({
    tables: tables.map((t) => ({
      ...t,
      is_locked: Boolean(t.is_locked),
      section_open: Boolean(t.section_open),
    })),
  });
});

// Get menu catalog for order entry
router.get('/menu', (_req, res) => {
  const categories = db
    .prepare('SELECT * FROM menu_categories WHERE is_active = 1 ORDER BY display_order')
    .all();
  const items = db
    .prepare(
      `SELECT m.*, d.name AS department_name, d.color AS department_color, c.name AS category_name
       FROM menu_items m
       JOIN kitchen_departments d ON d.id = m.department_id
       JOIN menu_categories c ON c.id = m.category_id
       WHERE m.is_available = 1
       ORDER BY c.display_order, m.name`
    )
    .all()
    .map((m) => ({
      ...m,
      is_veg: Boolean(m.is_veg),
      is_bestseller: Boolean(m.is_bestseller),
      is_available: Boolean(m.is_available),
    }));
  res.json({ categories, items });
});

// Get full active order details for a table
router.get('/tables/:tableId/order', (req, res) => {
  const tableId = Number(req.params.tableId);
  const table = db
    .prepare(
      `SELECT t.*, s.name AS section_name, s.is_open AS section_open
       FROM restaurant_tables t
       JOIN sections s ON s.id = t.section_id
       WHERE t.id = ?`
    )
    .get(tableId);
  if (!table) return res.status(404).json({ error: 'Table not found' });
  if (!assertSectionAccess(req.user, table.section_id)) {
    return res.status(403).json({ error: 'You cannot access tables outside your assigned section' });
  }

  if (!table.active_order_id) {
    return res.json({ table: { ...table, is_locked: Boolean(table.is_locked) }, order: null, items: [], kots: [], bill: null });
  }

  const order = db
    .prepare(
      `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, c.loyalty_points, c.tier,
              cap.full_name AS captain_name, stw.full_name AS steward_name
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN staff cap ON cap.id = o.captain_id
       LEFT JOIN staff stw ON stw.id = o.steward_id
       WHERE o.id = ?`
    )
    .get(table.active_order_id);

  const items = db
    .prepare(
      `SELECT oi.*, d.name AS department_name, d.color AS department_color, k.kot_number,
              p.full_name AS pickup_boy_name, stw.full_name AS steward_name
       FROM order_items oi
       JOIN kitchen_departments d ON d.id = oi.department_id
       JOIN kots k ON k.id = oi.kot_id
       LEFT JOIN staff p ON p.id = oi.pickup_boy_id
       LEFT JOIN staff stw ON stw.id = oi.steward_id
       WHERE oi.order_id = ?
       ORDER BY oi.id`
    )
    .all(order.id);

  const kots = db
    .prepare(
      `SELECT k.*, d.name AS department_name, d.color AS department_color
       FROM kots k
       JOIN kitchen_departments d ON d.id = k.department_id
       WHERE k.order_id = ?
       ORDER BY k.id`
    )
    .all(order.id);

  const bill = db.prepare('SELECT * FROM bills WHERE order_id = ?').get(order.id) || null;

  res.json({
    table: { ...table, is_locked: Boolean(table.is_locked) },
    order,
    items,
    kots,
    bill: bill ? { ...bill, pos_synced: Boolean(bill.pos_synced) } : null,
  });
});

// Create order OR append items to active table order -> AUTOMATIC KOT generation & department routing
router.post('/orders', (req, res) => {
  const { table_id, guest_count = 2, customer_name, customer_phone, customer_email, notes = '', items = [] } =
    req.body || {};

  if (!table_id || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Table and at least one food item are required' });
  }

  try {
    const result = withTransaction(() => {
      const table = db
        .prepare(
          `SELECT t.*, s.is_open AS section_open, s.name AS section_name
           FROM restaurant_tables t
           JOIN sections s ON s.id = t.section_id
           WHERE t.id = ?`
        )
        .get(Number(table_id));
      if (!table) throw Object.assign(new Error('Table not found'), { status: 404 });
      if (!assertSectionAccess(req.user, table.section_id)) {
        throw Object.assign(new Error('You cannot take orders outside your assigned section'), { status: 403 });
      }
      if (!table.section_open) {
        throw Object.assign(new Error(`Section "${table.section_name}" is currently closed`), { status: 400 });
      }
      if (table.is_locked && !table.active_order_id) {
        throw Object.assign(new Error(`Table ${table.table_number} is locked: ${table.locked_reason || 'Manager lock'}`), {
          status: 400,
        });
      }

      // Optional customer linkage
      let customer = null;
      if (customer_phone && String(customer_phone).trim()) {
        customer = upsertCustomer({
          name: customer_name || 'Guest',
          phone: customer_phone,
          email: customer_email || '',
        });
      }

      // Resolve steward assigned to this section
      const defaultSteward = db
        .prepare(
          `SELECT st.id FROM staff st
           JOIN staff_sections ss ON ss.staff_id = st.id
           WHERE st.role = 'steward' AND st.is_active = 1 AND ss.section_id = ?
           ORDER BY st.is_available DESC, st.id
           LIMIT 1`
        )
        .get(table.section_id);

      let orderId = table.active_order_id;
      let orderNumber;
      let isNewOrder = false;

      if (!orderId) {
        orderNumber = getNextSequence('ORD', 'orders', 'order_number');
        const info = db
          .prepare(
            `INSERT INTO orders (order_number, table_id, section_id, captain_id, steward_id, customer_id, guest_count, status, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Open', ?)`
          )
          .run(
            orderNumber,
            table.id,
            table.section_id,
            req.user.id,
            defaultSteward?.id || null,
            customer?.id || null,
            Math.max(1, Number(guest_count) || 2),
            String(notes || '').trim()
          );
        orderId = Number(info.lastInsertRowid);
        isNewOrder = true;
        db.prepare(
          "UPDATE restaurant_tables SET status = 'Ordered', active_order_id = ?, updated_at = datetime('now') WHERE id = ?"
        ).run(orderId, table.id);
        logTableActivity({
          tableId: table.id,
          orderId,
          action: 'order_created',
          fromStatus: table.status,
          toStatus: 'Ordered',
          reason: `Order ${orderNumber} placed by ${req.user.full_name}`,
          actor: req.user,
        });
      } else {
        const existingOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
        if (!existingOrder || ['Completed', 'ClosedNoBill'].includes(existingOrder.status)) {
          throw Object.assign(new Error('Active order is already closed'), { status: 400 });
        }
        orderNumber = existingOrder.order_number;
        if (existingOrder.status === 'Billing') {
          throw Object.assign(new Error('Cannot add items while table is in billing'), { status: 400 });
        }
        if (customer && !existingOrder.customer_id) {
          db.prepare('UPDATE orders SET customer_id = ? WHERE id = ?').run(customer.id, orderId);
        }
      }

      // Validate and group items by kitchen department for KOT routing
      const byDept = new Map();
      for (const reqItem of items) {
        const qty = Math.floor(Number(reqItem.quantity));
        if (!Number.isFinite(qty) || qty < 1) {
          throw Object.assign(new Error('Item quantity must be at least 1'), { status: 400 });
        }
        const menuItem = db
          .prepare('SELECT * FROM menu_items WHERE id = ?')
          .get(Number(reqItem.menu_item_id));
        if (!menuItem) throw Object.assign(new Error('Menu item not found'), { status: 404 });
        if (!menuItem.is_available) {
          throw Object.assign(new Error(`${menuItem.name} is currently unavailable`), { status: 400 });
        }
        if (!byDept.has(menuItem.department_id)) byDept.set(menuItem.department_id, []);
        byDept.get(menuItem.department_id).push({
          menuItem,
          qty,
          instructions: String(reqItem.special_instructions || '').trim().slice(0, 300),
        });
      }

      const createdKots = [];
      for (const [deptId, deptItems] of byDept.entries()) {
        const kotNumber = getNextSequence('KOT', 'kots', 'kot_number');
        const kotInfo = db
          .prepare(
            `INSERT INTO kots (kot_number, order_id, table_id, department_id, captain_id, status)
             VALUES (?, ?, ?, ?, ?, 'Pending')`
          )
          .run(kotNumber, orderId, table.id, deptId, req.user.id);
        const kotId = Number(kotInfo.lastInsertRowid);

        for (const entry of deptItems) {
          const total = Math.round(entry.menuItem.price * entry.qty * 100) / 100;
          db.prepare(
            `INSERT INTO order_items
             (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`
          ).run(
            orderId,
            kotId,
            entry.menuItem.id,
            deptId,
            entry.menuItem.name,
            entry.qty,
            entry.menuItem.price,
            total,
            entry.instructions
          );
        }

        const dept = db.prepare('SELECT name FROM kitchen_departments WHERE id = ?').get(deptId);
        createdKots.push({ kot_id: kotId, kot_number: kotNumber, department_id: deptId, department_name: dept.name, item_count: deptItems.length });

        createNotification({
          targetRole: 'kitchen',
          targetDepartmentId: deptId,
          title: `New KOT ${kotNumber}`,
          message: `Table ${table.table_number} — ${deptItems.length} item(s) sent to ${dept.name}.`,
          entityType: 'kot',
          entityId: kotId,
        });

        broadcastEvent('kot_created', { kotId, kotNumber, tableNumber: table.table_number, departmentId: deptId }, {
          roles: ['kitchen', 'manager', 'admin'],
          departmentId: deptId,
        });
      }

      recalculateOrderAndTableStatus(orderId, req.user);

      logActivity({
        actor: req.user,
        action: isNewOrder ? 'order_created' : 'order_items_added',
        module: 'orders',
        entityType: 'order',
        entityId: orderId,
        summary: `${req.user.full_name} ${isNewOrder ? 'created' : 'updated'} order ${orderNumber} for ${table.table_number} (${createdKots.length} KOT(s))`,
        details: { table: table.table_number, kots: createdKots },
      });

      return { order_id: orderId, order_number: orderNumber, table_number: table.table_number, kots: createdKots };
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Raise bill (POS sync + tax calculation + feedback link)
router.post('/orders/:orderId/bill', (req, res) => {
  const orderId = Number(req.params.orderId);
  const { discount_percent = 0, customer_name, customer_phone, customer_email } = req.body || {};

  try {
    const result = withTransaction(() => {
      const order = db
        .prepare(
          `SELECT o.*, t.table_number, t.section_id
           FROM orders o
           JOIN restaurant_tables t ON t.id = o.table_id
           WHERE o.id = ?`
        )
        .get(orderId);
      if (!order) throw Object.assign(new Error('Order not found'), { status: 404 });
      if (!assertSectionAccess(req.user, order.section_id)) {
        throw Object.assign(new Error('Access denied for this table section'), { status: 403 });
      }
      if (['Completed', 'ClosedNoBill'].includes(order.status)) {
        throw Object.assign(new Error('Order is already closed'), { status: 400 });
      }

      let existingBill = db.prepare('SELECT * FROM bills WHERE order_id = ?').get(orderId);
      if (existingBill) {
        return { bill: { ...existingBill, pos_synced: Boolean(existingBill.pos_synced) }, already_exists: true };
      }

      const subtotalRow = db
        .prepare('SELECT COALESCE(SUM(total_price), 0) AS subtotal FROM order_items WHERE order_id = ?')
        .get(orderId);
      const subtotal = Number(subtotalRow.subtotal);
      if (subtotal <= 0) {
        throw Object.assign(new Error('Cannot raise a bill for an empty order'), { status: 400 });
      }

      let customerId = order.customer_id;
      if (customer_phone && String(customer_phone).trim()) {
        const cust = upsertCustomer({
          name: customer_name || 'Guest',
          phone: customer_phone,
          email: customer_email || '',
        });
        customerId = cust?.id || customerId;
        if (customerId) {
          db.prepare('UPDATE orders SET customer_id = ? WHERE id = ?').run(customerId, orderId);
        }
      }

      const rest = getSetting('restaurant', { cgst_percent: 2.5, sgst_percent: 2.5, service_charge_percent: 0, currency_symbol: '₹' });
      const discPct = Math.min(50, Math.max(0, Number(discount_percent) || 0));
      const discAmt = Math.round((subtotal * discPct) / 100 * 100) / 100;
      const taxable = subtotal - discAmt;
      const cgstPct = Number(rest.cgst_percent ?? 2.5);
      const sgstPct = Number(rest.sgst_percent ?? 2.5);
      const taxAmt = Math.round(taxable * ((cgstPct + sgstPct) / 100) * 100) / 100;
      const serviceCharge = Math.round(taxable * ((Number(rest.service_charge_percent ?? 0)) / 100) * 100) / 100;
      const grandTotal = Math.round(taxable + taxAmt + serviceCharge);

      const billNumber = getNextSequence('BILL', 'bills', 'bill_number');
      const feedbackToken = `FB-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

      const info = db
        .prepare(
          `INSERT INTO bills
           (bill_number, order_id, table_id, section_id, captain_id, customer_id, subtotal, discount_percent, discount_amount, cgst_percent, sgst_percent, tax_amount, service_charge, grand_total, payment_status, payment_method, feedback_token)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 'Pending', ?)`
        )
        .run(
          billNumber,
          orderId,
          order.table_id,
          order.section_id,
          req.user.id,
          customerId,
          subtotal,
          discPct,
          discAmt,
          cgstPct,
          sgstPct,
          taxAmt,
          serviceCharge,
          grandTotal,
          feedbackToken
        );
      const billId = Number(info.lastInsertRowid);

      db.prepare("UPDATE orders SET status = 'Billing', billed_at = datetime('now') WHERE id = ?").run(orderId);
      db.prepare("UPDATE restaurant_tables SET status = 'Billing', updated_at = datetime('now') WHERE id = ?").run(order.table_id);
      logTableActivity({
        tableId: order.table_id,
        orderId,
        action: 'bill_raised',
        fromStatus: order.status,
        toStatus: 'Billing',
        reason: `Bill ${billNumber} raised (₹${grandTotal})`,
        actor: req.user,
      });

      syncBillWithPos(billId, 'bill_generated');

      logActivity({
        actor: req.user,
        action: 'bill_generated',
        module: 'billing',
        entityType: 'bill',
        entityId: billId,
        summary: `Bill ${billNumber} generated for ${order.table_number} — ${rest.currency_symbol || '₹'}${grandTotal}`,
        details: { subtotal, discPct, taxAmt, grandTotal },
      });

      const bill = db.prepare('SELECT * FROM bills WHERE id = ?').get(billId);
      broadcastEvent('bill_generated', { billId, billNumber, orderId, tableId: order.table_id, grandTotal }, {
        sectionId: order.section_id,
      });

      return { bill: { ...bill, pos_synced: Boolean(bill.pos_synced) } };
    });

    res.status(result.already_exists ? 200 : 201).json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Request customer feedback (records timestamp + triggers WhatsApp link if phone present)
router.post('/bills/:billId/request-feedback', (req, res) => {
  const billId = Number(req.params.billId);
  const bill = db
    .prepare(
      `SELECT b.*, t.table_number, c.phone AS customer_phone, c.name AS customer_name
       FROM bills b
       JOIN restaurant_tables t ON t.id = b.table_id
       LEFT JOIN customers c ON c.id = b.customer_id
       WHERE b.id = ?`
    )
    .get(billId);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (!assertSectionAccess(req.user, bill.section_id)) {
    return res.status(403).json({ error: 'Access denied' });
  }

  db.prepare("UPDATE bills SET feedback_requested_at = datetime('now') WHERE id = ?").run(billId);
  const feedbackPath = `/feedback/${bill.feedback_token}`;

  if (bill.customer_phone) {
    sendWhatsAppMessage({
      phone: bill.customer_phone,
      title: 'Share Your Dining Feedback',
      message: `Thank you ${bill.customer_name || 'Guest'} for dining at Saffron & Slate (${bill.table_number})! Rate your experience to earn bonus reward points: ${feedbackPath}`,
      entityType: 'bill',
      entityId: billId,
    });
  }

  logActivity({
    actor: req.user,
    action: 'feedback_requested',
    module: 'feedback',
    entityType: 'bill',
    entityId: billId,
    summary: `Captain requested feedback for ${bill.table_number} (${bill.bill_number})`,
  });

  res.json({ ok: true, feedback_path: feedbackPath, feedback_token: bill.feedback_token });
});

// Complete payment, credit loyalty points, sync POS, release table cleanly
router.post('/bills/:billId/pay', (req, res) => {
  const billId = Number(req.params.billId);
  const { payment_method, payment_reference = '', customer_name, customer_phone } = req.body || {};
  if (!['Cash', 'Card', 'UPI', 'Split'].includes(payment_method)) {
    return res.status(400).json({ error: 'Payment method must be Cash, Card, UPI, or Split' });
  }

  try {
    const result = withTransaction(() => {
      const bill = db
        .prepare(
          `SELECT b.*, t.table_number
           FROM bills b
           JOIN restaurant_tables t ON t.id = b.table_id
           WHERE b.id = ?`
        )
        .get(billId);
      if (!bill) throw Object.assign(new Error('Bill not found'), { status: 404 });
      if (!assertSectionAccess(req.user, bill.section_id)) {
        throw Object.assign(new Error('Access denied for this section'), { status: 403 });
      }
      if (bill.payment_status === 'Paid') {
        throw Object.assign(new Error('Bill is already paid'), { status: 400 });
      }

      let customerId = bill.customer_id;
      if (!customerId && customer_phone && String(customer_phone).trim()) {
        const cust = upsertCustomer({ name: customer_name || 'Guest', phone: customer_phone });
        customerId = cust?.id || null;
        if (customerId) {
          db.prepare('UPDATE bills SET customer_id = ? WHERE id = ?').run(customerId, billId);
          db.prepare('UPDATE orders SET customer_id = ? WHERE id = ?').run(customerId, bill.order_id);
        }
      }

      db.prepare(
        `UPDATE bills
         SET payment_status = 'Paid', payment_method = ?, payment_reference = ?, paid_at = datetime('now')
         WHERE id = ?`
      ).run(payment_method, String(payment_reference || `${payment_method}-${Date.now().toString().slice(-6)}`), billId);

      db.prepare(
        "UPDATE orders SET status = 'Completed', closed_at = datetime('now'), closed_by = ? WHERE id = ?"
      ).run(req.user.id, bill.order_id);

      db.prepare(
        "UPDATE restaurant_tables SET status = 'Available', active_order_id = NULL, updated_at = datetime('now') WHERE id = ?"
      ).run(bill.table_id);

      logTableActivity({
        tableId: bill.table_id,
        orderId: bill.order_id,
        action: 'bill_paid_table_released',
        fromStatus: 'Billing',
        toStatus: 'Available',
        reason: `Paid ${payment_method} (${bill.bill_number})`,
        actor: req.user,
      });

      syncBillWithPos(billId, 'payment_settled');

      // Credit loyalty points per configured rules
      let loyaltyResult = null;
      if (customerId) {
        const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
        db.prepare(
          "UPDATE customers SET total_visits = total_visits + 1, total_spent = total_spent + ?, last_visit_at = datetime('now') WHERE id = ?"
        ).run(bill.grand_total, customerId);

        const rules = getLoyaltyRules();
        if (rules.is_active && bill.grand_total >= rules.min_bill_amount) {
          const pts = Math.floor(bill.grand_total / rules.currency_per_unit) * rules.points_per_unit;
          if (pts > 0) {
            loyaltyResult = creditLoyaltyPoints({
              customerId,
              billId,
              type: 'Earn',
              points: pts,
              description: `Earned on bill ${bill.bill_number}`,
              actorId: req.user.id,
            });
            sendWhatsAppMessage({
              phone: cust.phone,
              title: 'Bill Paid & Points Credited',
              message: `Payment of ₹${bill.grand_total} received via ${payment_method}. You earned ${pts} loyalty points! New balance: ${loyaltyResult.balanceAfter} pts (${loyaltyResult.tier}).`,
              entityType: 'bill',
              entityId: billId,
            });
          }
        }
      }

      logActivity({
        actor: req.user,
        action: 'payment_recorded',
        module: 'billing',
        entityType: 'bill',
        entityId: billId,
        summary: `Payment settled for ${bill.table_number} (${bill.bill_number}) via ${payment_method}`,
        details: { grand_total: bill.grand_total, payment_method, loyalty: loyaltyResult },
      });

      broadcastEvent('table_released', { tableId: bill.table_id, billId, orderId: bill.order_id }, {
        sectionId: bill.section_id,
      });

      return {
        bill: db.prepare('SELECT * FROM bills WHERE id = ?').get(billId),
        loyalty: loyaltyResult,
      };
    });

    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Captain order history (own assigned sections)
router.get('/history', (req, res) => {
  const u = req.user;
  let rows = [];
  if (u.role === 'captain') {
    const secIds = u.section_ids.length ? u.section_ids : [-1];
    const ph = secIds.map(() => '?').join(',');
    rows = db
      .prepare(
        `SELECT o.id, o.order_number, o.status, o.guest_count, o.opened_at, o.closed_at,
                t.table_number, s.name AS section_name,
                b.bill_number, b.grand_total, b.payment_status, b.payment_method, b.feedback_token,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count
         FROM orders o
         JOIN restaurant_tables t ON t.id = o.table_id
         JOIN sections s ON s.id = o.section_id
         LEFT JOIN bills b ON b.order_id = o.id
         WHERE o.section_id IN (${ph})
         ORDER BY o.id DESC
         LIMIT 60`
      )
      .all(...secIds);
  } else {
    rows = db
      .prepare(
        `SELECT o.id, o.order_number, o.status, o.guest_count, o.opened_at, o.closed_at,
                t.table_number, s.name AS section_name, cap.full_name AS captain_name,
                b.bill_number, b.grand_total, b.payment_status, b.payment_method, b.feedback_token,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count
         FROM orders o
         JOIN restaurant_tables t ON t.id = o.table_id
         JOIN sections s ON s.id = o.section_id
         JOIN staff cap ON cap.id = o.captain_id
         LEFT JOIN bills b ON b.order_id = o.id
         ORDER BY o.id DESC
         LIMIT 80`
      )
      .all();
  }
  res.json({ orders: rows });
});

export default router;
