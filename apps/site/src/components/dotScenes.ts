/**
 * dotScenes — the seven pictures, drawn as DETAILED illustrations.
 *
 * v6: every scene redrawn as a real drawing — petals not blobs, creases not
 * silhouettes, roots, grain, hinges, halos. The 3D engine shades whatever
 * silhouettes exist, so richer sub-forms = richer normals: every part of a
 * drawing (each petal, each slat, each rootlet) gets its own light response.
 * Colors stay object-true; each distinct tone is its own palette entry.
 */
export type RGB = [number, number, number];
export type Swatch = { c: RGB; a: number };

type Ctx = CanvasRenderingContext2D;
const anchor = (w: number, h: number, fx: number, fy: number, k: number) =>
  ({ tx: w * fx, ty: h * fy, s: Math.min(w, h) / k });

export type SceneDef = { pal: Swatch[]; draw: (c: Ctx, w: number, h: number, fx?: number, fy?: number, k?: number) => void };

export const SCENES: Record<string, SceneDef> = {

  /* ── 1 · THE SEED — a botanical germination study ─────────────────────────
     Split testa with the hilum scar, veined cotyledons, a bent hypocotyl,
     a taproot with lateral rootlets, soil crumbs and a pebble. */
  seed: {
    pal: [
      { c: [0, 0, 0], a: 0 },
      { c: [122, 74, 43], a: 0.95 },   // 1 testa (seed coat)
      { c: [168, 116, 63], a: 0.85 }, // 2 testa highlight
      { c: [88, 56, 32], a: 0.95 },   // 3 testa split crack + hilum
      { c: [111, 143, 58], a: 0.9 },  // 4 hypocotyl (stem)
      { c: [63, 174, 90], a: 0.95 },  // 5 cotyledon right (lit)
      { c: [46, 143, 78], a: 0.9 },   // 6 cotyledon left (younger)
      { c: [34, 110, 58], a: 0.85 },  // 7 leaf veins
      { c: [140, 108, 70], a: 0.9 },  // 8 taproot + rootlets
      { c: [90, 61, 41], a: 0.9 },    // 9 soil crumbs
      { c: [64, 60, 56], a: 0.9 },    // 10 pebble
      { c: [107, 74, 48], a: 0.28 },  // 11 ground shadow
    ],
    draw: (c, w, h, fx = 0.5, fy = 0.52, k = 300) => {
      const { tx, ty, s } = anchor(w, h, fx, fy, k);
      c.save(); c.translate(tx, ty); c.scale(s, s);
      // ground shadow
      c.fillStyle = 'rgb(107,74,48)'; c.globalAlpha = 0.5;
      c.beginPath(); c.ellipse(6, 100, 64, 11, 0, Math.PI, 0); c.fill();
      c.globalAlpha = 1;
      // soil crumbs + a pebble the seed leans against
      c.fillStyle = 'rgb(90,61,41)';
      for (const [x, y, r] of [[-46, 102, 4.5], [30, 105, 3.6], [52, 98, 2.8], [-26, 108, 2.4]] as const) {
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = 'rgb(64,60,56)';
      c.beginPath(); c.ellipse(-62, 98, 7, 5, 0.3, 0, Math.PI * 2); c.fill();
      // the taproot — main root forking into rootlets
      c.strokeStyle = 'rgb(140,108,70)'; c.lineWidth = 3.2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-4, 92); c.quadraticCurveTo(-10, 110, -4, 128); c.stroke();
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(-7, 106); c.quadraticCurveTo(-18, 114, -24, 122); c.stroke();
      c.beginPath(); c.moveTo(-6, 116); c.quadraticCurveTo(4, 124, 10, 130); c.stroke();
      // root hairs (tiny strokes)
      c.lineWidth = 1;
      for (const [x1, y1, x2, y2] of [[-4, 92, -9, 96], [-4, 92, 1, 96], [-5, 100, -11, 101], [-5, 100, 2, 102]] as const) {
        c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      }
      // the testa — tilted almond, with a split along its top edge
      c.fillStyle = 'rgb(122,74,43)';
      c.beginPath(); c.ellipse(0, 72, 26, 40, -0.35, 0, Math.PI * 2); c.fill();
      // the split where the shoot escaped
      c.strokeStyle = 'rgb(88,56,32)'; c.lineWidth = 3.5;
      c.beginPath(); c.moveTo(-12, 44); c.quadraticCurveTo(-4, 36, 6, 40); c.stroke();
      // hilum — the attachment scar
      c.fillStyle = 'rgb(88,56,32)';
      c.beginPath(); c.ellipse(12, 96, 4.5, 3, 0.4, 0, Math.PI * 2); c.fill();
      // testa highlight (light enters from the left)
      c.fillStyle = 'rgb(168,116,63)';
      c.beginPath(); c.ellipse(-8, 62, 13, 22, -0.35, 0, Math.PI * 2); c.fill();
      // the hypocotyl — arched neck like a question mark (epigeal germination)
      c.strokeStyle = 'rgb(111,143,58)'; c.lineWidth = 7.5; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-4, 40); c.quadraticCurveTo(-20, 6, -6, -34); c.quadraticCurveTo(2, -50, 10, -58); c.stroke();
      // cotyledon RIGHT — the elder, broad with a midrib and lateral veins
      c.fillStyle = 'rgb(63,174,90)';
      c.beginPath();
      c.moveTo(6, -56);
      c.quadraticCurveTo(52, -92, 74, -50);
      c.quadraticCurveTo(58, -32, 36, -34);
      c.quadraticCurveTo(20, -38, 6, -56);
      c.fill();
      c.strokeStyle = 'rgb(34,110,58)'; c.lineWidth = 1.8;
      c.beginPath(); c.moveTo(8, -58); c.quadraticCurveTo(40, -66, 70, -50); c.stroke();     // midrib
      for (const [x1, y1, x2, y2] of [[22, -60, 18, -72], [34, -62, 32, -76], [46, -62, 48, -74], [58, -58, 62, -68]] as const) {
        c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();                       // lateral veins
      }
      // cotyledon LEFT — younger, smaller, still furled (slightly different green)
      c.fillStyle = 'rgb(46,143,78)';
      c.beginPath();
      c.moveTo(2, -40);
      c.quadraticCurveTo(-42, -70, -60, -36);
      c.quadraticCurveTo(-44, -20, -22, -24);
      c.quadraticCurveTo(-8, -28, 2, -40);
      c.fill();
      c.strokeStyle = 'rgb(34,110,58)';
      c.beginPath(); c.moveTo(0, -42); c.quadraticCurveTo(-30, -48, -56, -36); c.stroke();
      c.beginPath(); c.moveTo(-16, -44); c.lineTo(-20, -56); c.stroke();
      c.restore();
    },
  },

  /* ── 2 · THE KITE — a sled kite with stitched panels and a bridle ──────── */
  kite: {
    pal: [
      { c: [0, 0, 0], a: 0 },
      { c: [232, 163, 61], a: 0.95 },   // 1 sail paper (lit)
      { c: [198, 136, 48], a: 0.92 },   // 2 shaded facet panel
      { c: [181, 118, 44], a: 0.9 },    // 3 spars
      { c: [243, 200, 130], a: 0.9 },   // 4 corner reinforcements
      { c: [217, 123, 79], a: 0.9 },    // 5 tail bows
      { c: [207, 195, 168], a: 0.55 },  // 6 string + bridle
    ],
    draw: (c, w, h, fx = 0.5, fy = 0.5, k = 300) => {
      const { tx, ty, s } = anchor(w, h, fx, fy, k);
      c.save(); c.translate(tx, ty); c.scale(s, s);
      // sail — diamond, one shaded facet panel
      c.fillStyle = 'rgb(232,163,61)';
      c.beginPath(); c.moveTo(0, -66); c.lineTo(40, 0); c.lineTo(0, 58); c.lineTo(-40, 0); c.closePath(); c.fill();
      c.fillStyle = 'rgb(198,136,48)';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(-40, 0); c.lineTo(0, 58); c.closePath(); c.fill();
      // stitched seams — the sail is sewn from panels
      c.strokeStyle = 'rgb(181,118,44)'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(-20, -33); c.lineTo(20, 33); c.stroke();
      c.beginPath(); c.moveTo(20, -33); c.lineTo(-20, 33); c.stroke();
      // spars
      c.lineWidth = 4; c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, -66); c.lineTo(0, 58); c.stroke();
      c.beginPath(); c.moveTo(-40, 0); c.lineTo(40, 0); c.stroke();
      // spar end caps
      c.fillStyle = 'rgb(181,118,44)';
      for (const [x, y] of [[0, -66], [40, 0], [-40, 0], [0, 58]] as const) {
        c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.fill();
      }
      // corner reinforcements (dart patches)
      c.fillStyle = 'rgb(243,200,130)';
      for (const [x, y] of [[0, -66], [40, 0], [-40, 0], [0, 58]] as const) {
        c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.stroke();
        c.fill();
      }
      // bridle — two lines converging to the tow point
      c.strokeStyle = 'rgb(207,195,168)'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(-40, 0); c.lineTo(-8, 68); c.stroke();
      c.beginPath(); c.moveTo(0, 58); c.lineTo(-8, 68); c.stroke();
      // tow point knot
      c.fillStyle = 'rgb(207,195,168)';
      c.beginPath(); c.arc(-8, 68, 2.6, 0, Math.PI * 2); c.fill();
      // the flying line — taut to an unseen hand
      c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(-8, 68); c.quadraticCurveTo(-80, 126, -168, 96); c.stroke();
      // tail — a proper tail with graduated bows
      c.fillStyle = 'rgb(217,123,79)';
      let bx = 8, by = 78, r = 8;
      for (let i = 0; i < 4; i++) {
        c.beginPath(); c.moveTo(bx, by - r); c.lineTo(bx + r, by + r * 0.6); c.lineTo(bx - r, by + r * 0.6); c.closePath(); c.fill();
        bx -= 9; by += 15; r -= 1.4;
      }
      c.restore();
    },
  },

  /* ── 3 · THE PAPER BOAT — origami with real creases and a reflection ──── */
  paperBoat: {
    pal: [
      { c: [0, 0, 0], a: 0 },
      { c: [233, 226, 208], a: 0.95 },  // 1 hull paper (lit)
      { c: [217, 208, 186], a: 0.88 },  // 2 sail fold
      { c: [196, 186, 160], a: 0.9 },   // 3 crease shading
      { c: [176, 166, 142], a: 0.9 },   // 4 waterline band
      { c: [248, 244, 234], a: 0.95 },  // 5 pennant flag
      { c: [63, 111, 174], a: 0.55 },  // 6 water rings
      { c: [40, 78, 128], a: 0.4 },     // 7 reflection (beneath the hull)
    ],
    draw: (c, w, h, fx = 0.5, fy = 0.46, k = 300) => {
      const { tx, ty, s } = anchor(w, h, fx, fy, k);
      c.save(); c.translate(tx, ty); c.scale(s, s);
      // hull with fold creases (origami: two diagonal valley folds)
      c.fillStyle = 'rgb(233,226,208)';
      c.beginPath(); c.moveTo(-66, 10); c.lineTo(66, 10); c.lineTo(42, 40); c.lineTo(-42, 40); c.closePath(); c.fill();
      c.strokeStyle = 'rgb(196,186,160)'; c.lineWidth = 1.8;
      c.beginPath(); c.moveTo(-40, 12); c.lineTo(-18, 40); c.stroke();      // left valley fold
      c.beginPath(); c.moveTo(40, 12); c.lineTo(18, 40); c.stroke();        // right valley fold
      c.beginPath(); c.moveTo(-66, 10); c.lineTo(66, 10); c.stroke();       // gunwale crease
      // waterline shadow band
      c.fillStyle = 'rgb(176,166,142)';
      c.beginPath(); c.moveTo(-42, 28); c.lineTo(42, 28); c.lineTo(42, 40); c.lineTo(-42, 40); c.closePath(); c.fill();
      // sail — the center peak, with its own crease
      c.fillStyle = 'rgb(217,208,186)';
      c.beginPath(); c.moveTo(0, -56); c.lineTo(66, 10); c.lineTo(-66, 10); c.closePath(); c.fill();
      c.strokeStyle = 'rgb(196,186,160)';
      c.beginPath(); c.moveTo(0, -56); c.lineTo(0, 10); c.stroke();         // the fold that makes the peak
      // pennant on the peak
      c.fillStyle = 'rgb(248,244,234)';
      c.beginPath(); c.moveTo(0, -56); c.lineTo(16, -62); c.lineTo(2, -68); c.closePath(); c.fill();
      c.strokeStyle = 'rgb(196,186,160)'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(0, -56); c.lineTo(0, -68); c.stroke();
      // reflection — inverted dim hull beneath the waterline
      c.fillStyle = 'rgb(40,78,128)'; c.globalAlpha = 0.8;
      c.beginPath(); c.moveTo(-36, 44); c.lineTo(36, 44); c.lineTo(22, 58); c.lineTo(-22, 58); c.closePath(); c.fill();
      c.globalAlpha = 1;
      // water rings — three arcs, the boat is moving
      c.strokeStyle = 'rgb(63,111,174)';
      c.lineWidth = 3; c.globalAlpha = 0.8;
      c.beginPath(); c.ellipse(0, 46, 72, 12, 0, 0.15, Math.PI - 0.15); c.stroke();
      c.globalAlpha = 0.5;
      c.beginPath(); c.ellipse(6, 52, 98, 16, 0, 0.2, Math.PI - 0.2); c.stroke();
      c.globalAlpha = 0.28;
      c.beginPath(); c.ellipse(12, 58, 124, 20, 0, 0.25, Math.PI - 0.25); c.stroke();
      c.globalAlpha = 1;
      c.restore();
    },
  },

  /* ── 4 · THE CONSTELLATION — a sky being drawn, with dust and a flare ──── */
  constellation: {
    pal: [
      { c: [0, 0, 0], a: 0 },
      { c: [242, 212, 122], a: 0.95 },  // 1 stars
      { c: [255, 233, 168], a: 1 },     // 2 the bright star
      { c: [201, 169, 78], a: 0.45 },   // 3 connected lines
      { c: [160, 130, 70], a: 0.3 },    // 4 dotted continuation (not yet drawn)
      { c: [150, 120, 60], a: 0.3 },     // 5 halo fog
      { c: [255, 245, 215], a: 0.9 },   // 6 shooting star + flare
    ],
    draw: (c, w, h, fx = 0.5, fy = 0.5, k = 300) => {
      const { tx, ty, s } = anchor(w, h, fx, fy, k);
      c.save(); c.translate(tx, ty); c.scale(s, s);
      const stars: [number, number, number][] = [
        [-78, -52, 6.5], [-14, -92, 5.5], [52, -38, 7.5], [96, 18, 4.5],
        [8, 6, 4], [-54, 38, 5.5], [44, 84, 4.5], [-112, 6, 4], [-30, -20, 3], [74, -70, 3.5],
      ];
      // halo fog around each star
      c.fillStyle = 'rgb(150,120,60)';
      for (const [x, y, r] of stars) { c.beginPath(); c.arc(x, y, r * 2.1, 0, Math.PI * 2); c.fill(); }
      // the drawn edges — solid
      c.strokeStyle = 'rgb(201,169,78)'; c.lineWidth = 2; c.globalAlpha = 0.8;
      const solid: [number, number][] = [[0, 1], [1, 2], [2, 4], [4, 3], [4, 5]];
      for (const [a, b] of solid) {
        c.beginPath(); c.moveTo(stars[a][0], stars[a][1]); c.lineTo(stars[b][0], stars[b][1]); c.stroke();
      }
      // the NOT-yet-drawn edges — dotted, fainter (the sky is mid-invention)
      c.strokeStyle = 'rgb(160,130,70)'; c.setLineDash([1.5, 7]); c.globalAlpha = 0.75;
      const pending: [number, number][] = [[4, 6], [2, 6], [5, 9], [0, 8], [2, 9]];
      for (const [a, b] of pending) {
        c.beginPath(); c.moveTo(stars[a][0], stars[a][1]); c.lineTo(stars[b][0], stars[b][1]); c.stroke();
      }
      c.setLineDash([]); c.globalAlpha = 1;
      // the stars
      c.fillStyle = 'rgb(242,212,122)';
      for (const [x, y, r] of stars) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
      // the star about to connect — bright core + diffraction spikes
      const bx = 52, by = -38;
      c.fillStyle = 'rgb(255,233,168)';
      c.beginPath(); c.arc(bx, by, 10.5, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgb(255,245,215)'; c.lineWidth = 2.2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(bx - 24, by); c.lineTo(bx + 24, by); c.moveTo(bx, by - 24); c.lineTo(bx, by + 24); c.stroke();
      c.beginPath(); c.moveTo(bx - 13, by - 13); c.lineTo(bx + 13, by + 13); c.moveTo(bx + 13, by - 13); c.lineTo(bx - 13, by + 13); c.stroke();
      // a shooting star passing through — small, with a trail
      c.strokeStyle = 'rgb(255,245,215)'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(-70, -96); c.lineTo(-52, -100); c.stroke();
      c.fillStyle = 'rgb(255,245,215)';
      c.beginPath(); c.arc(-48, -101, 2.6, 0, Math.PI * 2); c.fill();
      c.restore();
    },
  },

  /* ── 5 · THE THERMOMETER GARDEN — real flowers, not balls on sticks ───── */
  thermoGarden: {
    pal: [
      { c: [0, 0, 0], a: 0 },
      { c: [154, 160, 166], a: 0.7 },   // 1 ruler face
      { c: [112, 118, 124], a: 0.9 },   // 2 ruler side
      { c: [93, 140, 63], a: 0.9 },     // 3 stems
      { c: [63, 142, 90], a: 0.85 },    // 4 stem leaves
      { c: [224, 82, 82], a: 0.95 },    // 5 petals red
      { c: [234, 183, 59], a: 0.95 },   // 6 petals yellow
      { c: [212, 122, 181], a: 0.95 },  // 7 petals pink
      { c: [66, 42, 30], a: 0.95 },     // 8 flower centers
      { c: [90, 61, 41], a: 0.9 },      // 9 soil line
    ],
    draw: (c, w, h, fx = 0.5, fy = 0.52, k = 300) => {
      const { tx, ty, s } = anchor(w, h, fx, fy, k);
      c.save(); c.translate(tx, ty); c.scale(s, s);
      // soil line with grass tufts
      c.strokeStyle = 'rgb(90,61,41)'; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-70, 84); c.lineTo(70, 84); c.stroke();
      c.lineWidth = 1.6;
      for (const gx of [-58, -40, 22, 40, 62]) {
        c.beginPath(); c.moveTo(gx, 84); c.lineTo(gx - 2, 76); c.stroke();
        c.beginPath(); c.moveTo(gx, 84); c.lineTo(gx + 3, 77); c.stroke();
      }
      // the ruler — face, side thickness, hanging hole, ticks
      c.fillStyle = 'rgb(154,160,166)'; c.fillRect(-88, -94, 10, 178);
      c.fillStyle = 'rgb(112,118,124)'; c.fillRect(-78, -94, 4, 178);
      c.fillStyle = 'rgb(10,10,14)';
      c.beginPath(); c.arc(-83, -86, 2.8, 0, Math.PI * 2); c.fill();   // hanging hole
      c.strokeStyle = 'rgb(60,64,68)'; c.lineWidth = 1.4;
      for (let y = -78; y <= 74; y += 19) {
        c.beginPath(); c.moveTo(-88, y); c.lineTo(-80, y); c.stroke();  // ticks
      }
      // helper: a five-petal flower
      const flower = (x: number, y: number, petal: string, r: number) => {
        c.fillStyle = petal;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          c.beginPath();
          c.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.62, r * 0.42, a, 0, Math.PI * 2);
          c.fill();
        }
        c.fillStyle = 'rgb(66,42,30)';
        c.beginPath(); c.arc(x, y, r * 0.42, 0, Math.PI * 2); c.fill();
      };
      // stem 1 — S-curve, thorn node, leaf, red flower
      c.strokeStyle = 'rgb(93,140,63)'; c.lineWidth = 4.6; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-34, 84); c.bezierCurveTo(-40, 40, -20, 10, -28, -18); c.stroke();
      c.fillStyle = 'rgb(63,142,90)';
      c.beginPath(); c.ellipse(-40, 34, 9, 4, 0.7, 0, Math.PI * 2); c.fill();
      flower(-28, -24, 'rgb(224,82,82)', 10);
      // stem 2 — taller, yellow
      c.beginPath(); c.moveTo(12, 84); c.bezierCurveTo(22, 30, 2, -6, 12, -46); c.stroke();
      c.beginPath(); c.ellipse(20, 22, 9, 4, -0.6, 0, Math.PI * 2); c.fill();
      flower(12, -52, 'rgb(234,183,59)', 11);
      // stem 3 — the small one, pink
      c.beginPath(); c.moveTo(52, 84); c.bezierCurveTo(58, 60, 46, 44, 52, 26); c.stroke();
      c.beginPath(); c.ellipse(58, 62, 7, 3.4, 0.6, 0, Math.PI * 2); c.fill();
      flower(52, 18, 'rgb(212,122,181)', 7.5);
      c.restore();
    },
  },

  /* ── 6 · THE OPEN GATE — timber, slats, hinges, stone path ────────────── */
  openGate: {
    pal: [
      { c: [0, 0, 0], a: 0 },
      { c: [138, 107, 74], a: 0.95 },  // 1 posts (lit face)
      { c: [112, 86, 58], a: 0.85 },   // 2 posts (side shade)
      { c: [160, 128, 90], a: 0.9 },    // 3 end-caps + lintel top
      { c: [96, 72, 48], a: 0.9 },      // 4 lintel underside
      { c: [124, 96, 66], a: 0.9 },     // 5 gate slats
      { c: [80, 62, 44], a: 0.9 },      // 6 iron hinges
      { c: [201, 178, 122], a: 0.5 },   // 7 sandy path
      { c: [128, 122, 112], a: 0.85 },  // 8 path stones
    ],
    draw: (c, w, h, fx = 0.5, fy = 0.5, k = 300) => {
      const { tx, ty, s } = anchor(w, h, fx, fy, k);
      c.save(); c.translate(tx, ty); c.scale(s, s);
      // posts — lit face + shaded side + grain strokes
      c.fillStyle = 'rgb(138,107,74)'; c.fillRect(-52, -74, 12, 156);
      c.fillStyle = 'rgb(112,86,58)'; c.fillRect(-40, -74, 5, 156);
      c.fillStyle = 'rgb(138,107,74)'; c.fillRect(34, -74, 12, 156);
      c.fillStyle = 'rgb(112,86,58)'; c.fillRect(46, -74, 5, 156);
      c.strokeStyle = 'rgb(96,72,48)'; c.lineWidth = 1;
      for (const px of [-49, 40]) {
        for (let y = -60; y < 70; y += 16) {
          c.beginPath(); c.moveTo(px, y); c.quadraticCurveTo(px + 2, y + 7, px - 1, y + 14); c.stroke();
        }
      }
      // finials — ball caps on both posts
      c.fillStyle = 'rgb(160,128,90)';
      c.beginPath(); c.arc(-46, -80, 6, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(40, -80, 6, 0, Math.PI * 2); c.fill();
      // lintel with underside shadow
      c.fillStyle = 'rgb(160,128,90)'; c.fillRect(-60, -92, 108, 11);
      c.fillStyle = 'rgb(96,72,48)'; c.fillRect(-60, -81, 108, 4);
      // gate leaf — vertical slats between the posts (light passes through the gaps)
      c.fillStyle = 'rgb(124,96,66)';
      for (const gx of [-28, -12, 4, 20]) c.fillRect(gx, -58, 7, 116);
      // diagonal brace across the slats
      c.save(); c.beginPath(); c.rect(-32, -58, 64, 116); c.clip();
      c.strokeStyle = 'rgb(112,86,58)'; c.lineWidth = 6;
      c.beginPath(); c.moveTo(-30, 56); c.lineTo(30, -56); c.stroke();
      c.restore();
      // iron hinges on the right post
      c.strokeStyle = 'rgb(80,62,44)'; c.lineWidth = 3.4;
      c.beginPath(); c.arc(33, -34, 5, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.arc(33, 40, 5, 0, Math.PI * 2); c.stroke();
      // the path — dotted centerline + stepping stones
      c.strokeStyle = 'rgb(201,178,122)'; c.lineWidth = 3.6; c.setLineDash([2, 13]); c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, 82); c.quadraticCurveTo(-7, 10, 0, -60); c.stroke();
      c.setLineDash([]);
      c.fillStyle = 'rgb(128,122,112)';
      for (const [sx, sy, sr] of [[-26, 70, 5], [18, 46, 4.2], [-14, 20, 4.6], [12, -6, 3.8], [-8, -34, 3.2]] as const) {
        c.beginPath(); c.ellipse(sx, sy, sr, sr * 0.72, 0.2, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    },
  },

  /* ── 7 · THE METRONOME — the mechanism, not a triangle ─────────────────── */
  metronome: {
    pal: [
      { c: [0, 0, 0], a: 0 },
      { c: [122, 74, 58], a: 0.95 },   // 1 walnut body (lit)
      { c: [88, 52, 40], a: 0.95 },    // 2 body side shade
      { c: [52, 30, 24], a: 0.95 },    // 3 pendulum cavity
      { c: [233, 219, 195], a: 0.95 },  // 4 scale plate
      { c: [217, 178, 95], a: 0.95 },  // 5 brass arm
      { c: [181, 137, 58], a: 0.95 },  // 6 bronze weight
      { c: [60, 36, 28], a: 0.9 },     // 7 base plate
    ],
    draw: (c, w, h, fx = 0.5, fy = 0.52, k = 300) => {
      const { tx, ty, s } = anchor(w, h, fx, fy, k);
      c.save(); c.translate(tx, ty); c.scale(s, s);
      // base plate + feet
      c.fillStyle = 'rgb(60,36,28)';
      c.fillRect(-42, 82, 84, 9);
      c.fillRect(-42, 91, 10, 4); c.fillRect(32, 91, 10, 4);
      // body — lit face + shaded right side
      c.fillStyle = 'rgb(122,74,58)';
      c.beginPath(); c.moveTo(-36, 82); c.lineTo(-17, -76); c.lineTo(13, -76); c.lineTo(38, 82); c.closePath(); c.fill();
      c.fillStyle = 'rgb(88,52,40)';
      c.beginPath(); c.moveTo(19, 82); c.lineTo(13, -76); c.lineTo(38, 82); c.closePath(); c.fill();
      // wood grain bands
      c.strokeStyle = 'rgb(88,52,40)'; c.lineWidth = 1.2;
      for (const gy of [-50, -22, 8, 40]) {
        c.beginPath(); c.moveTo(-32 + (gy + 76) * 0.12, gy); c.lineTo(26 - (gy + 76) * 0.12, gy); c.stroke();
      }
      // pendulum cavity — dark slot with lit inner edge
      c.fillStyle = 'rgb(52,30,24)';
      c.beginPath(); c.moveTo(-22, 66); c.lineTo(-11, -56); c.lineTo(9, -56); c.lineTo(21, 66); c.closePath(); c.fill();
      // scale plate — the tempo strip visible in the cavity
      c.fillStyle = 'rgb(233,219,195)';
      c.fillRect(-8, -30, 16, 84);
      c.strokeStyle = 'rgb(52,30,24)'; c.lineWidth = 1.4;
      for (let y = -22; y <= 46; y += 11) {
        c.beginPath(); c.moveTo(-6, y); c.lineTo(6, y); c.stroke();
      }
      // brass arm — mid-swing, exiting the cavity
      c.strokeStyle = 'rgb(217,178,95)'; c.lineWidth = 5.6; c.lineCap = 'round';
      c.beginPath(); c.moveTo(2, 44); c.lineTo(56, -66); c.stroke();
      // the sliding bronze weight
      c.fillStyle = 'rgb(181,137,58)';
      c.beginPath(); c.arc(38, -30, 9.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgb(122,90,40)';
      c.beginPath(); c.arc(38, -30, 3.4, 0, Math.PI * 2); c.fill();
      // pivot
      c.fillStyle = 'rgb(217,178,95)';
      c.beginPath(); c.arc(2, 44, 5, 0, Math.PI * 2); c.fill();
      c.restore();
    },
  },
};
