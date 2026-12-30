import crypto from 'node:crypto';
import { db } from './db.mjs';
import { broadcastEvent } from './events.mjs';

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value_json FROM system_settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json);
  } catch {
    return fallback;
  }
}

export function setSetting(key, value) {
  db.prepare(
    `INSERT INTO system_settings (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  ).run(key, JSON.stringify(value));
}

export function logActivity({
  actor = null,
  action,
  module,
  entityType = '',
  entityId = null,
  summary,
  details = {},
  isManagerAction = null,
}) {
  const actorId = actor?.id ?? null;
  const actorName = actor?.full_name ?? 'System';
  const actorRole = actor?.role ?? 'system';
  const managerFlag =
    isManagerAction !== null ? (isManagerAction ? 1 : 0) : actorRole === 'manager' ? 1 : 0;

  const info = db
    .prepare(
      `INSERT INTO activity_logs
       (actor_id, actor_name, actor_role, action, module, entity_type, entity_id, summary, details_json, is_manager_action)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      actorId,
      actorName,
      actorRole,
      action,
      module,
      entityType,
      entityId,
      summary,
      JSON.stringify(details),
      managerFlag
    );

  broadcastEvent('activity_logged', { id: Number(info.lastInsertRowid), action, module, summary }, {
    roles: ['admin', 'manager'],
  });
  return Number(info.lastInsertRowid);
}

