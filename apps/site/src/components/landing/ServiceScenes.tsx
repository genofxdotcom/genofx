/**
 * Isometric 2.5D scenes, one per service. Drawn as SVG polygons from a single projection, so they share one
 * perspective and one palette. Each scene is decoration that stands for the service; the text beside it is the copy.
 */
type RGB = [string, string, string]; // top, left face, right face
const TOP: RGB = ["#3a3a42", "#2a2a31", "#1c1c22"];
const PURPLE: RGB = ["#6E1AF4", "#4f12b8", "#3a0c87"];
const RED: RGB = ["#D93A48", "#a82d38", "#7a1f28"];
const LAV: RGB = ["#C3A7FF", "#8f6fd0", "#6d55a6"];

const S = 15, C = Math.cos(Math.PI / 6), SN = 0.5;
const P = (x: number, y: number, z: number): string => `${((x - y) * C * S + 110).toFixed(1)},${((x + y) * SN * S - z * S + 70).toFixed(1)}`;

function box(x: number, y: number, z: number, w: number, d: number, h: number, c: RGB, key: string) {
  const top = [P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)].join(" ");
  const left = [P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)].join(" ");
  const right = [P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)].join(" ");
  return (
    <g key={key}>
      <polygon points={left} fill={c[1]} stroke="#0b0b0e" strokeOpacity="0.5" strokeWidth="0.6" />
      <polygon points={right} fill={c[2]} stroke="#0b0b0e" strokeOpacity="0.5" strokeWidth="0.6" />
      <polygon points={top} fill={c[0]} stroke="#0b0b0e" strokeOpacity="0.5" strokeWidth="0.6" />
    </g>
  );
}

const wrap = (children: React.ReactNode) => (
  <svg viewBox="0 0 220 150" className="h-full w-full" aria-hidden="true">{children}</svg>
);

/** Hosting: stacked containers, one running. */
export function HostingScene() {
  return wrap(<>
    {box(0, 0, 0, 4, 4, 1.4, TOP, "base")}
    {box(0.4, 0.4, 1.4, 3.2, 3.2, 1.4, PURPLE, "app")}
    {box(1, 1, 2.8, 1.2, 1.2, 0.3, RED, "live")}
  </>);
}

/** Functions: three small units, with a request packet. */
export function FunctionsScene() {
  return wrap(<>
    {box(0, 0, 0, 1.6, 1.6, 1.6, LAV, "f1")}
    {box(2.2, 0, 0, 1.6, 1.6, 2.6, PURPLE, "f2")}
    {box(4.4, 0, 0, 1.6, 1.6, 1.2, TOP, "f3")}
    <circle r="2.6" fill="#D93A48">
      <animateMotion dur="2.4s" repeatCount="indefinite" path={`M${P(0.8, 0.8, 3.4)} L${P(5.2, 0.8, 3.4)}`} />
    </circle>
  </>);
}

/** Pages: a flat site slab with a header, published on the edge. */
export function PagesScene() {
  return wrap(<>
    {box(0, 0, 0, 5, 4, 0.3, TOP, "slab")}
    {box(0.3, 0.3, 0.3, 4.4, 0.8, 0.3, PURPLE, "bar")}
    {box(0.3, 1.4, 0.3, 2.0, 2.2, 0.2, LAV, "hero")}
    {box(2.6, 1.4, 0.3, 2.1, 2.2, 0.2, TOP, "text")}
  </>);
}

/** Database: a stack of data disks. */
export function DatabaseScene() {
  return wrap(<>
    {box(0.6, 0.6, 0, 3.2, 3.2, 0.7, TOP, "d1")}
    {box(0.6, 0.6, 0.9, 3.2, 3.2, 0.7, PURPLE, "d2")}
    {box(0.6, 0.6, 1.8, 3.2, 3.2, 0.7, TOP, "d3")}
    {box(0.6, 0.6, 2.7, 3.2, 3.2, 0.5, LAV, "d4")}
  </>);
}

/** Storage: folders on a shelf. */
export function StorageScene() {
  return wrap(<>
    {box(0, 0, 0, 2.2, 3.6, 0.5, TOP, "shelf")}
    {box(0.3, 0.3, 0.5, 1.6, 3, 1.6, LAV, "folder1")}
    {box(2.6, 0.3, 0, 2.2, 3.6, 2.2, PURPLE, "folder2")}
    {box(2.9, 0.6, 2.2, 1.6, 0.4, 0.4, RED, "tab")}
  </>);
}
