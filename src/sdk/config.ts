import { type SdkAnalyticsHooks } from "./analytics";
import { type AiExecutionMode } from "./ai/ai.types";
import type { ExtractionArtifactMetadata } from "./artifacts";
import {
  type SdkLogger,
  type SdkRequestLifecycle,
} from "./logging";
import {
  type ExtractArtifactMode,
  type ExtractOptionsShape,
  type ExtractProfile,
} from "./extraction/extract-options";
import type { SdkResponseMeta } from "./response";
import type { ExtractionRuntimeMetadata } from "./runtime";

export interface SdkAiAdapterLike {
  name: string;
}

export interface SdkAiConfig {
  enabled?: boolean;
  provider?: "openai";
  apiKey?: string;
  model?: string;
  adapter?: SdkAiAdapterLike;
  mode?: AiExecutionMode;
  fetch?: typeof fetch;
  maxRetries?: number;
}

export interface SdkMonitoringThresholds {
  colorChange?: number;
  typographyChange?: number;
  identityChange?: boolean;
  benchmarkChange?: number;
}

export interface SdkMonitoringConfig {
  enabled?: boolean;
  snapshotDir?: string;
  thresholds?: SdkMonitoringThresholds;
  onAlert?: (alert: unknown) => void | Promise<void>;
  webhookUrl?: string;
  persistSnapshots?: boolean;
}

export interface SdkHookConfig extends SdkAnalyticsHooks {
  logger?: SdkLogger;
  onRequest?(
    event: SdkRequestHookEvent,
  ): void | Promise<void>;
  onResponse?(
    event: SdkResponseHookEvent,
  ): void | Promise<void>;
  onError?(
    event: SdkErrorHookEvent,
  ): void | Promise<void>;
}

export interface SdkHookEventBase {
  method: string;
  requestId: string;
  lifecycle: SdkRequestLifecycle;
  durationMs?: number;
  cached?: boolean;
  runtime?: ExtractionRuntimeMetadata;
  artifacts?: ExtractionArtifactMetadata;
}

export interface SdkRequestHookEvent extends SdkHookEventBase {
  lifecycle: "start";
  input?: unknown;
}

export interface SdkResponseHookEvent extends SdkHookEventBase {
  lifecycle: "success";
  output?: unknown;
  meta?: SdkResponseMeta;
}

export interface SdkErrorHookEvent extends SdkHookEventBase {
  lifecycle: "error";
  error?: unknown;
  meta?: SdkResponseMeta;
}

export interface SdkExtractDefaults extends ExtractOptionsShape {
  cache?: boolean;
}

export type SdkProfileConfig = Partial<SdkExtractDefaults>;

export type SdkProfileMap = Record<ExtractProfile, SdkProfileConfig>;

const BUILTIN_PROFILE_CONFIGS: Readonly<Partial<SdkProfileMap>> = {
  default: {},
  local: {
    serverless: false,
  },
  serverless: {
    serverless: true,
    emitFiles: false,
  },
  remote: {
    emitFiles: false,
  },
};

export interface SdkArtifactsConfig {
  outputDir?: string;
  emitFiles?: boolean;
  artifactMode?: ExtractArtifactMode;
}

export interface SdkInitInput extends SdkExtractDefaults {
  crawl?: Partial<SdkExtractDefaults>;
  artifacts?: SdkArtifactsConfig;
  profiles?: Partial<SdkProfileMap>;
  ai?: SdkAiConfig;
  monitoring?: SdkMonitoringConfig;
  logging?: SdkHookConfig;
  analytics?: SdkAnalyticsHooks;
}

export interface NormalizedSdkConfig {
  extract: SdkExtractDefaults;
  ai: SdkAiConfig;
  monitoring: SdkMonitoringConfig;
  logging: SdkHookConfig;
  analytics: SdkAnalyticsHooks;
  profiles: Partial<SdkProfileMap>;
}

