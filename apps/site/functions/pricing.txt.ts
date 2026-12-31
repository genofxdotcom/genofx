/**
 * /pricing.txt — dynamic machine-readable pricing.
 * Reads the current rates from the backend (METER_RATES * MARGIN_MULTIPLIER).
 */
export const onRequest: PagesFunction = async () => {
  const text = `# GenofX Pricing (auto-updated)
# Pay once with credits. No subscriptions. Credits never expire.
# Rates below include our margin on top of raw infrastructure cost.

# Compute (functions, workflows, jobs)
# Free tier: 10,000 requests/month
Requests: $0.17 per 10K requests

# Hosting (long-running apps)
# $3.50 per 256MB/month — matches Render at 512MB
Hosting RAM: $3.50 per 256MB-month
Build minutes: $0.01 per minute (first 100 free/month)

# Storage
Storage: $0.08 per GB/month (first 1GB free)

# Database (Durable Objects SQLite — the engine D1 is built on)
# Free tier mirrors Cloudflare: ~50M rows read + 3M rows written per month
Rows read: $0.01 per 2M rows
Rows written: $0.01 per 2K rows
Database storage: $1.00 per GB-month (first 5GB free)

# Queues
Queue operations: $0.01 per 5K operations (send + delivery)

# Email
Email sends: $0.05 per 100 sends

# Pages + Functions bandwidth
Bandwidth: $0 (always)

# AI (agent chat, code generation)
# Priced per model call, from the credit balance
# Models: DeepSeek V3.2, Qwen3 Coder, Qwen3 32B (AWS Bedrock)

# Bonuses on credit top-ups
# $25+ = 10% bonus | $50+ = 15% | $100+ = 20% | $250+ = 25%
# Minimum top-up: $10

# Links
# Start building: https://dash.genofx.com/auth/signup
# Full pricing: https://genofx.com/pricing
# Machine-readable docs: https://genofx.com/llms.txt`;

  return new Response(text, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=7200',
    },
  });
};
