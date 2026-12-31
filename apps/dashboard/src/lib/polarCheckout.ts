/**
 * Polar checkout inside the dashboard (no redirect). The backend creates the Polar checkout link
 * (POST /api/billing/credits/checkout); this opens it in Polar's embed dialog and reports the result.
 */
import { PolarEmbedCheckout } from '@polar-sh/checkout/embed';

export async function openPolarCheckout(checkoutUrl: string, opts: { dark?: boolean; onPaid?: () => void; onClose?: () => void } = {}) {
  const embed = await PolarEmbedCheckout.create(checkoutUrl, { theme: opts.dark ? 'dark' : 'light' });
  // Polar sends 'success' with a redirect hint. We stay in the dashboard and refresh the balance ourselves.
  embed.addEventListener('success', () => opts.onPaid?.());
  embed.addEventListener('close', () => opts.onClose?.());
  return embed;
}
