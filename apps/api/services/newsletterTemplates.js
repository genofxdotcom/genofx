/**
 * Newsletter rendering. Two separate things:
 *   LAYOUT: the outer frame (brand header, card, footer). Chosen once. It never contains the message.
 *   BLOCKS: the message, written in the console as a list of blocks (heading, text, button, image, list, divider).
 *
 * Safety: text is escaped (no raw HTML from the author). Links and images must be https. Variables {{first_name}}
 * etc. are filled per person and escaped. The footer (unsubscribe and postal address) is added by the sender, not by the author.
 */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VARIABLES = ['first_name', 'full_name', 'username', 'email', 'dashboard_url'];
const BLOCK_TYPES = ['heading', 'text', 'button', 'image', 'list', 'divider'];
const MAX_BLOCKS = 40;
const MAX_TEXT = 4000;

const LAYOUTS = {
  classic: {
    name: 'Classic',
    description: 'Brand bar on top, white card, footer.',
    wrap: (body, footer) => `<div style="background:#f4f4f5;padding:24px 12px;font-family:Inter,Arial,sans-serif;color:#18181b;font-size:14px;line-height:22px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto">
<tr><td style="padding:0 4px 12px;font-size:15px;font-weight:700;color:#3C24DB">GenofX</td></tr>
<tr><td style="background:#ffffff;border-radius:12px;padding:28px">${body}</td></tr>
<tr><td style="padding:16px 4px;font-size:12px;line-height:18px;color:#71717a">${footer}</td></tr>
</table></div>`,
  },
  plain: {
    name: 'Plain',
    description: 'No card. Looks like a personal note.',
    wrap: (body, footer) => `<div style="font-family:Arial,sans-serif;color:#18181b;font-size:14px;line-height:22px;max-width:580px;margin:0 auto;padding:12px">
${body}
<hr style="border:none;border-top:1px solid #e4e4e7;margin:24px 0 12px">
<div style="font-size:12px;line-height:18px;color:#71717a">${footer}</div></div>`,
  },
};

function safeUrl(u) {
  const s = String(u || '').trim();
  return /^https:\/\/[^\s"'<>]+$/.test(s) ? s : null;
}

/** Replace {{var}} in an already-escaped string, with escaped values. */
function fillVars(escaped, vars) {
  return escaped.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k) => (VARIABLES.includes(k) ? esc(vars[k] ?? '') : ''));
}

function validateBlocks(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) return { ok: false, error: 'Add at least one block to the message.' };
  if (blocks.length > MAX_BLOCKS) return { ok: false, error: `A message can have at most ${MAX_BLOCKS} blocks.` };
  for (const [i, b] of blocks.entries()) {
    if (!BLOCK_TYPES.includes(b.type)) return { ok: false, error: `Block ${i + 1}: unknown type.` };
    if (['heading', 'text'].includes(b.type) && (!b.text || String(b.text).length > MAX_TEXT)) return { ok: false, error: `Block ${i + 1}: text is required (max ${MAX_TEXT} characters).` };
    if (b.type === 'button' && (!b.label || !safeUrl(b.url))) return { ok: false, error: `Block ${i + 1}: a button needs a label and an https link.` };
    if (b.type === 'image' && !safeUrl(b.url)) return { ok: false, error: `Block ${i + 1}: an image needs an https link.` };
    if (b.type === 'list' && (!Array.isArray(b.items) || b.items.length === 0)) return { ok: false, error: `Block ${i + 1}: a list needs at least one item.` };
  }
  return { ok: true };
}

/** Render the message blocks to HTML for one person. Returns the inner body only (the layout wraps it). */
function renderBlocks(blocks, vars) {
  const out = [];
  for (const b of blocks) {
    if (b.type === 'heading') out.push(`<h2 style="margin:0 0 12px;font-size:18px;line-height:26px;font-weight:600;color:#18181b">${fillVars(esc(b.text), vars)}</h2>`);
    if (b.type === 'text') out.push(`<p style="margin:0 0 14px">${fillVars(esc(b.text), vars).replace(/\n/g, '<br>')}</p>`);
    if (b.type === 'button') out.push(`<p style="margin:20px 0"><a href="${esc(safeUrl(b.url))}" style="display:inline-block;background:#3C24DB;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">${esc(b.label)}</a></p>`);
    if (b.type === 'image') out.push(`<p style="margin:16px 0"><img src="${esc(safeUrl(b.url))}" alt="${esc(b.alt || '')}" width="524" style="display:block;max-width:100%;height:auto;border:0;border-radius:8px"></p>`);
    if (b.type === 'list') out.push(`<ul style="margin:0 0 14px;padding-left:20px">${b.items.map((i) => `<li style="margin:0 0 6px">${fillVars(esc(i), vars)}</li>`).join('')}</ul>`);
    if (b.type === 'divider') out.push('<hr style="border:none;border-top:1px solid #e4e4e7;margin:22px 0">');
  }
  return out.join('\n');
}

/** Full HTML for one person. footer is the sender's footer (unsubscribe, address), never authored. */
function renderEmail({ layout, blocks, vars, footer }) {
  const l = LAYOUTS[layout];
  if (!l) throw Object.assign(new Error('Unknown layout'), { code: 'unknown_layout' });
  const body = renderBlocks(blocks, vars);
  return l.wrap(body, footer);
}

/** Plain text version of the same message. */
function renderText(blocks, vars, footerText) {
  const lines = [];
  for (const b of blocks) {
    if (b.type === 'heading' || b.type === 'text') lines.push(String(b.text));
    if (b.type === 'button') lines.push(`${b.label}: ${b.url}`);
    if (b.type === 'image') lines.push(`[image] ${b.url}`);
    if (b.type === 'list') b.items.forEach((i) => lines.push(`- ${i}`));
    if (b.type === 'divider') lines.push('----');
  }
  const txt = lines.join('\n\n').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k) => (VARIABLES.includes(k) ? (vars[k] ?? '') : ''));
  return `${txt}\n\n--\n${footerText}`;
}

function listLayouts() {
  return Object.entries(LAYOUTS).map(([key, l]) => ({ key, name: l.name, description: l.description }));
}

module.exports = { LAYOUTS, VARIABLES, BLOCK_TYPES, validateBlocks, renderEmail, renderText, listLayouts, esc, safeUrl };
