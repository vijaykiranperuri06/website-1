import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Link2,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  ToggleLeft,
  ToggleRight,
  Unlock,
  UserPlus,
  Users,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { Layout, NavItem } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import { DataTable } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { ReportsPage } from '../shared/ReportsPage';
import { api, useLiveUpdates } from '../../lib/api';
import { DepartmentInfo, MenuCategory, MenuItem, RestaurantTable, SectionInfo, UserProfile } from '../../lib/types';
import { formatCurrency, formatDateTime, formatDuration, getRoleLabel } from '../../lib/format';

export function ManagerDashboard({ user, onLogout }: { user: UserProfile; onLogout: () => void }) {
  const { notify } = useToast();
  const [tab, setTab] = useState('monitor');
  const [overview, setOverview] = useState<any>(null);
  const [staff, setStaff] = useState<UserProfile[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [clubs, setClubs] = useState<any[]>([]);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [departments, setDepartments] = useState<DepartmentInfo[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tableHistory, setTableHistory] = useState<any[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  // Modals
  const [staffModal, setStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    username: '',
    password: 'Welcome@123',
    role: 'captain',
    shift: 'Full Day',
    department_id: '' as string | number,
    section_ids: [] as number[],
  });

  const [noBillTable, setNoBillTable] = useState<RestaurantTable | null>(null);
  const [noBillReason, setNoBillReason] = useState('');
  const [lockTable, setLockTable] = useState<RestaurantTable | null>(null);
  const [lockReason, setLockReason] = useState('');
  const [qrTable, setQrTable] = useState<RestaurantTable | null>(null);
  const [clubSelected, setClubSelected] = useState<number[]>([]);
  const [clubLabel, setClubLabel] = useState('');
  const [menuModal, setMenuModal] = useState(false);
  const [menuForm, setMenuForm] = useState({
    name: '',
    code: '',
    category_id: 1,
    department_id: 1,
    price: 250,
    description: '',
    is_veg: true,
    prep_time_mins: 12,
    spice_level: 'Medium',
  });

  const loadAll = useCallback(async () => {
    try {
      const [meta, ov, st, tb, mn, th] = await Promise.all([
        api('/api/manager/meta'),
        api('/api/manager/overview'),
        api<{ staff: UserProfile[] }>('/api/manager/staff'),
        api('/api/manager/tables'),
        api<{ items: MenuItem[] }>('/api/manager/menu'),
        api<{ history: any[] }>('/api/manager/table-history'),
      ]);
      setSections(meta.sections);
      setDepartments(meta.departments);
      setCategories(meta.categories);
      setOverview(ov);
      setStaff(st.staff);
      setTables(tb.tables);
      setClubs(tb.clubs);
      setMenuItems(mn.items);
      setTableHistory(th.history);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, []);

  useLiveUpdates(() => {
    setRefreshTick((t) => t + 1);
    loadAll();
  });

  const createStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/manager/staff', {
        method: 'POST',
        body: JSON.stringify({
          ...staffForm,
          department_id: staffForm.department_id ? Number(staffForm.department_id) : null,
        }),
      });
      notify(`Staff member ${staffForm.full_name} added!`);
      setStaffModal(false);
      setStaffForm({
        full_name: '',
        email: '',
        phone: '',
        username: '',
        password: 'Welcome@123',
        role: 'captain',
        shift: 'Full Day',
        department_id: '',
        section_ids: [],
      });
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const toggleStaffActive = async (s: UserProfile) => {
    try {
      await api(`/api/manager/staff/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !s.is_active }),
      });
      notify(`${s.full_name} ${s.is_active ? 'deactivated' : 'reactivated'}`);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const toggleStaffAvailability = async (s: UserProfile) => {
    try {
      await api(`/api/manager/staff/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_available: !s.is_available }),
      });
      notify(`${s.full_name} marked ${s.is_available ? 'Off Duty' : 'On Duty'}`);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleLock = async () => {
    if (!lockTable) return;
    try {
      await api(`/api/manager/tables/${lockTable.id}/lock`, {
        method: 'PATCH',
        body: JSON.stringify({ is_locked: !lockTable.is_locked, reason: lockReason }),
      });
      notify(`Table ${lockTable.table_number} ${lockTable.is_locked ? 'unlocked' : 'locked'}`);
      setLockTable(null);
      setLockReason('');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleNoBillClose = async () => {
    if (!noBillTable) return;
    try {
      await api(`/api/manager/tables/${noBillTable.id}/close-without-bill`, {
        method: 'POST',
        body: JSON.stringify({ reason: noBillReason }),
      });
      notify(`Table ${noBillTable.table_number} closed without bill (reason logged in audit trail)`);
      setNoBillTable(null);
      setNoBillReason('');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const regenerateQr = async (t: RestaurantTable) => {
    try {
      const res = await api(`/api/manager/tables/${t.id}/regenerate-qr`, { method: 'POST' });
      notify(`QR regenerated for ${t.table_number}`);
      setQrTable({ ...t, qr_token: res.qr_token });
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const toggleSection = async (s: SectionInfo) => {
    try {
      await api(`/api/manager/sections/${s.id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ is_open: !s.is_open, reason: s.is_open ? 'Closed by floor manager' : '' }),
      });
      notify(`Section ${s.name} ${s.is_open ? 'closed' : 'opened'}`);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const clubTables = async () => {
    try {
      await api('/api/manager/tables/club', {
        method: 'POST',
        body: JSON.stringify({ table_ids: clubSelected, label: clubLabel }),
      });
      notify('Tables clubbed successfully!');
      setClubSelected([]);
      setClubLabel('');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const disbandClub = async (clubId: number) => {
    try {
      await api(`/api/manager/tables/club/${clubId}/disband`, { method: 'POST' });
      notify('Table club disbanded');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const toggleMenuAvailability = async (item: MenuItem) => {
    try {
      await api(`/api/manager/menu/${item.id}/availability`, {
        method: 'PATCH',
        body: JSON.stringify({ is_available: !item.is_available }),
      });
      notify(`${item.name} marked ${item.is_available ? 'Unavailable' : 'Available'}`);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const createMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/manager/menu', { method: 'POST', body: JSON.stringify(menuForm) });
      notify(`Added ${menuForm.name} to menu!`);
      setMenuModal(false);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const navItems: NavItem[] = [
    { id: 'monitor', label: 'Live Operations', icon: Activity, badge: overview?.stats?.live_orders || 0 },
    { id: 'tables', label: 'Tables & QR Codes', icon: UtensilsCrossed },
    { id: 'staff', label: 'Staff & Shifts', icon: Users },
    { id: 'menu', label: 'Menu Control', icon: QrCode },
    { id: 'reports', label: 'Reports & Export', icon: BarChart3 },
  ];

  const stats = overview?.stats;

  return (
    <Layout
      user={user}
      navItems={navItems}
      activeTab={tab}
      onSelectTab={setTab}
      onLogout={onLogout}
      refreshSignal={refreshTick}
      title="Restaurant Manager Console"
      subtitle="Daily operations, staff roster, table control, and live kitchen monitoring"
    >
      {tab === 'monitor' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
            {[
              ['Today Revenue', formatCurrency(stats.today_revenue), 'text-emerald-700'],
              ['Live Orders', stats.live_orders, 'text-indigo-700'],
              ['Active KOTs', stats.active_kots, 'text-orange-700'],
              ['Awaiting Pickup / Serve', `${stats.awaiting_pickup} / ${stats.awaiting_serve}`, 'text-amber-700'],
              ['Staff On Duty', stats.staff_on_duty, 'text-slate-900'],
            ].map(([label, val, cls]) => (
              <div key={String(label)} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
                <p className="text-xs font-semibold text-slate-500">{label}</p>
                <p className={`mt-1 text-2xl font-extrabold ${cls}`}>{val}</p>
              </div>
            ))}
          </div>

          {/* 5 Kitchen Departments Live Load */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            {overview.departmentQueue.map((dq: any) => (
              <div key={dq.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: dq.color }} />
                  <h4 className="text-sm font-bold text-slate-900">{dq.name}</h4>
                </div>
                <div className="mt-3 grid grid-cols-3 text-center text-xs gap-1">
                  <div className="rounded-lg bg-amber-50 p-1.5">
                    <p className="font-extrabold text-amber-800">{dq.pending_items || 0}</p>
                    <p className="text-[10px] text-amber-600">Pend</p>
                  </div>
                  <div className="rounded-lg bg-orange-50 p-1.5">
                    <p className="font-extrabold text-orange-800">{dq.preparing_items || 0}</p>
                    <p className="text-[10px] text-orange-600">Prep</p>
                  </div>
                  <div className="rounded-lg bg-emerald-50 p-1.5">
                    <p className="font-extrabold text-emerald-800">{dq.ready_items || 0}</p>
                    <p className="text-[10px] text-emerald-600">Ready</p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  SLA: {dq.sla_minutes}m · Avg: {dq.avg_prep_mins ? `${dq.avg_prep_mins}m` : '—'}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Active Orders</h3>
              <DataTable
                rows={overview.liveOrders}
                pageSize={6}
                columns={[
                  { key: 'table_number', label: 'Table' },
                  { key: 'order_number', label: 'Order #' },
                  { key: 'captain_name', label: 'Captain' },
                  { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  { key: 'served_count', label: 'Served', render: (r) => `${r.served_count}/${r.item_count}` },
                  { key: 'subtotal', label: 'Subtotal', align: 'right', render: (r) => formatCurrency(r.subtotal) },
                ]}
              />
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Recent KOT Stream</h3>
              <DataTable
                rows={overview.recentKots}
                pageSize={6}
                columns={[
                  { key: 'kot_number', label: 'KOT #' },
                  { key: 'table_number', label: 'Table' },
                  { key: 'department_name', label: 'Kitchen' },
                  { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  { key: 'prep_seconds', label: 'Prep', render: (r) => formatDuration(r.prep_seconds) },
                ]}
              />
            </div>
          </div>
        </div>
      )}

      {tab === 'tables' && (
        <div className="space-y-6">
          {/* Sections open/close control */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {sections.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-2xl bg-white p-4 ring-1 ring-slate-200 shadow-sm"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">{s.name}</p>
                  <p className="text-xs text-slate-500">
                    {s.floor} · {s.is_open ? 'Open for seating' : `Closed: ${s.closed_reason}`}
                  </p>
                </div>
                <button
                  onClick={() => toggleSection(s)}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
                    s.is_open ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                  }`}
                >
                  {s.is_open ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
                  {s.is_open ? 'Open' : 'Closed'}
                </button>
              </div>
            ))}
          </div>

          {/* Club Tables Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Link2 className="h-4 w-4 text-amber-600" />
              <span className="text-xs font-bold text-slate-700">
                Table Clubbing ({clubSelected.length} selected):
              </span>
              <input
                value={clubLabel}
                onChange={(e) => setClubLabel(e.target.value)}
                placeholder="Club label (e.g. Party of 10)"
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <button
                disabled={clubSelected.length < 2}
                onClick={clubTables}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
              >
                Club Selected
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {clubs.map((c) => (
                <span key={c.id} className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200">
                  {c.label}
                  <button onClick={() => disbandClub(c.id)} className="text-indigo-500 hover:text-rose-600">
                    <XCircle className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Tables Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {tables.map((t) => {
              const checked = clubSelected.includes(t.id);
              return (
                <div
                  key={t.id}
                  className={`rounded-2xl bg-white p-4 ring-1 shadow-sm space-y-3 ${
                    checked ? 'ring-2 ring-amber-500 bg-amber-50/30' : 'ring-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setClubSelected((prev) =>
                            e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                          )
                        }
                        className="mt-1 rounded border-slate-300 text-amber-600"
                      />
                      <div>
                        <p className="text-[11px] font-semibold text-slate-500">{t.section_name}</p>
                        <h4 className="text-lg font-extrabold text-slate-900 flex items-center gap-1">
                          {t.table_number}
                          {t.is_locked && <Lock className="h-3.5 w-3.5 text-rose-600" />}
                        </h4>
                        <p className="text-[11px] text-slate-500">Cap: {t.capacity}</p>
                      </div>
                    </div>
                    <StatusBadge status={t.status} />
                  </div>

                  {t.club_label && (
                    <p className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                      Clubbed: {t.club_label}
                    </p>
                  )}
                  {t.is_locked && t.locked_reason && (
                    <p className="rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                      Lock: {t.locked_reason}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => setQrTable(t)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      QR Code
                    </button>
                    <button
                      onClick={() => {
                        setLockTable(t);
                        setLockReason(t.locked_reason || '');
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {t.is_locked ? <Unlock className="h-3.5 w-3.5 text-emerald-600" /> : <Lock className="h-3.5 w-3.5 text-rose-600" />}
                      {t.is_locked ? 'Unlock' : 'Lock'}
                    </button>
                    <button
                      disabled={Boolean(t.active_bill_id)}
                      onClick={() => {
                        setNoBillTable(t);
                        setNoBillReason('');
                      }}
                      className="col-span-2 rounded-lg bg-rose-50 py-1.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-40"
                      title={t.active_bill_id ? 'Cannot close: bill already generated' : 'Requires mandatory reason'}
                    >
                      {t.active_bill_id ? 'Bill Raised (No-Bill Close Blocked)' : 'Close Without Bill'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Table Activity History</h3>
            <DataTable
              rows={tableHistory}
              pageSize={8}
              columns={[
                { key: 'table_number', label: 'Table' },
                { key: 'section_name', label: 'Section' },
                { key: 'action', label: 'Action' },
                { key: 'to_status', label: 'Status', render: (r) => (r.to_status ? <StatusBadge status={r.to_status} /> : '—') },
                { key: 'reason', label: 'Reason / Note' },
                { key: 'actor_name', label: 'Actor' },
                { key: 'created_at', label: 'Time', render: (r) => formatDateTime(r.created_at) },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'staff' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-900">Staff Master Roster ({staff.length})</h3>
            <button
              onClick={() => setStaffModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <UserPlus className="h-4 w-4" />
              Add Staff Member
            </button>
          </div>
          <DataTable
            rows={staff}
            searchPlaceholder="Search staff by name, role, username..."
            columns={[
              { key: 'employee_code', label: 'Emp Code' },
              { key: 'full_name', label: 'Name' },
              { key: 'username', label: 'Username' },
              { key: 'role', label: 'Role', render: (r) => getRoleLabel(r.role) },
              {
                key: 'assignment',
                label: 'Section / Kitchen',
                render: (r) =>
                  r.department_name || (r.sections?.length ? r.sections.map((s: any) => s.name).join(', ') : 'All'),
              },
              { key: 'shift', label: 'Shift' },
              {
                key: 'is_available',
                label: 'Availability',
                render: (r) => (
                  <button
                    onClick={() => toggleStaffAvailability(r)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.is_available ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {r.is_available ? 'On Duty' : 'Off Duty'}
                  </button>
                ),
              },
              {
                key: 'is_active',
                label: 'Account',
                render: (r) => (
                  <button
                    onClick={() => toggleStaffActive(r)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {r.is_active ? 'Active' : 'Deactivated'}
                  </button>
                ),
              },
            ]}
          />
        </div>
      )}

      {tab === 'menu' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-bold text-slate-900">Menu &amp; Department Routing</h3>
            <button
              onClick={() => setMenuModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
            >
              <Plus className="h-4 w-4" />
              Add Menu Item
            </button>
          </div>
          <DataTable
            rows={menuItems}
            searchPlaceholder="Search dishes..."
            columns={[
              { key: 'code', label: 'Code' },
              { key: 'name', label: 'Dish Name' },
              { key: 'category_name', label: 'Category' },
              { key: 'department_name', label: 'Kitchen Dept' },
              { key: 'price', label: 'Price', align: 'right', render: (r) => formatCurrency(r.price) },
              { key: 'prep_time_mins', label: 'Prep (m)', align: 'center' },
              {
                key: 'is_available',
                label: 'Availability',
                render: (r) => (
                  <button
                    onClick={() => toggleMenuAvailability(r)}
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      r.is_available ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {r.is_available ? 'Available' : 'Sold Out'}
                  </button>
                ),
              },
            ]}
          />
        </div>
      )}

      {tab === 'reports' && <ReportsPage />}

      {/* Add Staff Modal */}
      <Modal open={staffModal} onClose={() => setStaffModal(false)} title="Add New Staff Member">
        <form onSubmit={createStaff} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Full Name" value={staffForm.full_name} onChange={(e) => setStaffForm({ ...staffForm, full_name: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input required placeholder="Username" value={staffForm.username} onChange={(e) => setStaffForm({ ...staffForm, username: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input required type="email" placeholder="Email" value={staffForm.email} onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input placeholder="Phone" value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select value={staffForm.role} onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="captain">Captain</option>
              <option value="steward">Steward</option>
              <option value="kitchen">Kitchen Staff</option>
              <option value="pickup">Pickup Boy</option>
              <option value="manager">Manager</option>
            </select>
            <select value={staffForm.shift} onChange={(e) => setStaffForm({ ...staffForm, shift: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="Morning">Morning</option>
              <option value="Evening">Evening</option>
              <option value="Split">Split</option>
              <option value="Full Day">Full Day</option>
            </select>
          </div>
          {staffForm.role === 'kitchen' && (
            <select required value={staffForm.department_id} onChange={(e) => setStaffForm({ ...staffForm, department_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">Select Kitchen Department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          )}
          {['captain', 'steward'].includes(staffForm.role) && (
            <div className="rounded-xl bg-slate-50 p-3 space-y-1.5">
              <p className="text-xs font-bold text-slate-700">Assign Section(s):</p>
              {sections.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={staffForm.section_ids.includes(s.id)}
                    onChange={(e) =>
                      setStaffForm({
                        ...staffForm,
                        section_ids: e.target.checked
                          ? [...staffForm.section_ids, s.id]
                          : staffForm.section_ids.filter((id) => id !== s.id),
                      })
                    }
                  />
                  {s.name}
                </label>
              ))}
            </div>
          )}
          <input type="password" required placeholder="Initial Password" value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white">
            Create Staff Account
          </button>
        </form>
      </Modal>

      {/* No-Bill Table Closure Modal */}
      <Modal
        open={Boolean(noBillTable)}
        onClose={() => setNoBillTable(null)}
        title={`Close Table ${noBillTable?.table_number} Without Bill`}
        subtitle="Mandatory reason required — recorded in CEO Manager Activity Audit Log"
      >
        <div className="space-y-4">
          <textarea
            rows={3}
            required
            value={noBillReason}
            onChange={(e) => setNoBillReason(e.target.value)}
            placeholder="e.g. Guests left before ordering due to emergency, or complimentary manager cancellation..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
          <button
            disabled={noBillReason.trim().length < 5}
            onClick={handleNoBillClose}
            className="w-full rounded-xl bg-rose-600 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-40"
          >
            Confirm No-Bill Closure
          </button>
        </div>
      </Modal>

      {/* Lock / Unlock Table Modal */}
      <Modal
        open={Boolean(lockTable)}
        onClose={() => setLockTable(null)}
        title={`${lockTable?.is_locked ? 'Unlock' : 'Lock'} Table ${lockTable?.table_number}`}
      >
        <div className="space-y-4">
          {!lockTable?.is_locked && (
            <input
              value={lockReason}
              onChange={(e) => setLockReason(e.target.value)}
              placeholder="Reason (e.g. VIP Reservation 8 PM, Maintenance)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            />
          )}
          <button
            onClick={handleLock}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white"
          >
            {lockTable?.is_locked ? 'Unlock Table Now' : 'Lock Table'}
          </button>
        </div>
      </Modal>

      {/* Table QR Modal */}
      <Modal
        open={Boolean(qrTable)}
        onClose={() => setQrTable(null)}
        title={`QR Code — Table ${qrTable?.table_number}`}
        maxWidth="max-w-sm"
      >
        {qrTable && (
          <div className="text-center space-y-4">
            <img
              src={`/api/public/qr/${encodeURIComponent(qrTable.qr_token)}.svg`}
              alt="Table QR"
              className="mx-auto h-52 w-52 rounded-xl border border-slate-200 p-2"
            />
            <p className="text-xs font-mono text-slate-500">{qrTable.qr_token}</p>
            <div className="flex gap-2">
              <button
                onClick={() => regenerateQr(qrTable)}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 py-2 text-xs font-bold text-slate-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Regenerate
              </button>
              <a
                href={`/menu/${qrTable.qr_token}`}
                target="_blank"
                rel="noreferrer"
                className="flex-1 rounded-xl bg-slate-900 py-2 text-xs font-bold text-white"
              >
                Preview Menu
              </a>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Menu Item Modal */}
      <Modal open={menuModal} onClose={() => setMenuModal(false)} title="Add New Menu Item">
        <form onSubmit={createMenuItem} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Dish Name" value={menuForm.name} onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input required placeholder="Code (e.g. NTH-09)" value={menuForm.code} onChange={(e) => setMenuForm({ ...menuForm, code: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select value={menuForm.category_id} onChange={(e) => setMenuForm({ ...menuForm, category_id: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select value={menuForm.department_id} onChange={(e) => setMenuForm({ ...menuForm, department_id: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input type="number" required placeholder="Price" value={menuForm.price} onChange={(e) => setMenuForm({ ...menuForm, price: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="number" placeholder="Prep mins" value={menuForm.prep_time_mins} onChange={(e) => setMenuForm({ ...menuForm, prep_time_mins: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <select value={menuForm.spice_level} onChange={(e) => setMenuForm({ ...menuForm, spice_level: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="None">No Spice</option>
              <option value="Mild">Mild</option>
              <option value="Medium">Medium</option>
              <option value="Hot">Hot</option>
            </select>
          </div>
          <textarea rows={2} placeholder="Description" value={menuForm.description} onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={menuForm.is_veg} onChange={(e) => setMenuForm({ ...menuForm, is_veg: e.target.checked })} />
            Vegetarian Dish
          </label>
          <button type="submit" className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white">
            Save Menu Item
          </button>
        </form>
      </Modal>
    </Layout>
  );
}
