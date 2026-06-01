import chromium from "@sparticuz/chromium-min";
import { chromium as playwrightChromium } from "playwright-core";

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

export async function launchChromium(options: LaunchChromiumOptions = {}) {
  const maxAttempts = Math.max(1, options.maxLaunchAttempts ?? 3);

  // On macOS the @sparticuz/chromium binary is a Linux ELF — it cannot run.
  // Fall back to the Playwright-managed Chromium for local development.
  const executablePath = IS_MAC
    ? undefined
    : await chromium.executablePath(CHROMIUM_PACK_URL);
  const args = IS_MAC
    ? (options.args ?? [])
    : [...(Array.isArray(chromium.args) ? chromium.args : []), ...(options.args ?? [])];

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await playwrightChromium.launch({
        headless: options.headless ?? true,
        ...(executablePath && { executablePath }),
        args,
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