export function logTableActivity({
  tableId,
  orderId = null,
  action,
  fromStatus = null,
  toStatus = null,
  reason = '',
  actor = null,
}) {
  db.prepare(
    `INSERT INTO table_activity_logs
     (table_id, order_id, action, from_status, to_status, reason, actor_id, actor_name, actor_role)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    tableId,
    orderId,
    action,
    fromStatus,
    toStatus,
    reason,
    actor?.id ?? null,
    actor?.full_name ?? 'System',
    actor?.role ?? 'system'
  );
}

export function createNotification({
  targetRole = null,
  targetStaffId = null,
  targetSectionId = null,
  targetDepartmentId = null,
  channel = 'in_app',
  recipientPhone = '',
  title,
  message,
  entityType = '',
  entityId = null,
  deliveryStatus = 'sent',
}) {
  const info = db
    .prepare(
      `INSERT INTO notifications
       (target_role, target_staff_id, target_section_id, target_department_id, channel, recipient_phone, title, message, entity_type, entity_id, delivery_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      targetRole,
      targetStaffId,
      targetSectionId,
      targetDepartmentId,
      channel,
      recipientPhone,
      title,
      message,
      entityType,
      entityId,
      deliveryStatus
    );

  const scope = {};
  if (targetRole) scope.roles = [targetRole];
  if (targetSectionId) scope.sectionId = targetSectionId;
  if (targetDepartmentId) scope.departmentId = targetDepartmentId;

  broadcastEvent(
    'notification',
    {
      id: Number(info.lastInsertRowid),
      title,
      message,
      channel,
      entityType,
      entityId,
    },
    scope
  );
  return Number(info.lastInsertRowid);
}

export function sendWhatsAppMessage({ phone, title, message, entityType = '', entityId = null }) {
  const waConfig = getSetting('whatsapp', { enabled: true, mode: 'sandbox', sender: '+91-98000-11223' });
  if (!phone) return null;
  const deliveryStatus = waConfig.enabled
    ? waConfig.mode === 'live' && waConfig.webhook_url
      ? 'queued'
      : 'simulated_sent'
    : 'disabled';

  return createNotification({
    targetRole: 'admin',
    channel: 'whatsapp',
    recipientPhone: phone,
    title,
    message,
    entityType,
    entityId,
    deliveryStatus,
  });
}

export function getLoyaltyRules() {
  let rules = db.prepare('SELECT * FROM loyalty_rules WHERE id = 1').get();
  if (!rules) {
    db.prepare('INSERT INTO loyalty_rules (id) VALUES (1)').run();
    rules = db.prepare('SELECT * FROM loyalty_rules WHERE id = 1').get();
  }
  return { ...rules, is_active: Boolean(rules.is_active) };
}

export function computeTier(points, rules = null) {
  const r = rules || getLoyaltyRules();
  if (points >= r.platinum_threshold) return 'Platinum';
  if (points >= r.gold_threshold) return 'Gold';
  if (points >= r.silver_threshold) return 'Silver';
  return 'Bronze';
}

export function creditLoyaltyPoints({
  customerId,
  billId = null,
  feedbackId = null,
  type,
  points,
  description,
  actorId = null,
}) {
  if (!customerId || !points) return null;
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!customer) return null;
  const rules = getLoyaltyRules();
  const nextBalance = Math.max(0, Number(customer.loyalty_points) + Number(points));
  const nextTier = computeTier(nextBalance, rules);

  db.prepare('UPDATE customers SET loyalty_points = ?, tier = ?, last_visit_at = datetime(\'now\') WHERE id = ?').run(
    nextBalance,
    nextTier,
    customerId
  );

  const info = db
    .prepare(
      `INSERT INTO loyalty_transactions
       (customer_id, bill_id, feedback_id, type, points, balance_after, description, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(customerId, billId, feedbackId, type, points, nextBalance, description, actorId);

  return {
    transactionId: Number(info.lastInsertRowid),
    balanceAfter: nextBalance,
    tier: nextTier,
    points,
  };
}

export function upsertCustomer({ name, phone, email = '' }) {
  const cleanPhone = String(phone || '').trim().replace(/\s+/g, '');
  if (!cleanPhone) return null;
  const existing = db.prepare('SELECT * FROM customers WHERE phone = ?').get(cleanPhone);
  if (existing) {
    if (name && name.trim()) {
      db.prepare('UPDATE customers SET name = ?, email = COALESCE(NULLIF(?, \'\'), email) WHERE id = ?').run(
        name.trim(),
        String(email || '').trim(),
        existing.id
      );
    }
    return db.prepare('SELECT * FROM customers WHERE id = ?').get(existing.id);
  }
  const info = db
    .prepare('INSERT INTO customers (name, phone, email) VALUES (?, ?, ?)')
    .run(String(name || 'Guest').trim(), cleanPhone, String(email || '').trim());
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(info.lastInsertRowid));
}

export function syncBillWithPos(billId, eventType = 'bill_sync') {
  const bill = db
    .prepare(
      `SELECT b.*, t.table_number, s.name AS section_name, st.full_name AS captain_name, o.order_number, o.opened_at
       FROM bills b
       JOIN restaurant_tables t ON t.id = b.table_id
       JOIN sections s ON s.id = b.section_id
       JOIN staff st ON st.id = b.captain_id
       JOIN orders o ON o.id = b.order_id
       WHERE b.id = ?`
    )
    .get(billId);
  if (!bill) return null;

  const items = db
    .prepare(
      `SELECT oi.item_name, oi.quantity, oi.unit_price, oi.total_price, d.name AS department_name, oi.created_at, oi.served_at
       FROM order_items oi
       JOIN kitchen_departments d ON d.id = oi.department_id
       WHERE oi.order_id = ?`
    )
    .all(bill.order_id);

  const posRef =
    bill.pos_bill_ref || `POS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const payload = {
    posRef,
    billNumber: bill.bill_number,
    orderNumber: bill.order_number,
    tableNumber: bill.table_number,
    section: bill.section_name,
    captain: bill.captain_name,
    openedAt: bill.opened_at,
    generatedAt: bill.generated_at,
    items,
    subtotal: bill.subtotal,
    discountAmount: bill.discount_amount,
    taxAmount: bill.tax_amount,
    grandTotal: bill.grand_total,
    paymentStatus: bill.payment_status,
    paymentMethod: bill.payment_method,
  };

  db.prepare(
    `UPDATE bills SET pos_synced = 1, pos_bill_ref = ?, pos_synced_at = datetime('now') WHERE id = ?`
  ).run(posRef, billId);

  db.prepare(
    `INSERT INTO pos_sync_logs (bill_id, order_id, event_type, pos_ref, payload_json, status)
     VALUES (?, ?, ?, ?, ?, 'synced')`
  ).run(billId, bill.order_id, eventType, posRef, JSON.stringify(payload));

  return { posRef, syncedAt: new Date().toISOString(), itemCount: items.length };
}

export function recalculateOrderAndTableStatus(orderId, actor = null) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;

  // Update each KOT status from its items
  const kots = db.prepare('SELECT * FROM kots WHERE order_id = ?').all(orderId);
  for (const kot of kots) {
    const items = db.prepare('SELECT status, started_at, ready_at FROM order_items WHERE kot_id = ?').all(kot.id);
    if (items.length === 0) continue;
    const statuses = items.map((i) => i.status);
    let nextKotStatus = 'Pending';
    if (statuses.every((s) => s === 'Served')) nextKotStatus = 'Served';
    else if (statuses.every((s) => ['Delivered', 'Served'].includes(s))) nextKotStatus = 'Delivered';
    else if (statuses.every((s) => ['PickedUp', 'Delivered', 'Served'].includes(s))) nextKotStatus = 'PickedUp';
    else if (statuses.every((s) => ['Ready', 'PickedUp', 'Delivered', 'Served'].includes(s))) nextKotStatus = 'Ready';
    else if (statuses.some((s) => s !== 'Pending')) nextKotStatus = 'Preparing';

    if (nextKotStatus !== kot.status) {
      db.prepare('UPDATE kots SET status = ? WHERE id = ?').run(nextKotStatus, kot.id);
    }
  }

  if (['Completed', 'ClosedNoBill'].includes(order.status)) return order;

  const allItems = db.prepare('SELECT status FROM order_items WHERE order_id = ?').all(orderId);
  const table = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(order.table_id);

  let nextOrderStatus = order.status;
  let nextTableStatus = table?.status || 'Occupied';

  if (order.status === 'Billing') {
    nextOrderStatus = 'Billing';
    nextTableStatus = 'Billing';
  } else if (allItems.length > 0) {
    const statuses = allItems.map((i) => i.status);
    if (statuses.every((s) => s === 'Served')) {
      nextOrderStatus = 'Served';
      nextTableStatus = 'Served';
      if (!order.served_at) {
        db.prepare("UPDATE orders SET served_at = datetime('now') WHERE id = ?").run(orderId);
      }
    } else if (statuses.some((s) => ['Ready', 'PickedUp', 'Delivered'].includes(s))) {
      nextOrderStatus = 'Ready';
      nextTableStatus = 'Ready';
    } else if (statuses.some((s) => s === 'Preparing')) {
      nextOrderStatus = 'Preparing';
      nextTableStatus = 'Preparing';
    } else {
      nextOrderStatus = 'Open';
      nextTableStatus = 'Ordered';
    }
  }

  if (nextOrderStatus !== order.status) {
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(nextOrderStatus, orderId);
  }
  if (table && nextTableStatus !== table.status) {
    db.prepare("UPDATE restaurant_tables SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      nextTableStatus,
      table.id
    );
    logTableActivity({
      tableId: table.id,
      orderId,
      action: 'status_sync',
      fromStatus: table.status,
      toStatus: nextTableStatus,
      actor,
    });
  }

  broadcastEvent(
    'order_updated',
    { orderId, tableId: order.table_id, orderStatus: nextOrderStatus, tableStatus: nextTableStatus },
    { sectionId: order.section_id }
  );

  return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
}
