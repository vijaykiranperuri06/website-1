import express from 'express';
import { db } from '../db.mjs';
import { requireAuth, requireRole } from '../auth.mjs';

const router = express.Router();
router.use(requireAuth, requireRole('admin', 'manager'));

function toCsv(rows) {
  if (!rows || rows.length === 0) return 'No data\n';
  const headers = Object.keys(rows[0]);
  const escape = (val) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
}

function getDateRange(req) {
  const from = req.query.from && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : '2020-01-01';
  const to = req.query.to && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : '2099-12-31';
  return { from, to };
}

function runReport(reportKey, from, to) {
  switch (reportKey) {
    case 'daily-sales':
      return {
        title: 'Daily Sales Report',
        rows: db
          .prepare(
            `SELECT date(generated_at) AS date,
                    COUNT(*) AS bills_count,
                    ROUND(SUM(subtotal), 2) AS subtotal,
                    ROUND(SUM(discount_amount), 2) AS discounts,
                    ROUND(SUM(tax_amount), 2) AS taxes,
                    ROUND(SUM(grand_total), 2) AS net_sales
             FROM bills
             WHERE payment_status = 'Paid' AND date(generated_at) BETWEEN ? AND ?
             GROUP BY date(generated_at)
             ORDER BY date DESC`
          )
          .all(from, to),
      };

    case 'monthly-sales':
      return {
        title: 'Monthly Sales Report',
        rows: db
          .prepare(
            `SELECT strftime('%Y-%m', generated_at) AS month,
                    COUNT(*) AS bills_count,
                    ROUND(SUM(subtotal), 2) AS subtotal,
                    ROUND(SUM(discount_amount), 2) AS discounts,
                    ROUND(SUM(tax_amount), 2) AS taxes,
                    ROUND(SUM(grand_total), 2) AS net_sales
             FROM bills
             WHERE payment_status = 'Paid' AND date(generated_at) BETWEEN ? AND ?
             GROUP BY strftime('%Y-%m', generated_at)
             ORDER BY month DESC`
          )
          .all(from, to),
      };

    case 'department-sales':
      return {
        title: 'Department-wise Sales',
        rows: db
          .prepare(
            `SELECT d.name AS department,
                    COUNT(DISTINCT oi.order_id) AS orders,
                    SUM(oi.quantity) AS items_sold,
                    ROUND(SUM(oi.total_price), 2) AS revenue
             FROM order_items oi
             JOIN kitchen_departments d ON d.id = oi.department_id
             WHERE date(oi.created_at) BETWEEN ? AND ?
             GROUP BY d.id
             ORDER BY revenue DESC`
          )
          .all(from, to),
      };

    case 'item-sales':
      return {
        title: 'Food Item-wise Sales',
        rows: db
          .prepare(
            `SELECT oi.item_name,
                    d.name AS department,
                    SUM(oi.quantity) AS quantity_sold,
                    ROUND(AVG(oi.unit_price), 2) AS avg_price,
                    ROUND(SUM(oi.total_price), 2) AS revenue
             FROM order_items oi
             JOIN kitchen_departments d ON d.id = oi.department_id
             WHERE date(oi.created_at) BETWEEN ? AND ?
             GROUP BY oi.menu_item_id
             ORDER BY revenue DESC`
          )
          .all(from, to),
      };

    case 'table-orders':
      return {
        title: 'Table-wise Orders',
        rows: db
          .prepare(
            `SELECT t.table_number,
                    s.name AS section,
                    t.capacity,
                    COUNT(o.id) AS total_orders,
                    ROUND(COALESCE(SUM(b.grand_total), 0), 2) AS total_revenue,
                    t.status AS current_status
             FROM restaurant_tables t
             JOIN sections s ON s.id = t.section_id
             LEFT JOIN orders o ON o.table_id = t.id AND date(o.opened_at) BETWEEN ? AND ?
             LEFT JOIN bills b ON b.order_id = o.id AND b.payment_status = 'Paid'
             GROUP BY t.id
             ORDER BY total_revenue DESC`
          )
          .all(from, to),
      };

    case 'kot-prep-times':
      return {
        title: 'KOT Preparation Times',
        rows: db
          .prepare(
            `SELECT k.kot_number,
                    t.table_number,
                    d.name AS department,
                    d.sla_minutes,
                    k.status,
                    k.created_at,
                    k.ready_at,
                    ROUND(COALESCE(k.prep_seconds, 0) / 60.0, 1) AS prep_minutes,
                    CASE WHEN k.prep_seconds IS NOT NULL AND k.prep_seconds <= d.sla_minutes * 60 THEN 'On Time'
                         WHEN k.prep_seconds IS NOT NULL THEN 'Delayed'
                         ELSE 'In Progress' END AS sla_status
             FROM kots k
             JOIN restaurant_tables t ON t.id = k.table_id
             JOIN kitchen_departments d ON d.id = k.department_id
             WHERE date(k.created_at) BETWEEN ? AND ?
             ORDER BY k.id DESC
             LIMIT 150`
          )
          .all(from, to),
      };

    case 'serving-times':
      return {
        title: 'Food Serving Times',
        rows: db
          .prepare(
            `SELECT oi.item_name,
                    t.table_number,
                    s.name AS section,
                    d.name AS department,
                    stw.full_name AS steward,
                    oi.created_at AS ordered_at,
                    oi.served_at,
                    ROUND(COALESCE(oi.prep_seconds, 0) / 60.0, 1) AS prep_minutes,
                    ROUND(COALESCE(oi.serve_seconds, 0) / 60.0, 1) AS total_serve_minutes
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             JOIN restaurant_tables t ON t.id = o.table_id
             JOIN sections s ON s.id = t.section_id
             JOIN kitchen_departments d ON d.id = oi.department_id
             LEFT JOIN staff stw ON stw.id = oi.steward_id
             WHERE oi.status = 'Served' AND date(oi.created_at) BETWEEN ? AND ?
             ORDER BY oi.served_at DESC
             LIMIT 150`
          )
          .all(from, to),
      };

    case 'staff-performance':
      return {
        title: 'Staff Performance Summary',
        rows: db
          .prepare(
            `SELECT st.full_name AS staff_name,
                    st.role,
                    st.shift,
                    CASE WHEN st.role = 'captain' THEN (SELECT COUNT(*) FROM orders o WHERE o.captain_id = st.id AND date(o.opened_at) BETWEEN ? AND ?)
                         WHEN st.role = 'steward' THEN (SELECT COUNT(*) FROM order_items oi WHERE oi.steward_id = st.id AND date(oi.served_at) BETWEEN ? AND ?)
                         WHEN st.role = 'pickup' THEN (SELECT COUNT(*) FROM pickup_deliveries pd WHERE pd.pickup_boy_id = st.id AND pd.status = 'Delivered' AND date(pd.delivered_at) BETWEEN ? AND ?)
                         WHEN st.role = 'kitchen' THEN (SELECT COUNT(*) FROM kots k WHERE k.department_id = st.department_id AND k.ready_at IS NOT NULL AND date(k.created_at) BETWEEN ? AND ?)
                         ELSE (SELECT COUNT(*) FROM activity_logs al WHERE al.actor_id = st.id AND date(al.created_at) BETWEEN ? AND ?)
                    END AS completed_tasks,
                    CASE WHEN st.role = 'captain' THEN (SELECT ROUND(AVG(f.service_rating), 2) FROM feedbacks f WHERE f.captain_id = st.id AND date(f.created_at) BETWEEN ? AND ?)
                         WHEN st.role = 'steward' THEN (SELECT ROUND(AVG(f.service_rating), 2) FROM feedbacks f WHERE f.steward_id = st.id AND date(f.created_at) BETWEEN ? AND ?)
                         ELSE NULL
                    END AS avg_service_rating
             FROM staff st
             WHERE st.is_active = 1
             ORDER BY st.role, completed_tasks DESC`
          )
          .all(from, to, from, to, from, to, from, to, from, to, from, to, from, to),
      };

    case 'captain-performance':
      return {
        title: 'Captain Performance',
        rows: db
          .prepare(
            `SELECT st.full_name AS captain,
                    GROUP_CONCAT(DISTINCT sec.name) AS assigned_sections,
                    COUNT(DISTINCT o.id) AS orders_taken,
                    ROUND(COALESCE(SUM(CASE WHEN b.payment_status = 'Paid' THEN b.grand_total ELSE 0 END), 0), 2) AS sales_generated,
                    ROUND(AVG(f.service_rating), 2) AS avg_service_rating,
                    COUNT(DISTINCT f.id) AS feedback_count
             FROM staff st
             LEFT JOIN staff_sections ss ON ss.staff_id = st.id
             LEFT JOIN sections sec ON sec.id = ss.section_id
             LEFT JOIN orders o ON o.captain_id = st.id AND date(o.opened_at) BETWEEN ? AND ?
             LEFT JOIN bills b ON b.order_id = o.id
             LEFT JOIN feedbacks f ON f.captain_id = st.id AND date(f.created_at) BETWEEN ? AND ?
             WHERE st.role = 'captain'
             GROUP BY st.id
             ORDER BY sales_generated DESC`
          )
          .all(from, to, from, to),
      };

    case 'steward-performance':
      return {
        title: 'Steward Performance',
        rows: db
          .prepare(
            `SELECT st.full_name AS steward,
                    GROUP_CONCAT(DISTINCT sec.name) AS assigned_sections,
                    COUNT(DISTINCT oi.id) AS items_served,
                    ROUND(AVG(oi.serve_seconds) / 60.0, 1) AS avg_serve_minutes,
                    ROUND(AVG(f.service_rating), 2) AS avg_service_rating
             FROM staff st
             LEFT JOIN staff_sections ss ON ss.staff_id = st.id
             LEFT JOIN sections sec ON sec.id = ss.section_id
             LEFT JOIN order_items oi ON oi.steward_id = st.id AND oi.status = 'Served' AND date(oi.served_at) BETWEEN ? AND ?
             LEFT JOIN feedbacks f ON f.steward_id = st.id AND date(f.created_at) BETWEEN ? AND ?
             WHERE st.role = 'steward'
             GROUP BY st.id
             ORDER BY items_served DESC`
          )
          .all(from, to, from, to),
      };

    case 'kitchen-performance':
      return {
        title: 'Kitchen Department Performance',
        rows: db
          .prepare(
            `SELECT d.name AS department,
                    d.sla_minutes,
                    COUNT(DISTINCT k.id) AS total_kots,
                    SUM(CASE WHEN k.prep_seconds IS NOT NULL AND k.prep_seconds <= d.sla_minutes * 60 THEN 1 ELSE 0 END) AS on_time_kots,
                    ROUND(AVG(k.prep_seconds) / 60.0, 1) AS avg_prep_minutes,
                    (SELECT ROUND(SUM(oi.total_price), 2) FROM order_items oi WHERE oi.department_id = d.id AND date(oi.created_at) BETWEEN ? AND ?) AS dept_revenue
             FROM kitchen_departments d
             LEFT JOIN kots k ON k.department_id = d.id AND date(k.created_at) BETWEEN ? AND ?
             GROUP BY d.id
             ORDER BY dept_revenue DESC`
          )
          .all(from, to, from, to),
      };

    case 'customer-feedback':
      return {
        title: 'Customer Feedback Report',
        rows: db
          .prepare(
            `SELECT f.created_at AS date,
                    t.table_number,
                    b.bill_number,
                    COALESCE(c.name, 'Guest') AS customer,
                    cap.full_name AS captain,
                    COALESCE(stw.full_name, '-') AS steward,
                    f.food_rating,
                    f.service_rating,
                    f.cleanliness_rating,
                    f.overall_rating,
                    f.points_awarded,
                    f.comment
             FROM feedbacks f
             JOIN bills b ON b.id = f.bill_id
             JOIN restaurant_tables t ON t.id = f.table_id
             JOIN staff cap ON cap.id = f.captain_id
             LEFT JOIN staff stw ON stw.id = f.steward_id
             LEFT JOIN customers c ON c.id = f.customer_id
             WHERE date(f.created_at) BETWEEN ? AND ?
             ORDER BY f.id DESC`
          )
          .all(from, to),
      };

    case 'loyalty-points':
      return {
        title: 'Customer Loyalty Points',
        rows: db
          .prepare(
            `SELECT c.name AS customer,
                    c.phone,
                    c.tier,
                    c.total_visits,
                    ROUND(c.total_spent, 2) AS total_spent,
                    c.loyalty_points AS current_balance,
                    COALESCE((SELECT SUM(points) FROM loyalty_transactions lt WHERE lt.customer_id = c.id AND lt.type IN ('Earn','Bonus') AND date(lt.created_at) BETWEEN ? AND ?), 0) AS points_earned_in_range,
                    c.last_visit_at
             FROM customers c
             ORDER BY c.loyalty_points DESC`
          )
          .all(from, to),
      };

    case 'payment-history':
      return {
        title: 'Payment History',
        rows: db
          .prepare(
            `SELECT b.bill_number,
                    b.generated_at,
                    b.paid_at,
                    t.table_number,
                    s.name AS section,
                    cap.full_name AS captain,
                    b.subtotal,
                    b.discount_amount,
                    b.tax_amount,
                    b.grand_total,
                    b.payment_status,
                    b.payment_method,
                    b.payment_reference,
                    CASE WHEN b.pos_synced = 1 THEN b.pos_bill_ref ELSE 'Pending' END AS pos_ref
             FROM bills b
             JOIN restaurant_tables t ON t.id = b.table_id
             JOIN sections s ON s.id = b.section_id
             JOIN staff cap ON cap.id = b.captain_id
             WHERE date(b.generated_at) BETWEEN ? AND ?
             ORDER BY b.id DESC`
          )
          .all(from, to),
      };

    case 'table-occupancy':
      return {
        title: 'Table Occupancy',
        rows: db
          .prepare(
            `SELECT t.table_number,
                    s.name AS section,
                    t.capacity,
                    t.status AS live_status,
                    CASE WHEN t.is_locked = 1 THEN 'Yes' ELSE 'No' END AS locked,
                    COUNT(o.id) AS sessions_in_range,
                    COALESCE(SUM(o.guest_count), 0) AS total_guests_served,
                    ROUND(AVG(CASE WHEN o.closed_at IS NOT NULL THEN (julianday(o.closed_at) - julianday(o.opened_at)) * 1440 END), 1) AS avg_turn_minutes
             FROM restaurant_tables t
             JOIN sections s ON s.id = t.section_id
             LEFT JOIN orders o ON o.table_id = t.id AND date(o.opened_at) BETWEEN ? AND ?
             GROUP BY t.id
             ORDER BY s.id, t.id`
          )
          .all(from, to),
      };

    case 'manager-activity':
      return {
        title: 'Manager Activity Logs',
        rows: db
          .prepare(
            `SELECT created_at,
                    actor_name AS manager,
                    action,
                    module,
                    summary
             FROM activity_logs
             WHERE is_manager_action = 1 AND date(created_at) BETWEEN ? AND ?
             ORDER BY id DESC`
          )
          .all(from, to),
      };

    default:
      return null;
  }
}

