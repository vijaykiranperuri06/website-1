import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = process.env.RMS_DB_PATH || path.join(DATA_DIR, 'restaurant.db');

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      floor TEXT NOT NULL DEFAULT 'Ground Floor',
      description TEXT DEFAULT '',
      is_open INTEGER NOT NULL DEFAULT 1,
      closed_reason TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS kitchen_departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      display_order INTEGER NOT NULL DEFAULT 0,
      sla_minutes INTEGER NOT NULL DEFAULT 15,
      color TEXT NOT NULL DEFAULT '#d97706'
    );

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','manager','captain','steward','kitchen','pickup')),
      department_id INTEGER REFERENCES kitchen_departments(id) ON DELETE SET NULL,
      shift TEXT NOT NULL DEFAULT 'Full Day' CHECK(shift IN ('Morning','Evening','Split','Full Day')),
      is_available INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      hired_date TEXT DEFAULT (date('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_sections (
      staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
      PRIMARY KEY (staff_id, section_id)
    );

    CREATE TABLE IF NOT EXISTS restaurant_tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_number TEXT NOT NULL UNIQUE,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
      capacity INTEGER NOT NULL DEFAULT 4,
      status TEXT NOT NULL DEFAULT 'Available'
        CHECK(status IN ('Available','Occupied','Ordered','Preparing','Ready','Served','Billing')),
      is_locked INTEGER NOT NULL DEFAULT 0,
      locked_reason TEXT DEFAULT '',
      locked_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      club_group_id INTEGER,
      qr_token TEXT NOT NULL UNIQUE,
      active_order_id INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS table_clubs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
      table_ids_json TEXT NOT NULL,
      created_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      disbanded_at TEXT
    );

    CREATE TABLE IF NOT EXISTS table_activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE CASCADE,
      order_id INTEGER,
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      reason TEXT DEFAULT '',
      actor_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL DEFAULT 'System',
      actor_role TEXT NOT NULL DEFAULT 'system',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS menu_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      display_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES menu_categories(id) ON DELETE RESTRICT,
      department_id INTEGER NOT NULL REFERENCES kitchen_departments(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      price REAL NOT NULL CHECK(price >= 0),
      is_veg INTEGER NOT NULL DEFAULT 1,
      is_bestseller INTEGER NOT NULL DEFAULT 0,
      prep_time_mins INTEGER NOT NULL DEFAULT 12,
      spice_level TEXT NOT NULL DEFAULT 'Medium' CHECK(spice_level IN ('None','Mild','Medium','Hot')),
      image_url TEXT DEFAULT '',
      is_available INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      email TEXT DEFAULT '',
      loyalty_points INTEGER NOT NULL DEFAULT 0,
      total_visits INTEGER NOT NULL DEFAULT 0,
      total_spent REAL NOT NULL DEFAULT 0,
      tier TEXT NOT NULL DEFAULT 'Bronze' CHECK(tier IN ('Bronze','Silver','Gold','Platinum')),
      last_visit_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE RESTRICT,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
      captain_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
      steward_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      guest_count INTEGER NOT NULL DEFAULT 2,
      status TEXT NOT NULL DEFAULT 'Open'
        CHECK(status IN ('Open','Preparing','Ready','Served','Billing','Completed','ClosedNoBill')),
      notes TEXT DEFAULT '',
      opened_at TEXT NOT NULL DEFAULT (datetime('now')),
      served_at TEXT,
      billed_at TEXT,
      closed_at TEXT,
      close_reason TEXT DEFAULT '',
      closed_by INTEGER REFERENCES staff(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS kots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kot_number TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE RESTRICT,
      department_id INTEGER NOT NULL REFERENCES kitchen_departments(id) ON DELETE RESTRICT,
      captain_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'Pending'
        CHECK(status IN ('Pending','Preparing','Ready','PickedUp','Delivered','Served')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      started_at TEXT,
      ready_at TEXT,
      prep_seconds INTEGER
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      kot_id INTEGER NOT NULL REFERENCES kots(id) ON DELETE CASCADE,
      menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
      department_id INTEGER NOT NULL REFERENCES kitchen_departments(id) ON DELETE RESTRICT,
      item_name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      unit_price REAL NOT NULL,
      total_price REAL NOT NULL,
      special_instructions TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending'
        CHECK(status IN ('Pending','Preparing','Ready','PickedUp','Delivered','Served')),
      pickup_boy_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      steward_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      started_at TEXT,
      ready_at TEXT,
      picked_up_at TEXT,
      delivered_at TEXT,
      served_at TEXT,
      prep_seconds INTEGER,
      serve_seconds INTEGER
    );

    CREATE TABLE IF NOT EXISTS pickup_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_item_id INTEGER NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
      kot_id INTEGER NOT NULL REFERENCES kots(id) ON DELETE CASCADE,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE RESTRICT,
      department_id INTEGER NOT NULL REFERENCES kitchen_departments(id) ON DELETE RESTRICT,
      pickup_boy_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'Collected' CHECK(status IN ('Collected','Delivered')),
      collected_at TEXT NOT NULL DEFAULT (datetime('now')),
      delivered_at TEXT,
      delivery_seconds INTEGER,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_number TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
      table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE RESTRICT,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
      captain_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      subtotal REAL NOT NULL DEFAULT 0,
      discount_percent REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      cgst_percent REAL NOT NULL DEFAULT 2.5,
      sgst_percent REAL NOT NULL DEFAULT 2.5,
      tax_amount REAL NOT NULL DEFAULT 0,
      service_charge REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending','Paid','Void')),
      payment_method TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_method IN ('Pending','Cash','Card','UPI','Split')),
      payment_reference TEXT DEFAULT '',
      pos_synced INTEGER NOT NULL DEFAULT 0,
      pos_bill_ref TEXT DEFAULT '',
      pos_synced_at TEXT,
      feedback_token TEXT NOT NULL UNIQUE,
      feedback_requested_at TEXT,
      generated_at TEXT NOT NULL DEFAULT (datetime('now')),
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS feedbacks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER NOT NULL UNIQUE REFERENCES bills(id) ON DELETE CASCADE,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE RESTRICT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      captain_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
      steward_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      departments_json TEXT NOT NULL DEFAULT '[]',
      food_rating INTEGER NOT NULL CHECK(food_rating BETWEEN 1 AND 5),
      service_rating INTEGER NOT NULL CHECK(service_rating BETWEEN 1 AND 5),
      cleanliness_rating INTEGER NOT NULL CHECK(cleanliness_rating BETWEEN 1 AND 5),
      overall_rating INTEGER NOT NULL CHECK(overall_rating BETWEEN 1 AND 5),
      comment TEXT DEFAULT '',
      points_awarded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loyalty_rules (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      points_per_unit INTEGER NOT NULL DEFAULT 5,
      currency_per_unit REAL NOT NULL DEFAULT 100,
      min_bill_amount REAL NOT NULL DEFAULT 200,
      feedback_bonus_points INTEGER NOT NULL DEFAULT 25,
      point_value_in_currency REAL NOT NULL DEFAULT 1,
      silver_threshold INTEGER NOT NULL DEFAULT 250,
      gold_threshold INTEGER NOT NULL DEFAULT 750,
      platinum_threshold INTEGER NOT NULL DEFAULT 1500,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS loyalty_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      bill_id INTEGER REFERENCES bills(id) ON DELETE SET NULL,
      feedback_id INTEGER REFERENCES feedbacks(id) ON DELETE SET NULL,
      type TEXT NOT NULL CHECK(type IN ('Earn','Bonus','Redeem','Adjust')),
      points INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      description TEXT NOT NULL,
      created_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_role TEXT,
      target_staff_id INTEGER REFERENCES staff(id) ON DELETE CASCADE,
      target_section_id INTEGER REFERENCES sections(id) ON DELETE CASCADE,
      target_department_id INTEGER REFERENCES kitchen_departments(id) ON DELETE CASCADE,
      channel TEXT NOT NULL DEFAULT 'in_app' CHECK(channel IN ('in_app','whatsapp')),
      recipient_phone TEXT DEFAULT '',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      entity_type TEXT DEFAULT '',
      entity_id INTEGER,
      delivery_status TEXT NOT NULL DEFAULT 'sent',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pos_sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_id INTEGER REFERENCES bills(id) ON DELETE SET NULL,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      pos_ref TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'synced',
      synced_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL DEFAULT 'System',
      actor_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      entity_type TEXT DEFAULT '',
      entity_id INTEGER,
      summary TEXT NOT NULL,
      details_json TEXT DEFAULT '{}',
      is_manager_action INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS manager_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      manager_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      review_date TEXT NOT NULL,
      reviewed_by INTEGER NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      notes TEXT DEFAULT '',
      metrics_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_section ON orders(section_id);
    CREATE INDEX IF NOT EXISTS idx_orders_opened_at ON orders(opened_at);
    CREATE INDEX IF NOT EXISTS idx_kots_dept_status ON kots(department_id, status);
    CREATE INDEX IF NOT EXISTS idx_order_items_dept_status ON order_items(department_id, status);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_bills_generated ON bills(generated_at);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_manager ON activity_logs(is_manager_action, created_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at);
  `);
}

export function withTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getNextSequence(prefix, table, column) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const like = `${prefix}-${today}-%`;
  const row = db
    .prepare(`SELECT ${column} AS val FROM ${table} WHERE ${column} LIKE ? ORDER BY id DESC LIMIT 1`)
    .get(like);
  let seq = 1;
  if (row && row.val) {
    const parts = String(row.val).split('-');
    const last = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(last)) seq = last + 1;
  }
  return `${prefix}-${today}-${String(seq).padStart(4, '0')}`;
}
