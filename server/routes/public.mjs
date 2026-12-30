import express from 'express';
import QRCode from 'qrcode';
import { db, withTransaction } from '../db.mjs';
import {
  creditLoyaltyPoints,
  getLoyaltyRules,
  getSetting,
  logActivity,
  sendWhatsAppMessage,
  upsertCustomer,
} from '../automation.mjs';

const router = express.Router();

// Public list of tables with QR tokens for quick showcase/testing
router.get('/tables/qr-preview', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT t.table_number, t.qr_token, s.name AS section_name, t.capacity
       FROM restaurant_tables t
       JOIN sections s ON s.id = t.section_id
       ORDER BY t.id`
    )
    .all();
  res.json({ tables: rows });
});

// Generate crisp SVG QR code for any table token
router.get('/qr/:token.svg', async (req, res) => {
  const table = db
    .prepare('SELECT table_number, qr_token FROM restaurant_tables WHERE qr_token = ?')
    .get(req.params.token);
  if (!table) return res.status(404).send('QR code not found');

  const baseUrl = req.query.base
    ? String(req.query.base)
    : `${req.protocol}://${req.get('host')}`;
  const targetUrl = `${baseUrl}/menu/${encodeURIComponent(table.qr_token)}`;
  const svg = await QRCode.toString(targetUrl, {
    type: 'svg',
    margin: 2,
    width: 280,
    color: { dark: '#1e293b', light: '#ffffff' },
  });
  res.setHeader('Content-Type', 'image/svg+xml');
  res.send(svg);
});

// Public digital menu (NO ordering, NO cart, NO checkout)
router.get(['/menu', '/menu/:qrToken'], (req, res) => {
  const qrToken = req.params.qrToken;
  let table = null;
  if (qrToken && qrToken !== 'browse') {
    table = db
      .prepare(
        `SELECT t.id, t.table_number, t.capacity, t.status, t.is_locked, t.qr_token,
                s.name AS section_name, s.floor, s.is_open,
                st.full_name AS assigned_captain
         FROM restaurant_tables t
         JOIN sections s ON s.id = t.section_id
         LEFT JOIN staff_sections ss ON ss.section_id = s.id
         LEFT JOIN staff st ON st.id = ss.staff_id AND st.role = 'captain' AND st.is_active = 1
         WHERE t.qr_token = ?
         LIMIT 1`
      )
      .get(qrToken);
    if (!table) {
      return res.status(404).json({ error: 'Invalid or expired table QR code' });
    }
  }

  const restaurant = getSetting('restaurant', { name: 'Saffron & Slate' });
  const categories = db
    .prepare('SELECT * FROM menu_categories WHERE is_active = 1 ORDER BY display_order, id')
    .all();
  const items = db
    .prepare(
      `SELECT m.id, m.category_id, m.department_id, m.name, m.code, m.description, m.price,
              m.is_veg, m.is_bestseller, m.prep_time_mins, m.spice_level, m.image_url, m.is_available,
              d.name AS department_name, d.color AS department_color, c.name AS category_name
       FROM menu_items m
       JOIN kitchen_departments d ON d.id = m.department_id
       JOIN menu_categories c ON c.id = m.category_id
       ORDER BY c.display_order, m.is_bestseller DESC, m.name`
    )
    .all()
    .map((m) => ({
      ...m,
      is_veg: Boolean(m.is_veg),
      is_bestseller: Boolean(m.is_bestseller),
      is_available: Boolean(m.is_available),
    }));

  const loyaltyRules = getLoyaltyRules();

  res.json({
    restaurant,
    table,
    ordering_enabled: false,
    guest_notice: 'To place your order, please share your selections with your table Captain.',
    categories,
    items,
    loyalty_highlight: loyaltyRules.is_active
      ? `Earn ${loyaltyRules.points_per_unit} points per ${restaurant.currency_symbol || '₹'}${loyaltyRules.currency_per_unit} spent + ${loyaltyRules.feedback_bonus_points} bonus points for post-meal feedback.`
      : null,
  });
});

// Lookup bill for public feedback form
router.get('/feedback/:token', (req, res) => {
  const bill = db
    .prepare(
      `SELECT b.id, b.bill_number, b.grand_total, b.generated_at, b.payment_status, b.feedback_token,
              t.table_number, s.name AS section_name, st.full_name AS captain_name,
              c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email, c.loyalty_points, c.tier,
              o.id AS order_id
       FROM bills b
       JOIN restaurant_tables t ON t.id = b.table_id
       JOIN sections s ON s.id = b.section_id
       JOIN staff st ON st.id = b.captain_id
       JOIN orders o ON o.id = b.order_id
       LEFT JOIN customers c ON c.id = b.customer_id
       WHERE b.feedback_token = ?`
    )
    .get(req.params.token);

  if (!bill) {
    return res.status(404).json({ error: 'Feedback link is invalid or expired' });
  }

  const existing = db.prepare('SELECT * FROM feedbacks WHERE bill_id = ?').get(bill.id);
  const items = db
    .prepare(
      `SELECT oi.item_name, oi.quantity, oi.total_price, d.name AS department_name
       FROM order_items oi
       JOIN kitchen_departments d ON d.id = oi.department_id
       WHERE oi.order_id = ?`
    )
    .all(bill.order_id);

  const loyaltyRules = getLoyaltyRules();
  const restaurant = getSetting('restaurant', { name: 'Saffron & Slate', currency_symbol: '₹' });

  res.json({
    restaurant,
    bill,
    items,
    already_submitted: Boolean(existing),
    existing_feedback: existing || null,
    feedback_bonus_points: loyaltyRules.is_active ? loyaltyRules.feedback_bonus_points : 0,
  });
});