function mergeProfileFeatures(
  base?: ExtractOptionsShape["features"],
  override?: ExtractOptionsShape["features"],
): ExtractOptionsShape["features"] {
  if (!base && !override) return undefined;

  return {
    ...(base || {}),
    ...(override || {}),
  };
}

function mergeProfileConfig(
  ...configs: Array<SdkProfileConfig | undefined>
): SdkProfileConfig {
  const merged: SdkProfileConfig = {};

  for (const config of configs) {
    if (!config) continue;

    if (typeof config.cache === "boolean") merged.cache = config.cache;
    if (typeof config.pages === "number") merged.pages = config.pages;
    if (typeof config.responsive === "boolean")
      merged.responsive = config.responsive;
    if (typeof config.interact === "boolean") merged.interact = config.interact;
    if (typeof config.deepInteract === "boolean")
      merged.deepInteract = config.deepInteract;
    if (typeof config.screenshot === "boolean")
      merged.screenshot = config.screenshot;
    if (typeof config.screenshots === "boolean")
      merged.screenshots = config.screenshots;
    if (typeof config.outputDir === "string") merged.outputDir = config.outputDir;
    if (typeof config.emitFiles === "boolean")
      merged.emitFiles = config.emitFiles;
    if (Array.isArray(config.platforms)) merged.platforms = config.platforms;
    if (Array.isArray(config.ignore)) merged.ignore = config.ignore;
    if (typeof config.mode === "string") merged.mode = config.mode;
    if (typeof config.wsEndpoint === "string")
      merged.wsEndpoint = config.wsEndpoint;
    if (Array.isArray(config.browserArgs))
      merged.browserArgs = config.browserArgs;
    if (typeof config.serverless === "boolean")
      merged.serverless = config.serverless;
    if (typeof config.artifactMode === "string")
      merged.artifactMode = config.artifactMode;
    if (typeof config.timeoutMs === "number")
      merged.timeoutMs = config.timeoutMs;
    if (typeof config.profile === "string") merged.profile = config.profile;

    const mergedFeatures = mergeProfileFeatures(merged.features, config.features);
    if (mergedFeatures) merged.features = mergedFeatures;
  }

  return merged;
}

function normalizeSdkProfiles(
  profiles: Partial<SdkProfileMap> = {},
): Partial<SdkProfileMap> {
  const normalizedProfiles: Partial<SdkProfileMap> = {};
  const profileNames = new Set<ExtractProfile>([
    ...Object.keys(BUILTIN_PROFILE_CONFIGS),
    ...Object.keys(profiles),
  ]);

  for (const profileName of profileNames) {
    normalizedProfiles[profileName] = mergeProfileConfig(
      BUILTIN_PROFILE_CONFIGS[profileName],
      profiles[profileName],
    );
  }

  return normalizedProfiles;
}

