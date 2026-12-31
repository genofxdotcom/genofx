/**
 * Daily Builder Prompts — one shared set of ~10 short prompts per day for ALL users.
 * A cron generates them once/day via Workers AI; the builder home shows a rotating
 * slider of the day's prompts. Same set for everyone (not per-user), so it's cheap:
 * one generation per day total, cached in the daily_prompts table.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

const WORKER_AI_URL = 'https://genofx-healthcheck.genofx.workers.dev/ai/run';
const GEN_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8'; // cheap; this is copywriting, not codegen

// Sensible fallback set if generation fails or the table is empty — never show nothing.
const FALLBACK = [
  'Build a URL shortener with click analytics',
  'Create a personal portfolio with a projects grid',
  'Make a REST API for a todo list with CRUD',
  'Build a contact form that emails me submissions',
  'Create a markdown blog with tags and search',
  'Make a webhook that posts GitHub events to a database',
  'Build a link-in-bio page with social icons',
  'Create a countdown landing page with an email waitlist',
  'Make a currency converter using a live exchange-rate API',
  'Build a habit tracker that saves streaks to a database',
];

async function ensureTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS daily_prompts (
      day date PRIMARY KEY,
      prompts jsonb NOT NULL,
      created_at timestamptz DEFAULT NOW()
    )
  `);
}

// Return today's prompts (generating+caching if missing). Never throws — falls back.
async function getTodaysPrompts() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    await ensureTable();
    const r = await db.query(`SELECT prompts FROM daily_prompts WHERE day=$1`, [today]);
    if (r.rows[0]?.prompts?.length) return r.rows[0].prompts;
    // Not generated yet today — generate now (first request of the day triggers it too).
    const prompts = await generate();
    await db.query(
      `INSERT INTO daily_prompts (day, prompts) VALUES ($1,$2) ON CONFLICT (day) DO UPDATE SET prompts=$2`,
      [today, JSON.stringify(prompts)]
    );
    return prompts;
  } catch (e) {
    log.warn('[dailyPrompts] falling back', { error: e.message });
    return FALLBACK;
  }
}

// Generate ~10 short build prompts via Workers AI. Returns string[] (falls back on any issue).
async function generate() {
  const sys = 'You generate short, catchy app-build ideas for a no-code/AI app builder. Output ONLY a JSON array of 10 strings. Each string is an imperative build prompt under 9 words, concrete and varied (web apps, APIs, tools, sites). No numbering, no prose.';
  try {
    const res = await fetch(WORKER_AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-AE-Secret': process.env.AE_SECRET || 'genofx-ae-internal-2026' },
      body: JSON.stringify({ model: GEN_MODEL, messages: [{ role: 'system', content: sys }, { role: 'user', content: 'Give me today\'s 10 prompts.' }], max_tokens: 512, stream: false }),
    });
    if (!res.ok) throw new Error(`worker ${res.status}`);
    const data = await res.json();
    const text = data.result?.response || data.response || data.result?.content || '';
    // Extract the JSON array from the model output.
    const match = text.match(/\[[\s\S]*\]/);
    const arr = match ? JSON.parse(match[0]) : null;
    const clean = Array.isArray(arr)
      ? arr.map(s => String(s).replace(/^["\d.\-\s]+/, '').trim()).filter(Boolean).slice(0, 10)
      : [];
    return clean.length >= 5 ? clean : FALLBACK;
  } catch (e) {
    log.warn('[dailyPrompts] generation failed', { error: e.message });
    return FALLBACK;
  }
}

// Force-generate + store for today (called by the daily cron).
async function refreshToday() {
  const today = new Date().toISOString().slice(0, 10);
  await ensureTable();
  const prompts = await generate();
  await db.query(
    `INSERT INTO daily_prompts (day, prompts) VALUES ($1,$2) ON CONFLICT (day) DO UPDATE SET prompts=$2`,
    [today, JSON.stringify(prompts)]
  );
  log.info('[dailyPrompts] refreshed', { count: prompts.length });
  return prompts;
}

module.exports = { getTodaysPrompts, refreshToday, FALLBACK };
