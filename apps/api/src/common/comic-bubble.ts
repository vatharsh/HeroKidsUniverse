/**
 * Comic bubble shapes, as SVG path data in pixels — one design everywhere bubbles appear (story reader,
 * home sample, and on the server: video frames and the printed book. A copy of apps/web/src/lib/comic-bubble.ts —
 * keep the two in step).
 *
 * Speech: a soft "pillow" (rounded, gently bowed edges) with a curved tail that flows out of the outline.
 * Thinking: a scalloped cloud with a trail of little bubbles toward the thinker.
 * Draw order for the joined look: shadow → outlines (body + tail) → fills (body + tail) → shine marks.
 */

export interface Pt { x: number; y: number }

/** Corner roundness: soft and generous, like a hand-inked comic bubble. */
function cornerR(w: number, h: number): number {
  return Math.min(h * 0.5, w * 0.35);
}

/** Rounded rectangle with gently bowed edges, w × h. */
export function pillowPath(w: number, h: number): string {
  const r = cornerR(w, h);
  const b = Math.min(6, h * 0.08);
  const side = h - 2 * r > 12; // room for a bowed side between the corners?
  const k = r * 0.448; // round (circle-like) corners
  return [
    `M ${r} 0`,
    `C ${w * 0.35} ${-b} ${w * 0.65} ${-b} ${w - r} 0`,
    `C ${w - k} 0 ${w} ${k} ${w} ${r}`,
    side ? `C ${w + b * 0.4} ${h * 0.42} ${w + b * 0.4} ${h * 0.58} ${w} ${h - r}` : `L ${w} ${h - r}`,
    `C ${w} ${h - k} ${w - k} ${h} ${w - r} ${h}`,
    `C ${w * 0.65} ${h + b} ${w * 0.35} ${h + b} ${r} ${h}`,
    `C ${k} ${h} 0 ${h - k} 0 ${h - r}`,
    side ? `C ${-b * 0.4} ${h * 0.58} ${-b * 0.4} ${h * 0.42} 0 ${r}` : `L 0 ${r}`,
    `C 0 ${k} ${k} 0 ${r} 0 Z`,
  ].join(" ");
}

/** The little curved shine marks inside the pillow (top-right and bottom-left). */
export function shinePath(w: number, h: number): string {
  const r = cornerR(w, h);
  return [
    `M ${w - r * 1.7} ${5} Q ${w - 7} ${4} ${w - 6} ${r * 0.95}`,
    `M ${6} ${h - r * 0.95} Q ${7} ${h - 4} ${r * 1.7} ${h - 5}`,
  ].join(" ");
}

/** Where a tail leaves the bubble: the point on its edge facing the tip, kept clear of the corners. */
export function tailBase(w: number, h: number, tip: Pt): Pt {
  const cx = w / 2, cy = h / 2;
  const dx = tip.x - cx, dy = tip.y - cy;
  const r = cornerR(w, h);
  if (Math.abs(dx) * h > Math.abs(dy) * w) {
    return { x: dx > 0 ? w - 2 : 2, y: Math.min(h - r * 0.7, Math.max(r * 0.7, tip.y)) };
  }
  return { x: Math.min(w - r, Math.max(r, tip.x)), y: dy > 0 ? h - 2 : 2 };
}

/** A tapering tail from the bubble edge to the tip, with a slight comic curl. */
export function tailPath(w: number, h: number, tip: Pt): string {
  const s = tailBase(w, h, tip);
  const len = Math.hypot(tip.x - s.x, tip.y - s.y) || 1;
  const ux = (tip.x - s.x) / len, uy = (tip.y - s.y) / len;
  const nx = -uy, ny = ux;
  const half = Math.min(24, Math.max(11, Math.min(w, h) * 0.26));
  // Start a little inside the body so the fill covers the join; curl the two sides the same way.
  const a = { x: s.x - ux * 6 + nx * half, y: s.y - uy * 6 + ny * half };
  const b = { x: s.x - ux * 6 - nx * half, y: s.y - uy * 6 - ny * half };
  const curl = Math.min(14, len * 0.22);
  // Stays broad for the first part, then sweeps to the point (one side curves more: the comic "flick").
  const c1 = { x: s.x + (tip.x - s.x) * 0.42 + nx * (half * 0.75 + curl), y: s.y + (tip.y - s.y) * 0.42 + ny * (half * 0.75 + curl) };
  const c2 = { x: s.x + (tip.x - s.x) * 0.42 - nx * (half * 0.35) + nx * curl * 0.5, y: s.y + (tip.y - s.y) * 0.42 - ny * (half * 0.35) + ny * curl * 0.5 };
  return `M ${a.x} ${a.y} Q ${c1.x} ${c1.y} ${tip.x} ${tip.y} Q ${c2.x} ${c2.y} ${b.x} ${b.y} Z`;
}

/** A scalloped cloud filling w × h. */
export function cloudPath(w: number, h: number): string {
  const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
  const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
  const n = Math.max(7, Math.min(12, Math.round(perimeter / 62)));
  const pts: Pt[] = Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { x: cx + rx * 0.9 * Math.cos(t), y: cy + ry * 0.86 * Math.sin(t) };
  });
  const parts = [`M ${pts[0].x} ${pts[0].y}`];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % n];
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    const dx = q.x - p.x, dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    // Push the middle of each chord outward (away from the centre) to make a round bump.
    let nx = dy / len, ny = -dx / len;
    if (nx * (mx - cx) + ny * (my - cy) < 0) { nx = -nx; ny = -ny; }
    const bump = len * 0.55;
    parts.push(`Q ${mx + nx * bump} ${my + ny * bump} ${q.x} ${q.y}`);
  });
  return parts.join(" ") + " Z";
}

/** The trail of little thought bubbles from the cloud toward the tip: [cx, cy, rx, ry][]. */
export function thoughtTrail(w: number, h: number, tip: Pt): Array<[number, number, number, number]> {
  const s = tailBase(w, h, tip);
  return [[0.4, 13, 10], [0.78, 7.5, 6]].map(([t, rx, ry]) => [s.x + (tip.x - s.x) * t, s.y + (tip.y - s.y) * t, rx, ry]);
}

/** A default tail tip for bubbles placed in a corner (no speaker position): below or above, near a side. */
export function cornerTip(w: number, h: number, up: boolean, right: boolean): Pt {
  return { x: right ? w - 26 : 26, y: up ? -22 : h + 22 };
}
