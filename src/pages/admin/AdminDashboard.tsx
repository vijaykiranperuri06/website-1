import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  ChefHat,
  Crown,
  Settings2,
  ShieldAlert,
  Star,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Layout, NavItem } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import { DataTable } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { ReportsPage } from '../shared/ReportsPage';
import { api, useLiveUpdates } from '../../lib/api';
import { UserProfile } from '../../lib/types';
import { formatCurrency, formatDateTime } from '../../lib/format';

export function AdminDashboard({ user, onLogout }: { user: UserProfile; onLogout: () => void }) {
  const { notify } = useToast();
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState<any>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [managersData, setManagersData] = useState<{ managers: any[]; reviews: any[] }>({ managers: [], reviews: [] });
  const [logs, setLogs] = useState<any[]>([]);
  const [managerOnlyLogs, setManagerOnlyLogs] = useState(false);
  const [loyaltyRules, setLoyaltyRules] = useState<any>(null);
  const [integrations, setIntegrations] = useState<any>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Modals
  const [reviewManager, setReviewManager] = useState<any>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewNotes, setReviewNotes] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [custTxns, setCustTxns] = useState<any[]>([]);
  const [adjustPts, setAdjustPts] = useState(50);
  const [adjustDesc, setAdjustDesc] = useState('Goodwill bonus');

  const loadAll = useCallback(async () => {
    try {
      const [ov, cust, mgr, lg, lr, ig] = await Promise.all([
        api('/api/admin/overview'),
        api('/api/admin/customers'),
        api('/api/admin/managers'),
        api(`/api/admin/activity-logs?manager_only=${managerOnlyLogs}`),
        api('/api/admin/loyalty-rules'),
        api('/api/admin/integrations'),
      ]);
      setOverview(ov);
      setCustomers(cust.customers);
      setManagersData(mgr);
      setLogs(lg.logs);
      setLoyaltyRules(lr.rules);
      setIntegrations(ig);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  }, [managerOnlyLogs]);

  useEffect(() => {
    loadAll();
  }, [managerOnlyLogs]);

  useLiveUpdates(() => {
    setRefreshTick((t) => t + 1);
    loadAll();
  });

  const openCustomerLedger = async (c: any) => {
    setSelectedCustomer(c);
    try {
      const res = await api(`/api/admin/customers/${c.id}/transactions`);
      setCustTxns(res.transactions);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const submitPointsAdjust = async () => {
    if (!selectedCustomer) return;
    try {
      await api(`/api/admin/customers/${selectedCustomer.id}/adjust-points`, {
        method: 'POST',
        body: JSON.stringify({ points: adjustPts, description: adjustDesc }),
      });
      notify(`Adjusted points for ${selectedCustomer.name}`);
      await openCustomerLedger(selectedCustomer);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const submitMorningReview = async () => {
    if (!reviewManager) return;
    try {
      await api(`/api/admin/managers/${reviewManager.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, notes: reviewNotes }),
      });
      notify(`Morning review recorded for ${reviewManager.full_name}`);
      setReviewManager(null);
      setReviewNotes('');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const saveLoyaltyRules = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api('/api/admin/loyalty-rules', {
        method: 'PUT',
        body: JSON.stringify(loyaltyRules),
      });
      setLoyaltyRules(res.rules);
      notify('Loyalty program rules updated & active!');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const saveSetting = async (key: 'restaurant' | 'whatsapp' | 'pos', value: any) => {
    try {
      await api(`/api/admin/settings/${key}`, {
        method: 'PUT',
        body: JSON.stringify(value),
      });
      notify(`${key.toUpperCase()} settings saved!`);
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const navItems: NavItem[] = [
    { id: 'overview', label: 'CEO Overview', icon: Crown },
    { id: 'managers', label: 'Manager Oversight', icon: ShieldAlert, badge: overview?.kpis?.manager_actions_today || 0 },
    { id: 'customers', label: 'Customer Directory', icon: Users },
    { id: 'loyalty', label: 'Loyalty Rules', icon: Award },
    { id: 'reports', label: 'All 16 Reports', icon: BarChart3 },
    { id: 'audit', label: 'Activity Logs', icon: Activity },
    { id: 'integrations', label: 'POS & WhatsApp', icon: Settings2 },
  ];

  const kpis = overview?.kpis;

  return (
    <Layout
      user={user}
      navItems={navItems}
      activeTab={tab}
      onSelectTab={setTab}
      onLogout={onLogout}
      refreshSignal={refreshTick}
      title="Corporate Admin & CEO Command"
      subtitle="Enterprise visibility across revenue, managers, departments, guests, loyalty & integrations"
    >
      {tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ['Today Revenue', formatCurrency(kpis.today_revenue), `${kpis.today_orders} orders today`, 'text-emerald-700'],
              ['Monthly Revenue', formatCurrency(kpis.month_revenue), `Total: ${formatCurrency(kpis.total_revenue)}`, 'text-slate-900'],
              ['Guest Satisfaction', `${kpis.avg_rating || 0} / 5`, `${kpis.total_feedbacks} linked reviews`, 'text-amber-600'],
              ['Loyalty Liability', `${Number(kpis.total_loyalty_points).toLocaleString()} pts`, `${kpis.total_customers} live customers`, 'text-indigo-700'],
            ].map(([label, val, sub, cls]) => (
              <div key={String(label)} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200/80 shadow-sm">
                <p className="text-xs font-semibold text-slate-500">{label}</p>
                <p className={`mt-1 text-2xl font-extrabold ${cls}`}>{val}</p>
                <p className="mt-1 text-[11px] text-slate-500">{sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <div className="xl:col-span-2 rounded-2xl bg-white p-5 ring-1 ring-slate-200/80 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 mb-4">14-Day Revenue Trend</h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={overview.dailySales}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="revenue" stroke="#d97706" fill="#fef3c7" strokeWidth={2.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200/80 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                <ChefHat className="h-4 w-4 text-amber-600" />
                Revenue by Kitchen Dept
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.deptSales} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" tick={{ fontSize: 11 }} />
                    <YAxis dataKey="department" type="category" width={88} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="revenue" radius={[0, 6, 6, 0]}>
                      {overview.deptSales.map((d: any, idx: number) => (
                        <Cell key={idx} fill={d.color || '#d97706'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Latest Manager Actions (Live Audit)</h3>
              <button onClick={() => setTab('managers')} className="text-xs font-semibold text-amber-700 hover:underline">
                Open Morning Review →
              </button>
            </div>
            <DataTable
              rows={overview.recentManagerActions}
              pageSize={6}
              columns={[
                { key: 'created_at', label: 'Timestamp', render: (r) => formatDateTime(r.created_at) },
                { key: 'actor_name', label: 'Manager' },
                { key: 'action', label: 'Action' },
                { key: 'module', label: 'Module' },
                { key: 'summary', label: 'Details' },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'managers' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {managersData.managers.map((m) => (
              <div key={m.id} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 shadow-sm space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">{m.full_name}</h3>
                    <p className="text-xs text-slate-500">
                      {m.employee_code} · {m.shift} Shift · {m.email}
                    </p>
                  </div>
                  <StatusBadge status={m.is_active ? 'Active' : 'Inactive'} />
                </div>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl bg-slate-50 p-2">
                    <p className="text-lg font-extrabold text-slate-900">{m.actions_today}</p>
                    <p className="text-[10px] text-slate-500">Today</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2">
                    <p className="text-lg font-extrabold text-slate-900">{m.total_actions}</p>
                    <p className="text-[10px] text-slate-500">Total Actions</p>
                  </div>
                  <div className="rounded-xl bg-rose-50 p-2">
                    <p className="text-lg font-extrabold text-rose-700">{m.no_bill_closures}</p>
                    <p className="text-[10px] text-rose-600">No-Bill</p>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-2">
                    <p className="text-lg font-extrabold text-amber-700">{m.avg_review_rating || '—'}</p>
                    <p className="text-[10px] text-amber-600">Avg Score</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setReviewManager(m);
                    setReviewRating(5);
                    setReviewNotes('');
                  }}
                  className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Log Morning Performance Review
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Morning Review History</h3>
            <DataTable
              rows={managersData.reviews}
              columns={[
                { key: 'review_date', label: 'Date' },
                { key: 'manager_name', label: 'Manager' },
                { key: 'reviewer_name', label: 'Reviewed By' },
                {
                  key: 'rating',
                  label: 'Rating',
                  render: (r) => (
                    <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                      <Star className="h-3.5 w-3.5 fill-current" /> {r.rating}/5
                    </span>
                  ),
                },
                { key: 'notes', label: 'Notes' },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'customers' && (
        <DataTable
          rows={customers}
          searchPlaceholder="Search customer name, phone, or email..."
          columns={[
            { key: 'name', label: 'Customer Name' },
            { key: 'phone', label: 'Phone' },
            { key: 'email', label: 'Email' },
            { key: 'tier', label: 'Tier', render: (r) => <StatusBadge status={r.tier} /> },
            { key: 'total_visits', label: 'Visits', align: 'center' },
            { key: 'total_spent', label: 'Total Spent', align: 'right', render: (r) => formatCurrency(r.total_spent) },
            { key: 'loyalty_points', label: 'Points', align: 'right', render: (r) => <strong className="text-amber-700">{r.loyalty_points} pts</strong> },
            {
              key: 'actions',
              label: 'Ledger',
              render: (r) => (
                <button
                  onClick={() => openCustomerLedger(r)}
                  className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  View Points
                </button>
              ),
            },
          ]}
        />
      )}

      {tab === 'loyalty' && loyaltyRules && (
        <form onSubmit={saveLoyaltyRules} className="max-w-2xl rounded-2xl bg-white p-6 ring-1 ring-slate-200 shadow-sm space-y-5">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Configurable Loyalty Rules Engine</h3>
            <p className="text-xs text-slate-500">Rules apply immediately to all settled bills and post-meal feedback bonuses.</p>
          </div>

          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={Boolean(loyaltyRules.is_active)}
              onChange={(e) => setLoyaltyRules({ ...loyaltyRules, is_active: e.target.checked })}
            />
            Loyalty Program Enabled
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            {[
              ['Points Earned per Unit', 'points_per_unit'],
              ['Spend Amount per Unit (₹)', 'currency_per_unit'],
              ['Minimum Bill for Points (₹)', 'min_bill_amount'],
              ['Feedback Bonus Points', 'feedback_bonus_points'],
              ['1 Point Value (₹)', 'point_value_in_currency'],
              ['Silver Tier Threshold (pts)', 'silver_threshold'],
              ['Gold Tier Threshold (pts)', 'gold_threshold'],
              ['Platinum Tier Threshold (pts)', 'platinum_threshold'],
            ].map(([label, key]) => (
              <div key={key}>
                <label className="block text-xs font-semibold text-slate-600 mb-1">{label}</label>
                <input
                  type="number"
                  step="any"
                  value={loyaltyRules[key]}
                  onChange={(e) => setLoyaltyRules({ ...loyaltyRules, [key]: Number(e.target.value) })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            ))}
          </div>

          <button type="submit" className="rounded-xl bg-amber-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-amber-700">
            Save Loyalty Configuration
          </button>
        </form>
      )}

      {tab === 'reports' && <ReportsPage />}

      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-700 ring-1 ring-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={managerOnlyLogs}
                onChange={(e) => setManagerOnlyLogs(e.target.checked)}
              />
              Show Manager Actions Only
            </label>
          </div>
          <DataTable
            rows={logs}
            pageSize={15}
            columns={[
              { key: 'created_at', label: 'Timestamp', render: (r) => formatDateTime(r.created_at) },
              { key: 'actor_name', label: 'Actor' },
              { key: 'actor_role', label: 'Role' },
              { key: 'module', label: 'Module' },
              { key: 'action', label: 'Action' },
              { key: 'summary', label: 'Summary' },
            ]}
          />
        </div>
      )}

      {tab === 'integrations' && integrations && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-slate-900">POS Integration Bridge</h3>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={Boolean(integrations.pos.enabled)}
                  onChange={(e) => setIntegrations({ ...integrations, pos: { ...integrations.pos, enabled: e.target.checked } })}
                />
                Auto-sync bills &amp; timings to POS
              </label>
              <input
                value={integrations.pos.provider || ''}
                onChange={(e) => setIntegrations({ ...integrations, pos: { ...integrations.pos, provider: e.target.value } })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                placeholder="POS Provider Name"
              />
              <input
                value={integrations.pos.endpoint_url || ''}
                onChange={(e) => setIntegrations({ ...integrations, pos: { ...integrations.pos, endpoint_url: e.target.value } })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                placeholder="POS Webhook URL"
              />
              <button
                onClick={() => saveSetting('pos', integrations.pos)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                Save POS Config
              </button>
            </div>

            <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-slate-900">WhatsApp Notification Gateway</h3>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={Boolean(integrations.whatsapp.enabled)}
                  onChange={(e) => setIntegrations({ ...integrations, whatsapp: { ...integrations.whatsapp, enabled: e.target.checked } })}
                />
                Send WhatsApp updates (bills, feedback &amp; points)
              </label>
              <input
                value={integrations.whatsapp.sender || ''}
                onChange={(e) => setIntegrations({ ...integrations, whatsapp: { ...integrations.whatsapp, sender: e.target.value } })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                placeholder="Sender Number"
              />
              <select
                value={integrations.whatsapp.mode || 'sandbox'}
                onChange={(e) => setIntegrations({ ...integrations, whatsapp: { ...integrations.whatsapp, mode: e.target.value } })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="sandbox">Sandbox (Log Only)</option>
                <option value="live">Live Webhook Mode</option>
              </select>
              <button
                onClick={() => saveSetting('whatsapp', integrations.whatsapp)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
              >
                Save WhatsApp Config
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Recent POS Sync Logs</h3>
            <DataTable
              rows={integrations.pos_logs}
              pageSize={6}
              columns={[
                { key: 'synced_at', label: 'Time', render: (r) => formatDateTime(r.synced_at) },
                { key: 'pos_ref', label: 'POS Ref' },
                { key: 'event_type', label: 'Event' },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              ]}
            />
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">WhatsApp Message Outbox</h3>
            <DataTable
              rows={integrations.whatsapp_logs}
              pageSize={6}
              columns={[
                { key: 'created_at', label: 'Time', render: (r) => formatDateTime(r.created_at) },
                { key: 'recipient_phone', label: 'Phone' },
                { key: 'title', label: 'Title' },
                { key: 'message', label: 'Message' },
                { key: 'delivery_status', label: 'Status', render: (r) => <StatusBadge status={r.delivery_status} /> },
              ]}
            />
          </div>
        </div>
      )}

      {/* Morning Review Modal */}
      <Modal
        open={Boolean(reviewManager)}
        onClose={() => setReviewManager(null)}
        title={`Morning Review — ${reviewManager?.full_name || ''}`}
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} onClick={() => setReviewRating(n)}>
                <Star className={`h-7 w-7 ${n <= reviewRating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} />
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            placeholder="Summarize yesterday's shift operations, escalations, and coaching notes..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
          <button onClick={submitMorningReview} className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white">
            Save Morning Review
          </button>
        </div>
      </Modal>

      {/* Customer Loyalty Ledger Modal */}
      <Modal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={`Loyalty Ledger — ${selectedCustomer?.name || ''}`}
        subtitle={`${selectedCustomer?.phone} · Current Balance: ${selectedCustomer?.loyalty_points} pts (${selectedCustomer?.tier})`}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 rounded-xl bg-slate-50 p-3">
            <input
              type="number"
              value={adjustPts}
              onChange={(e) => setAdjustPts(Number(e.target.value))}
              className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              value={adjustDesc}
              onChange={(e) => setAdjustDesc(e.target.value)}
              placeholder="Reason"
              className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <button onClick={submitPointsAdjust} className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white">
              Adjust Points
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {custTxns.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{tx.description}</p>
                  <p className="text-[11px] text-slate-400">{formatDateTime(tx.created_at)} · {tx.type}</p>
                </div>
                <div className="text-right">
                  <p className={`font-extrabold ${tx.points >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {tx.points >= 0 ? `+${tx.points}` : tx.points} pts
                  </p>
                  <p className="text-[10px] text-slate-500">Bal: {tx.balance_after}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </Layout>
  );
}
