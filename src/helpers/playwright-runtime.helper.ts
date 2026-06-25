import chromium from "@sparticuz/chromium-min";
import { chromium as playwrightChromium } from "playwright-core";
import type {
  BrowserRuntimeMetadata,
  BrowserRuntimeMode,
  BrowserRuntimeTarget,
} from "../sdk/runtime";

// Override via CHROMIUM_PACK_URL env var to use a self-hosted or CDN-cached binary.
const _arch = process.arch === "arm64" ? "arm64" : "x64";
const CHROMIUM_PACK_URL =
  process.env.CHROMIUM_PACK_URL ??
  `https://github.com/Sparticuz/chromium/releases/download/v148.0.0/chromium-v148.0.0-pack.${_arch}.tar`;

interface LaunchChromiumOptions {
  headless?: boolean;
  args?: string[];
  maxLaunchAttempts?: number;
  channel?: string;
  timeoutMs?: number;
  serverless?: boolean;
}

interface ResolveBrowserRuntimePlanOptions {
  browserArgs?: string[];
  wsEndpoint?: string;
  timeoutMs?: number;
  serverless?: boolean;
  headless?: boolean;
  maxLaunchAttempts?: number;
  channel?: string;
  platform?: NodeJS.Platform;
}

export interface BrowserRuntimePlan {
  metadata: BrowserRuntimeMetadata;
  launchOptions?: LaunchChromiumOptions;
  connectOptions?: {
    wsEndpoint: string;
    timeout: number;
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableSpawnError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message || "";
  return msg.includes("spawn ETXTBSY") || msg.includes("spawn EBUSY");
}

const IS_MAC = process.platform === "darwin";

function normalizeTimeoutMs(timeoutMs?: number): number {
  return typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : 30_000;
}

function resolveLocalBrowserTarget(
  serverless: boolean | undefined,
  platform: NodeJS.Platform,
): BrowserRuntimeTarget {
  const shouldUseBundledChromium =
    typeof serverless === "boolean" ? serverless : platform !== "darwin";
  return shouldUseBundledChromium && platform !== "darwin"
    ? "serverless-chromium"
    : "playwright";
}

export function resolveBrowserRuntimePlan(
  options: ResolveBrowserRuntimePlanOptions = {},
): BrowserRuntimePlan {
  const timeoutMs = normalizeTimeoutMs(options.timeoutMs);
  const wsEndpoint = options.wsEndpoint?.trim();
  const browserMode: BrowserRuntimeMode = wsEndpoint ? "remote" : "local";

  if (browserMode === "remote") {
    const remoteWsEndpoint = wsEndpoint as string;
    return {
      metadata: {
        browserMode,
        browserTarget: "remote-cdp",
        timeoutMs,
        serverless: options.serverless,
        wsEndpoint: remoteWsEndpoint,
        browserArgs: [],
      },
      connectOptions: {
        wsEndpoint: remoteWsEndpoint,
        timeout: timeoutMs,
      },
    };
  }

  const platform = options.platform ?? process.platform;
  const browserTarget = resolveLocalBrowserTarget(options.serverless, platform);
  const browserArgs = options.browserArgs ?? [];
  const shouldUseBundledChromium = browserTarget === "serverless-chromium";

  return {
    metadata: {
      browserMode,
      browserTarget,
      timeoutMs,
      serverless: options.serverless,
      browserArgs,
    },
    launchOptions: {
      headless: options.headless,
      args: browserArgs,
      maxLaunchAttempts: options.maxLaunchAttempts,
      channel: options.channel,
      timeoutMs,
      serverless: shouldUseBundledChromium,
    },
  };
}

export async function launchChromium(options: LaunchChromiumOptions = {}) {
  const maxAttempts = Math.max(1, options.maxLaunchAttempts ?? 3);
  const shouldUseBundledChromium =
    typeof options.serverless === "boolean" ? options.serverless : !IS_MAC;

  // On macOS the @sparticuz/chromium binary is a Linux ELF — it cannot run.
  // Fall back to the Playwright-managed Chromium for local development.
  const bundledExecutablePath = shouldUseBundledChromium && !IS_MAC
    ? await chromium.executablePath(CHROMIUM_PACK_URL)
    : undefined;
  const args = shouldUseBundledChromium && !IS_MAC
    ? [...(Array.isArray(chromium.args) ? chromium.args : []), ...(options.args ?? [])]
    : (options.args ?? []);

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await playwrightChromium.launch({
        headless: options.headless ?? true,
        ...(bundledExecutablePath && { executablePath: bundledExecutablePath }),
        args,
        timeout: normalizeTimeoutMs(options.timeoutMs),
        ...(options.channel && { channel: options.channel }),
      });
    } catch (error) {
      lastError = error;
      if (isRetryableSpawnError(error) && attempt < maxAttempts) {
        await sleep(150 * attempt);
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

export { playwrightChromium };
