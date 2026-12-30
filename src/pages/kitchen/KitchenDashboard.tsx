import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChefHat, Clock, Flame, History } from 'lucide-react';
import { Layout, NavItem } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import { DataTable } from '../../components/DataTable';
import { useToast } from '../../components/Toast';
import { api, useLiveUpdates } from '../../lib/api';
import { DepartmentInfo, KotRecord, UserProfile } from '../../lib/types';
import { formatDateTime, formatDuration, formatTimeAgo } from '../../lib/format';

export function KitchenDashboard({ user, onLogout }: { user: UserProfile; onLogout: () => void }) {
  const { notify } = useToast();
  const [tab, setTab] = useState('queue');
  const [departments, setDepartments] = useState<DepartmentInfo[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(user.department_id);
  const [kots, setKots] = useState<KotRecord[]>([]);
  const [history, setHistory] = useState<KotRecord[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadData = useCallback(async (deptId: number | null) => {
    try {
      const qs = deptId ? `?department_id=${deptId}` : '';
      const [dRes, kRes, hRes] = await Promise.all([
        api<{ departments: DepartmentInfo[] }>('/api/kitchen/departments'),
        api<{ kots: KotRecord[] }>(`/api/kitchen/kots${qs}`),
        api<{ history: KotRecord[] }>(`/api/kitchen/history${qs}`),
      ]);
      setDepartments(dRes.departments);
      setKots(kRes.kots);
      setHistory(hRes.history);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  }, []);

  useEffect(() => {
    loadData(selectedDeptId);
  }, [selectedDeptId]);

  useLiveUpdates(() => {
    setRefreshTick((t) => t + 1);
    loadData(selectedDeptId);
  });

  const updateItemStatus = async (itemId: number, status: 'Preparing' | 'Ready') => {
    try {
      await api(`/api/kitchen/items/${itemId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(status === 'Ready' ? 'Item marked Ready — Pickup & Steward notified!' : 'Item marked Preparing');
      loadData(selectedDeptId);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const updateKotStatus = async (kotId: number, status: 'Preparing' | 'Ready') => {
    try {
      await api(`/api/kitchen/kots/${kotId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(status === 'Ready' ? 'KOT marked Ready — Staff notified!' : 'Started preparing KOT');
      loadData(selectedDeptId);
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const pendingCount = kots.filter((k) => k.status === 'Pending').length;
  const preparingCount = kots.filter((k) => k.status === 'Preparing').length;

  const navItems: NavItem[] = [
    { id: 'queue', label: 'Live KOT Queue', icon: Flame, badge: pendingCount + preparingCount },
    { id: 'history', label: 'Prepared History', icon: History },
  ];

  const activeDept = departments.find((d) => d.id === selectedDeptId);

  return (
    <Layout
      user={user}
      navItems={navItems}
      activeTab={tab}
      onSelectTab={setTab}
      onLogout={onLogout}
      refreshSignal={refreshTick}
      title={activeDept ? `${activeDept.name} Kitchen Display` : 'Kitchen Department Display (All 5)'}
      subtitle="Only KOT items assigned to your kitchen department are displayed"
    >
      {/* Department switcher for Manager/Admin only */}
      {user.role !== 'kitchen' && departments.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-2">
          <button
            onClick={() => setSelectedDeptId(null)}
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
              selectedDeptId === null ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
            }`}
          >
            All Departments
          </button>
          {departments.map((d) => (
            <button
              key={d.id}
              onClick={() => setSelectedDeptId(d.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
                selectedDeptId === d.id
                  ? 'text-white shadow-sm'
                  : 'bg-white text-slate-700 ring-1 ring-slate-200'
              }`}
              style={selectedDeptId === d.id ? { backgroundColor: d.color } : undefined}
            >
              {d.name}
            </button>
          ))}
        </div>
      )}

      {tab === 'queue' && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3.5">
            {[
              ['Pending KOTs', pendingCount, 'text-amber-700'],
              ['Preparing Now', preparingCount, 'text-orange-700'],
              ['Ready at Pass', kots.filter((k) => k.status === 'Ready').length, 'text-emerald-700'],
            ].map(([label, val, cls]) => (
              <div key={String(label)} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
                <p className="text-xs font-semibold text-slate-500">{label}</p>
                <p className={`mt-1 text-2xl font-extrabold ${cls}`}>{val}</p>
              </div>
            ))}
          </div>

          {kots.length === 0 ? (
            <div className="rounded-2xl bg-white p-14 text-center ring-1 ring-slate-200">
              <ChefHat className="mx-auto h-12 w-12 text-emerald-500" />
              <h3 className="mt-3 text-lg font-bold text-slate-900">All Caught Up!</h3>
              <p className="mt-1 text-sm text-slate-500">No active KOTs waiting in this kitchen queue.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {kots.map((kot) => (
                <div
                  key={kot.id}
                  className="flex flex-col overflow-hidden rounded-2xl bg-[#111827] text-slate-100 shadow-lg ring-1 ring-slate-800"
                >
                  <div
                    className="flex items-center justify-between px-4 py-3"
                    style={{ backgroundColor: kot.department_color || '#d97706' }}
                  >
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-white/90">
                        {kot.department_name} · {kot.kot_number}
                      </p>
                      <h3 className="text-xl font-extrabold text-white leading-tight">
                        Table {kot.table_number}
                      </h3>
                    </div>
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-2.5 py-1 text-xs font-bold text-white">
                        <Clock className="h-3.5 w-3.5" />
                        {formatTimeAgo(kot.created_at)}
                      </span>
                      <p className="mt-1 text-[10px] font-semibold text-white/85">
                        SLA: {kot.sla_minutes}m
                      </p>
                    </div>
                  </div>

                  <div className="flex-1 divide-y divide-slate-800 p-4 space-y-2.5">
                    {kot.items?.map((item) => (
                      <div key={item.id} className="pt-2.5 first:pt-0 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-base font-bold text-white">
                              <span className="text-amber-400">{item.quantity}×</span> {item.item_name}
                            </p>
                            {item.special_instructions && (
                              <p className="mt-0.5 inline-block rounded bg-rose-500/20 px-2 py-0.5 text-xs font-semibold text-rose-300">
                                Note: {item.special_instructions}
                              </p>
                            )}
                          </div>
                          <StatusBadge status={item.status} />
                        </div>

                        {item.status !== 'Ready' && (
                          <div className="flex gap-2">
                            {item.status === 'Pending' && (
                              <button
                                onClick={() => updateItemStatus(item.id, 'Preparing')}
                                className="flex-1 rounded-lg bg-orange-600 py-1.5 text-xs font-bold text-white hover:bg-orange-500"
                              >
                                Start Preparing
                              </button>
                            )}
                            <button
                              onClick={() => updateItemStatus(item.id, 'Ready')}
                              className="flex-1 rounded-lg bg-emerald-600 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                            >
                              Mark Ready
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-slate-800 bg-slate-900/90 px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">Captain: {kot.captain_name}</span>
                    {kot.status !== 'Ready' ? (
                      <div className="flex gap-2">
                        {kot.status === 'Pending' && (
                          <button
                            onClick={() => updateKotStatus(kot.id, 'Preparing')}
                            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                          >
                            Start All
                          </button>
                        )}
                        <button
                          onClick={() => updateKotStatus(kot.id, 'Ready')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          All Ready
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-bold text-emerald-400">Waiting for Pickup Boy</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          rows={history}
          searchPlaceholder="Search KOT #, table, or items..."
          columns={[
            { key: 'kot_number', label: 'KOT #' },
            { key: 'department_name', label: 'Department' },
            { key: 'table_number', label: 'Table' },
            { key: 'items_summary', label: 'Items' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            {
              key: 'prep_seconds',
              label: 'Prep Time',
              render: (r) => formatDuration(r.prep_seconds),
            },
            { key: 'created_at', label: 'Received', render: (r) => formatDateTime(r.created_at) },
          ]}
        />
      )}
    </Layout>
  );
}
