/**
 * MMCQ (Modified Median Cut Quantization) color extractor.
 *
 * Exact algorithmic port of null2/color-thief (lokesh/color-thief v2, Nick Rabinowitz's
 * quantize.js + Leptonica MMCQ). Accepts raw RGBA pixel data instead of a Canvas/Image
 * so it works in any Node.js or browser context without additional dependencies.
 *
 * Optimizations over the original:
 *  - Int32Array histogram (contiguous memory, no sparse-array penalty)
 *  - Plain-object VBoxes instead of prototype chains
 *  - Indexed for-loops instead of forEach
 *  - Bitwise index arithmetic inlined
 *  - No pv.js shim dependency
 */

// ─── Constants ───────────────────────────────────────────────────────────────

const SIGBITS = 5;
const RSHIFT = 8 - SIGBITS; // 3
const HIST_SIZE = 1 << (3 * SIGBITS); // 32768
const FRAC_BY_POPULATIONS = 0.75;
const MAX_ITERATIONS = 1000;

// ─── Types ────────────────────────────────────────────────────────────────────

type Pixel = [number, number, number]; // [r, g, b]

export interface ColorThiefRgb {
  r: number;
  g: number;
  b: number;
}

// ─── Histogram index ──────────────────────────────────────────────────────────

function colorIdx(r: number, g: number, b: number): number {
  return (r << 10) | (g << 5) | b;
}

// ─── VBox ─────────────────────────────────────────────────────────────────────

interface VBox {
  r1: number; r2: number;
  g1: number; g2: number;
  b1: number; b2: number;
  histo: Int32Array;
  _count: number; _countDirty: boolean;
  _vol: number;   _volDirty: boolean;
  _avg: Pixel | null;
}

function makeVBox(
  r1: number, r2: number,
  g1: number, g2: number,
  b1: number, b2: number,
  histo: Int32Array,
): VBox {
  return { r1, r2, g1, g2, b1, b2, histo, _count: 0, _countDirty: true, _vol: 0, _volDirty: true, _avg: null };
}

function vboxVolume(vb: VBox): number {
  if (vb._volDirty) {
    vb._vol = (vb.r2 - vb.r1 + 1) * (vb.g2 - vb.g1 + 1) * (vb.b2 - vb.b1 + 1);
    vb._volDirty = false;
  }
  return vb._vol;
}

function vboxCount(vb: VBox): number {
  if (vb._countDirty) {
    const { histo, r1, r2, g1, g2, b1, b2 } = vb;
    let n = 0;
    for (let r = r1; r <= r2; r++) {
      for (let g = g1; g <= g2; g++) {
        for (let b = b1; b <= b2; b++) {
          n += histo[colorIdx(r, g, b)];
        }
      }
    }
    vb._count = n;
    vb._countDirty = false;
  }
  return vb._count;
}

function vboxAvg(vb: VBox): Pixel {
  if (!vb._avg) {
    const { histo, r1, r2, g1, g2, b1, b2 } = vb;
    const mult = 1 << RSHIFT; // 8
    let ntot = 0, rsum = 0, gsum = 0, bsum = 0;
    for (let r = r1; r <= r2; r++) {
      for (let g = g1; g <= g2; g++) {
        for (let b = b1; b <= b2; b++) {
          const hval = histo[colorIdx(r, g, b)];
          if (hval) {
            ntot += hval;
            rsum += hval * (r + 0.5) * mult;
            gsum += hval * (g + 0.5) * mult;
            bsum += hval * (b + 0.5) * mult;
          }
        }
      }
    }
    vb._avg = ntot
      ? [~~(rsum / ntot), ~~(gsum / ntot), ~~(bsum / ntot)]
      : [
          ~~(mult * (r1 + r2 + 1) / 2),
          ~~(mult * (g1 + g2 + 1) / 2),
          ~~(mult * (b1 + b2 + 1) / 2),
        ];
  }
  return vb._avg;
}

function vboxCopy(vb: VBox): VBox {
  return { ...vb, _count: 0, _countDirty: true, _vol: 0, _volDirty: true, _avg: null };
}

function vboxContains(vb: VBox, pixel: Pixel): boolean {
  const rv = pixel[0] >> RSHIFT;
  const gv = pixel[1] >> RSHIFT;
  const bv = pixel[2] >> RSHIFT;
  return rv >= vb.r1 && rv <= vb.r2 && gv >= vb.g1 && gv <= vb.g2 && bv >= vb.b1 && bv <= vb.b2;
}

// ─── Priority Queue ───────────────────────────────────────────────────────────

