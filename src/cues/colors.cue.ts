import {
  type ColorCluster,
  type ParsedColor,
  type RgbColor,
  parseColor,
  rgbToHex,
  rgbToHsl,
  clusterColors,
  isSaturated,
  colorDistance,
} from "@/helpers/general.helpers";

const INTERACTIVE_TAGS = new Set(["a", "button"]);
const INTERACTIVE_ROLES = new Set(["button", "link", "menuitem", "tab"]);
const INTERACTIVE_CLASS_RE = /\b(btn|button|cta|primary|action|submit)\b/i;
// Explicit "this is the primary CTA" class patterns — stronger signal than generic interactive
const PRIMARY_SIG_RE =
  /(?:^|\s|--|__|-)(primary|btn-primary|button-primary|cta|key-action)(?=\s|--|__|-|$)/i;

// CSS variable names that explicitly declare semantic color roles in design systems
const PRIMARY_VAR_NAMES = [
  "--primary",
  "--color-primary",
  "--brand-color",
  "--brand",
  "--brand-primary",
  "--primary-color",
  "--clr-primary",
  "--main-color",
  "--color-main",
  "--key-color",
  "--color-brand",
  "--cta-color",
  "--action-color",
  "--base-color",
  "--color-action",
  "--color-key",
  "--color-cta",
];

const SECONDARY_VAR_NAMES = [
  "--secondary",
  "--color-secondary",
  "--brand-secondary",
  "--secondary-color",
  "--clr-secondary",
  "--second-color",
  "--color-second",
];

const ACCENT_VAR_NAMES = [
  "--accent",
  "--color-accent",
  "--accent-color",
  "--highlight",
  "--color-highlight",
  "--focus-color",
  "--clr-accent",
  "--color-focus",
  "--color-indicator",
  "--color-tertiary",
  "--tertiary",
];

interface ComputedStyleColorInput {
  tag?: string;
  role?: string;
  classList?: string;
  color?: string;
  backgroundColor?: string;
  borderColor?: string;
  backgroundImage?: string;
  area?: number;
}

interface ColorEntry {
  hex: string;
  parsed: ParsedColor;
  count: number;
  contexts: Set<string>;
  interactiveBg: number;
  primarySig: number;
}

interface RankedColorCluster extends ColorCluster<ColorEntry> {
  interactiveBg: number;
  primarySig: number;
  saturation: number;
  lightness: number;
  hue: number;
}

function isInteractive(el: ComputedStyleColorInput | undefined): boolean {
  if (!el) return false;
  if (INTERACTIVE_TAGS.has(el.tag || "")) return true;
  if (el.role && INTERACTIVE_ROLES.has(el.role)) return true;
  if (el.classList && INTERACTIVE_CLASS_RE.test(el.classList)) return true;
  return false;
}

function hasPrimarySignal(el: ComputedStyleColorInput | undefined): boolean {
  if (!el?.classList) return false;
  return PRIMARY_SIG_RE.test(el.classList);
}

// HSL-space hue distance accounts for the circular nature of hue (0° == 360°)
function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2);
  return d > 180 ? 360 - d : d;
}

// Resolve a color value from a prioritized list of CSS variable names.
// Follows one level of var() indirection (e.g. `--primary: var(--color-brand)`).
function resolveVarColor(
  varNames: string[],
  cssVariables: Record<string, string>,
): { parsed: ParsedColor; hex: string } | null {
  for (const name of varNames) {
    let val = cssVariables[name]?.trim();
    if (!val) continue;
    const ref = val.match(/^var\((--[\w-]+)\)/);
    if (ref) val = cssVariables[ref[1]]?.trim() || "";
    if (!val || val.startsWith("var(")) continue;
    const parsed = parseColor(val);
    if (parsed && parsed.a > 0) return { parsed, hex: rgbToHex(parsed) };
  }
  return null;
}

// A valid brand-role color must be chromatic enough and not near pure black/white.
function isValidBrandColor(
  color: RgbColor,
  minSat = 20,
  lightnessMin = 8,
  lightnessMax = 92,
): boolean {
  const { s, l } = rgbToHsl(color);
  return s >= minSat && l >= lightnessMin && l <= lightnessMax;
}

