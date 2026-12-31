#!/usr/bin/env node
/**
 * Fix @hugeicons/core-free-icons casing bug on Linux CI builds.
 * The package ships files like Grid2X2Icon.js but exports reference
 * Grid2x2Icon.js (lowercase x). This script creates lowercase copies.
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
  // Replace patterns like 2X2 → 2x2, 3X3 → 3x3
  const lower = file.replace(/([0-9])X([0-9])/g, '$1x$2');
  if (lower !== file && !fs.existsSync(path.join(dir, lower))) {
    fs.copyFileSync(path.join(dir, file), path.join(dir, lower));
    created++;
  }
});

if (created > 0) console.log(`Fixed ${created} hugeicons casing files`);