function makePQueue<T>(comparator: (a: T, b: T) => number) {
  const contents: T[] = [];
  let sorted = false;

  function ensureSorted() {
    if (!sorted) {
      contents.sort(comparator);
      sorted = true;
    }
  }

  return {
    push(item: T) { contents.push(item); sorted = false; },
    pop(): T | undefined { ensureSorted(); return contents.pop(); },
    peek(index?: number): T | undefined {
      ensureSorted();
      return contents[index === undefined ? contents.length - 1 : index];
    },
    size(): number { return contents.length; },
    items(): readonly T[] { return contents; },
  };
}

// ─── Color Map ────────────────────────────────────────────────────────────────

class CMap {
  private readonly entries: Array<{ vbox: VBox; color: Pixel }> = [];

  push(vbox: VBox): void {
    this.entries.push({ vbox, color: vboxAvg(vbox) });
  }

  palette(): Pixel[] {
    return this.entries.map((e) => e.color);
  }

  size(): number {
    return this.entries.length;
  }

  map(color: Pixel): Pixel {
    for (const { vbox, color: mapped } of this.entries) {
      if (vboxContains(vbox, color)) return mapped;
    }
    return this.nearest(color);
  }

  nearest(color: Pixel): Pixel {
    let best = Infinity;
    let pColor: Pixel = this.entries[0]?.color ?? [0, 0, 0];
    for (const { color: c } of this.entries) {
      const d = Math.sqrt(
        (color[0] - c[0]) ** 2 +
        (color[1] - c[1]) ** 2 +
        (color[2] - c[2]) ** 2,
      );
      if (d < best) { best = d; pColor = c; }
    }
    return pColor;
  }
}

// ─── Histogram + initial VBox ─────────────────────────────────────────────────

function buildHisto(pixels: Pixel[]): Int32Array {
  const histo = new Int32Array(HIST_SIZE);
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i];
    histo[colorIdx(p[0] >> RSHIFT, p[1] >> RSHIFT, p[2] >> RSHIFT)]++;
  }
  return histo;
}

function vboxFromPixels(pixels: Pixel[], histo: Int32Array): VBox {
  let rmin = 1e6, rmax = 0, gmin = 1e6, gmax = 0, bmin = 1e6, bmax = 0;
  for (let i = 0; i < pixels.length; i++) {
    const rv = pixels[i][0] >> RSHIFT;
    const gv = pixels[i][1] >> RSHIFT;
    const bv = pixels[i][2] >> RSHIFT;
    if (rv < rmin) rmin = rv; else if (rv > rmax) rmax = rv;
    if (gv < gmin) gmin = gv; else if (gv > gmax) gmax = gv;
    if (bv < bmin) bmin = bv; else if (bv > bmax) bmax = bv;
  }
  return makeVBox(rmin, rmax, gmin, gmax, bmin, bmax, histo);
}

// ─── Median Cut ───────────────────────────────────────────────────────────────

function medianCutApply(histo: Int32Array, vb: VBox): [VBox, VBox | null] | null {
  if (!vboxCount(vb)) return null;

  const rw = vb.r2 - vb.r1 + 1;
  const gw = vb.g2 - vb.g1 + 1;
  const bw = vb.b2 - vb.b1 + 1;
  const maxw = Math.max(rw, gw, bw);

  if (vboxCount(vb) === 1) return [vboxCopy(vb), null];

  const partialsum: number[] = [];
  let total = 0;

  if (maxw === rw) {
    for (let r = vb.r1; r <= vb.r2; r++) {
      let sum = 0;
      for (let g = vb.g1; g <= vb.g2; g++)
        for (let b = vb.b1; b <= vb.b2; b++)
          sum += histo[colorIdx(r, g, b)];
      total += sum;
      partialsum[r] = total;
    }
  } else if (maxw === gw) {
    for (let g = vb.g1; g <= vb.g2; g++) {
      let sum = 0;
      for (let r = vb.r1; r <= vb.r2; r++)
        for (let b = vb.b1; b <= vb.b2; b++)
          sum += histo[colorIdx(r, g, b)];
      total += sum;
      partialsum[g] = total;
    }
  } else {
    for (let b = vb.b1; b <= vb.b2; b++) {
      let sum = 0;
      for (let r = vb.r1; r <= vb.r2; r++)
        for (let g = vb.g1; g <= vb.g2; g++)
          sum += histo[colorIdx(r, g, b)];
      total += sum;
      partialsum[b] = total;
    }
  }

  const lookaheadsum: number[] = [];
  for (let i = 0; i < partialsum.length; i++) {
    if (partialsum[i] !== undefined) lookaheadsum[i] = total - partialsum[i];
  }

  function doCut(dim: "r" | "g" | "b"): [VBox, VBox | null] | null {
    const lo = vb[`${dim}1` as "r1" | "g1" | "b1"];
    const hi = vb[`${dim}2` as "r2" | "g2" | "b2"];
    for (let i = lo; i <= hi; i++) {
      if (partialsum[i] > total / 2) {
        const vb1 = vboxCopy(vb);
        const vb2 = vboxCopy(vb);
        const left = i - lo;
        const right = hi - i;
        let d2 = left <= right
          ? Math.min(hi - 1, ~~(i + right / 2))
          : Math.max(lo, ~~(i - 1 - left / 2));

        while (!partialsum[d2]) d2++;
        let count2 = lookaheadsum[d2];
        while (!count2 && partialsum[d2 - 1]) count2 = lookaheadsum[--d2];

        (vb1 as unknown as Record<string, number>)[`${dim}2`] = d2;
        (vb2 as unknown as Record<string, number>)[`${dim}1`] = d2 + 1;
        return [vb1, vb2];
      }
    }
    return null;
  }

  return maxw === rw ? doCut("r") : maxw === gw ? doCut("g") : doCut("b");
}