router.get('/catalog', (_req, res) => {
  res.json({
    reports: [
      { key: 'daily-sales', label: 'Daily Sales', category: 'Sales' },
      { key: 'monthly-sales', label: 'Monthly Sales', category: 'Sales' },
      { key: 'department-sales', label: 'Department-wise Sales', category: 'Sales' },
      { key: 'item-sales', label: 'Food Item-wise Sales', category: 'Sales' },
      { key: 'payment-history', label: 'Payment History', category: 'Sales' },
      { key: 'table-orders', label: 'Table-wise Orders', category: 'Operations' },
      { key: 'table-occupancy', label: 'Table Occupancy', category: 'Operations' },
      { key: 'kot-prep-times', label: 'KOT Preparation Times', category: 'Operations' },
      { key: 'serving-times', label: 'Food Serving Times', category: 'Operations' },
      { key: 'staff-performance', label: 'Staff Performance', category: 'Team' },
      { key: 'captain-performance', label: 'Captain Performance', category: 'Team' },
      { key: 'steward-performance', label: 'Steward Performance', category: 'Team' },
      { key: 'kitchen-performance', label: 'Kitchen Dept Performance', category: 'Team' },
      { key: 'customer-feedback', label: 'Customer Feedback', category: 'Guests' },
      { key: 'loyalty-points', label: 'Customer Loyalty Points', category: 'Guests' },
      { key: 'manager-activity', label: 'Manager Activity Logs', category: 'Audit' },
    ],
  });
});

router.get('/:key', (req, res) => {
  const { from, to } = getDateRange(req);
  const result = runReport(req.params.key, from, to);
  if (!result) return res.status(404).json({ error: 'Report not found' });

  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.key}-${from}-to-${to}.csv"`);
    return res.send(toCsv(result.rows));
  }

  res.json({ key: req.params.key, title: result.title, from, to, rows: result.rows });
});

export default router;
