import crypto from 'node:crypto';
import { db, initSchema } from './db.mjs';
import { hashPassword } from './auth.mjs';

function token(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function seedDatabase({ force = false } = {}) {
  initSchema();

  const existingStaff = db.prepare('SELECT COUNT(*) AS cnt FROM staff').get().cnt;
  if (existingStaff > 0 && !force) {
    return false;
  }

  if (force) {
    db.exec('PRAGMA foreign_keys = OFF;');
    const tables = [
      'manager_reviews',
      'activity_logs',
      'pos_sync_logs',
      'notifications',
      'loyalty_transactions',
      'feedbacks',
      'bills',
      'pickup_deliveries',
      'order_items',
      'kots',
      'orders',
      'customers',
      'menu_items',
      'menu_categories',
      'table_activity_logs',
      'table_clubs',
      'restaurant_tables',
      'staff_sections',
      'staff',
      'kitchen_departments',
      'sections',
      'loyalty_rules',
      'system_settings',
    ];
    for (const t of tables) {
      db.exec(`DELETE FROM ${t};`);
    }
    db.exec("DELETE FROM sqlite_sequence;");
    db.exec('PRAGMA foreign_keys = ON;');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    // 1. Settings
    const settings = [
      [
        'restaurant',
        {
          name: 'Saffron & Slate',
          tagline: 'Contemporary Fine Dining & Heritage Kitchen',
          address: '42 Indiranagar 100ft Road, Bengaluru 560038',
          phone: '+91 80 4123 9800',
          email: 'concierge@saffronandslate.in',
          gstin: '29AABCS1429B1Z5',
          currency_symbol: '₹',
          cgst_percent: 2.5,
          sgst_percent: 2.5,
          service_charge_percent: 5,
        },
      ],
      [
        'whatsapp',
        {
          enabled: true,
          mode: 'sandbox',
          sender: '+91 98000 11223',
          webhook_url: '',
          notify_on_bill: true,
          notify_on_feedback: true,
          notify_on_loyalty: true,
        },
      ],
      [
        'pos',
        {
          enabled: true,
          provider: 'Petpooja / Generic REST POS Bridge',
          auto_sync_bills: true,
          endpoint_url: 'https://pos-bridge.local/api/v1/bills',
        },
      ],
    ];
    const insSetting = db.prepare('INSERT INTO system_settings (key, value_json) VALUES (?, ?)');
    for (const [k, v] of settings) insSetting.run(k, JSON.stringify(v));

    // 2. Loyalty rules
    db.prepare(
      `INSERT INTO loyalty_rules
       (id, points_per_unit, currency_per_unit, min_bill_amount, feedback_bonus_points, point_value_in_currency, silver_threshold, gold_threshold, platinum_threshold, is_active)
       VALUES (1, 5, 100, 200, 25, 1, 250, 750, 1500, 1)`
    ).run();

    // 3. Sections
    const insSection = db.prepare(
      'INSERT INTO sections (name, code, floor, description, is_open) VALUES (?, ?, ?, ?, 1)'
    );
    const secMain = Number(
      insSection.run('Main Dining Hall', 'MDH', 'Ground Floor', 'Signature indoor dining room with warm ambience').lastInsertRowid
    );
    const secGarden = Number(
      insSection.run('Garden Courtyard', 'GCY', 'Ground Floor', 'Al fresco greenery dining & family seating').lastInsertRowid
    );
    const secRooftop = Number(
      insSection.run('Rooftop Lounge', 'RTL', 'Second Floor', 'Skyline dining deck and evening reservations').lastInsertRowid
    );

    // 4. Kitchen Departments (exact 5 from prompt.md)
    const insDept = db.prepare(
      'INSERT INTO kitchen_departments (name, code, display_order, sla_minutes, color) VALUES (?, ?, ?, ?, ?)'
    );
    const deptChinese = Number(insDept.run('Chinese', 'CHN', 1, 14, '#e11d48').lastInsertRowid);
    const deptSouth = Number(insDept.run('South Indian', 'STH', 2, 12, '#059669').lastInsertRowid);
    const deptNorth = Number(insDept.run('North Indian', 'NTH', 3, 18, '#d97706').lastInsertRowid);
    const deptTandoori = Number(insDept.run('Tandoori', 'TND', 4, 16, '#ea580c').lastInsertRowid);
    const deptPantry = Number(insDept.run('Pantry', 'PNT', 5, 8, '#0284c7').lastInsertRowid);

    // 5. Staff (password for all demo accounts: Welcome@123)
    const defaultPw = hashPassword('Welcome@123');
    const insStaff = db.prepare(
      `INSERT INTO staff
       (employee_code, full_name, email, phone, username, password_hash, role, department_id, shift, is_available, is_active, hired_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
    );

    const adminId = Number(
      insStaff.run('EMP-001', 'Meera Krishnan', 'meera@saffronandslate.in', '+919845000001', 'admin', defaultPw, 'admin', null, 'Full Day', '2023-04-01').lastInsertRowid
    );
    const manager1Id = Number(
      insStaff.run('EMP-002', 'Arjun Nair', 'arjun@saffronandslate.in', '+919845000002', 'manager', defaultPw, 'manager', null, 'Morning', '2023-06-15').lastInsertRowid
    );
    const manager2Id = Number(
      insStaff.run('EMP-003', 'Kavita Rao', 'kavita@saffronandslate.in', '+919845000003', 'manager2', defaultPw, 'manager', null, 'Evening', '2024-01-10').lastInsertRowid
    );
    const captain1Id = Number(
      insStaff.run('EMP-101', 'Rohan Verma', 'rohan@saffronandslate.in', '+919845000101', 'captain1', defaultPw, 'captain', null, 'Full Day', '2024-02-01').lastInsertRowid
    );
    const captain2Id = Number(
      insStaff.run('EMP-102', 'Priya Menon', 'priya@saffronandslate.in', '+919845000102', 'captain2', defaultPw, 'captain', null, 'Full Day', '2024-03-12').lastInsertRowid
    );
    const captain3Id = Number(
      insStaff.run('EMP-103', 'Vikram Desai', 'vikram@saffronandslate.in', '+919845000103', 'captain3', defaultPw, 'captain', null, 'Evening', '2024-05-05').lastInsertRowid
    );
    const steward1Id = Number(
      insStaff.run('EMP-201', 'Suresh Babu', 'suresh@saffronandslate.in', '+919845000201', 'steward1', defaultPw, 'steward', null, 'Full Day', '2024-02-18').lastInsertRowid
    );
    const steward2Id = Number(
      insStaff.run('EMP-202', 'Deepak Sharma', 'deepak@saffronandslate.in', '+919845000202', 'steward2', defaultPw, 'steward', null, 'Full Day', '2024-04-22').lastInsertRowid
    );
    const chefChineseId = Number(
      insStaff.run('EMP-301', 'Chef Mei Lin', 'mei@saffronandslate.in', '+919845000301', 'kitchen_chinese', defaultPw, 'kitchen', deptChinese, 'Full Day', '2023-09-01').lastInsertRowid
    );
    const chefSouthId = Number(
      insStaff.run('EMP-302', 'Chef Murugan K', 'murugan@saffronandslate.in', '+919845000302', 'kitchen_south', defaultPw, 'kitchen', deptSouth, 'Morning', '2023-08-14').lastInsertRowid
    );
    const chefNorthId = Number(
      insStaff.run('EMP-303', 'Chef Harpreet Singh', 'harpreet@saffronandslate.in', '+919845000303', 'kitchen_north', defaultPw, 'kitchen', deptNorth, 'Full Day', '2023-07-01').lastInsertRowid
    );
    const chefTandooriId = Number(
      insStaff.run('EMP-304', 'Chef Imran Khan', 'imran@saffronandslate.in', '+919845000304', 'kitchen_tandoori', defaultPw, 'kitchen', deptTandoori, 'Evening', '2023-11-11').lastInsertRowid
    );
    const chefPantryId = Number(
      insStaff.run('EMP-305', 'Chef Ananya Das', 'ananya@saffronandslate.in', '+919845000305', 'kitchen_pantry', defaultPw, 'kitchen', deptPantry, 'Full Day', '2024-01-25').lastInsertRowid
    );
    const pickup1Id = Number(
      insStaff.run('EMP-401', 'Karthik R', 'karthik@saffronandslate.in', '+919845000401', 'pickup1', defaultPw, 'pickup', null, 'Full Day', '2024-06-01').lastInsertRowid
    );
    const pickup2Id = Number(
      insStaff.run('EMP-402', 'Manoj P', 'manoj@saffronandslate.in', '+919845000402', 'pickup2', defaultPw, 'pickup', null, 'Evening', '2024-07-15').lastInsertRowid
    );

    // Section assignments
    const insSS = db.prepare('INSERT INTO staff_sections (staff_id, section_id) VALUES (?, ?)');
    insSS.run(captain1Id, secMain);
    insSS.run(captain2Id, secGarden);
    insSS.run(captain3Id, secRooftop);
    insSS.run(steward1Id, secMain);
    insSS.run(steward2Id, secGarden);
    insSS.run(steward2Id, secRooftop);

    // 6. Tables (14 tables across 3 sections with unique QR tokens)
    const insTable = db.prepare(
      'INSERT INTO restaurant_tables (table_number, section_id, capacity, status, qr_token) VALUES (?, ?, ?, ?, ?)'
    );
    const tableIds = {};
    const tableDefs = [
      ['T-01', secMain, 4],
      ['T-02', secMain, 2],
      ['T-03', secMain, 4],
      ['T-04', secMain, 6],
      ['T-05', secMain, 4],
      ['T-06', secMain, 8],
      ['T-07', secGarden, 4],
      ['T-08', secGarden, 4],
      ['T-09', secGarden, 6],
      ['T-10', secGarden, 2],
      ['T-11', secRooftop, 4],
      ['T-12', secRooftop, 4],
      ['T-13', secRooftop, 6],
      ['T-14', secRooftop, 2],
    ];
    for (const [num, sec, cap] of tableDefs) {
      tableIds[num] = Number(insTable.run(num, sec, cap, 'Available', token(`QR-${num.replace('-', '')}`)).lastInsertRowid);
    }

    // 7. Menu Categories & Items
    const insCat = db.prepare(
      'INSERT INTO menu_categories (name, description, display_order, is_active) VALUES (?, ?, ?, 1)'
    );
    const catTandoori = Number(insCat.run('Tandoori & Charcoal Grill', 'Smoky skewers and artisanal kebabs from the clay oven', 1).lastInsertRowid);
    const catChinese = Number(insCat.run('Wok & Chinese', 'Bold Indo-Chinese classics tossed over roaring woks', 2).lastInsertRowid);
    const catSouth = Number(insCat.run('South Indian Classics', 'Heritage coastal and filter-coffee favorites', 3).lastInsertRowid);
    const catNorth = Number(insCat.run('North Indian Royal Mains', 'Slow-simmered curries, biryanis, and fresh breads', 4).lastInsertRowid);
    const catPantry = Number(insCat.run('Pantry, Beverages & Desserts', 'Craft coolers, artisanal desserts, and accompaniments', 5).lastInsertRowid);

    const insItem = db.prepare(
      `INSERT INTO menu_items
       (category_id, department_id, name, code, description, price, is_veg, is_bestseller, prep_time_mins, spice_level, image_url, is_available)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );

    const menuSeed = [
      // Tandoori
      [catTandoori, deptTandoori, 'Smoked Paneer Tikka', 'TND-01', 'Char-grilled malai cottage cheese marinated in Kashmiri chili and hung curd', 340, 1, 1, 15, 'Medium', '/food/tandoori.svg'],
      [catTandoori, deptTandoori, 'Murgh Malai Kebab', 'TND-02', 'Velvety chicken morsels infused with cardamom, saffron, and roasted garlic', 420, 0, 1, 16, 'Mild', '/food/tandoori.svg'],
      [catTandoori, deptTandoori, 'Tandoori Prawns', 'TND-03', 'Jumbo tiger prawns kissed by charcoal smoke and ajwain butter', 580, 0, 1, 18, 'Medium', '/food/tandoori.svg'],
      [catTandoori, deptTandoori, 'Garlic Butter Naan Basket', 'TND-04', 'Hand-stretched clay-oven flatbread brushed with roasted garlic ghee', 140, 1, 0, 7, 'None', '/food/bread.svg'],
      [catTandoori, deptTandoori, 'Bharwan Mushroom Tikka', 'TND-05', 'Button mushrooms stuffed with spiced cheddar and herbs, roasted crisp', 310, 1, 0, 14, 'Medium', '/food/tandoori.svg'],
      [catTandoori, deptTandoori, 'Seekh Kebab Platter', 'TND-06', 'Skewered minced lamb spiced with fresh mint, cloves, and mace', 490, 0, 0, 18, 'Hot', '/food/tandoori.svg'],
      // Chinese
      [catChinese, deptChinese, 'Crispy Chilli Lotus Stem', 'CHN-01', 'Honey-glazed crunchy lotus stem tossed with sesame and spring scallions', 320, 1, 1, 12, 'Medium', '/food/chinese.svg'],
      [catChinese, deptChinese, 'Szechuan Kung Pao Chicken', 'CHN-02', 'Wok-seared chicken with roasted peanuts, bell peppers, and dried chilies', 410, 0, 1, 14, 'Hot', '/food/chinese.svg'],
      [catChinese, deptChinese, 'Burnt Garlic Hakka Noodles', 'CHN-03', 'Hand-pulled noodles tossed with crisp vegetables and aromatic toasted garlic', 290, 1, 1, 11, 'Mild', '/food/chinese.svg'],
      [catChinese, deptChinese, 'Truffle Edamame Dim Sum', 'CHN-04', 'Delicate translucent dumplings with crushed edamame and truffle oil', 380, 1, 0, 14, 'None', '/food/chinese.svg'],
      [catChinese, deptChinese, 'Wok-Tossed Chilli Prawns', 'CHN-05', 'Succulent prawns in fiery soy-garlic glaze with crisp peppers', 520, 0, 0, 13, 'Hot', '/food/chinese.svg'],
      [catChinese, deptChinese, 'Manchurian Fried Rice', 'CHN-06', 'Fragrant jasmine rice wok-fried with crispy veg manchurian pearls', 310, 1, 0, 12, 'Medium', '/food/chinese.svg'],
      // South Indian
      [catSouth, deptSouth, 'Ghee Roast Masala Dosa', 'STH-01', 'Lacy fermented crepe toasted in artisanal ghee with spiced potato masala', 240, 1, 1, 10, 'Medium', '/food/south.svg'],
      [catSouth, deptSouth, 'Malabar Prawn Moilee', 'STH-02', 'Coastal prawns gently poached in golden coconut milk and curry leaves', 540, 0, 1, 16, 'Mild', '/food/south.svg'],
      [catSouth, deptSouth, 'Madurai Pepper Chicken Fry', 'STH-03', 'Rustic dark-roasted chicken tossed in crushed Tellicherry black pepper', 410, 0, 0, 15, 'Hot', '/food/south.svg'],
      [catSouth, deptSouth, 'Podi Idli Toss', 'STH-04', 'Steamed rice pillows glazed with gunpowder spice and warm ghee', 210, 1, 1, 8, 'Medium', '/food/south.svg'],
      [catSouth, deptSouth, 'Appam with Veg Stew', 'STH-05', 'Lacy hopper paired with fragrant cardamom-coconut vegetable stew', 280, 1, 0, 12, 'Mild', '/food/south.svg'],
      [catSouth, deptSouth, 'Chettinad Mutton Sukka', 'STH-06', 'Slow-braised lamb morsels with stone-ground Chettinad spices', 560, 0, 0, 18, 'Hot', '/food/south.svg'],
      // North Indian
      [catNorth, deptNorth, 'Dal Saffron Makhani', 'NTH-01', '24-hour slow-simmered black lentils finished with cultured white butter', 360, 1, 1, 14, 'Mild', '/food/north.svg'],
      [catNorth, deptNorth, 'Smoked Butter Chicken', 'NTH-02', 'Tandoor chicken simmered in velvety heirloom tomato and fenugreek gravy', 460, 0, 1, 16, 'Mild', '/food/north.svg'],
      [catNorth, deptNorth, 'Awadhi Dum Biryani', 'NTH-03', 'Long-grain saffron basmati sealed with spiced chicken and mint raita', 480, 0, 1, 18, 'Medium', '/food/north.svg'],
      [catNorth, deptNorth, 'Subz Handi Dum Biryani', 'NTH-04', 'Seasonal vegetables layered with rosewater saffron rice in earthen pot', 390, 1, 0, 16, 'Medium', '/food/north.svg'],
      [catNorth, deptNorth, 'Paneer Lababdar', 'NTH-05', 'Charred cottage cheese cubes in rich cashew-tomato masala', 380, 1, 0, 15, 'Medium', '/food/north.svg'],
      [catNorth, deptNorth, 'Rogan Josh', 'NTH-06', 'Classic Kashmiri lamb curry perfumed with saffron and ratan jot', 590, 0, 0, 20, 'Medium', '/food/north.svg'],
      // Pantry
      [catPantry, deptPantry, 'Kaffir Lime & Kokum Fizz', 'PNT-01', 'Refreshing coastal cooler with crushed ice and citrus zest', 180, 1, 1, 5, 'None', '/food/pantry.svg'],
      [catPantry, deptPantry, 'Mango Saffron Lassi', 'PNT-02', 'Thick Alphonso mango yoghurt elixir crowned with pistachio dust', 190, 1, 1, 5, 'None', '/food/pantry.svg'],
      [catPantry, deptPantry, 'Warm Gulab Jamun Cheesecake', 'PNT-03', 'Fusion cheesecake layered with cardamom syrup and rose petals', 280, 1, 1, 6, 'None', '/food/dessert.svg'],
      [catPantry, deptPantry, 'Dark Chocolate Filter Coffee Mousse', 'PNT-04', 'Single-origin couverture mousse with Chikmagalur decoction', 290, 1, 0, 6, 'None', '/food/dessert.svg'],
      [catPantry, deptPantry, 'South Indian Filter Kaapi', 'PNT-05', 'Traditional brass-tumbler frothy chicory-blend coffee', 120, 1, 1, 5, 'None', '/food/pantry.svg'],
      [catPantry, deptPantry, 'Masala Papad & Chutney Trio', 'PNT-06', 'Crisp lentil wafers topped with tangy onion-tomato salsa', 110, 1, 0, 4, 'Mild', '/food/pantry.svg'],
    ];
    const items = menuSeed.map((m) => {
      const id = Number(insItem.run(...m).lastInsertRowid);
      return {
        id,
        category_id: m[0],
        department_id: m[1],
        name: m[2],
        code: m[3],
        price: m[5],
        prep_time_mins: m[8],
      };
    });

    // 8. Customers
    const insCust = db.prepare(
      'INSERT INTO customers (name, phone, email, loyalty_points, total_visits, total_spent, tier, last_visit_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const customerSeeds = [
      ['Ananya Kapoor', '+919900112201', 'ananya.k@example.com', 0, 0, 0, 'Bronze'],
      ['Siddharth Mehta', '+919900112202', 'sid.mehta@example.com', 0, 0, 0, 'Bronze'],
      ['Ritu Sharma', '+919900112203', 'ritu.s@example.com', 0, 0, 0, 'Bronze'],
      ['Karthik Subramanian', '+919900112204', 'karthik.sub@example.com', 0, 0, 0, 'Bronze'],
      ['Neha Joshi', '+919900112205', 'neha.j@example.com', 0, 0, 0, 'Bronze'],
      ['Rahul Bhatia', '+919900112206', 'rahul.b@example.com', 0, 0, 0, 'Bronze'],
      ['Divya Krishnan', '+919900112207', 'divya.k@example.com', 0, 0, 0, 'Bronze'],
      ['Amitabh Sen', '+919900112208', 'amitabh.s@example.com', 0, 0, 0, 'Bronze'],
    ];
    const custIds = customerSeeds.map((c) => Number(insCust.run(...c, new Date().toISOString().slice(0, 19).replace('T', ' ')).lastInsertRowid));

    // Deterministic pseudo-random helper for realistic historical orders
    let seedNum = 42;
    const rand = () => {
      seedNum = (seedNum * 1664525 + 1013904223) % 4294967296;
      return seedNum / 4294967296;
    };
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];

    const sectionMeta = [
      { sectionId: secMain, captainId: captain1Id, stewardId: steward1Id, tables: ['T-01', 'T-02', 'T-03', 'T-04', 'T-05', 'T-06'] },
      { sectionId: secGarden, captainId: captain2Id, stewardId: steward2Id, tables: ['T-07', 'T-08', 'T-09', 'T-10'] },
      { sectionId: secRooftop, captainId: captain3Id, stewardId: steward2Id, tables: ['T-11', 'T-12', 'T-13', 'T-14'] },
    ];
    const paymentMethods = ['Card', 'UPI', 'Cash', 'Card', 'UPI'];
    const feedbackComments = [
      'Loved the Smoked Paneer Tikka and prompt service by the captain!',
      'Dosa was super crisp and the ambiance in the courtyard was peaceful.',
      'Dal Makhani was rich and delicious. Slightly busy evening, but staff kept us updated.',
      'Fantastic tandoori platter and filter kaapi! Will definitely revisit with family.',
      'Szechuan chicken had great wok hei. Billing was effortless and quick.',
      'Warm hospitality, clean tables, and reward points credited immediately!',
      'Prawn Moilee was outstanding. Rooftop lighting made our anniversary special.',
      'Everything reached piping hot. Loved scanning the table QR menu!',
    ];

    // 9. Historical completed orders over the past 14 days (36 orders)
    const now = Date.now();
    let orderSeq = 1;
    let kotSeq = 1;
    let billSeq = 1;
    const customerTotals = new Map();

    for (let dayOffset = 13; dayOffset >= 0; dayOffset--) {
      const ordersForDay = dayOffset === 0 ? 2 : 2 + (dayOffset % 2);
      for (let j = 0; j < ordersForDay; j++) {
        const meta = pick(sectionMeta);
        const tNum = pick(meta.tables);
        const tableId = tableIds[tNum];
        const custIdx = Math.floor(rand() * custIds.length);
        const custId = custIds[custIdx];

        const dateObj = new Date(now - dayOffset * 86400000);
        dateObj.setHours(12 + (j * 3) + Math.floor(rand() * 2), Math.floor(rand() * 45), 0, 0);
        if (dateObj.getTime() > now - 3600000) {
          dateObj.setTime(now - (40 + j * 30) * 60000);
        }
        const dateTag = dateObj.toISOString().slice(0, 10).replace(/-/g, '');
        const sqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

        const openedAt = sqlTime(dateObj);
        const servedAtDate = new Date(dateObj.getTime() + (22 + Math.floor(rand() * 14)) * 60000);
        const billedAtDate = new Date(servedAtDate.getTime() + (18 + Math.floor(rand() * 15)) * 60000);
        const paidAtDate = new Date(billedAtDate.getTime() + 4 * 60000);

        const orderNo = `ORD-${dateTag}-${String(orderSeq++).padStart(4, '0')}`;
        const orderId = Number(
          db
            .prepare(
              `INSERT INTO orders
               (order_number, table_id, section_id, captain_id, steward_id, customer_id, guest_count, status, notes, opened_at, served_at, billed_at, closed_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'Completed', ?, ?, ?, ?, ?)`
            )
            .run(
              orderNo,
              tableId,
              meta.sectionId,
              meta.captainId,
              meta.stewardId,
              custId,
              2 + Math.floor(rand() * 4),
              rand() > 0.7 ? 'Celebration dinner' : '',
              openedAt,
              sqlTime(servedAtDate),
              sqlTime(billedAtDate),
              sqlTime(paidAtDate)
            ).lastInsertRowid
        );

        // Pick 3-5 menu items across departments
        const chosenCount = 3 + Math.floor(rand() * 3);
        const chosenItems = [];
        const usedIds = new Set();
        while (chosenItems.length < chosenCount) {
          const it = pick(items);
          if (usedIds.has(it.id)) continue;
          usedIds.add(it.id);
          chosenItems.push(it);
        }

        // Group by department for KOTs
        const byDept = new Map();
        for (const it of chosenItems) {
          if (!byDept.has(it.department_id)) byDept.set(it.department_id, []);
          byDept.get(it.department_id).push(it);
        }

        let subtotal = 0;
        const involvedDepts = [];
        for (const [deptId, deptItems] of byDept.entries()) {
          involvedDepts.push(deptId);
          const startedAt = new Date(dateObj.getTime() + 2 * 60000);
          const prepMins = 8 + Math.floor(rand() * 10);
          const readyAt = new Date(startedAt.getTime() + prepMins * 60000);
          const pickedAt = new Date(readyAt.getTime() + 2 * 60000);
          const deliveredAt = new Date(pickedAt.getTime() + 2 * 60000);
          const itemServedAt = new Date(deliveredAt.getTime() + 2 * 60000);
          const prepSeconds = prepMins * 60;
          const serveSeconds = Math.floor((itemServedAt.getTime() - dateObj.getTime()) / 1000);
          const kotNo = `KOT-${dateTag}-${String(kotSeq++).padStart(4, '0')}`;
          const kotId = Number(
            db
              .prepare(
                `INSERT INTO kots
                 (kot_number, order_id, table_id, department_id, captain_id, status, created_at, started_at, ready_at, prep_seconds)
                 VALUES (?, ?, ?, ?, ?, 'Served', ?, ?, ?, ?)`
              )
              .run(kotNo, orderId, tableId, deptId, meta.captainId, openedAt, sqlTime(startedAt), sqlTime(readyAt), prepSeconds)
              .lastInsertRowid
          );

          const pickupBoyId = rand() > 0.5 ? pickup1Id : pickup2Id;
          for (const it of deptItems) {
            const qty = 1 + (rand() > 0.65 ? 1 : 0);
            const total = qty * it.price;
            subtotal += total;
            const oiId = Number(
              db
                .prepare(
                  `INSERT INTO order_items
                   (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, pickup_boy_id, steward_id, created_at, started_at, ready_at, picked_up_at, delivered_at, served_at, prep_seconds, serve_seconds)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Served', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                )
                .run(
                  orderId,
                  kotId,
                  it.id,
                  deptId,
                  it.name,
                  qty,
                  it.price,
                  total,
                  rand() > 0.78 ? 'Less spicy' : '',
                  pickupBoyId,
                  meta.stewardId,
                  openedAt,
                  sqlTime(startedAt),
                  sqlTime(readyAt),
                  sqlTime(pickedAt),
                  sqlTime(deliveredAt),
                  sqlTime(itemServedAt),
                  prepSeconds,
                  serveSeconds
                ).lastInsertRowid
            );

            db.prepare(
              `INSERT INTO pickup_deliveries
               (order_item_id, kot_id, order_id, table_id, department_id, pickup_boy_id, status, collected_at, delivered_at, delivery_seconds)
               VALUES (?, ?, ?, ?, ?, ?, 'Delivered', ?, ?, ?)`
            ).run(oiId, kotId, orderId, tableId, deptId, pickupBoyId, sqlTime(pickedAt), sqlTime(deliveredAt), 120);
          }
        }

        const discountPercent = rand() > 0.8 ? 5 : 0;
        const discountAmount = Math.round((subtotal * discountPercent) / 100);
        const taxable = subtotal - discountAmount;
        const taxAmount = Math.round(taxable * 0.05 * 100) / 100;
        const grandTotal = Math.round(taxable + taxAmount);
        const method = pick(paymentMethods);
        const billNo = `BILL-${dateTag}-${String(billSeq++).padStart(4, '0')}`;
        const posRef = `POS-${dateTag}-${String(billSeq).padStart(4, '0')}`;
        const fbToken = token('FB');

        const billId = Number(
          db
            .prepare(
              `INSERT INTO bills
               (bill_number, order_id, table_id, section_id, captain_id, customer_id, subtotal, discount_percent, discount_amount, cgst_percent, sgst_percent, tax_amount, service_charge, grand_total, payment_status, payment_method, payment_reference, pos_synced, pos_bill_ref, pos_synced_at, feedback_token, feedback_requested_at, generated_at, paid_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2.5, 2.5, ?, 0, ?, 'Paid', ?, ?, 1, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              billNo,
              orderId,
              tableId,
              meta.sectionId,
              meta.captainId,
              custId,
              subtotal,
              discountPercent,
              discountAmount,
              taxAmount,
              grandTotal,
              method,
              `${method.toUpperCase()}-${Math.floor(100000 + rand() * 899999)}`,
              posRef,
              sqlTime(billedAtDate),
              fbToken,
              sqlTime(billedAtDate),
              sqlTime(billedAtDate),
              sqlTime(paidAtDate)
            ).lastInsertRowid
        );

        db.prepare(
          `INSERT INTO pos_sync_logs (bill_id, order_id, event_type, pos_ref, payload_json, status, synced_at)
           VALUES (?, ?, 'historical_sync', ?, ?, 'synced', ?)`
        ).run(billId, orderId, posRef, JSON.stringify({ billNo, grandTotal, method }), sqlTime(billedAtDate));

        const earnedPts = grandTotal >= 200 ? Math.floor(grandTotal / 100) * 5 : 0;
        const curr = customerTotals.get(custId) || { pts: 0, visits: 0, spent: 0, last: openedAt };
        curr.visits += 1;
        curr.spent += grandTotal;
        curr.pts += earnedPts;
        curr.last = sqlTime(paidAtDate);

        if (earnedPts > 0) {
          db.prepare(
            `INSERT INTO loyalty_transactions (customer_id, bill_id, type, points, balance_after, description, created_by, created_at)
             VALUES (?, ?, 'Earn', ?, ?, ?, ?, ?)`
          ).run(custId, billId, earnedPts, curr.pts, `Earned on bill ${billNo}`, meta.captainId, sqlTime(paidAtDate));
        }

        // 75% submitted feedback
        if (rand() > 0.25) {
          const foodR = 4 + (rand() > 0.35 ? 1 : 0);
          const svcR = 4 + (rand() > 0.45 ? 1 : 0);
          const clnR = 4 + (rand() > 0.4 ? 1 : 0);
          const ovR = Math.round((foodR + svcR + clnR) / 3);
          const bonus = 25;
          curr.pts += bonus;
          const fbId = Number(
            db
              .prepare(
                `INSERT INTO feedbacks
                 (bill_id, order_id, table_id, customer_id, captain_id, steward_id, departments_json, food_rating, service_rating, cleanliness_rating, overall_rating, comment, points_awarded, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                billId,
                orderId,
                tableId,
                custId,
                meta.captainId,
                meta.stewardId,
                JSON.stringify(involvedDepts),
                foodR,
                svcR,
                clnR,
                ovR,
                pick(feedbackComments),
                bonus,
                sqlTime(new Date(paidAtDate.getTime() + 10 * 60000))
              ).lastInsertRowid
          );
          db.prepare(
            `INSERT INTO loyalty_transactions (customer_id, bill_id, feedback_id, type, points, balance_after, description, created_at)
             VALUES (?, ?, ?, 'Bonus', ?, ?, ?, ?)`
          ).run(
            custId,
            billId,
            fbId,
            bonus,
            curr.pts,
            `Feedback bonus for bill ${billNo}`,
            sqlTime(new Date(paidAtDate.getTime() + 10 * 60000))
          );
        }

        customerTotals.set(custId, curr);
      }
    }

    // Update customer aggregates & tiers
    for (const [custId, agg] of customerTotals.entries()) {
      const tier = agg.pts >= 1500 ? 'Platinum' : agg.pts >= 750 ? 'Gold' : agg.pts >= 250 ? 'Silver' : 'Bronze';
      db.prepare(
        'UPDATE customers SET loyalty_points = ?, total_visits = ?, total_spent = ?, tier = ?, last_visit_at = ? WHERE id = ?'
      ).run(agg.pts, agg.visits, Math.round(agg.spent), tier, agg.last, custId);
    }

    // 10. Create 3 LIVE ACTIVE orders so every dashboard has immediate action!
    const todayTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const minsAgo = (m) => new Date(Date.now() - m * 60000).toISOString().slice(0, 19).replace('T', ' ');

    // Live Order A: Table T-01 (Main Dining Hall) — Preparing across Tandoori & Chinese + 1 Ready Pantry cooler
    const liveOrderA = Number(
      db
        .prepare(
          `INSERT INTO orders (order_number, table_id, section_id, captain_id, steward_id, customer_id, guest_count, status, notes, opened_at)
           VALUES (?, ?, ?, ?, ?, ?, 4, 'Ready', 'Corner booth guests — serve drinks first', ?)`
        )
        .run(`ORD-${todayTag}-9001`, tableIds['T-01'], secMain, captain1Id, steward1Id, custIds[0], minsAgo(14)).lastInsertRowid
    );
    db.prepare("UPDATE restaurant_tables SET status = 'Ready', active_order_id = ? WHERE id = ?").run(liveOrderA, tableIds['T-01']);

    const kotA1 = Number(
      db.prepare("INSERT INTO kots (kot_number, order_id, table_id, department_id, captain_id, status, created_at, started_at) VALUES (?, ?, ?, ?, ?, 'Preparing', ?, ?)").run(
        `KOT-${todayTag}-9001`, liveOrderA, tableIds['T-01'], deptTandoori, captain1Id, minsAgo(14), minsAgo(11)
      ).lastInsertRowid
    );
    const itPaneer = items.find((i) => i.code === 'TND-01');
    const itNaan = items.find((i) => i.code === 'TND-04');
    db.prepare(
      `INSERT INTO order_items (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, created_at, started_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'Extra charred edges', 'Preparing', ?, ?)`
    ).run(liveOrderA, kotA1, itPaneer.id, deptTandoori, itPaneer.name, itPaneer.price, itPaneer.price, minsAgo(14), minsAgo(11));
    db.prepare(
      `INSERT INTO order_items (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, created_at)
       VALUES (?, ?, ?, ?, ?, 2, ?, ?, '', 'Pending', ?)`
    ).run(liveOrderA, kotA1, itNaan.id, deptTandoori, itNaan.name, itNaan.price, itNaan.price * 2, minsAgo(14));

    const kotA2 = Number(
      db.prepare("INSERT INTO kots (kot_number, order_id, table_id, department_id, captain_id, status, created_at, started_at, ready_at, prep_seconds) VALUES (?, ?, ?, ?, ?, 'Ready', ?, ?, ?, 240)").run(
        `KOT-${todayTag}-9002`, liveOrderA, tableIds['T-01'], deptPantry, captain1Id, minsAgo(14), minsAgo(13), minsAgo(9)
      ).lastInsertRowid
    );
    const itCooler = items.find((i) => i.code === 'PNT-01');
    db.prepare(
      `INSERT INTO order_items (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, created_at, started_at, ready_at, prep_seconds)
       VALUES (?, ?, ?, ?, ?, 2, ?, ?, 'Less ice', 'Ready', ?, ?, ?, 240)`
    ).run(liveOrderA, kotA2, itCooler.id, deptPantry, itCooler.name, itCooler.price, itCooler.price * 2, minsAgo(14), minsAgo(13), minsAgo(9));

    const kotA3 = Number(
      db.prepare("INSERT INTO kots (kot_number, order_id, table_id, department_id, captain_id, status, created_at) VALUES (?, ?, ?, ?, ?, 'Pending', ?)").run(
        `KOT-${todayTag}-9003`, liveOrderA, tableIds['T-01'], deptChinese, captain1Id, minsAgo(10)
      ).lastInsertRowid
    );
    const itLotus = items.find((i) => i.code === 'CHN-01');
    db.prepare(
      `INSERT INTO order_items (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'No spring onion', 'Pending', ?)`
    ).run(liveOrderA, kotA3, itLotus.id, deptChinese, itLotus.name, itLotus.price, itLotus.price, minsAgo(10));

    // Live Order B: Table T-07 (Garden Courtyard) — Ready item delivered to Steward + North Indian preparing
    const liveOrderB = Number(
      db
        .prepare(
          `INSERT INTO orders (order_number, table_id, section_id, captain_id, steward_id, customer_id, guest_count, status, notes, opened_at)
           VALUES (?, ?, ?, ?, ?, ?, 3, 'Ready', 'Family table near fountain', ?)`
        )
        .run(`ORD-${todayTag}-9002`, tableIds['T-07'], secGarden, captain2Id, steward2Id, custIds[1], minsAgo(19)).lastInsertRowid
    );
    db.prepare("UPDATE restaurant_tables SET status = 'Ready', active_order_id = ? WHERE id = ?").run(liveOrderB, tableIds['T-07']);

    const kotB1 = Number(
      db.prepare("INSERT INTO kots (kot_number, order_id, table_id, department_id, captain_id, status, created_at, started_at, ready_at, prep_seconds) VALUES (?, ?, ?, ?, ?, 'Delivered', ?, ?, ?, 360)").run(
        `KOT-${todayTag}-9004`, liveOrderB, tableIds['T-07'], deptSouth, captain2Id, minsAgo(19), minsAgo(17), minsAgo(11)
      ).lastInsertRowid
    );
    const itDosa = items.find((i) => i.code === 'STH-01');
    const oiDosa = Number(
      db.prepare(
        `INSERT INTO order_items (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, pickup_boy_id, created_at, started_at, ready_at, picked_up_at, delivered_at, prep_seconds)
         VALUES (?, ?, ?, ?, ?, 2, ?, ?, 'Crispy ghee roast', 'Delivered', ?, ?, ?, ?, ?, ?, 360)`
      ).run(liveOrderB, kotB1, itDosa.id, deptSouth, itDosa.name, itDosa.price, itDosa.price * 2, pickup1Id, minsAgo(19), minsAgo(17), minsAgo(11), minsAgo(9), minsAgo(7)).lastInsertRowid
    );
    db.prepare(
      `INSERT INTO pickup_deliveries (order_item_id, kot_id, order_id, table_id, department_id, pickup_boy_id, status, collected_at, delivered_at, delivery_seconds)
       VALUES (?, ?, ?, ?, ?, ?, 'Delivered', ?, ?, 120)`
    ).run(oiDosa, kotB1, liveOrderB, tableIds['T-07'], deptSouth, pickup1Id, minsAgo(9), minsAgo(7));

    const kotB2 = Number(
      db.prepare("INSERT INTO kots (kot_number, order_id, table_id, department_id, captain_id, status, created_at, started_at) VALUES (?, ?, ?, ?, ?, 'Preparing', ?, ?)").run(
        `KOT-${todayTag}-9005`, liveOrderB, tableIds['T-07'], deptNorth, captain2Id, minsAgo(15), minsAgo(12)
      ).lastInsertRowid
    );
    const itDal = items.find((i) => i.code === 'NTH-01');
    db.prepare(
      `INSERT INTO order_items (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, created_at, started_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'Medium butter', 'Preparing', ?, ?)`
    ).run(liveOrderB, kotB2, itDal.id, deptNorth, itDal.name, itDal.price, itDal.price, minsAgo(15), minsAgo(12));

    // Live Order C: Table T-11 (Rooftop Lounge) — All Served, Billing Raised (awaiting payment)
    const liveOrderC = Number(
      db
        .prepare(
          `INSERT INTO orders (order_number, table_id, section_id, captain_id, steward_id, customer_id, guest_count, status, notes, opened_at, served_at, billed_at)
           VALUES (?, ?, ?, ?, ?, ?, 2, 'Billing', 'Evening anniversary table', ?, ?, ?)`
        )
        .run(`ORD-${todayTag}-9003`, tableIds['T-11'], secRooftop, captain3Id, steward2Id, custIds[2], minsAgo(55), minsAgo(32), minsAgo(4)).lastInsertRowid
    );
    db.prepare("UPDATE restaurant_tables SET status = 'Billing', active_order_id = ? WHERE id = ?").run(liveOrderC, tableIds['T-11']);

    const kotC1 = Number(
      db.prepare("INSERT INTO kots (kot_number, order_id, table_id, department_id, captain_id, status, created_at, started_at, ready_at, prep_seconds) VALUES (?, ?, ?, ?, ?, 'Served', ?, ?, ?, 600)").run(
        `KOT-${todayTag}-9006`, liveOrderC, tableIds['T-11'], deptNorth, captain3Id, minsAgo(55), minsAgo(52), minsAgo(42)
      ).lastInsertRowid
    );
    const itBiryani = items.find((i) => i.code === 'NTH-03');
    db.prepare(
      `INSERT INTO order_items (order_id, kot_id, menu_item_id, department_id, item_name, quantity, unit_price, total_price, special_instructions, status, pickup_boy_id, steward_id, created_at, started_at, ready_at, picked_up_at, delivered_at, served_at, prep_seconds, serve_seconds)
       VALUES (?, ?, ?, ?, ?, 2, ?, ?, 'Extra raita', 'Served', ?, ?, ?, ?, ?, ?, ?, ?, 600, 1200)`
    ).run(liveOrderC, kotC1, itBiryani.id, deptNorth, itBiryani.name, itBiryani.price, itBiryani.price * 2, pickup2Id, steward2Id, minsAgo(55), minsAgo(52), minsAgo(42), minsAgo(40), minsAgo(38), minsAgo(35));

    const cSub = itBiryani.price * 2;
    const cTax = Math.round(cSub * 0.05 * 100) / 100;
    const cTotal = Math.round(cSub + cTax);
    db.prepare(
      `INSERT INTO bills (bill_number, order_id, table_id, section_id, captain_id, customer_id, subtotal, cgst_percent, sgst_percent, tax_amount, grand_total, payment_status, payment_method, pos_synced, pos_bill_ref, pos_synced_at, feedback_token, feedback_requested_at, generated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 2.5, 2.5, ?, ?, 'Pending', 'Pending', 1, ?, ?, ?, ?, ?)`
    ).run(`BILL-${todayTag}-9001`, liveOrderC, tableIds['T-11'], secRooftop, captain3Id, custIds[2], cSub, cTax, cTotal, `POS-${todayTag}-9001`, minsAgo(4), token('FB'), minsAgo(3), minsAgo(4));

    // Seed table activity + manager activity logs + morning review
    db.prepare(
      `INSERT INTO activity_logs (actor_id, actor_name, actor_role, action, module, entity_type, entity_id, summary, is_manager_action, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(manager1Id, 'Arjun Nair', 'manager', 'shift_allocation', 'staff', 'staff', captain1Id, 'Verified morning shift roster for Main Dining Hall and Garden Courtyard', 1, minsAgo(180));
    db.prepare(
      `INSERT INTO activity_logs (actor_id, actor_name, actor_role, action, module, entity_type, entity_id, summary, is_manager_action, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(manager1Id, 'Arjun Nair', 'manager', 'section_opened', 'tables', 'section', secMain, 'Opened Main Dining Hall and verified all QR codes', 1, minsAgo(165));
    db.prepare(
      `INSERT INTO activity_logs (actor_id, actor_name, actor_role, action, module, entity_type, entity_id, summary, is_manager_action, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(manager2Id, 'Kavita Rao', 'manager', 'table_locked', 'tables', 'table', tableIds['T-06'], 'Temporarily locked T-06 for VIP dinner reservation at 8 PM', 1, minsAgo(90));
    db.prepare("UPDATE restaurant_tables SET is_locked = 1, locked_reason = 'VIP Dinner Reservation 8:00 PM', locked_by = ? WHERE id = ?").run(manager2Id, tableIds['T-06']);

    db.prepare(
      `INSERT INTO manager_reviews (manager_id, review_date, reviewed_by, rating, notes, metrics_json)
       VALUES (?, date('now', '-1 day'), ?, 5, ?, ?)`
    ).run(manager1Id, adminId, 'Smooth dinner rush, zero unbilled table closures, strong guest feedback scores.', JSON.stringify({ orders_monitored: 18, no_bill_closures: 0, avg_kot_mins: 12.4 }));

    db.prepare(
      `INSERT INTO notifications (target_role, target_section_id, channel, title, message, entity_type, entity_id)
       VALUES ('steward', ?, 'in_app', 'Order Ready for Pickup', 'Table T-01 has 2x Kaffir Lime & Kokum Fizz ready at Pantry.', 'kot', ?)`
    ).run(secMain, kotA2);
    db.prepare(
      `INSERT INTO notifications (target_role, target_section_id, channel, title, message, entity_type, entity_id)
       VALUES ('steward', ?, 'in_app', 'Food Delivered to Pass', 'Table T-07 — 2x Ghee Roast Masala Dosa delivered by Karthik R. Ready to serve.', 'order', ?)`
    ).run(secGarden, liveOrderB);
    db.prepare(
      `INSERT INTO notifications (target_role, channel, recipient_phone, title, message, entity_type, entity_id, delivery_status)
       VALUES ('admin', 'whatsapp', '+919900112203', 'Bill Ready & Feedback Link', 'Thank you for dining at Saffron & Slate! Your bill for T-11 is ₹1,008. Share feedback to earn 25 bonus points.', 'order', ?, 'simulated_sent')`
    ).run(liveOrderC);

    db.exec('COMMIT');
    return true;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) {
  const force = process.argv.includes('--force');
  const seeded = seedDatabase({ force });
  console.log(seeded ? 'Database seeded successfully.' : 'Database already contains data (use --force to reset).');
}