// Submit post-billing customer feedback & earn bonus loyalty points
router.post('/feedback/:token', (req, res) => {
  const {
    food_rating,
    service_rating,
    cleanliness_rating,
    overall_rating,
    comment = '',
    customer_name,
    customer_phone,
    customer_email,
  } = req.body || {};

  const ratings = [food_rating, service_rating, cleanliness_rating, overall_rating].map(Number);
  if (ratings.some((r) => !Number.isInteger(r) || r < 1 || r > 5)) {
    return res.status(400).json({ error: 'All ratings must be integers between 1 and 5' });
  }

  try {
    const result = withTransaction(() => {
      const bill = db
        .prepare(
          `SELECT b.*, o.steward_id, o.id AS ord_id, t.table_number
           FROM bills b
           JOIN orders o ON o.id = b.order_id
           JOIN restaurant_tables t ON t.id = b.table_id
           WHERE b.feedback_token = ?`
        )
        .get(req.params.token);
      if (!bill) throw Object.assign(new Error('Feedback link not found'), { status: 404 });

      const existing = db.prepare('SELECT id FROM feedbacks WHERE bill_id = ?').get(bill.id);
      if (existing) throw Object.assign(new Error('Feedback already submitted for this bill'), { status: 409 });

      let customerId = bill.customer_id;
      let customer = customerId
        ? db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId)
        : null;

      if (!customer && customer_phone) {
        customer = upsertCustomer({
          name: customer_name || 'Guest',
          phone: customer_phone,
          email: customer_email || '',
        });
        customerId = customer?.id || null;
        if (customerId) {
          db.prepare('UPDATE bills SET customer_id = ? WHERE id = ?').run(customerId, bill.id);
          db.prepare('UPDATE orders SET customer_id = ? WHERE id = ?').run(customerId, bill.ord_id);
        }
      }

      const depts = db
        .prepare('SELECT DISTINCT department_id FROM order_items WHERE order_id = ?')
        .all(bill.ord_id)
        .map((r) => r.department_id);

      const rules = getLoyaltyRules();
      const bonusPoints = rules.is_active && customerId ? Number(rules.feedback_bonus_points) : 0;

      const fbInfo = db
        .prepare(
          `INSERT INTO feedbacks
           (bill_id, order_id, table_id, customer_id, captain_id, steward_id, departments_json, food_rating, service_rating, cleanliness_rating, overall_rating, comment, points_awarded)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          bill.id,
          bill.ord_id,
          bill.table_id,
          customerId,
          bill.captain_id,
          bill.steward_id,
          JSON.stringify(depts),
          ratings[0],
          ratings[1],
          ratings[2],
          ratings[3],
          String(comment).trim().slice(0, 1000),
          bonusPoints
        );
      const feedbackId = Number(fbInfo.lastInsertRowid);

      let loyaltyUpdate = null;
      if (customerId && bonusPoints > 0) {
        loyaltyUpdate = creditLoyaltyPoints({
          customerId,
          billId: bill.id,
          feedbackId,
          type: 'Bonus',
          points: bonusPoints,
          description: `Feedback bonus for bill ${bill.bill_number}`,
        });
        const freshCustomer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
        sendWhatsAppMessage({
          phone: freshCustomer.phone,
          title: 'Reward Points Credited',
          message: `Thank you for your feedback on ${bill.bill_number}! You earned ${bonusPoints} bonus points. Balance: ${freshCustomer.loyalty_points} pts (${freshCustomer.tier}).`,
          entityType: 'feedback',
          entityId: feedbackId,
        });
      }

      logActivity({
        action: 'feedback_submitted',
        module: 'feedback',
        entityType: 'feedback',
        entityId: feedbackId,
        summary: `Guest submitted ${ratings[3]}/5 feedback for ${bill.table_number} (${bill.bill_number})`,
        details: { food_rating: ratings[0], service_rating: ratings[1], cleanliness_rating: ratings[2], bonusPoints },
      });

      return {
        feedback_id: feedbackId,
        points_awarded: bonusPoints,
        loyalty: loyaltyUpdate,
      };
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

export default router;
