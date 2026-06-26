export type ExtractPlatform =
  | "web"
  | "ios"
  | "android"
  | "flutter"
  | "wordpress"
  | "all";

export type ExtractModeName =
  | "standard"
  | "overview"
  | "stack"
  | "dna"
  | "voice"
  | "layout"
  | "palette"
  | "fonts"
  | "assets"
  | "identity"
  | "messaging"
  | "composition"
  | "interaction"
  | "recreate"
  | "design-language";

export type ExtractArtifactMode = "disk" | "memory" | "both";

export type ExtractProfile =
  | "default"
  | "local"
  | "serverless"
  | "remote"
  | (string & {});

export interface ExtractFeatureFlags {
  responsive?: boolean;
  dark?: boolean;
  screenshots?: boolean;
  assetHeavy?: boolean;
  colorThief?: boolean;
}

export type ExtractFeatureFlagName = keyof ExtractFeatureFlags;

export interface ExtractOptionsShape {
  pages?: number;
  responsive?: boolean;
  interact?: boolean;
  deepInteract?: boolean;
  screenshot?: boolean;
  screenshots?: boolean;
  outputDir?: string;
  emitFiles?: boolean;
  platforms?: ExtractPlatform[];
  ignore?: string[];
  mode?: ExtractModeName;
  wsEndpoint?: string;
  browserArgs?: string[];
  serverless?: boolean;
  artifactMode?: ExtractArtifactMode;
  timeoutMs?: number;
  profile?: ExtractProfile;
  features?: ExtractFeatureFlags;
  [key: string]: unknown;
}

export interface ExtractFeatureGateInput {
  responsive?: boolean;
  screenshot?: boolean;
  screenshots?: boolean;
  dark?: boolean;
  features?: ExtractFeatureFlags;
}

export function resolveExtractFeatureFlag(
  features: ExtractFeatureFlags | undefined,
  featureName: ExtractFeatureFlagName,
  fallback: boolean,
): boolean {
  const explicitValue = features?.[featureName];
  return typeof explicitValue === "boolean" ? explicitValue : fallback;
}

export function resolveExtractFeatureGates(
  options: ExtractFeatureGateInput = {},
): Required<ExtractFeatureFlags> {
  const legacyResponsive = Boolean(options.responsive);
  const legacyScreenshots =
    typeof options.screenshot === "boolean"
      ? options.screenshot
      : Boolean(options.screenshots);
  const legacyDark = Boolean(options.dark);

  return {
    responsive: resolveExtractFeatureFlag(
      options.features,
      "responsive",
      legacyResponsive,
    ),
    dark: resolveExtractFeatureFlag(options.features, "dark", legacyDark),
    screenshots: resolveExtractFeatureFlag(
      options.features,
      "screenshots",
      legacyScreenshots,
    ),
    assetHeavy: resolveExtractFeatureFlag(options.features, "assetHeavy", true),
    colorThief: resolveExtractFeatureFlag(options.features, "colorThief", false),
  };
}

export function mergeExtractOptions<TBase extends ExtractOptionsShape>(
  base: TBase,
  options: ExtractOptionsShape = {},
): ExtractOptionsShape {
  const mergedPlatforms = options.platforms ?? base.platforms ?? ["web"];
  const mergedFeatures =
    base.features || options.features
      ? {
          ...(base.features || {}),
          ...(options.features || {}),
        }
      : undefined;
  return {
    ...base,
    ...options,
    pages:
      typeof options.pages === "number"
        ? options.pages
        : typeof base.pages === "number"
          ? base.pages
          : 0,
    responsive:
      typeof options.responsive === "boolean"
        ? options.responsive
        : Boolean(base.responsive),
    interact:
      typeof options.interact === "boolean"
        ? options.interact
        : typeof options.deepInteract === "boolean"
          ? options.deepInteract
          : Boolean(base.interact ?? base.deepInteract),
    deepInteract:
      typeof options.deepInteract === "boolean"
        ? options.deepInteract
        : typeof options.interact === "boolean"
          ? options.interact
          : Boolean(base.deepInteract ?? base.interact),
    screenshots:
      typeof options.screenshots === "boolean"
        ? options.screenshots
        : typeof options.screenshot === "boolean"
          ? options.screenshot
          : Boolean(base.screenshots ?? base.screenshot),
    screenshot:
      typeof options.screenshot === "boolean"
        ? options.screenshot
        : typeof options.screenshots === "boolean"
          ? options.screenshots
          : Boolean(base.screenshot ?? base.screenshots),
    outputDir:
      typeof options.outputDir === "string"
        ? options.outputDir
        : base.outputDir || ".flydesign",
    emitFiles:
      typeof options.emitFiles === "boolean"
        ? options.emitFiles
        : typeof base.emitFiles === "boolean"
          ? base.emitFiles
          : true,
    platforms: mergedPlatforms,
    ignore: options.ignore ?? base.ignore ?? [],
    wsEndpoint:
      typeof options.wsEndpoint === "string"
        ? options.wsEndpoint
        : typeof base.wsEndpoint === "string"
          ? base.wsEndpoint
          : undefined,
    browserArgs:
      Array.isArray(options.browserArgs)
        ? options.browserArgs
        : Array.isArray(base.browserArgs)
          ? base.browserArgs
          : undefined,
    serverless:
      typeof options.serverless === "boolean"
        ? options.serverless
        : typeof base.serverless === "boolean"
          ? base.serverless
          : undefined,
    artifactMode:
      typeof options.artifactMode === "string"
        ? options.artifactMode
        : typeof base.artifactMode === "string"
          ? base.artifactMode
          : undefined,
    timeoutMs:
      typeof options.timeoutMs === "number"
        ? options.timeoutMs
        : typeof base.timeoutMs === "number"
          ? base.timeoutMs
          : undefined,
    profile:
      typeof options.profile === "string"
        ? options.profile
        : typeof base.profile === "string"
          ? base.profile
          : undefined,
    features: mergedFeatures,
  };
}