// Map a resolved CSS-var color back to the closest real cluster (which carries
// actual usage data). If nothing is close enough, synthesise a pseudo-cluster.
function findOrMakeCluster(
  resolved: { parsed: ParsedColor; hex: string },
  candidates: RankedColorCluster[],
  exclude: Array<RankedColorCluster | null>,
): RankedColorCluster {
  let best: RankedColorCluster | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (exclude.includes(c)) continue;
    const d = colorDistance(resolved.parsed, c.representative);
    if (d < bestDist) { bestDist = d; best = c; }
  }
  if (best && bestDist < 30) return best;
  const { r, g, b } = resolved.parsed;
  const hsl = rgbToHsl({ r, g, b });
  return {
    representative: { r, g, b },
    hex: resolved.hex,
    members: [],
    count: 1,
    interactiveBg: 0,
    primarySig: 1,
    saturation: hsl.s,
    lightness: hsl.l,
    hue: hsl.h,
  };
}

export function extractColors(
  computedStyles: readonly ComputedStyleColorInput[],
  cssVariables: Record<string, string> = {},
  themeColor: string | null = null,
) {
  // --- Phase 1: Collect color occurrences ---
  const colorMap = new Map<string, ColorEntry>();

  function addColor(
    value: string | undefined,
    context: string,
    {
      interactive = false,
      primarySig = false,
    }: { interactive?: boolean; primarySig?: boolean } = {},
  ): void {
    const parsed = parseColor(value);
    if (!parsed || parsed.a === 0) return;
    const hex = rgbToHex(parsed);
    if (!colorMap.has(hex)) {
      colorMap.set(hex, {
        hex,
        parsed,
        count: 0,
        contexts: new Set(),
        interactiveBg: 0,
        primarySig: 0,
      });
    }
    const entry = colorMap.get(hex)!;
    entry.count++;
    entry.contexts.add(context);
    if (interactive && context === "background") entry.interactiveBg++;
    if (primarySig && context === "background") entry.primarySig++;
  }

  const gradients = new Set<string>();

  for (const el of computedStyles) {
    const interactive = isInteractive(el);
    const pSig = hasPrimarySignal(el);
    addColor(el.color, "text");
    addColor(el.backgroundColor, "background", { interactive, primarySig: pSig });
    addColor(el.borderColor, "border");
    if (
      el.backgroundImage &&
      el.backgroundImage !== "none" &&
      el.backgroundImage.includes("gradient")
    ) {
      gradients.add(el.backgroundImage);
    }
  }

  // --- Phase 2: Cluster similar colors ---
  const allColors = Array.from(colorMap.values());
  const clusters = clusterColors(allColors, 15).map((cluster) => {
    const hsl = rgbToHsl(cluster.representative);
    const interactiveBg = cluster.members.reduce((s, m) => s + (m.interactiveBg || 0), 0);
    const primarySig = cluster.members.reduce((s, m) => s + (m.primarySig || 0), 0);
    return {
      ...cluster,
      interactiveBg,
      primarySig,
      saturation: hsl.s,
      lightness: hsl.l,
      hue: hsl.h,
    } as RankedColorCluster;
  });

  // --- Phase 3: Classify chromatic vs neutral ---
  // Chromatic = has enough hue presence and isn't near black/white.
  // Interactive background bonus rescues brand grays used only on buttons.
  const chromatic: RankedColorCluster[] = [];
  const neutrals: RankedColorCluster[] = [];

  for (const cluster of clusters) {
    const isChromatic =
      cluster.saturation > 20 && cluster.lightness > 8 && cluster.lightness < 92;
    const hasSig = isSaturated(cluster.representative) && cluster.interactiveBg > 0;
    if (isChromatic || hasSig) chromatic.push(cluster);
    else neutrals.push(cluster);
  }

  // --- Phase 4: Brand-score ranking ---
  // Explicit primary-class bg (200) > CTA/interactive bg (120) > saturation (×3) > frequency
  function brandScore(c: RankedColorCluster): number {
    return (
      c.primarySig * 200 +
      c.interactiveBg * 120 +
      c.saturation * 3 +
      Math.log10(Math.max(1, c.count))
    );
  }
  const ranked = [...chromatic].sort((a, b) => brandScore(b) - brandScore(a));

  // --- Phase 5: Resolve explicit brand signals (CSS vars + theme-color meta) ---
  const varPrimary = resolveVarColor(PRIMARY_VAR_NAMES, cssVariables);
  const varSecondary = resolveVarColor(SECONDARY_VAR_NAMES, cssVariables);
  const varAccent = resolveVarColor(ACCENT_VAR_NAMES, cssVariables);

  // --- Phase 6: Primary — CSS var > theme-color > highest brand-score cluster ---
  let primary: RankedColorCluster | null = null;

  if (varPrimary && isValidBrandColor(varPrimary.parsed, 15, 5, 95)) {
    primary = findOrMakeCluster(varPrimary, ranked, []);
  }
  if (!primary && themeColor) {
    const tc = parseColor(themeColor);
    if (tc && isValidBrandColor(tc, 15, 5, 95)) {
      primary = findOrMakeCluster({ parsed: tc, hex: rgbToHex(tc) }, ranked, []);
    }
  }
  if (!primary) {
    for (const c of ranked) {
      if (isValidBrandColor(c.representative, 20, 8, 92)) { primary = c; break; }
    }
    if (!primary) primary = ranked[0] || null;
  }

  // --- Phase 7: Secondary — CSS var > hue-distinct or lightness-distinct from primary ---
  let secondary: RankedColorCluster | null = null;

  if (varSecondary && isValidBrandColor(varSecondary.parsed, 10, 5, 95)) {
    const c = findOrMakeCluster(varSecondary, ranked, [primary]);
    if (c !== primary) secondary = c;
  }
  if (!secondary && primary) {
    for (const c of ranked) {
      if (c === primary) continue;
      const hueDiff = hueDistance(c.hue, primary.hue);
      const lightDiff = Math.abs(c.lightness - primary.lightness);
      // Accept a different-hue color, or a same-hue-family variant with meaningful lightness delta
      // (e.g. dark navy primary + light sky-blue secondary on the same hue arc)
      const qualifies =
        (hueDiff > 30 || (hueDiff <= 30 && lightDiff > 20 && c.saturation > 15)) &&
        isValidBrandColor(c.representative, 12, 6, 94);
      if (qualifies) { secondary = c; break; }
    }
    if (!secondary) secondary = ranked.find((c) => c !== primary) || null;
  }

  // --- Phase 8: Accent — CSS var > hue-distinct from both primary and secondary ---
  let accent: RankedColorCluster | null = null;

  if (varAccent && isValidBrandColor(varAccent.parsed, 20, 8, 92)) {
    const c = findOrMakeCluster(varAccent, ranked, [primary, secondary]);
    if (c !== primary && c !== secondary) accent = c;
  }
  if (!accent && primary) {
    for (const c of ranked) {
      if (c === primary || c === secondary) continue;
      const hueDiffP = hueDistance(c.hue, primary.hue);
      const hueDiffS = secondary ? hueDistance(c.hue, secondary.hue) : 999;
      // Accent must be clearly distinct in hue from both primary and secondary
      if (hueDiffP > 25 && hueDiffS > 20 && isValidBrandColor(c.representative, 25, 10, 90)) {
        accent = c;
        break;
      }
    }
    if (!accent) accent = ranked.find((c) => c !== primary && c !== secondary) || null;
  }

  // --- Phase 9: Background + text color extraction ---
  const bgColors: string[] = [];
  for (const el of computedStyles) {
    if (el.area && el.area > 50000) {
      const parsed = parseColor(el.backgroundColor);
      if (parsed && parsed.a > 0) bgColors.push(rgbToHex(parsed));
    }
  }

  const textColors: string[] = [];
  for (const el of computedStyles) {
    const parsed = parseColor(el.color);
    if (parsed && parsed.a > 0) {
      const hex = rgbToHex(parsed);
      if (!textColors.includes(hex)) textColors.push(hex);
    }
  }

  function clusterOut(c: RankedColorCluster | null) {
    if (!c) return null;
    return {
      hex: c.hex,
      rgb: c.representative,
      hsl: rgbToHsl(c.representative),
      count: c.count,
    };
  }

  return {
    primary: clusterOut(primary),
    secondary: clusterOut(secondary),
    accent: clusterOut(accent),
    neutrals: neutrals.map((c) => ({
      hex: c.hex,
      rgb: c.representative,
      hsl: rgbToHsl(c.representative),
      count: c.count,
    })),
    backgrounds: [...new Set(bgColors)],
    text: textColors.slice(0, 10),
    gradients: [...gradients],
    all: clusters.map((c) => ({
      hex: c.hex,
      rgb: c.representative,
      hsl: rgbToHsl(c.representative),
      count: c.count,
      contexts: [...new Set(c.members.flatMap((m) => [...m.contexts]))],
    })),
  };
}
