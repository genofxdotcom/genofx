/**
 * CheckoutPage — Credit Top-Up via Polar.sh
 *
 * Users select a credit pack, Polar checkout handles payment,
 * webhook adds credits + bonus to their account.
 */
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon as ArrowLeft,
  CheckmarkSquare01Icon as Check,
  BoltIcon as Lightning,
  CoinsDollarIcon as Coins,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import * as billingApi from "@/api/billingApi";
import { openPolarCheckout } from "@/lib/polarCheckout";

interface CreditPack {
  id: string;
  label: string;
  amount_cents: number;
  amount_usd: number;
  bonus_pct: number;
  bonus_usd: number;
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const [packs, setPacks] = useState<CreditPack[]>([]);
  const [selected, setSelected] = useState<string>("growth");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    billingApi.getCreditPacks().then((r) => setPacks(r.packs || []));
  }, []);

  const handleCheckout = async () => {
    setLoading(true);
    setError(null);
    try {
      const { checkoutUrl } = await billingApi.createCheckout(selected);
      // Polar checkout opens inside the dashboard
      const dark = document.documentElement.classList.contains('dark');
      await openPolarCheckout(checkoutUrl, { dark, onClose: () => setLoading(false) });
      setLoading(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create checkout."
      );
      setLoading(false);
    }
  };

  const selectedPack = packs.find((p) => p.id === selected);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#050505] p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Back */}
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1.5 text-xs text-white/40 hover:text-white"
        >
          <HugeiconsIcon icon={ArrowLeft} className="h-3.5 w-3.5" />
          Back
        </button>

        {/* Header */}
        <div className="text-center">
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/5">
            <HugeiconsIcon icon={Coins} className="h-5 w-5 text-white/60" />
          </div>
          <h1 className="text-lg font-semibold text-white">Top Up Credits</h1>
          <p className="text-xs text-white/40">
            Load credits once. Use across all services.
          </p>
        </div>

        {/* Packs */}
        <div className="space-y-2">
          {packs.map((pack) => {
            const active = selected === pack.id;
            return (
              <Card
                key={pack.id}
                onClick={() => setSelected(pack.id)}
                className={`cursor-pointer border px-4 py-3 transition-colors ${
                  active
                    ? "border-white/20 bg-white/5"
                    : "border-white/5 bg-white/[0.02] hover:border-white/10"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                        active ? "bg-white/10" : "bg-white/5"
                      }`}
                    >
                      <HugeiconsIcon
                        icon={Lightning}
                        className={`h-4 w-4 ${
                          active ? "text-white" : "text-white/40"
                        }`}
                      />
                    </div>
                    <div>
                      <p
                        className={`text-sm font-medium ${
                          active ? "text-white" : "text-white/70"
                        }`}
                      >
                        {pack.label}
                      </p>
                      <p className="text-[10px] text-white/40">
                        ${pack.amount_usd.toFixed(2)} base
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-white">
                      ${(pack.amount_usd + pack.bonus_usd).toFixed(2)}
                    </p>
                    {pack.bonus_pct > 0 && (
                      <p className="text-[10px] text-green-400">
                        +{pack.bonus_pct}% bonus
                      </p>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>

        {/* Summary */}
        {selectedPack && (
          <div className="rounded-lg border border-white/5 bg-white/[0.02] p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white/40">Pack</span>
              <span className="text-white">{selectedPack.label}</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-white/40">Amount</span>
              <span className="text-white">${selectedPack.amount_usd.toFixed(2)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-white/40">Bonus</span>
              <span className="text-green-400">+${selectedPack.bonus_usd.toFixed(2)}</span>
            </div>
            <div className="mt-2 border-t border-white/5 pt-2 flex items-center justify-between text-sm font-semibold">
              <span className="text-white">Total credits</span>
              <span className="text-white">${(selectedPack.amount_usd + selectedPack.bonus_usd).toFixed(2)}</span>
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs text-red-400 text-center">{error}</p>
        )}

        {/* CTA */}
        <Button
          className="w-full bg-white text-black hover:bg-white/90"
          disabled={loading}
          onClick={handleCheckout}
        >
          {loading ? (
            "Redirecting..."
          ) : (
            <>
              <HugeiconsIcon icon={Check} className="mr-1.5 h-3.5 w-3.5" />
              Pay ${selectedPack
                ? (selectedPack.amount_usd + selectedPack.bonus_usd).toFixed(2)
                : "0.00"}
            </>
          )}
        </Button>

        <p className="text-center text-[10px] text-white/30">
          Powered by Polar.sh. Credits never expire.
        </p>
      </div>
    </div>
  );
}
