/**
 * BillingSettings — Credit System (pay-once, no recurring)
 *
 * Shows: balance, topup button, bonus tiers, transaction history, coupon redeem
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDownRight01Icon as ArrowDownRight, ArrowUpRight01Icon as ArrowUpRight, CheckmarkCircle02Icon as CheckCircle2, GiftIcon as Gift, PlusSignIcon as Plus, WalletIcon as Wallet } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { toast } from 'sonner';
import { openPolarCheckout } from '@/lib/polarCheckout';

interface CreditData {
  balance_cents: number;
  balance_usd: string;
  min_topup_usd: number;
  free_monthly_usd: number;
  bonus_tiers: { min_usd: number; bonus_pct: number }[];
  meters: Record<string, { cents_per_unit: number; unit_label: string }>;
}

interface Transaction {
  id: number;
  amount_cents: number;
  type: string;
  meter: string | null;
  description: string;
  balance_after_cents: number;
  created_at: string;
}

/** This month: requests and storage used against the plan, and any overage this month (billed from credits). */
function ThisMonth() {
  const authFetch = useAuthFetch();
  const [m, setM] = useState<any>(null);
  useEffect(() => {
    authFetch('/api/billing/meters').then((r) => (r.ok ? r.json() : null)).then(setM).catch(() => setM(null));
  }, [authFetch]);
  const meters = m?.meters;
  if (!meters?.compute) return null;
  const rows = [
    { label: 'Function requests', used: meters.compute.used, limit: meters.compute.limit, unit: 'requests' },
    { label: 'Storage', used: meters.storage?.used, limit: meters.storage?.limit, unit: 'GB' },
  ].filter((r) => r.used != null);
  return (
    <Card>
      <CardContent className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">This month</h3>
          <span className="text-xs text-muted-foreground">Overage: ${Number(m.totalOverage || 0).toFixed(2)}</span>
        </div>
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">{r.label}</span>
              <span className="font-mono">{Number(r.used).toLocaleString()} of {Number(r.limit).toLocaleString()} {r.unit}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function BillingSettings() {
  const [searchParams] = useSearchParams();
  const authFetch = useAuthFetch();
  const [credits, setCredits] = useState<CreditData | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [topupAmount, setTopupAmount] = useState(25);
  const [couponCode, setCouponCode] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  const fetchCredits = useCallback(async () => {
    try {
      const [credRes, txRes] = await Promise.all([
        authFetch('/api/billing/credits'),
        authFetch('/api/billing/credits/transactions'),
      ]);
      if (credRes.ok) setCredits(await credRes.json());
      if (txRes.ok) { const d = await txRes.json(); setTransactions(d.transactions || []); }
    } catch {}
    setLoading(false);
  }, [authFetch]);

  useEffect(() => { fetchCredits(); }, [fetchCredits]);

  useEffect(() => {
    if (searchParams.get('status') === 'success') {
      setShowSuccess(true);
      setTimeout(() => { fetchCredits(); setShowSuccess(false); }, 3000);
    }
  }, [searchParams, fetchCredits]);

  const handleTopup = async () => {
    setCheckoutLoading(true);
    try { window.traks?.('credits_checkout', { amount: String(topupAmount) }, topupAmount); } catch {}
    try {
      const res = await authFetch('/api/billing/credits/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount_usd: topupAmount }),
      });
      if (res.ok) {
        const { checkout_url } = await res.json();
        if (checkout_url) {
          // Polar checkout opens here, inside the dashboard. The balance refreshes when payment succeeds.
          const dark = document.documentElement.classList.contains('dark');
          await openPolarCheckout(checkout_url, { dark, onPaid: () => { toast.success('Payment received. Your credits are updated shortly.'); fetchCredits(); } });
        } else toast.error('Checkout unavailable');
      } else toast.error('Failed to create checkout');
    } catch { toast.error('Network error'); }
    setCheckoutLoading(false);
  };

  const handleRedeem = async () => {
    if (!couponCode.trim()) return;
    setCouponLoading(true);
    try {
      const res = await authFetch('/api/billing/credits/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: couponCode.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Redeemed! +$${data.amount_usd} added`);
        setCouponCode('');
        fetchCredits();
      } else toast.error(data.error || 'Invalid code');
    } catch { toast.error('Network error'); }
    setCouponLoading(false);
  };

  const getBonusForAmount = (amount: number) => {
    if (!credits) return 0;
    for (const tier of credits.bonus_tiers) {
      if (amount >= tier.min_usd) return tier.bonus_pct;
    }
    return 0;
  };

  if (loading) return <div className="space-y-3"><Skeleton className="h-32 rounded-xl" /><Skeleton className="h-48 rounded-xl" /></div>;

  const bonus = getBonusForAmount(topupAmount);

  return (
    <div className="space-y-5">
      {/* Success banner */}
      {showSuccess && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-green-500/10 border border-green-500/20 text-green-600 text-sm">
          <HugeiconsIcon icon={CheckCircle2} className="h-4 w-4"  />
          Credits added successfully! Balance updated.
        </div>
      )}

      {/* Balance Card */}
      <Card className="border-accent/20 bg-accent/5">
        <CardContent className="p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground mb-1">Credit Balance</p>
              <p className="text-3xl font-semibold">${credits?.balance_usd || '0.00'}</p>
              <p className="text-[10px] text-muted-foreground mt-1">
                1 credit = $0.01 · balance never expires
              </p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-accent/10 flex items-center justify-center">
              <HugeiconsIcon icon={Wallet} className="h-6 w-6 text-foreground/80"  />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Topup Section */}
      <Card>
        <CardContent className="p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold mb-1">Add Credits</h3>
            <p className="text-xs text-muted-foreground">Pay any amount (min $10). Balance never expires. Bonus on larger deposits.</p>
          </div>

          <Button onClick={handleTopup} disabled={checkoutLoading} className="w-full gap-1.5 h-10">
            <HugeiconsIcon icon={Plus} className="h-4 w-4"  />
            {checkoutLoading ? 'Opening checkout...' : 'Add Credits'}
          </Button>

          <p className="text-[10px] text-muted-foreground text-center">You'll enter the amount on the payment page. Bonus applied automatically.</p>

          {/* Bonus tiers */}
          {credits?.bonus_tiers && credits.bonus_tiers.length > 0 && (
            <div className="grid grid-cols-4 gap-1.5">
              {credits.bonus_tiers.filter(t => t.bonus_pct > 0).map(t => (
                <div key={t.min_usd} className="text-center p-2 rounded-lg bg-accent/5 border border-accent/10">
                  <p className="text-xs font-semibold text-foreground/80">+{t.bonus_pct}%</p>
                  <p className="text-[9px] text-muted-foreground">${t.min_usd}+</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ThisMonth />

      {/* Meter Rates */}
      {credits?.meters && (
        <Card>
          <CardContent className="p-5">
            <h3 className="text-sm font-semibold mb-3">Usage Rates</h3>
            <div className="grid grid-cols-2 gap-3">
              {Object.entries(credits.meters).map(([key, rate]) => (
                <div key={key} className="flex justify-between items-center p-2 rounded bg-muted/30">
                  <span className="text-xs capitalize">{key}</span>
                  <span className="text-xs font-medium">${(rate.cents_per_unit / 100).toFixed(2)}/{rate.unit_label}</span>
                </div>
              ))}
              <div className="flex justify-between items-center p-2 rounded bg-muted/30 col-span-2">
                <span className="text-xs">AI agent chatbot</span>
                <span className="text-xs font-medium">token-metered (about 25¢ for a simple page, 55¢ medium, around $1 for a large app)</span>
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground mt-2">All rates are cost-based with 80% margin. AI bills the real token cost of the model that builds your project.</p>
          </CardContent>
        </Card>
      )}

      {/* Coupon */}
      <Card>
        <CardContent className="p-5">
          <h3 className="text-sm font-semibold mb-2">Redeem Coupon</h3>
          <div className="flex gap-2">
            <Input
              placeholder="Enter code"
              value={couponCode}
              onChange={e => setCouponCode(e.target.value.toUpperCase())}
              onKeyDown={e => e.key === 'Enter' && handleRedeem()}
              className="h-8 text-xs uppercase"
            />
            <Button size="sm" onClick={handleRedeem} disabled={couponLoading || !couponCode.trim()} className="gap-1">
              <HugeiconsIcon icon={Gift} className="h-3 w-3"  /> Redeem
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Transaction History */}
      <Card>
        <CardContent className="p-5">
          <h3 className="text-sm font-semibold mb-3">Transaction History</h3>
          {transactions.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">No transactions yet</p>
          ) : (
            <div className="space-y-1.5 max-h-[300px] overflow-auto">
              {transactions.slice(0, 20).map(tx => (
                <div key={tx.id} className="flex items-center justify-between p-2 rounded hover:bg-muted/20">
                  <div className="flex items-center gap-2">
                    {tx.amount_cents > 0
                      ? <HugeiconsIcon icon={ArrowDownRight} className="h-3.5 w-3.5 text-green-500"  />
                      : <HugeiconsIcon icon={ArrowUpRight} className="h-3.5 w-3.5 text-red-400"  />
                    }
                    <div>
                      <p className="text-xs">{tx.description}</p>
                      <p className="text-[10px] text-muted-foreground">{new Date(tx.created_at).toLocaleDateString()}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-xs font-medium ${tx.amount_cents > 0 ? 'text-green-500' : 'text-red-400'}`}>
                      {tx.amount_cents > 0 ? '+' : ''}${(tx.amount_cents / 100).toFixed(2)}
                    </p>
                    <p className="text-[9px] text-muted-foreground">bal: ${(tx.balance_after_cents / 100).toFixed(2)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
