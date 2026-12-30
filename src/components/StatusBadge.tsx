import React from 'react';

const STATUS_STYLES: Record<string, string> = {
  Available: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Occupied: 'bg-sky-50 text-sky-700 ring-sky-200',
  Ordered: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  Open: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  Pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  Preparing: 'bg-orange-50 text-orange-700 ring-orange-200',
  Ready: 'bg-emerald-100 text-emerald-800 ring-emerald-300',
  PickedUp: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  Collected: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  Delivered: 'bg-teal-50 text-teal-800 ring-teal-200',
  Served: 'bg-slate-100 text-slate-700 ring-slate-300',
  Billing: 'bg-purple-50 text-purple-700 ring-purple-200',
  Completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  ClosedNoBill: 'bg-rose-50 text-rose-700 ring-rose-200',
  Void: 'bg-rose-50 text-rose-700 ring-rose-200',
  'On Time': 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Delayed: 'bg-rose-50 text-rose-700 ring-rose-200',
  'In Progress': 'bg-amber-50 text-amber-700 ring-amber-200',
  Platinum: 'bg-slate-900 text-amber-300 ring-slate-700',
  Gold: 'bg-amber-50 text-amber-800 ring-amber-300',
  Silver: 'bg-slate-100 text-slate-700 ring-slate-300',
  Bronze: 'bg-orange-50 text-orange-800 ring-orange-200',
  Active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Inactive: 'bg-rose-50 text-rose-700 ring-rose-200',
  Locked: 'bg-rose-50 text-rose-700 ring-rose-200',
  simulated_sent: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  synced: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  queued: 'bg-amber-50 text-amber-700 ring-amber-200',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const cls = STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 ring-slate-200';
  const display =
    label ||
    (status === 'PickedUp'
      ? 'Picked Up'
      : status === 'ClosedNoBill'
        ? 'Closed (No Bill)'
        : status === 'simulated_sent'
          ? 'Sent (Sandbox)'
          : status);

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap ${cls}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-75" />
      {display}
    </span>
  );
}
