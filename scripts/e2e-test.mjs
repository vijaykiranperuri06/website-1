import assert from 'node:assert/strict';

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3099';

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, body };
}

async function login(username) {
  const r = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password: 'Welcome@123' }),
  });
  assert.equal(r.status, 200, `Login failed for ${username}`);
  return { token: r.body.token, user: r.body.user, hdr: { Authorization: `Bearer ${r.body.token}` } };
}

async function run() {
  console.log('1. Testing public QR menu (view-only, no ordering)...');
  const qrPreview = await req('/api/public/tables/qr-preview');
  assert.equal(qrPreview.status, 200);
  const t02 = qrPreview.body.tables.find((t) => t.table_number === 'T-02');
  const t07 = qrPreview.body.tables.find((t) => t.table_number === 'T-07');
  assert.ok(t02 && t07, 'Expected tables T-02 and T-07');

  const menu = await req(`/api/public/menu/${t02.qr_token}`);
  assert.equal(menu.status, 200);
  assert.equal(menu.body.ordering_enabled, false, 'Online ordering MUST be disabled');
  assert.ok(menu.body.items.length >= 25, 'Expected full menu catalog');

  const qrSvg = await req(`/api/public/qr/${t02.qr_token}.svg`);
  assert.equal(qrSvg.status, 200);
  assert.ok(qrSvg.body.includes('<svg'), 'Expected SVG QR code');

  console.log('2. Testing RBAC & section isolation...');
  const cap1 = await login('captain1'); // Main Dining Hall
  const cap1Tables = await req('/api/captain/tables', { headers: cap1.hdr });
  assert.ok(cap1Tables.body.tables.every((t) => t.section_name === 'Main Dining Hall'));
  const t02Full = cap1Tables.body.tables.find((t) => t.table_number === 'T-02');
  const manager = await login('manager');
  const allTables = await req('/api/manager/tables', { headers: manager.hdr });
  const t07Id = allTables.body.tables.find((t) => t.table_number === 'T-07').id;

  const forbidden = await req(`/api/captain/tables/${t07Id}/order`, { headers: cap1.hdr });
  assert.equal(forbidden.status, 403, 'Captain 1 MUST be blocked from Garden Courtyard T-07');

  console.log('3. Testing Captain multi-department order & automatic KOT routing...');
  const chineseItem = menu.body.items.find((i) => i.department_name === 'Chinese' && i.is_available);
  const southItem = menu.body.items.find((i) => i.department_name === 'South Indian' && i.is_available);
  const pantryItem = menu.body.items.find((i) => i.department_name === 'Pantry' && i.is_available);

  const ordRes = await req('/api/captain/orders', {
    method: 'POST',
    headers: cap1.hdr,
    body: JSON.stringify({
      table_id: t02Full.id,
      guest_count: 2,
      customer_name: 'E2E Test Guest',
      customer_phone: '+919988776655',
      items: [
        { menu_item_id: chineseItem.id, quantity: 1, special_instructions: 'Extra crispy' },
        { menu_item_id: southItem.id, quantity: 1, special_instructions: 'Ghee roast' },
        { menu_item_id: pantryItem.id, quantity: 2, special_instructions: 'Less sweet' },
      ],
    }),
  });
  assert.equal(ordRes.status, 201, `Order failed: ${JSON.stringify(ordRes.body)}`);
  assert.equal(ordRes.body.kots.length, 3, 'Should auto-generate 3 department KOTs');

  console.log('4. Testing Kitchen department isolation & Ready notification...');
  const kChinese = await login('kitchen_chinese');
  const kSouth = await login('kitchen_south');
  const kPantry = await login('kitchen_pantry');

  const chnKots = await req('/api/kitchen/kots', { headers: kChinese.hdr });
  assert.ok(chnKots.body.kots.every((k) => k.department_name === 'Chinese'));
  const t02ChnKot = chnKots.body.kots.find((k) => k.table_number === 'T-02');
  const t02ChnItem = t02ChnKot.items[0];

  const sthKots = await req('/api/kitchen/kots', { headers: kSouth.hdr });
  const t02SthItem = sthKots.body.kots.find((k) => k.table_number === 'T-02').items[0];
  const pntKots = await req('/api/kitchen/kots', { headers: kPantry.hdr });
  const t02PntItem = pntKots.body.kots.find((k) => k.table_number === 'T-02').items[0];

  const crossDept = await req(`/api/kitchen/items/${t02SthItem.id}/status`, {
    method: 'PATCH',
    headers: kChinese.hdr,
    body: JSON.stringify({ status: 'Ready' }),
  });
  assert.equal(crossDept.status, 403, 'Chinese kitchen MUST NOT update South Indian item');

  for (const [hdr, item] of [[kChinese.hdr, t02ChnItem], [kSouth.hdr, t02SthItem], [kPantry.hdr, t02PntItem]]) {
    assert.equal((await req(`/api/kitchen/items/${item.id}/status`, { method: 'PATCH', headers: hdr, body: JSON.stringify({ status: 'Preparing' }) })).status, 200);
    assert.equal((await req(`/api/kitchen/items/${item.id}/status`, { method: 'PATCH', headers: hdr, body: JSON.stringify({ status: 'Ready' }) })).status, 200);
  }

  console.log('5. Testing Pickup Boy collect & deliver...');
  const pickup = await login('pickup1');
  assert.equal((await req(`/api/pickup/items/${t02ChnItem.id}/collect`, { method: 'POST', headers: pickup.hdr })).status, 200);
  assert.equal((await req(`/api/pickup/items/${t02ChnItem.id}/deliver`, { method: 'POST', headers: pickup.hdr })).status, 200);

  console.log('6. Testing Steward section isolation & serving...');
  const stw1 = await login('steward1'); // Main Dining Hall
  const stw2 = await login('steward2'); // Garden & Rooftop
  assert.equal((await req(`/api/steward/items/${t02ChnItem.id}/serve`, { method: 'POST', headers: stw2.hdr })).status, 403, 'Steward 2 MUST NOT serve Main Dining Hall');
  for (const it of [t02ChnItem, t02SthItem, t02PntItem]) {
    assert.equal((await req(`/api/steward/items/${it.id}/serve`, { method: 'POST', headers: stw1.hdr })).status, 200);
  }

  console.log('7. Testing Billing, POS Sync, and blocked no-bill closure...');
  const billRes = await req(`/api/captain/orders/${ordRes.body.order_id}/bill`, {
    method: 'POST',
    headers: cap1.hdr,
    body: JSON.stringify({ discount_percent: 5 }),
  });
  assert.equal(billRes.status, 201);
  assert.equal(billRes.body.bill.pos_synced, true, 'Bill should sync to POS');
  const bill = billRes.body.bill;

  const blockedClose = await req(`/api/manager/tables/${t02Full.id}/close-without-bill`, {
    method: 'POST',
    headers: manager.hdr,
    body: JSON.stringify({ reason: 'Trying to close after bill raised' }),
  });
  assert.equal(blockedClose.status, 400, 'Manager MUST NOT close billed table without bill');

  console.log('8. Testing payment settlement & loyalty points...');
  const payRes = await req(`/api/captain/bills/${bill.id}/pay`, {
    method: 'POST',
    headers: cap1.hdr,
    body: JSON.stringify({ payment_method: 'UPI' }),
  });
  assert.equal(payRes.status, 200);
  assert.equal(payRes.body.bill.payment_status, 'Paid');
  assert.ok(payRes.body.loyalty.points > 0, 'Loyalty points should be credited on payment');

  console.log('9. Testing post-billing feedback & bonus loyalty points...');
  const fbRes = await req(`/api/public/feedback/${bill.feedback_token}`, {
    method: 'POST',
    body: JSON.stringify({
      food_rating: 5,
      service_rating: 5,
      cleanliness_rating: 5,
      overall_rating: 5,
      comment: 'E2E automated verification passed!',
    }),
  });
  assert.equal(fbRes.status, 201);
  assert.equal(fbRes.body.points_awarded, 25, 'Should credit 25 bonus points for feedback');

  console.log('10. Testing manager no-bill closure mandatory reason & CEO audit visibility...');
  const t03Id = allTables.body.tables.find((t) => t.table_number === 'T-03').id;
  const noReason = await req(`/api/manager/tables/${t03Id}/close-without-bill`, {
    method: 'POST',
    headers: manager.hdr,
    body: JSON.stringify({ reason: '' }),
  });
  assert.equal(noReason.status, 400, 'Reason MUST be required');
  const withReason = await req(`/api/manager/tables/${t03Id}/close-without-bill`, {
    method: 'POST',
    headers: manager.hdr,
    body: JSON.stringify({ reason: 'Guest departed prior to ordering' }),
  });
  assert.equal(withReason.status, 200);

  console.log('11. Testing Admin/CEO access to all 16 reports + CSV export...');
  const admin = await login('admin');
  const catalog = await req('/api/reports/catalog', { headers: admin.hdr });
  assert.equal(catalog.body.reports.length, 16, 'Expected all 16 reports');
  for (const r of catalog.body.reports) {
    const rep = await req(`/api/reports/${r.key}`, { headers: admin.hdr });
    assert.equal(rep.status, 200, `Report ${r.key} failed`);
  }
  const csv = await req('/api/reports/daily-sales?format=csv', { headers: admin.hdr });
  assert.equal(csv.status, 200);
  assert.ok(String(csv.body).includes('net_sales'), 'Expected CSV headers');

  const logs = await req('/api/admin/activity-logs?manager_only=true', { headers: admin.hdr });
  assert.ok(logs.body.logs.some((l) => l.action === 'table_closed_no_bill'), 'CEO must see manager no-bill closure');

  console.log('ALL E2E CHECKS PASSED SUCCESSFULLY!');
}

run().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
