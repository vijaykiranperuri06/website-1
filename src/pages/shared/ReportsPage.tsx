import React, { useEffect, useState } from 'react';
import { BarChart3, Calendar, Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DataTable } from '../../components/DataTable';
import { useToast } from '../../components/Toast';
import { api, downloadCsv } from '../../lib/api';

interface ReportMeta {
  key: string;
  label: string;
  category: string;
}

export function ReportsPage() {
  const { notify } = useToast();
  const [catalog, setCatalog] = useState<ReportMeta[]>([]);
  const [activeKey, setActiveKey] = useState('daily-sales');
  const [from, setFrom] = useState(() => {
    const d = new Date(Date.now() - 30 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState<{ title: string; rows: any[] } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api<{ reports: ReportMeta[] }>('/api/reports/catalog')
      .then((d) => setCatalog(d.reports))
      .catch((err) => notify(err.message, 'error'));
  }, []);

  const loadReport = async (key = activeKey, f = from, t = to) => {
    setLoading(true);
    try {
      const data = await api<{ title: string; rows: any[] }>(`/api/reports/${key}?from=${f}&to=${t}`);
      setReport(data);
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport(activeKey, from, to);
  }, [activeKey]);

  const exportCsv = async () => {
    try {
      await downloadCsv(`/api/reports/${activeKey}?from=${from}&to=${to}&format=csv`, `${activeKey}-${from}-to-${to}.csv`);
      notify('CSV report downloaded!');
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const chartData =
    report?.rows && report.rows.length > 0 && ['daily-sales', 'department-sales', 'monthly-sales'].includes(activeKey)
      ? report.rows.slice(0, 14).reverse()
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 shadow-sm">
        <div className="flex items-center gap-2.5">
          <Calendar className="h-4 w-4 text-amber-600" />
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium"
          />
          <button
            onClick={() => loadReport()}
            className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
          >
            Apply
          </button>
        </div>

        <button
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {/* Report Catalog Pills */}
      <div className="flex flex-wrap gap-1.5">
        {catalog.map((r) => (
          <button
            key={r.key}
            onClick={() => setActiveKey(r.key)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
              activeKey === r.key
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-amber-50'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {chartData && (
        <div className="rounded-2xl bg-white p-5 ring-1 ring-slate-200/80 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
            <BarChart3 className="h-4 w-4 text-amber-600" />
            {report?.title} — Visual Trend
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey={activeKey === 'department-sales' ? 'department' : activeKey === 'monthly-sales' ? 'month' : 'date'} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey={activeKey === 'department-sales' ? 'revenue' : 'net_sales'} fill="#d97706" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div>
        <h3 className="mb-2.5 text-sm font-bold text-slate-900">
          {loading ? 'Loading report...' : report?.title || 'Report'}
        </h3>
        <DataTable rows={report?.rows || []} onExportCsv={exportCsv} pageSize={12} />
      </div>
    </div>
  );
}