export function normalizeSdkConfig(
  input: SdkInitInput = {},
): NormalizedSdkConfig {
  const profiles = normalizeSdkProfiles(input.profiles || {});
  const selectedProfile =
    typeof input.profile === "string"
      ? input.profile
      : typeof input.crawl?.profile === "string"
        ? input.crawl.profile
        : undefined;
  const profileDefaults =
    selectedProfile && selectedProfile !== "default"
      ? mergeProfileConfig(profiles.default, profiles[selectedProfile])
      : profiles.default;
  const normalizedFeatures = mergeProfileFeatures(
    mergeProfileFeatures(profileDefaults?.features, input.crawl?.features),
    input.features,
  );
  const extract: SdkExtractDefaults = {
    cache: input.cache ?? profileDefaults?.cache ?? true,
    screenshots:
      typeof input.screenshots === "boolean"
        ? input.screenshots
        : typeof input.crawl?.screenshots === "boolean"
          ? input.crawl.screenshots
          : typeof profileDefaults?.screenshots === "boolean"
            ? profileDefaults.screenshots
            : false,
    screenshot:
      typeof input.screenshot === "boolean"
        ? input.screenshot
        : typeof input.crawl?.screenshot === "boolean"
          ? input.crawl.screenshot
          : profileDefaults?.screenshot,
    outputDir:
      input.outputDir ||
      input.artifacts?.outputDir ||
      input.crawl?.outputDir ||
      profileDefaults?.outputDir ||
      ".flydesign",
    emitFiles:
      typeof input.emitFiles === "boolean"
        ? input.emitFiles
        : typeof input.artifacts?.emitFiles === "boolean"
          ? input.artifacts.emitFiles
          : typeof profileDefaults?.emitFiles === "boolean"
            ? profileDefaults.emitFiles
            : true,
    pages:
      typeof input.pages === "number"
        ? input.pages
        : typeof input.crawl?.pages === "number"
          ? input.crawl.pages
          : profileDefaults?.pages,
    responsive:
      typeof input.responsive === "boolean"
        ? input.responsive
        : typeof input.crawl?.responsive === "boolean"
          ? input.crawl.responsive
          : profileDefaults?.responsive,
    interact:
      typeof input.interact === "boolean"
        ? input.interact
        : typeof input.crawl?.interact === "boolean"
          ? input.crawl.interact
          : profileDefaults?.interact,
    deepInteract:
      typeof input.deepInteract === "boolean"
        ? input.deepInteract
        : typeof input.crawl?.deepInteract === "boolean"
          ? input.crawl.deepInteract
          : profileDefaults?.deepInteract,
    platforms: input.platforms || input.crawl?.platforms || profileDefaults?.platforms,
    mode: input.mode || input.crawl?.mode || profileDefaults?.mode,
    ignore: input.ignore || input.crawl?.ignore || profileDefaults?.ignore,
    wsEndpoint:
      input.wsEndpoint || input.crawl?.wsEndpoint || profileDefaults?.wsEndpoint,
    browserArgs:
      Array.isArray(input.browserArgs)
        ? input.browserArgs
        : Array.isArray(input.crawl?.browserArgs)
          ? input.crawl.browserArgs
          : profileDefaults?.browserArgs,
    serverless:
      typeof input.serverless === "boolean"
        ? input.serverless
        : typeof input.crawl?.serverless === "boolean"
          ? input.crawl.serverless
          : profileDefaults?.serverless,
    artifactMode:
      input.artifactMode ||
      input.artifacts?.artifactMode ||
      input.crawl?.artifactMode ||
      profileDefaults?.artifactMode,
    timeoutMs:
      typeof input.timeoutMs === "number"
        ? input.timeoutMs
        : typeof input.crawl?.timeoutMs === "number"
          ? input.crawl.timeoutMs
          : profileDefaults?.timeoutMs,
    profile: selectedProfile,
    features: normalizedFeatures,
  };

  return {
    extract,
    ai: {
      enabled: input.ai?.enabled ?? Boolean(input.ai?.adapter || input.ai?.apiKey),
      provider: input.ai?.provider || "openai",
      apiKey: input.ai?.apiKey,
      model: input.ai?.model,
      adapter: input.ai?.adapter,
      mode: input.ai?.mode,
      fetch: input.ai?.fetch,
      maxRetries: input.ai?.maxRetries,
    },
    monitoring: {
      enabled: input.monitoring?.enabled ?? false,
      snapshotDir:
        input.monitoring?.snapshotDir || extract.outputDir || ".flydesign",
      thresholds: {
        colorChange: input.monitoring?.thresholds?.colorChange ?? 0.2,
        typographyChange: input.monitoring?.thresholds?.typographyChange ?? 0.2,
        identityChange: input.monitoring?.thresholds?.identityChange ?? true,
        benchmarkChange: input.monitoring?.thresholds?.benchmarkChange ?? 0.25,
      },
      onAlert: input.monitoring?.onAlert,
      webhookUrl: input.monitoring?.webhookUrl,
      persistSnapshots: input.monitoring?.persistSnapshots ?? true,
    },
    logging: input.logging || {},
    analytics: input.analytics || {},
    profiles,
  };
}
