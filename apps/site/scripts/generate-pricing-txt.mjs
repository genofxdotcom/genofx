#!/usr/bin/env node
/**
 * Generates public/pricing.txt from the single source of truth src/data/pricingData.js.
 * Wired into `prebuild` so `npm run build` always regenerates it. Editing pricingData.js
 * updates BOTH the /pricing page and /pricing.txt.
 * ESM (.mjs) so it can import the ESM data module directly.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataUrl = pathToFileURL(path.join(__dirname, '..', 'src', 'data', 'pricingData.js')).href;
const D = await import(dataUrl);

const freeStr = (n) => (n === -1 ? 'Unlimited' : String(n));
const lines = [];
const p = (s = '') => lines.push(s);

p(`# GenofX Pricing — One Balance, Pay for What You Use (${D.PRICING_VERSION})`);
p(`# Last updated: ${D.PRICING_UPDATED}`);
p(`# GENERATED FROM src/data/pricingData.js — do not edit by hand; edit that file.`);
p('#');
p('# CREDIT-ONLY SYSTEM — Absolutely NO traditional subscriptions.');
p('# Users load credits. Everything deducts from the same balance. Credits never expire.');
p('');
p('## How it works');
p('');
p(`1 credit = $${(D.CREDIT.centsPerCredit / 100).toFixed(2)} USD. Balance is stored as real dollars.`);
p(`Load any amount (minimum $${D.CREDIT.minPurchaseUsd}). Bonus: ${D.BONUS_TIERS.map(t => `${t.amount} → ${t.pct.replace('+', '')}`).join(', ')}.`);
p('Everything draws from the same balance. Hard stop at $0 for paid usage.');
p('Every meter is cost-derived at ≥80% gross margin.');
p('');
p('## Free Tier — Hard Limits (cost $0)');
p('');
p('| Service | Free Allowance | Cost Per Extra |');
p('|---|---|---|');
for (const it of D.ITEM_LIMITS) p(`| ${it.label} | ${freeStr(it.free)} | ${it.extra} |`);
p('| Storage | 1 GB | $0.08/GB/month |');
p('| Compute | 10,000 requests/month | $0.17/10K |');
p('| AI Builder | 1 free build/day, 3/month; then credits | Token-metered |');
p('');
p('Item unlocks (pages, functions) are ONE-TIME. Storage & hosting are MONTHLY recurring from credits.');
p('');
p('## Monthly / Metered Rates');
p('');
p('| Service | Rate | Notes |');
p('|---|---|---|');
for (const m of D.METER_RATES) p(`| ${m.label} | ${m.rate} | ${m.note} |`);
p('');
p('## Bonus Tiers (extra credits on larger deposits)');
p('');
for (const t of D.BONUS_TIERS) p(`- Deposit ${t.amount} → ${t.pct} (${t.result})`);
p('');
p('## Example Bills');
p('');
for (const e of D.EXAMPLE_BILLS) p(`- ${e}`);
p('');
p('## Services');
p('');
p('- AI Hosting: deploy any project / repo to real VPS. Any framework. HTTPS + custom domains.');
p('- Functions: serverless code (AWS Lambda, Node.js 20)');
p('- Pages: static site hosting on global CDN (R2)');
p('- Database: NoSQL document store (storage-backed, unlimited collections)');
p('- AI Builder: describe it, the agent builds + deploys it');
p('- GitHub: connect unlimited accounts for deploy/build flows');
p('');
p('## Notes');
p('- Refunds: credits are non-refundable but never expire.');
p('- Deploy domains: apps live on *.genofx.app and *.genofx.page.');
p('- All costs visible in Usage tab. Platform margins are internal, not displayed to users.');

const out = path.join(__dirname, '..', 'public', 'pricing.txt');
fs.writeFileSync(out, lines.join('\n') + '\n');
console.log(`pricing.txt generated (${lines.length} lines) from pricingData.js`);