// ─── Quantize ─────────────────────────────────────────────────────────────────

function quantize(pixels: Pixel[], maxColors: number): CMap {
  const cmap = new CMap();
  if (!pixels.length || maxColors < 2 || maxColors > 256) return cmap;

  const histo = buildHisto(pixels);
  const initialVBox = vboxFromPixels(pixels, histo);

  const pq1 = makePQueue<VBox>((a, b) => vboxCount(a) - vboxCount(b));
  pq1.push(initialVBox);

  function iter(pq: ReturnType<typeof makePQueue<VBox>>, target: number) {
    let ncolors = 1;
    let niters = 0;
    while (niters < MAX_ITERATIONS) {
      const vb = pq.pop();
      if (!vb) break;
      if (!vboxCount(vb)) { pq.push(vb); niters++; continue; }
      const result = medianCutApply(histo, vb);
      if (!result) return;
      const [vb1, vb2] = result;
      pq.push(vb1);
      if (vb2) { pq.push(vb2); ncolors++; }
      if (ncolors >= target) return;
      if (niters++ > MAX_ITERATIONS) return;
    }
  }

  iter(pq1, FRAC_BY_POPULATIONS * maxColors);

  const pq2 = makePQueue<VBox>((a, b) => vboxCount(a) * vboxVolume(a) - vboxCount(b) * vboxVolume(b));
  while (pq1.size()) pq2.push(pq1.pop()!);

  iter(pq2, maxColors - pq2.size());

  while (pq2.size()) cmap.push(pq2.pop()!);

  return cmap;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Extract a dominant color palette from raw RGBA pixel data using MMCQ.
 *
 * @param pixels - Flat RGBA byte array (width × height × 4 bytes)
 * @param colorCount - Palette size (default 10, range 2–256)
 * @param quality - Sampling stride; 1 = every pixel, 10 = every 10th pixel (default 10)
 * @param allowWhite - Include near-white pixels (default false)
 */
export function extractColorThiefPalette(
  pixels: Uint8Array | Uint8ClampedArray,
  colorCount = 10,
  quality = 10,
  allowWhite = false,
): ColorThiefRgb[] {
  const step = Math.max(1, quality);
  const total = pixels.length >> 2; // ÷ 4 (RGBA channels)
  const pixelArray: Pixel[] = [];

  for (let i = 0; i < total; i += step) {
    const off = i << 2; // × 4
    const r = pixels[off];
    const g = pixels[off + 1];
    const b = pixels[off + 2];
    const a = pixels[off + 3];
    if (a >= 125 && (allowWhite || !(r > 250 && g > 250 && b > 250))) {
      pixelArray.push([r, g, b]);
    }
  }

  return quantize(pixelArray, colorCount)
    .palette()
    .map(([r, g, b]) => ({ r, g, b }));
}

/**
 * Extract the single dominant color from raw RGBA pixel data.
 *
 * @param pixels - Flat RGBA byte array (width × height × 4 bytes)
 * @param quality - Sampling stride (default 10)
 * @param allowWhite - Include near-white pixels (default false)
 */
export function getDominantColor(
  pixels: Uint8Array | Uint8ClampedArray,
  quality = 10,
  allowWhite = false,
): ColorThiefRgb | null {
  return extractColorThiefPalette(pixels, 5, quality, allowWhite)[0] ?? null;
}

/**
 * Map a pixel to the nearest color in a previously computed palette.
 * Useful for posterization or color-space reduction of an image.
 */
export function mapToNearestPaletteColor(
  pixel: ColorThiefRgb,
  palette: ColorThiefRgb[],
): ColorThiefRgb {
  let best = Infinity;
  let result = palette[0] ?? pixel;
  for (const c of palette) {
    const d = (pixel.r - c.r) ** 2 + (pixel.g - c.g) ** 2 + (pixel.b - c.b) ** 2;
    if (d < best) { best = d; result = c; }
  }
  return result;
}
