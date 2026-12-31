// Copies the UI sound effects we use from the uisfx package (CC0 audio, MIT code) into the sites' public folders.
// Only the listed cues are copied: the arcade pack, mp3, about 35 KB in total. Run: node scripts/sfx-sync.cjs
const fs = require('fs');
const path = require('path');

const PACK = 'arcade';
const CUES = ['hover', 'press', 'select', 'open', 'close', 'back', 'copy', 'delete', 'success', 'error', 'complete', 'achievement'];
const SRC = path.join(__dirname, '..', 'node_modules', 'uisfx', 'sounds', PACK);
const DESTS = [
  path.join(__dirname, '..', 'public', 'sfx'),                              // dashboard
  path.join(__dirname, '..', '..', 'lumina', 'public', 'sfx'),              // Lumina
];

for (const dest of DESTS) {
  fs.mkdirSync(dest, { recursive: true });
  let bytes = 0;
  for (const cue of CUES) {
    const from = path.join(SRC, `${cue}.mp3`);
    const to = path.join(dest, `${cue}.mp3`);
    fs.copyFileSync(from, to);
    bytes += fs.statSync(to).size;
  }
  // the player (one module, the same in both sites)
  const libDest = path.join(dest, '..', '..', 'src', 'lib');
  if (fs.existsSync(libDest) && dest.includes('lumina')) fs.copyFileSync(path.join(__dirname, '..', 'src', 'lib', 'sfx.ts'), path.join(libDest, 'sfx.ts'));
  fs.writeFileSync(path.join(dest, 'LICENSE.txt'), 'UI sound effects: uisfx (https://uisfx.com), audio CC0 (LICENSE-AUDIO in the package), code MIT.\n');
  console.log(`${dest}: ${CUES.length} clips, ${(bytes / 1024).toFixed(1)} KB`);
}
