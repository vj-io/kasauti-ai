// The touchstone: one streak per observation, in board order. Every streak starts as gold, because that is how
// an agent holds its memory. The acid test runs across once and leaves each streak in the shape of its verdict.
import type { Verdict } from "@kasauti/core";

export interface Streak { index: number; verdict: Verdict }

const DURATION = 1700, FEATHER = 0.14, PAD = 16, LEAN = 0.05;
const COLOUR: Partial<Record<Verdict, string>> = { grounded: "--stone-grounded", "misattributed?": "--stone-refuted", ungrounded: "--stone-refuted" };
const NOTABLE = new Set<Verdict>(["ungrounded", "misattributed?", "unanchored"]);

/** Fixed pseudo-random number in [0, 1) for a streak, so that every drawing of a board is the same. */
const jitter = (i: number, salt: number): number => {
  let x = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca77);
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return ((x ^ (x >>> 15)) >>> 0) / 2 ** 32;
};

export function mountSlab(canvas: HTMLCanvasElement, streaks: Streak[], onPoint: (s: Streak, open: boolean) => void): void {
  const n = streaks.length, pen = canvas.getContext("2d");
  if (!n || !pen) { canvas.hidden = true; return; }
  let perRow = 1, pitch = 1, rowHeight = 1, width = 0, progress = 0, at = -1;

  function layout() {
    width = canvas.clientWidth;
    const inner = width - 2 * PAD;
    // ponytail: past about 10,000 observations streaks get thinner and the slab taller. Bin them if boards grow that large.
    const least = n > 8000 ? 1.2 : 2.4;
    const rows = Math.ceil(n / Math.floor(inner / least));
    perRow = Math.ceil(n / rows);
    pitch = Math.min(inner / perRow, 14);
    rowHeight = Math.min(Math.max((width < 600 ? 250 : 260) / rows, n > 8000 ? 10 : 18), 130);
    const height = rows * rowHeight + 2 * PAD, scale = devicePixelRatio || 1;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    pen!.setTransform(scale, 0, 0, scale, 0, 0);
  }

  function draw() {
    const style = getComputedStyle(canvas), colour = (name: string) => style.getPropertyValue(name).trim();
    const ground = colour("--stone"), gold = colour("--stone-grounded");
    pen!.globalAlpha = 1;
    pen!.fillStyle = ground;
    pen!.fillRect(0, 0, canvas.width, canvas.height);
    pen!.lineCap = "round";
    const front = progress * (1 + FEATHER);
    const line = Math.min(pitch * 0.62, 5), gutter = Math.max(4, rowHeight * 0.14);
    for (let i = 0; i < n; i++) {
      const { verdict } = streaks[i]!, col = i % perRow, x = PAD + (col + 0.5) * pitch, y = PAD + Math.floor(i / perRow) * rowHeight;
      const done = Math.min(1, Math.max(0, (front - col / perRow) / FEATHER));
      const full = rowHeight - gutter - 2, top = y + jitter(i, 1) * full * 0.12, length = full * (0.86 + jitter(i, 2) * 0.08);
      const stroke = (from: number, to: number, w: number) => {
        pen!.lineWidth = w;
        pen!.beginPath();
        pen!.moveTo(x + LEAN * length * (0.5 - from), top + length * from);
        pen!.lineTo(x + LEAN * length * (0.5 - to), top + length * to);
        pen!.stroke();
      };
      if (done < 1 || verdict === "grounded") {
        pen!.strokeStyle = gold;
        pen!.globalAlpha = (0.72 + jitter(i, 3) * 0.28) * (verdict === "grounded" ? 1 : 1 - done);
        stroke(0, 1, line);
      }
      if (done === 0 || verdict === "grounded") continue;
      pen!.globalAlpha = done;
      pen!.strokeStyle = pen!.fillStyle = colour(COLOUR[verdict] ?? "--stone-weak");
      if (verdict === "weak") stroke(0.25, 0.75, line * 0.6);
      else if (verdict === "unanchored") { stroke(0, 0.18, line * 0.7); stroke(0.82, 1, line * 0.7); }
      else if (verdict === "misattributed?") { stroke(0, 0.36, line); stroke(0.64, 1, line); }
      else if (verdict === "no_document") stroke(0.5, 0.51, line);
      else {
        // Dissolved: grains where the streak was, and a tick under it that stays findable among its neighbours.
        for (let g = 0; g < 5; g++) {
          pen!.beginPath();
          pen!.arc(x + (jitter(i, 10 + g) - 0.5) * pitch * 0.9, top + length * (0.06 + 0.22 * g), Math.max(0.75, line * 0.3), 0, 7);
          pen!.fill();
        }
        pen!.fillRect(x - Math.max(pitch, 2.4) / 2, y + rowHeight - gutter + 1, Math.max(pitch, 2.4), Math.min(gutter - 2, 5));
      }
    }
    if (at >= 0) {
      const x = PAD + ((at % perRow) + 0.5) * pitch, y = PAD + Math.floor(at / perRow) * rowHeight;
      pen!.globalAlpha = 1;
      pen!.strokeStyle = colour("--on-stone");
      pen!.lineWidth = 1.5;
      pen!.strokeRect(x - pitch / 2 - 3, y - 2, pitch + 6, rowHeight);
    }
    canvas.dataset["state"] = progress < 1 ? "testing" : "settled";
  }

  /** The streak under the pointer, or a flagged one close enough to have been meant. */
  function hit(e: PointerEvent | MouseEvent): number {
    const box = canvas.getBoundingClientRect(), row = Math.floor((e.clientY - box.top - PAD) / rowHeight), col = Math.floor((e.clientX - box.left - PAD) / pitch);
    if (row < 0 || col < 0 || col >= perRow || row * perRow + col >= n) return -1;
    const own = row * perRow + col;
    for (let d = 0; d <= 5 / pitch; d++) for (const i of [own - d, own + d]) if (i >= row * perRow && i < Math.min(n, (row + 1) * perRow) && NOTABLE.has(streaks[i]!.verdict)) return i;
    return own;
  }
  const point = (e: PointerEvent) => {
    const i = hit(e);
    if (i < 0 || i === at) return;
    at = i;
    onPoint(streaks[i]!, false);
    if (progress === 1) draw();
  };
  canvas.addEventListener("pointermove", point);
  canvas.addEventListener("pointerdown", point);
  // A finger covers several streaks, so a tap only selects. The line under the slab then links to the entry.
  canvas.addEventListener("click", (e) => { if ((e as PointerEvent).pointerType !== "touch" && hit(e) >= 0) onPoint(streaks[hit(e)]!, true); });

  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);
  let started = false;
  new ResizeObserver(() => requestAnimationFrame(() => { // next frame: resizing inside the callback would notify it again
    if (!canvas.clientWidth || canvas.clientWidth === width) return; // hidden view, or only the height we set ourselves
    layout();
    if (!started) {
      started = true;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches || n > 20000) progress = 1;
      else {
        let begun = 0;
        const frame = (now: number) => {
          begun ||= now;
          progress = Math.min(1, Math.max(0, now - begun - 350) / DURATION); // hold the gold first, long enough to see it
          draw();
          if (progress < 1) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }
    }
    draw();
  })).observe(canvas);
}
