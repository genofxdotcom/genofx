#!/usr/bin/env node
/**
 * Fix @hugeicons/core-free-icons casing bug on Linux CI builds.
 * The package ships files like Grid2X2Icon.js / Grid2X2CheckIcon.js but the
 * barrel exports reference Grid2x2Icon.js / Grid2x2CheckIcon.js (lowercase x).
 * On case-insensitive filesystems (local macOS/Windows) this resolves fine;
 * on Linux CI it fails with "Could not resolve ./Grid2x2CheckIcon.js".
 * This script creates lowercase copies so the imports resolve.
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '../node_modules/@hugeicons/core-free-icons/dist/esm/');
if (!fs.existsSync(dir)) {
  console.log('hugeicons not installed, skipping');
  process.exit(0);
}

let created = 0;
fs.readdirSync(dir).forEach(file => {
  if (!file.endsWith('.js') || file.endsWith('.map')) return;
  // Replace patterns like 2X2 → 2x2, 3X3 → 3x3 (covers Grid2X2Icon, Grid2X2CheckIcon, Grid3X3Icon, ...)
  const lower = file.replace(/([0-9])X([0-9])/g, '$1x$2');
  if (lower !== file && !fs.existsSync(path.join(dir, lower))) {
    fs.copyFileSync(path.join(dir, file), path.join(dir, lower));
    created++;
  }
});

if (created > 0) console.log(`Fixed ${created} hugeicons casing files`);
