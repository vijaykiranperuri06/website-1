import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Lock,
  QrCode,
  ShieldCheck,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import { api, setStoredToken } from '../lib/api';
import { UserProfile } from '../lib/types';
import { getRoleLabel } from '../lib/format';

interface DemoAccount {
  username: string;
  full_name: string;
  role: string;
  department_name?: string;
  section_names?: string;
}

export function LoginPage({ onLogin }: { onLogin: (user: UserProfile) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('Welcome@123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [qrTables, setQrTables] = useState<{ table_number: string; qr_token: string; section_name: string }[]>([]);

  useEffect(() => {
    api<{ accounts: DemoAccount[] }>('/api/auth/demo-accounts')
      .then((d) => setDemoAccounts(d.accounts))
      .catch(() => {});
    api<{ tables: any[] }>('/api/public/tables/qr-preview')
      .then((d) => setQrTables(d.tables.slice(0, 6)))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setStoredToken(data.token);
      onLogin(data.user);
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (u: string) => {
    setUsername(u);
    setPassword('Welcome@123');
    setError('');
  };

  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="relative flex-1 overflow-hidden bg-gradient-to-br from-[#111827] via-[#1e293b] to-[#2d1810] p-8 lg:p-14 flex flex-col justify-between">
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-amber-500/15 blur-3xl" />
        <div className="absolute -left-24 bottom-0 h-80 w-80 rounded-full bg-orange-600/15 blur-3xl" />

        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-600 text-slate-950 shadow-xl">
              <UtensilsCrossed className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-serif text-2xl font-bold tracking-tight">Saffron &amp; Slate</h1>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-400">
                Complete Restaurant Management OS
              </p>
            </div>
          </div>

          <h2 className="mt-10 max-w-xl font-serif text-3xl sm:text-5xl font-bold leading-tight text-white">
            From table QR scan to kitchen pass, billing &amp; loyalty.
          </h2>
          <p className="mt-4 max-w-lg text-sm sm:text-base leading-relaxed text-slate-300">
            Role-isolated dashboards connecting Captains, 5 Kitchen Departments, Pickup Boys,
            Stewards, Floor Managers, and Corporate Admin in real time.
          </p>

          <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 gap-3 max-w-lg">
            {[
              ['5 Kitchen Depts', 'Chinese · South · North · Tandoori · Pantry'],
              ['Strict RBAC', 'Section & Dept Isolation'],
              ['POS & Loyalty', 'Auto-Sync & Bonus Rules'],
            ].map(([title, desc]) => (
              <div key={title} className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10 backdrop-blur-sm">
                <p className="text-xs font-bold text-amber-300">{title}</p>
                <p className="mt-1 text-[11px] text-slate-300 leading-snug">{desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Public QR Menu Quick Links */}
        <div className="relative z-10 mt-10 rounded-2xl bg-white/5 p-5 ring-1 ring-white/10 backdrop-blur-sm max-w-xl">
          <div className="flex items-center gap-2 text-amber-300 text-xs font-bold uppercase tracking-wider">
            <QrCode className="h-4 w-4" />
            Customer QR Digital Menu (View-Only — No Online Ordering)
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {qrTables.map((t) => (
              <a
                key={t.qr_token}
                href={`/menu/${t.qr_token}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 hover:text-slate-950 transition-colors"
              >
                {t.table_number}
                <ArrowRight className="h-3 w-3" />
              </a>
            ))}
            <a
              href="/menu/browse"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
            >
              Browse Full Menu
            </a>
          </div>
        </div>
      </div>

      {/* Right Sign-In Panel */}
      <div className="flex w-full lg:w-[500px] flex-col justify-center bg-[#F6F5F2] text-slate-900 p-6 sm:p-10">
        <div className="mx-auto w-full max-w-md">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-700">
            <ShieldCheck className="h-4 w-4" />
            Staff Portal Authentication
          </div>
          <h3 className="mt-2 text-2xl font-bold text-slate-900">Sign in to your dashboard</h3>
          <p className="mt-1 text-sm text-slate-500">
            Use your assigned staff credentials. Demo password: <code className="rounded bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-800">Welcome@123</code>
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username or Email</label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  placeholder="e.g. captain1"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white shadow-md hover:bg-slate-800 disabled:opacity-60 transition-colors"
            >
              {loading ? 'Signing in...' : 'Sign In'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Quick Role Switcher for Testing */}
          <div className="mt-7 border-t border-slate-200 pt-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
              Quick-Fill Staff Account (Click to select)
            </p>
            <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
              {demoAccounts.map((acc) => {
                const selected = username === acc.username;
                return (
                  <button
                    key={acc.username}
                    type="button"
                    onClick={() => quickFill(acc.username)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition-all ${
                      selected
                        ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-500'
                        : 'border-slate-200 bg-white hover:border-amber-300'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900 truncate">{getRoleLabel(acc.role)}</p>
                    <p className="text-[10px] text-slate-500 truncate">
                      {acc.username}
                      {acc.department_name ? ` · ${acc.department_name}` : ''}
                      {acc.section_names ? ` · ${acc.section_names.split(',')[0]}` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
