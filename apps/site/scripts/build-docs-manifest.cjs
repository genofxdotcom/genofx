#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const DOCS_DIR = path.join(__dirname, '..', 'docs');
const MANIFEST_PATH = path.join(__dirname, '..', 'src', 'lib', 'docsManifest.json');
const SIDEBAR_CONFIG = path.join(DOCS_DIR, 'sidebar-config.json');

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return { metadata: {}, body: content };
  const raw = match[1];
  const metadata = {};
  raw.split(/\r?\n/).forEach(line => {
    const m = line.match(/^(\w+):\s*(.+)/);
    if (!m) return;
    let value = m[2].trim();
    if (typeof value === 'string' && value.startsWith('[') && value.endsWith(']')) {
      try { value = JSON.parse(value.replace(/'/g, '"')); } catch {}
    } else if (typeof value === 'string' && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    metadata[m[1]] = value;
  });
  return { metadata, body: content.slice(match[0].length).trim() };
}

const sidebarConfig = JSON.parse(fs.readFileSync(SIDEBAR_CONFIG, 'utf8'));
const icons = { 'Getting Started': 'Rocket', 'Software': 'Monitor', 'Web Apps': 'Globe', 'Guides': 'BookOpen', 'Billing': 'CreditCard', 'Resources': 'FileText', 'Legal': 'Shield', 'Tutorials': 'Lightbulb' };

const categories = sidebarConfig.categories.map(cat => ({
  id: cat.items[0]?.path.split('/')[0] || cat.name.toLowerCase().replace(/\s+/g, '-'),
  name: cat.name,
  icon: icons[cat.name] || 'FileText',
  order: cat.order - 1,
}));

const articles = [];
sidebarConfig.categories.forEach(cat => {
  cat.items.forEach(item => {
    const mdPath = path.join(DOCS_DIR, item.path + '.md');
    if (!fs.existsSync(mdPath)) { console.warn('  missing:', item.path); return; }
    const raw = fs.readFileSync(mdPath, 'utf8');
    const { metadata } = parseFrontmatter(raw);
    const categoryId = item.path.split('/')[0];
    const slug = item.path.split('/').pop();
    articles.push({
      id: slug,
      title: metadata.title || item.title,
      seoTitle: metadata.title ? metadata.title + ' | GenofX Docs' : undefined,
      seoDescription: metadata.description || undefined,
      seoKeywords: Array.isArray(metadata.keywords) ? metadata.keywords : undefined,
      excerpt: metadata.description || '',
      category: categoryId,
      customIcon: null,
      order: item.order - 1,
      updatedAt: 'July 5, 2026',
      content: raw.replace(/^---[\s\S]*?---\r?\n?/, '').trim(),
      mdxPath: 'docs/' + item.path + '.md',
      noindex: false,
    });
  });
});

fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ categories, articles }, null, 2));
console.log('Done:', categories.length, 'categories,', articles.length, 'articles');
