import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, Star, UtensilsCrossed } from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrency } from '../lib/format';

function StarPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200/70">
      <span className="text-sm font-semibold text-slate-800">{label}</span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className="p-0.5 transition-transform hover:scale-110"
            aria-label={`Rate ${label} ${n} stars`}
          >
            <Star
              className={`h-6 w-6 ${
                n <= value ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
              }`}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

export function FeedbackPage({ token }: { token: string }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [food, setFood] = useState(5);
  const [service, setService] = useState(5);
  const [cleanliness, setCleanliness] = useState(5);
  const [overall, setOverall] = useState(5);
  const [comment, setComment] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<any>(null);

  useEffect(() => {
    api(`/api/public/feedback/${encodeURIComponent(token)}`)
      .then((res) => {
        setData(res);
        setName(res.bill.customer_name || '');
        setPhone(res.bill.customer_phone || '');
        setEmail(res.bill.customer_email || '');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await api(`/api/public/feedback/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: JSON.stringify({
          food_rating: food,
          service_rating: service,
          cleanliness_rating: cleanliness,
          overall_rating: overall,
          comment,
          customer_name: name,
          customer_phone: phone,
          customer_email: email,
        }),
      });
      setSubmitted(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F5]">
        <p className="text-sm font-medium text-slate-600">Loading feedback form...</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F5] p-6">
        <div className="max-w-md rounded-2xl bg-white p-8 text-center shadow-lg ring-1 ring-slate-200">
          <h2 className="text-xl font-bold text-slate-900">Link Unavailable</h2>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  const symbol = data.restaurant?.currency_symbol || '₹';

  return (
    <div className="min-h-screen bg-[#FBF9F5] px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-xl overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-slate-200">
        <div className="bg-[#14171F] px-6 py-7 text-white text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500 text-slate-950">
            <UtensilsCrossed className="h-6 w-6" />
          </div>
          <h1 className="mt-3 font-serif text-2xl font-bold">{data.restaurant.name}</h1>
          <p className="mt-1 text-xs text-slate-300">
            Table {data.bill.table_number} · Bill {data.bill.bill_number} ·{' '}
            {formatCurrency(data.bill.grand_total, symbol)}
          </p>
        </div>

        <div className="p-6 sm:p-8">
          {submitted || data.already_submitted ? (
            <div className="text-center py-6">
              <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
              <h2 className="mt-4 text-2xl font-bold text-slate-900">Thank you for dining with us!</h2>
              <p className="mt-2 text-sm text-slate-600">
                Your feedback helps our kitchen and service teams deliver memorable experiences.
              </p>
              {submitted?.points_awarded > 0 && (
                <div className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-amber-50 px-5 py-3 ring-1 ring-amber-200">
                  <Award className="h-6 w-6 text-amber-600" />
                  <div className="text-left">
                    <p className="text-sm font-extrabold text-amber-900">
                      +{submitted.points_awarded} Reward Points Credited!
                    </p>
                    {submitted.loyalty && (
                      <p className="text-xs text-amber-700">
                        Balance: {submitted.loyalty.balanceAfter} pts · {submitted.loyalty.tier} Tier
                      </p>
                    )}
                  </div>
                </div>
              )}
              <div className="mt-6">
                <a href="/menu/browse" className="text-sm font-semibold text-amber-700 hover:underline">
                  View Menu Again
                </a>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {data.feedback_bonus_points > 0 && (
                <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                  <Award className="h-4 w-4 text-amber-600 shrink-0" />
                  Earn +{data.feedback_bonus_points} bonus loyalty points when you share your rating!
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                  {error}
                </div>
              )}

              <div className="space-y-2.5">
                <StarPicker label="Food Quality" value={food} onChange={setFood} />
                <StarPicker label="Service & Captain" value={service} onChange={setService} />
                <StarPicker label="Cleanliness & Ambience" value={cleanliness} onChange={setCleanliness} />
                <StarPicker label="Overall Experience" value={overall} onChange={setOverall} />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tell us more (Optional)
                </label>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="What did you love or how can we improve?"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>

              {!data.bill.customer_phone && (
                <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/80 space-y-3">
                  <p className="text-xs font-bold text-slate-700">
                    Add your phone to receive reward points
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Mobile number (+91...)"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email (optional)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Submit Feedback & Claim Points'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
