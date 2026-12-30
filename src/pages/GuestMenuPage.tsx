import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Flame,
  Info,
  Leaf,
  Search,
  Sparkles,
  Star,
  UserCheck,
  UtensilsCrossed,
} from 'lucide-react';
import { api } from '../lib/api';
import { MenuCategory, MenuItem } from '../lib/types';
import { formatCurrency } from '../lib/format';

interface GuestMenuData {
  restaurant: { name: string; tagline?: string; address?: string; phone?: string; currency_symbol?: string };
  table: {
    table_number: string;
    section_name: string;
    floor: string;
    capacity: number;
    assigned_captain?: string;
  } | null;
  ordering_enabled: false;
  guest_notice: string;
  categories: MenuCategory[];
  items: MenuItem[];
  loyalty_highlight: string | null;
}

export function GuestMenuPage({ qrToken }: { qrToken: string }) {
  const [data, setData] = useState<GuestMenuData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeCat, setActiveCat] = useState<number | 'all'>('all');
  const [vegOnly, setVegOnly] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    setLoading(true);
    api<GuestMenuData>(`/api/public/menu/${encodeURIComponent(qrToken || 'browse')}`)
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [qrToken]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.items.filter((item) => {
      if (activeCat !== 'all' && item.category_id !== activeCat) return false;
      if (vegOnly && !item.is_veg) return false;
      if (q && !`${item.name} ${item.description} ${item.department_name}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, activeCat, vegOnly, search]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F5]">
        <div className="text-center">
          <UtensilsCrossed className="mx-auto h-10 w-10 text-amber-600 animate-pulse" />
          <p className="mt-3 text-sm font-medium text-slate-600">Loading digital menu...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F5] p-6">
        <div className="max-w-md rounded-2xl bg-white p-8 text-center shadow-lg ring-1 ring-slate-200">
          <h2 className="text-xl font-bold text-slate-900">QR Menu Unavailable</h2>
          <p className="mt-2 text-sm text-slate-600">{error || 'Unable to load menu.'}</p>
          <a href="/menu/browse" className="mt-5 inline-block rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white">
            View Full Menu
          </a>
        </div>
      </div>
    );
  }

  const symbol = data.restaurant.currency_symbol || '₹';

  return (
    <div className="min-h-screen bg-[#FBF9F5] text-slate-900 pb-16">
      {/* Hero Header */}
      <header className="relative overflow-hidden bg-[#14171F] text-white">
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-amber-500/20 blur-3xl" />
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 relative z-10">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-[0.2em]">
                <UtensilsCrossed className="h-4 w-4" />
                Digital Table Menu
              </div>
              <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-bold tracking-tight">
                {data.restaurant.name}
              </h1>
              {data.restaurant.tagline && (
                <p className="mt-1 text-sm text-slate-300">{data.restaurant.tagline}</p>
              )}
            </div>
            {data.table && (
              <div className="rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15 backdrop-blur-sm">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  {data.table.section_name}
                </p>
                <p className="mt-0.5 text-2xl font-extrabold leading-none">
                  Table {data.table.table_number}
                </p>
                {data.table.assigned_captain && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-200">
                    <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                    Captain: {data.table.assigned_captain}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Explicit View-Only Notice — NO Online Ordering */}
          <div className="mt-6 flex items-start gap-3 rounded-xl bg-amber-500/15 px-4 py-3 ring-1 ring-amber-400/35">
            <Info className="h-5 w-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-100">
              <strong className="font-bold text-white">Dine-In Menu Only:</strong> {data.guest_notice}{' '}
              Online ordering and mobile checkout are disabled.
            </div>
          </div>

          {data.loyalty_highlight && (
            <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3.5 py-1.5 text-xs font-medium text-emerald-200 ring-1 ring-emerald-400/30">
              <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
              {data.loyalty_highlight}
            </div>
          )}
        </div>
      </header>

      {/* Filters Bar */}
      <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-[#FBF9F5]/95 backdrop-blur-md">
        <div className="mx-auto max-w-5xl px-4 py-3 sm:px-6 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes, ingredients, or kitchen..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
            <button
              onClick={() => setVegOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ring-1 transition-all ${
                vegOnly
                  ? 'bg-emerald-600 text-white ring-emerald-600'
                  : 'bg-white text-emerald-700 ring-emerald-200 hover:bg-emerald-50'
              }`}
            >
              <Leaf className="h-3.5 w-3.5" />
              Pure Veg Only
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setActiveCat('all')}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
                activeCat === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
              }`}
            >
              All ({data.items.length})
            </button>
            {data.categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCat(cat.id)}
                className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
                  activeCat === cat.id
                    ? 'bg-amber-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Menu Grid */}
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredItems.map((item) => (
            <article
              key={item.id}
              className={`flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/80 shadow-sm transition-shadow hover:shadow-md ${
                item.is_available ? '' : 'opacity-65 grayscale-[0.4]'
              }`}
            >
              <div className="relative h-44 w-full overflow-hidden bg-slate-900">
                <img
                  src={item.image_url || '/food/north.svg'}
                  alt={item.name}
                  className="h-full w-full object-cover"
                />
                <div className="absolute left-3 top-3 flex items-center gap-1.5">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded border-2 bg-white ${
                      item.is_veg ? 'border-emerald-600' : 'border-rose-600'
                    }`}
                    title={item.is_veg ? 'Vegetarian' : 'Non-Vegetarian'}
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        item.is_veg ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}
                    />
                  </span>
                  {item.is_bestseller && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                      <Star className="h-3 w-3 fill-current" />
                      Bestseller
                    </span>
                  )}
                </div>
                {!item.is_available && (
                  <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60">
                    <span className="rounded-full bg-rose-600 px-3 py-1 text-xs font-bold text-white">
                      Currently Unavailable
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                      {item.department_name}
                    </p>
                    <h3 className="mt-0.5 text-base font-bold text-slate-900 leading-snug">
                      {item.name}
                    </h3>
                  </div>
                  <p className="text-base font-extrabold text-slate-900 whitespace-nowrap">
                    {formatCurrency(item.price, symbol)}
                  </p>
                </div>

                <p className="mt-2 text-xs text-slate-600 leading-relaxed flex-1">
                  {item.description}
                </p>

                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />~{item.prep_time_mins} mins
                  </span>
                  {item.spice_level !== 'None' && (
                    <span className="inline-flex items-center gap-1 text-orange-700">
                      <Flame className="h-3.5 w-3.5" />
                      {item.spice_level} Spice
                    </span>
                  )}
                  <span
                    className={`font-semibold ${
                      item.is_available ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {item.is_available ? 'Available' : 'Sold Out'}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>

        {filteredItems.length === 0 && (
          <div className="rounded-2xl bg-white p-12 text-center ring-1 ring-slate-200">
            <p className="text-sm font-medium text-slate-500">No dishes match your current filter.</p>
          </div>
        )}

        <footer className="mt-10 text-center text-xs text-slate-500">
          <p className="font-semibold text-slate-700">
            Ready to order? Simply signal your table Captain {data.table?.assigned_captain ? `(${data.table.assigned_captain})` : ''}.
          </p>
          <p className="mt-1">
            {data.restaurant.address} · {data.restaurant.phone}
          </p>
          <a href="/" className="mt-3 inline-block text-amber-700 font-semibold hover:underline">
            Staff Portal Sign In
          </a>
        </footer>
      </main>
    </div>
  );
}
