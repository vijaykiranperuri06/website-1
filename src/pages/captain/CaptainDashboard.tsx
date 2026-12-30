import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  CreditCard,
  History,
  Lock,
  MessageSquareHeart,
  Minus,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { Layout, NavItem } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import { Modal } from '../../components/Modal';
import { DataTable } from '../../components/DataTable';
import { useToast } from '../../components/Toast';
import { api, useLiveUpdates } from '../../lib/api';
import { BillRecord, KotRecord, MenuCategory, MenuItem, OrderItemRecord, RestaurantTable, UserProfile } from '../../lib/types';
import { formatCurrency, formatDateTime, formatTimeAgo } from '../../lib/format';

interface DraftLine {
  menuItem: MenuItem;
  quantity: number;
  special_instructions: string;
}

const TABLE_STATUS_COLORS: Record<string, string> = {
  Available: 'border-emerald-200 bg-white hover:border-emerald-400',
  Occupied: 'border-sky-300 bg-sky-50/60',
  Ordered: 'border-indigo-300 bg-indigo-50/60',
  Preparing: 'border-orange-300 bg-orange-50/70',
  Ready: 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-300/60',
  Served: 'border-slate-300 bg-slate-50',
  Billing: 'border-purple-300 bg-purple-50/70',
};

export function CaptainDashboard({ user, onLogout }: { user: UserProfile; onLogout: () => void }) {
  const { notify } = useToast();
  const [tab, setTab] = useState('tables');
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [selectedTable, setSelectedTable] = useState<RestaurantTable | null>(null);
  const [orderDetails, setOrderDetails] = useState<{
    order: any;
    items: OrderItemRecord[];
    kots: KotRecord[];
    bill: BillRecord | null;
  } | null>(null);
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [guestCount, setGuestCount] = useState(2);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [catFilter, setCatFilter] = useState<number | 'all'>('all');
  const [menuSearch, setMenuSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [discountPct, setDiscountPct] = useState(0);
  const [payMethod, setPayMethod] = useState<'Card' | 'UPI' | 'Cash' | 'Split'>('UPI');
  const [qrModalTable, setQrModalTable] = useState<RestaurantTable | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadAll = useCallback(async () => {
    try {
      const [tRes, mRes, hRes] = await Promise.all([
        api<{ tables: RestaurantTable[] }>('/api/captain/tables'),
        api<{ categories: MenuCategory[]; items: MenuItem[] }>('/api/captain/menu'),
        api<{ orders: any[] }>('/api/captain/history'),
      ]);
      setTables(tRes.tables);
      setCategories(mRes.categories);
      setMenuItems(mRes.items);
      setHistory(hRes.orders);
      if (selectedTable) {
        const refreshed = tRes.tables.find((t) => t.id === selectedTable.id);
        if (refreshed) setSelectedTable(refreshed);
      }
    } catch (err: any) {
      notify(err.message, 'error');
    }
  }, [selectedTable?.id]);

  const loadTableOrder = useCallback(async (tableId: number) => {
    try {
      const data = await api(`/api/captain/tables/${tableId}/order`);
      setOrderDetails({
        order: data.order,
        items: data.items,
        kots: data.kots,
        bill: data.bill,
      });
    } catch (err: any) {
      notify(err.message, 'error');
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (selectedTable) {
      loadTableOrder(selectedTable.id);
    }
  }, [selectedTable?.id]);

  useLiveUpdates(() => {
    setRefreshTick((t) => t + 1);
    loadAll();
    if (selectedTable) loadTableOrder(selectedTable.id);
  });

  const openTable = (t: RestaurantTable) => {
    setSelectedTable(t);
    setDraft([]);
    setCustName('');
    setCustPhone('');
    setOrderNotes('');
    setGuestCount(t.guest_count || Math.min(4, t.capacity));
    setTab('order');
  };

  const addDraftItem = (item: MenuItem) => {
    setDraft((prev) => {
      const idx = prev.findIndex((d) => d.menuItem.id === item.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { menuItem: item, quantity: 1, special_instructions: '' }];
    });
  };

  const updateDraftQty = (id: number, delta: number) => {
    setDraft((prev) =>
      prev
        .map((d) => (d.menuItem.id === id ? { ...d, quantity: d.quantity + delta } : d))
        .filter((d) => d.quantity > 0)
    );
  };

  const updateDraftNote = (id: number, note: string) => {
    setDraft((prev) => prev.map((d) => (d.menuItem.id === id ? { ...d, special_instructions: note } : d)));
  };

  const draftTotal = useMemo(
    () => draft.reduce((sum, d) => sum + d.menuItem.price * d.quantity, 0),
    [draft]
  );

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter((m) => {
      if (catFilter !== 'all' && m.category_id !== catFilter) return false;
      if (q && !`${m.name} ${m.code} ${m.department_name}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menuItems, catFilter, menuSearch]);

  const submitOrder = async () => {
    if (!selectedTable || draft.length === 0) return;
    setSubmitting(true);
    try {
      const res = await api('/api/captain/orders', {
        method: 'POST',
        body: JSON.stringify({
          table_id: selectedTable.id,
          guest_count: guestCount,
          customer_name: custName,
          customer_phone: custPhone,
          notes: orderNotes,
          items: draft.map((d) => ({
            menu_item_id: d.menuItem.id,
            quantity: d.quantity,
            special_instructions: d.special_instructions,
          })),
        }),
      });
      notify(
        `Order ${res.order_number} submitted! Generated ${res.kots.length} KOT(s): ${res.kots
          .map((k: any) => k.department_name)
          .join(', ')}`
      );
      setDraft([]);
      await Promise.all([loadAll(), loadTableOrder(selectedTable.id)]);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const raiseBill = async () => {
    if (!orderDetails?.order) return;
    setSubmitting(true);
    try {
      const res = await api(`/api/captain/orders/${orderDetails.order.id}/bill`, {
        method: 'POST',
        body: JSON.stringify({
          discount_percent: discountPct,
          customer_name: custName,
          customer_phone: custPhone,
        }),
      });
      notify(`Bill ${res.bill.bill_number} generated & synced to POS!`);
      if (selectedTable) await loadTableOrder(selectedTable.id);
      await loadAll();
      setBillModalOpen(true);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const settlePayment = async () => {
    if (!orderDetails?.bill) return;
    setSubmitting(true);
    try {
      const res = await api(`/api/captain/bills/${orderDetails.bill.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          payment_method: payMethod,
          customer_name: custName,
          customer_phone: custPhone,
        }),
      });
      const loyaltyNote = res.loyalty ? ` (+${res.loyalty.points} loyalty pts credited)` : '';
      notify(`Payment settled via ${payMethod}! Table released.${loyaltyNote}`);
      setBillModalOpen(false);
      await Promise.all([loadAll(), selectedTable ? loadTableOrder(selectedTable.id) : Promise.resolve()]);
      setTab('tables');
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const requestFeedback = async () => {
    if (!orderDetails?.bill) return;
    try {
      const res = await api(`/api/captain/bills/${orderDetails.bill.id}/request-feedback`, {
        method: 'POST',
      });
      notify('Feedback request logged! You can share the feedback link or open it directly.');
      window.open(res.feedback_path, '_blank');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const readyCount = tables.filter((t) => t.status === 'Ready').length;
  const activeCount = tables.filter((t) => t.status !== 'Available').length;

  const navItems: NavItem[] = [
    { id: 'tables', label: 'My Section Tables', icon: UtensilsCrossed, badge: activeCount },
    { id: 'order', label: 'Order & KOT Entry', icon: ClipboardList },
    { id: 'history', label: 'Order History', icon: History },
  ];

  return (
    <Layout
      user={user}
      navItems={navItems}
      activeTab={tab}
      onSelectTab={setTab}
      onLogout={onLogout}
      refreshSignal={refreshTick}
      title="Captain Operations"
      subtitle={
        user.sections.length > 0
          ? `Assigned Section: ${user.sections.map((s) => s.name).join(', ')} (Strict isolation active)`
          : 'All Restaurant Sections'
      }
    >
      {tab === 'tables' && (
        <div className="space-y-6">
          {/* Quick KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              ['Assigned Tables', tables.length, 'text-slate-900'],
              ['Active Tables', activeCount, 'text-indigo-700'],
              ['Food Ready Alerts', readyCount, 'text-emerald-700'],
              ['In Billing', tables.filter((t) => t.status === 'Billing').length, 'text-purple-700'],
            ].map(([label, val, cls]) => (
              <div key={String(label)} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
                <p className="text-xs font-semibold text-slate-500">{label}</p>
                <p className={`mt-1 text-2xl font-extrabold ${cls}`}>{val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {tables.map((t) => (
              <div
                key={t.id}
                className={`flex flex-col justify-between rounded-2xl border-2 p-4 shadow-sm transition-all ${
                  TABLE_STATUS_COLORS[t.status] || 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        {t.section_name}
                      </p>
                      <h3 className="text-xl font-extrabold text-slate-900 flex items-center gap-1.5">
                        {t.table_number}
                        {t.is_locked && <Lock className="h-4 w-4 text-rose-600" />}
                      </h3>
                    </div>
                    <StatusBadge status={t.status} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Capacity: {t.capacity} seats {t.is_locked ? `· Locked` : ''}
                  </p>

                  {t.active_order_number ? (
                    <div className="mt-3 rounded-xl bg-white/80 p-2.5 ring-1 ring-slate-200/70 text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Order</span>
                        <span className="font-bold text-slate-800">{t.active_order_number}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Items</span>
                        <span className="font-semibold text-slate-800">{t.item_count} items</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Running Total</span>
                        <span className="font-extrabold text-slate-900">{formatCurrency(t.running_total)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-400">
                      Ready for guests
                    </div>
                  )}
                </div>

                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => openTable(t)}
                    className="flex-1 rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    {t.active_order_number ? 'Manage Order' : 'New Order'}
                  </button>
                  <button
                    onClick={() => setQrModalTable(t)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-slate-700 hover:bg-slate-50"
                    title="Show Table QR Code"
                  >
                    <QrCode className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'order' && (
        <div className="space-y-4">
          {!selectedTable ? (
            <div className="rounded-2xl bg-white p-10 text-center ring-1 ring-slate-200">
              <UtensilsCrossed className="mx-auto h-10 w-10 text-amber-500" />
              <h3 className="mt-3 text-lg font-bold text-slate-900">Select a Table First</h3>
              <p className="mt-1 text-sm text-slate-500">Choose a table from your assigned section to create or manage an order.</p>
              <button
                onClick={() => setTab('tables')}
                className="mt-4 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white"
              >
                View My Tables
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Menu Picker */}
              <div className="xl:col-span-7 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-amber-100 px-3 py-2 text-lg font-extrabold text-amber-900">
                      {selectedTable.table_number}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-900">{selectedTable.section_name}</p>
                      <StatusBadge status={selectedTable.status} />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setQrModalTable(selectedTable)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Table QR
                    </button>
                    <button
                      onClick={() => setTab('tables')}
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Switch Table
                    </button>
                  </div>
                </div>

                {/* Search & Category chips */}
                <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm space-y-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Search menu item, code, or kitchen department..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    <button
                      onClick={() => setCatFilter('all')}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                        catFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      All
                    </button>
                    {categories.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => setCatFilter(c.id)}
                        className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                          catFilter === c.id ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[500px] overflow-y-auto pr-1">
                    {filteredMenu.map((item) => (
                      <button
                        key={item.id}
                        disabled={orderDetails?.order?.status === 'Billing'}
                        onClick={() => addDraftItem(item)}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-amber-400 hover:bg-amber-50/40 transition-all disabled:opacity-50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2.5 w-2.5 rounded-full ${
                                item.is_veg ? 'bg-emerald-600' : 'bg-rose-600'
                              }`}
                            />
                            <p className="text-xs font-bold text-slate-900 truncate">{item.name}</p>
                          </div>
                          <p className="mt-0.5 text-[11px] font-medium text-amber-700">
                            → {item.department_name}
                          </p>
                        </div>
                        <span className="text-xs font-extrabold text-slate-900 shrink-0">
                          {formatCurrency(item.price)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Order & KOT Ticket Panel */}
              <div className="xl:col-span-5 space-y-4">
                {/* New Draft KOT Items */}
                <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <ShoppingBag className="h-4 w-4 text-amber-600" />
                      New KOT Draft ({draft.length})
                    </h3>
                    {draft.length > 0 && (
                      <button onClick={() => setDraft([])} className="text-xs font-semibold text-rose-600 hover:underline">
                        Clear
                      </button>
                    )}
                  </div>

                  {!orderDetails?.order && (
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={guestCount}
                        onChange={(e) => setGuestCount(Number(e.target.value))}
                        placeholder="Guests"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        value={custName}
                        onChange={(e) => setCustName(e.target.value)}
                        placeholder="Guest name"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        value={custPhone}
                        onChange={(e) => setCustPhone(e.target.value)}
                        placeholder="Phone (loyalty)"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  )}

                  {draft.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
                      Tap menu items on the left to build a KOT
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {draft.map((d) => (
                        <div key={d.menuItem.id} className="rounded-xl bg-slate-50 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 truncate">{d.menuItem.name}</p>
                              <p className="text-[10px] text-slate-500">
                                {d.menuItem.department_name} · {formatCurrency(d.menuItem.price * d.quantity)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                onClick={() => updateDraftQty(d.menuItem.id, -1)}
                                className="rounded-md bg-white p-1 ring-1 ring-slate-200 hover:bg-slate-100"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-5 text-center text-xs font-bold">{d.quantity}</span>
                              <button
                                onClick={() => updateDraftQty(d.menuItem.id, 1)}
                                className="rounded-md bg-white p-1 ring-1 ring-slate-200 hover:bg-slate-100"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                onClick={() => updateDraftQty(d.menuItem.id, -d.quantity)}
                                className="p-1 text-rose-500 hover:text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <input
                            value={d.special_instructions}
                            onChange={(e) => updateDraftNote(d.menuItem.id, e.target.value)}
                            placeholder="Special instructions (e.g. less spicy, no onion)"
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px]"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {!orderDetails?.order && (
                    <input
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Order notes for kitchen/table (optional)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                    />
                  )}

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
                    <span className="text-xs font-semibold text-slate-500">Draft Total</span>
                    <span className="text-base font-extrabold text-slate-900">{formatCurrency(draftTotal)}</span>
                  </div>

                  <button
                    disabled={draft.length === 0 || submitting}
                    onClick={submitOrder}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 py-2.5 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                    {submitting ? 'Routing KOTs...' : 'Submit Order & Auto-Generate KOTs'}
                  </button>
                </div>

                {/* Live Active Order & KOT Status */}
                {orderDetails?.order && (
                  <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-slate-900">{orderDetails.order.order_number}</p>
                        <p className="text-[11px] text-slate-500">
                          Opened {formatTimeAgo(orderDetails.order.opened_at)} · {orderDetails.kots.length} KOT(s)
                        </p>
                      </div>
                      <StatusBadge status={orderDetails.order.status} />
                    </div>

                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                      {orderDetails.items.map((oi) => (
                        <div
                          key={oi.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {oi.quantity}× {oi.item_name}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {oi.kot_number} · {oi.department_name}
                              {oi.special_instructions ? ` · “${oi.special_instructions}”` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-slate-700">{formatCurrency(oi.total_price)}</span>
                            <StatusBadge status={oi.status} />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-slate-100 pt-3 space-y-2">
                      {!orderDetails.bill ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-600">Discount %</label>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              value={discountPct}
                              onChange={(e) => setDiscountPct(Number(e.target.value))}
                              className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-semibold"
                            />
                          </div>
                          <button
                            disabled={submitting}
                            onClick={raiseBill}
                            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
                          >
                            <Receipt className="h-4 w-4" />
                            Raise Customer Bill &amp; Sync POS
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            onClick={() => setBillModalOpen(true)}
                            className="flex items-center justify-center gap-1.5 rounded-xl bg-purple-700 py-2.5 text-xs font-bold text-white hover:bg-purple-800"
                          >
                            <CreditCard className="h-4 w-4" />
                            Display Bill / Pay
                          </button>
                          <button
                            onClick={requestFeedback}
                            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <MessageSquareHeart className="h-4 w-4" />
                            Request Feedback
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          rows={history}
          searchPlaceholder="Search orders, tables, or bills..."
          columns={[
            { key: 'order_number', label: 'Order #' },
            { key: 'table_number', label: 'Table' },
            { key: 'section_name', label: 'Section' },
            { key: 'item_count', label: 'Items', align: 'center' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'bill_number', label: 'Bill #', render: (r) => r.bill_number || '—' },
            {
              key: 'grand_total',
              label: 'Total',
              align: 'right',
              render: (r) => (r.grand_total ? formatCurrency(r.grand_total) : '—'),
            },
            {
              key: 'payment_status',
              label: 'Payment',
              render: (r) => (r.payment_status ? <StatusBadge status={r.payment_status} /> : '—'),
            },
            { key: 'opened_at', label: 'Opened', render: (r) => formatDateTime(r.opened_at) },
          ]}
        />
      )}

      {/* Bill Display & Payment Modal */}
      <Modal
        open={billModalOpen && Boolean(orderDetails?.bill)}
        onClose={() => setBillModalOpen(false)}
        title={`Customer Bill — ${orderDetails?.bill?.bill_number || ''}`}
        subtitle={`Table ${selectedTable?.table_number} · Display this screen while bringing card machine`}
        maxWidth="max-w-md"
      >
        {orderDetails?.bill && (
          <div className="space-y-4">
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 space-y-2 text-sm">
              <div className="text-center border-b border-slate-200 pb-2">
                <p className="font-serif text-lg font-bold text-slate-900">Saffron &amp; Slate</p>
                <p className="text-[11px] text-slate-500">
                  {orderDetails.bill.pos_synced ? `POS Synced: ${orderDetails.bill.pos_bill_ref}` : 'Pending POS Sync'}
                </p>
              </div>
              <div className="divide-y divide-slate-200/70 max-h-48 overflow-y-auto">
                {orderDetails.items.map((oi) => (
                  <div key={oi.id} className="flex justify-between py-1.5 text-xs">
                    <span>
                      {oi.quantity}× {oi.item_name}
                    </span>
                    <span className="font-semibold">{formatCurrency(oi.total_price)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-200 pt-2 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subtotal</span>
                  <span>{formatCurrency(orderDetails.bill.subtotal)}</span>
                </div>
                {orderDetails.bill.discount_amount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount ({orderDetails.bill.discount_percent}%)</span>
                    <span>-{formatCurrency(orderDetails.bill.discount_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    GST ({orderDetails.bill.cgst_percent + orderDetails.bill.sgst_percent}%)
                  </span>
                  <span>{formatCurrency(orderDetails.bill.tax_amount)}</span>
                </div>
                {orderDetails.bill.service_charge > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Service Charge</span>
                    <span>{formatCurrency(orderDetails.bill.service_charge)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-extrabold text-slate-900">
                  <span>Grand Total</span>
                  <span>{formatCurrency(orderDetails.bill.grand_total)}</span>
                </div>
              </div>
            </div>

            {orderDetails.bill.payment_status === 'Pending' ? (
              <div className="space-y-3 no-print">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Payment Method</label>
                  <div className="grid grid-cols-4 gap-2">
                    {(['UPI', 'Card', 'Cash', 'Split'] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setPayMethod(m)}
                        className={`rounded-xl py-2 text-xs font-bold ring-1 ${
                          payMethod === m
                            ? 'bg-slate-900 text-white ring-slate-900'
                            : 'bg-white text-slate-700 ring-slate-200'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => window.print()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 py-2.5 text-xs font-bold text-slate-700"
                  >
                    <Printer className="h-4 w-4" />
                    Print Bill
                  </button>
                  <button
                    onClick={requestFeedback}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 py-2.5 text-xs font-bold text-emerald-800"
                  >
                    <MessageSquareHeart className="h-4 w-4" />
                    Feedback Link
                  </button>
                </div>
                <button
                  disabled={submitting}
                  onClick={settlePayment}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Confirm Payment &amp; Close Table
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-emerald-50 p-3 text-center text-sm font-bold text-emerald-800">
                Paid via {orderDetails.bill.payment_method}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Table QR Code Modal */}
      <Modal
        open={Boolean(qrModalTable)}
        onClose={() => setQrModalTable(null)}
        title={`QR Menu — Table ${qrModalTable?.table_number || ''}`}
        subtitle="Guests scan to view menu only (ordering is disabled on guest phones)"
        maxWidth="max-w-sm"
      >
        {qrModalTable && (
          <div className="text-center space-y-4">
            <img
              src={`/api/public/qr/${encodeURIComponent(qrModalTable.qr_token)}.svg`}
              alt={`QR Code for ${qrModalTable.table_number}`}
              className="mx-auto h-56 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"
            />
            <p className="text-xs font-mono text-slate-500">{qrModalTable.qr_token}</p>
            <a
              href={`/menu/${qrModalTable.qr_token}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white"
            >
              Open Guest Menu Preview
            </a>
          </div>
        )}
      </Modal>
    </Layout>
  );
}
