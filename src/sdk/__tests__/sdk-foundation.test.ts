import { describe, expect, it } from "@rstest/core";
import { analyzeBrandIdentityAudit } from "../brand-audit";
import { resolveArtifactDelivery } from "../artifacts";
import { normalizeSdkConfig } from "../config";
import {
  mergeExtractOptions,
  resolveExtractFeatureGates,
} from "../extraction/extract-options";
import { compareBrandSnapshots, createBrandSnapshot } from "../monitoring/brand-monitor";
import { createSdkMethodRunner } from "../method-runner";
import {
  createResponseMeta,
  errorResponse,
  successResponse,
} from "../response";
import { extractStackIntel } from "../../cues/intel.cue";
import {
  extractAssetsSlice,
  extractBrandVoiceSlice,
  extractDesignPaletteSlice,
  extractFontFamiliesSlice,
  extractTechStackSlice,
} from "../modular-extraction";
import { toModeExtractResult } from "../../modes/design-language.mode";

describe("sdk foundation", () => {
  it("creates standardized success and error envelopes", () => {
    const meta = createResponseMeta({
      durationMs: 12,
      version: "1.0.6",
      source: "sdk.test",
      requestId: "req-1",
      runtime: {
        browserMode: "remote",
        browserTarget: "remote-cdp",
        timeoutMs: 12_000,
        wsEndpoint: "wss://browserless.example/playwright",
        browserArgs: [],
        artifactMode: "disk",
        profile: "remote",
      },
      artifacts: {
        mode: "disk",
        captureInMemory: false,
        writeToDisk: true,
        outputDir: ".flydesign",
        fileCount: 2,
      },
    });

    const ok = successResponse({ value: 1 }, meta);
    const fail = errorResponse(
      {
        code: "analysis_failed",
        message: "Failed",
        source: "sdk.test",
        retryable: false,
      },
      meta,
    );

    expect(ok.ok).toBe(true);
    expect(ok.data.value).toBe(1);
    expect(ok.meta.runtime?.browserMode).toBe("remote");
    expect(ok.meta.artifacts?.mode).toBe("disk");
    expect(fail.ok).toBe(false);
    expect(fail.error?.code).toBe("analysis_failed");
  });

  it("preserves extraction runtime metadata for mode results and sdk responses", async () => {
    const requestEvents: Array<{
      lifecycle?: string;
      runtime?: unknown;
      artifacts?: unknown;
      cached?: boolean;
    }> = [];
    const responseEvents: Array<{
      lifecycle?: string;
      meta?: { runtime?: unknown; artifacts?: unknown };
    }> = [];
    const metricEvents: Array<{
      lifecycle?: string;
      meta?: { runtime?: unknown; artifacts?: unknown };
      artifacts?: unknown;
      cached?: boolean;
      tags?: Record<string, string | number | boolean>;
    }> = [];
    const runtime = {
      browserMode: "remote" as const,
      browserTarget: "remote-cdp" as const,
      timeoutMs: 18_000,
      wsEndpoint: "wss://browserless.example/playwright",
      browserArgs: [],
      artifactMode: "disk" as const,
      profile: "remote" as const,
    };
    const artifacts = {
      mode: "disk" as const,
      captureInMemory: false,
      writeToDisk: true,
      outputDir: ".flydesign",
      fileCount: 3,
    };
    const design = {
      meta: {
        url: "https://example.com",
        title: "Example",
        timestamp: "2026-01-01T00:00:00.000Z",
        elementCount: 12,
        pagesAnalyzed: 1,
        cached: true,
        runtime,
        artifacts,
      },
      colors: {},
      typography: {},
      spacing: {},
      borders: {},
      shadows: {},
      warnings: [],
    };
    const modeResult = toModeExtractResult(design, "overview") as {
      meta: { runtime?: typeof runtime };
    };

    expect(modeResult.meta.runtime).toEqual(runtime);

    const runMethod = createSdkMethodRunner(
      "1.0.6",
      normalizeSdkConfig({
        logging: {
          onRequest(event) {
            requestEvents.push(event);
          },
          onResponse(event) {
            responseEvents.push(event);
          },
        },
        analytics: {
          onMetric(event) {
            metricEvents.push(event);
          },
        },
      }),
    );
    const response = await runMethod(
      "extract",
      "sdk.extract",
      async () => modeResult,
      {
        code: "crawl_failed",
        message: "extract failed",
      },
      {
        input: "https://example.com",
        runtime,
        artifacts,
        cached: true,
      },
    );

    expect(response.ok).toBe(true);
    expect(response.meta.runtime).toEqual(runtime);
    expect(response.meta.artifacts).toEqual(artifacts);
    expect(response.meta.cached).toBe(true);
    expect(requestEvents[0]?.lifecycle).toBe("start");
    expect(requestEvents[0]?.runtime).toEqual(runtime);
    expect(requestEvents[0]?.artifacts).toEqual(artifacts);
    expect(requestEvents[0]?.cached).toBe(true);
    expect(responseEvents[0]?.meta?.runtime).toEqual(runtime);
    expect(responseEvents[0]?.meta?.artifacts).toEqual(artifacts);
    expect(responseEvents[0]?.lifecycle).toBe("success");
    expect(metricEvents[0]?.meta?.runtime).toEqual(runtime);
    expect(metricEvents[0]?.artifacts).toEqual(artifacts);
    expect(metricEvents[0]?.cached).toBe(true);
    expect(metricEvents[0]?.lifecycle).toBe("success");
    expect(metricEvents[0]?.tags?.cacheState).toBe("hit");
    expect(metricEvents[0]?.tags?.artifactMode).toBe("disk");
  });

  it("derives observability metadata from nested design results and preserves it on errors", async () => {
    const errorEvents: Array<{
      lifecycle?: string;
      runtime?: unknown;
      artifacts?: unknown;
      cached?: boolean;
    }> = [];
    const metricEvents: Array<{
      lifecycle?: string;
      runtime?: unknown;
      artifacts?: unknown;
      cached?: boolean;
    }> = [];
    const runtime = {
      browserMode: "local" as const,
      browserTarget: "playwright" as const,
      timeoutMs: 30_000,
      browserArgs: ["--disable-dev-shm-usage"],
      artifactMode: "memory" as const,
      profile: "local" as const,
    };
    const artifacts = {
      mode: "memory" as const,
      captureInMemory: true,
      writeToDisk: false,
      outputDir: ".flydesign",
      fileCount: 1,
    };
    const runMethod = createSdkMethodRunner(
      "1.0.6",
      normalizeSdkConfig({
        logging: {
          onError(event) {
            errorEvents.push(event);
          },
        },
        analytics: {
          onMetric(event) {
            metricEvents.push(event);
          },
        },
      }),
    );

    const success = await runMethod(
      "analyze",
      "sdk.analyze",
      async () => ({
        design: {
          meta: {
            runtime,
            artifacts,
            cached: true,
          },
        },
        score: { overall: 92 },
      }),
      {
        code: "analysis_failed",
        message: "analyze failed",
      },
    );

    const failure = await runMethod(
      "extract",
      "sdk.extract",
      async () => {
        throw new Error("boom");
      },
      {
        code: "crawl_failed",
        message: "extract failed",
      },
      {
        input: "https://example.com",
        runtime,
        artifacts,
        cached: false,
      },
    );

    expect(success.ok).toBe(true);
    expect(success.meta.runtime).toEqual(runtime);
    expect(success.meta.artifacts).toEqual(artifacts);
    expect(success.meta.cached).toBe(true);
    expect(failure.ok).toBe(false);
    expect(failure.meta.runtime).toEqual(runtime);
    expect(failure.meta.artifacts).toEqual(artifacts);
    expect(failure.meta.cached).toBe(false);
    expect(errorEvents[0]?.lifecycle).toBe("error");
    expect(errorEvents[0]?.runtime).toEqual(runtime);
    expect(errorEvents[0]?.artifacts).toEqual(artifacts);
    expect(errorEvents[0]?.cached).toBe(false);
    expect(metricEvents[1]?.lifecycle).toBe("error");
    expect(metricEvents[1]?.runtime).toEqual(runtime);
    expect(metricEvents[1]?.artifacts).toEqual(artifacts);
  });

  it("normalizes nested SDK config without losing extraction defaults", () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const config = normalizeSdkConfig({
      crawl: { pages: 4, responsive: true },
      artifacts: { outputDir: ".sdk-artifacts", emitFiles: false },
      ai: {
        enabled: true,
        provider: "openai",
        apiKey: "test-key",
        mode: "deferred",
        fetch: fetchImpl,
        maxRetries: 3,
      },
      monitoring: { enabled: true },
    });

    expect(config.extract.pages).toBe(4);
    expect(config.extract.responsive).toBe(true);
    expect(config.extract.outputDir).toBe(".sdk-artifacts");
    expect(config.extract.emitFiles).toBe(false);
    expect(config.ai.enabled).toBe(true);
    expect(config.ai.mode).toBe("deferred");
    expect(config.ai.fetch).toBe(fetchImpl);
    expect(config.ai.maxRetries).toBe(3);
    expect(config.monitoring.enabled).toBe(true);
  });

  it("applies profile defaults before init config and per-call overrides", () => {
    const config = normalizeSdkConfig({
      profile: "serverless",
      profiles: {
        serverless: {
          timeoutMs: 15_000,
          browserArgs: ["--profile-browser-flag"],
          responsive: false,
        },
      },
      crawl: {
        browserArgs: ["--init-browser-flag"],
      },
      timeoutMs: 25_000,
      responsive: true,
    });

    const merged = mergeExtractOptions(config.extract, {
      timeoutMs: 35_000,
      responsive: false,
    });

    expect(config.extract.emitFiles).toBe(false);
    expect(config.extract.serverless).toBe(true);
    expect(config.extract.timeoutMs).toBe(25_000);
    expect(config.extract.browserArgs).toEqual(["--init-browser-flag"]);
    expect(config.extract.responsive).toBe(true);
    expect(merged.timeoutMs).toBe(35_000);
    expect(merged.responsive).toBe(false);
  });

  it("merges profile runtime defaults with crawl and init overrides deterministically", () => {
    const config = normalizeSdkConfig({
      profiles: {
        default: {
          timeoutMs: 8_000,
          browserArgs: ["--default-browser-flag"],
          features: {
            assetHeavy: false,
            dark: false,
          },
        },
        remote: {
          wsEndpoint: "wss://browserless.example/playwright",
          artifactMode: "memory",
          features: {
            responsive: true,
          },
        },
      },
      crawl: {
        profile: "remote",
        browserArgs: ["--crawl-browser-flag"],
        artifactMode: "both",
        features: {
          screenshots: true,
        },
      },
      timeoutMs: 12_000,
      features: {
        dark: true,
      },
    });

    expect(config.extract.profile).toBe("remote");
    expect(config.extract.emitFiles).toBe(false);
    expect(config.extract.timeoutMs).toBe(12_000);
    expect(config.extract.browserArgs).toEqual(["--crawl-browser-flag"]);
    expect(config.extract.wsEndpoint).toBe(
      "wss://browserless.example/playwright",
    );
    expect(config.extract.artifactMode).toBe("both");
    expect(config.extract.features).toEqual({
      assetHeavy: false,
      dark: true,
      responsive: true,
      screenshots: true,
    });
  });

  it("keeps the default profile path aligned with current extraction defaults", () => {
    const config = normalizeSdkConfig({});

    expect(config.extract.cache).toBe(true);
    expect(config.extract.screenshots).toBe(false);
    expect(config.extract.outputDir).toBe(".flydesign");
    expect(config.extract.emitFiles).toBe(true);
    expect(config.extract.profile).toBeUndefined();
    expect(config.extract.serverless).toBeUndefined();
  });

  it("resolves extraction feature gates without changing legacy defaults", () => {
    expect(resolveExtractFeatureGates({})).toEqual({
      responsive: false,
      dark: false,
      screenshots: false,
      assetHeavy: true,
    });

    expect(
      resolveExtractFeatureGates({
        responsive: true,
        screenshots: true,
      }),
    ).toEqual({
      responsive: true,
      dark: false,
      screenshots: true,
      assetHeavy: true,
    });
  });

  it("lets explicit feature flags override legacy extraction toggles", () => {
    expect(
      resolveExtractFeatureGates({
        responsive: true,
        screenshots: true,
        dark: false,
        features: {
          responsive: false,
          dark: true,
          screenshots: false,
          assetHeavy: false,
        },
      }),
    ).toEqual({
      responsive: false,
      dark: true,
      screenshots: false,
      assetHeavy: false,
    });
  });

  it("resolves artifact delivery without changing legacy emitFiles behavior", () => {
    expect(resolveArtifactDelivery({ emitFiles: false })).toEqual({
      artifactMode: undefined,
      captureInMemory: false,
      writeToDisk: false,
    });
    expect(resolveArtifactDelivery({ artifactMode: "memory" })).toEqual({
      artifactMode: "memory",
      captureInMemory: true,
      writeToDisk: false,
    });
    expect(
      resolveArtifactDelivery({ artifactMode: "memory", emitFiles: true }),
    ).toEqual({
      artifactMode: "both",
      captureInMemory: true,
      writeToDisk: true,
    });
    expect(
      resolveArtifactDelivery({ artifactMode: "disk", emitFiles: false }),
    ).toEqual({
      artifactMode: "disk",
      captureInMemory: false,
      writeToDisk: true,
    });
    expect(
      resolveArtifactDelivery({ artifactMode: "both", emitFiles: false }),
    ).toEqual({
      artifactMode: "both",
      captureInMemory: true,
      writeToDisk: true,
    });
  });

  it("derives artifact observability metadata from in-memory payloads", async () => {
    const responseEvents: Array<{
      lifecycle?: string;
      meta?: { artifacts?: unknown };
    }> = [];
    const metricEvents: Array<{
      lifecycle?: string;
      artifacts?: unknown;
      tags?: Record<string, string | number | boolean>;
    }> = [];
    const runtime = {
      browserMode: "local" as const,
      browserTarget: "playwright" as const,
      timeoutMs: 30_000,
      browserArgs: [],
      artifactMode: "memory" as const,
      profile: "local" as const,
    };
    const runMethod = createSdkMethodRunner(
      "1.0.6",
      normalizeSdkConfig({
        logging: {
          onResponse(event) {
            responseEvents.push(event);
          },
        },
        analytics: {
          onMetric(event) {
            metricEvents.push(event);
          },
        },
      }),
    );

    const response = await runMethod(
      "extract",
      "sdk.extract",
      async () => ({
        meta: {
          runtime,
        },
        artifacts: {
          mode: "memory" as const,
          outputDir: ".flydesign",
          files: [
            {
              fileName: "example-design-language.json",
              relativePath: "example-design-language.json",
              absolutePath: "/tmp/example-design-language.json",
              mediaType: "application/json" as const,
              content: "{}",
            },
          ],
        },
      }),
      {
        code: "crawl_failed",
        message: "extract failed",
      },
      {
        input: "https://example.com",
        runtime,
      },
    );

    expect(response.ok).toBe(true);
    expect(response.meta.artifacts).toEqual({
      mode: "memory",
      captureInMemory: true,
      writeToDisk: false,
      outputDir: ".flydesign",
      fileCount: 1,
    });
    expect(responseEvents[0]?.lifecycle).toBe("success");
    expect(responseEvents[0]?.meta?.artifacts).toEqual(response.meta.artifacts);
    expect(metricEvents[0]?.artifacts).toEqual(response.meta.artifacts);
    expect(metricEvents[0]?.tags?.artifactMode).toBe("memory");
  });

  it("builds a concise brand audit from extracted-style input", () => {
    const result = analyzeBrandIdentityAudit({
      colors: {
        all: [{ hex: "#111827" }, { hex: "#2563eb" }],
        primary: { hex: "#2563eb" },
      },
      typography: {
        families: [{ name: "Inter" }, "JetBrains Mono"],
      },
      brandIdentity: {
        primaryLogo: { label: "wordmark" },
        themeColor: "#2563eb",
      },
      interactionSignature: {
        consistency: "high",
      },
      messagingArchitecture: {
        proofModules: ["logos", "stats"],
      },
      themeRelationships: {
        hasDarkMode: true,
      },
      composition: {
        heroPattern: "split-hero",
        pacing: "balanced",
      },
    });

    expect(result.summary).toContain("Brand identity");
    expect(result.strengths.length).toBeGreaterThan(0);
    expect(result.metrics.hasDarkMode).toBe(true);
  });

  it("preserves empty asset result shapes when asset-heavy data is unavailable", () => {
    const result = extractAssetsSlice({
      meta: {
        url: "https://example.com",
        title: "Example",
        timestamp: "2026-01-01T00:00:00.000Z",
        pagesAnalyzed: 1,
      },
      brandIdentity: {
        primaryLogo: null,
        alternateLogos: [],
        favicons: [],
        manifest: null,
        themeColor: null,
      },
      fonts: {
        fonts: [],
        googleFontsUrl: "",
        links: { googleFonts: [], cdn: [], selfHosted: [], all: [] },
        systemFonts: [],
      },
      _raw: {
        light: {},
      },
    });

    expect(result.logos).toEqual([]);
    expect(result.fonts).toEqual([]);
    expect(result.images).toEqual([]);
    expect(result.manifest).toBeNull();
    expect(result.themeColor).toBeNull();
  });

  it("creates and compares monitoring snapshots", () => {
    const previous = createBrandSnapshot({
      meta: { url: "https://example.com" },
      colors: { primary: { hex: "#111827" } },
      typography: { families: [{ name: "Inter" }] },
      brandIdentity: { primaryLogo: { label: "wordmark" } },
      composition: { heroPattern: "split-hero" },
      messagingArchitecture: { headlineFormula: "outcome-led" },
      interactionSignature: { hoverTreatment: "underline" },
    });

    const current = createBrandSnapshot({
      meta: { url: "https://example.com" },
      colors: { primary: { hex: "#2563eb" } },
      typography: { families: [{ name: "Inter" }, "JetBrains Mono"] },
      brandIdentity: { primaryLogo: { label: "wordmark" } },
      composition: { heroPattern: "feature-grid" },
      messagingArchitecture: { headlineFormula: "credibility-led" },
      interactionSignature: { hoverTreatment: "lift" },
    });

    const diff = compareBrandSnapshots(current, previous);
    expect(diff.changed).toBe(true);
    expect(diff.changes).toContain("primaryColor");
    expect(diff.changes).toContain("heroPattern");
  });

  it("expands stack intel categories for SDK consumers", () => {
    const intel = extractStackIntel({
      scripts: [
        "https://cdn.segment.io/analytics.js",
        "https://js.stripe.com/v3",
        "https://static.intercomcdn.com/widget.js",
        "https://example.vercel.app/_vercel/insights/script.js",
      ],
      metas: [
        { name: "generator", content: "Next.js app" },
      ],
      classNameSample: ["tailwind", "__next", "radix-dropdown"],
    });

    expect(intel.analytics).toContain("segment");
    expect(intel.frontend).toContain("next.js");
    expect(intel.hosting).toContain("vercel");
    expect(intel.designSystem).toContain("tailwindcss");
    expect(intel.support).toContain("intercom");
    expect(intel.commerce).toContain("stripe");
    expect(intel.evidence.scripts.length).toBeGreaterThan(0);
  });

  it("builds modular palette, font, asset, voice, and stack slices", () => {
    const design = {
      meta: { url: "https://example.com", title: "Example" },
      colors: {
        primary: { hex: "#2563eb" },
        secondary: { hex: "#111827" },
        accent: { hex: "#22c55e" },
        neutrals: [{ hex: "#f3f4f6" }],
        backgrounds: ["#ffffff"],
        text: ["#111827"],
        all: [
          { hex: "#2563eb", count: 10 },
          { hex: "#111827", count: 8 },
          { hex: "#22c55e", count: 2 },
        ],
      },
      typography: {
        families: [{ name: "Inter", count: 12, usage: "all" }],
      },
      fonts: {
        fonts: [
          {
            family: "Inter",
            provider: "google-fonts",
            assetUrls: ["https://fonts.gstatic.com/s/inter.woff2"],
            weights: ["400", "600"],
            styles: ["normal"],
            license: "open-source (provider-dependent)",
          },
        ],
        googleFontsUrl:
          "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap",
        links: {
          googleFonts: [
            "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap",
          ],
          cdn: ["https://fonts.gstatic.com/s/inter.woff2"],
          selfHosted: [],
          all: ["https://fonts.gstatic.com/s/inter.woff2"],
          stylesheets: [
            "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap",
          ],
        },
        systemFonts: ["Arial"],
      },
      brandIdentity: {
        primaryLogo: {
          src: "https://example.com/logo.svg",
          kind: "logo",
          label: "Example logo",
        },
        alternateLogos: [],
        favicons: [{ src: "https://example.com/favicon.ico", kind: "favicon" }],
        manifest: "https://example.com/site.webmanifest",
        themeColor: "#2563eb",
      },
      voice: {
        tone: "friendly",
        pronoun: "we→you",
        headingStyle: "Sentence case",
        headingLengthClass: "balanced",
        ctaVerbs: [{ value: "start", count: 4 }],
        buttonPatterns: [{ value: "start free", count: 2 }],
        sampleHeadings: ["Build faster with design clarity"],
      },
      stackIntel: {
        frontend: ["next.js", "react"],
        designSystem: ["tailwindcss"],
        commerce: ["shopify"],
        observability: ["datadog"],
        support: ["zendesk"],
        signals: { scriptCount: 10, metaCount: 4 },
      },
      _raw: {
        light: {
          logos: [
            {
              src: "https://example.com/logo.svg",
              alt: "Example logo",
              width: 120,
              height: 32,
              format: "svg",
              sourceType: "image",
            },
          ],
          images: [
            {
              src: "https://example.com/hero.jpg",
              alt: "Hero visual",
              width: 1200,
              height: 800,
              naturalWidth: 1200,
              naturalHeight: 800,
              format: "jpg",
              transferSize: 180000,
            },
          ],
          fontData: {
            stylesheetLinks: [
              "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap",
            ],
          },
        },
      },
    };

    const palette = extractDesignPaletteSlice(design);
    const fonts = extractFontFamiliesSlice(design);
    const assets = extractAssetsSlice(design);
    const voice = extractBrandVoiceSlice(design);
    const stack = extractTechStackSlice(design);

    expect(palette.palette.primary).toBe("#2563eb");
    expect(palette.score.overall).toBeGreaterThan(50);
    expect(fonts.families[0].family).toBe("Inter");
    expect(assets.logos[0].url).toBe("https://example.com/logo.svg");
    expect(assets.fonts.length).toBeGreaterThan(0);
    expect(voice.voice.tone).toBe("friendly");
    expect(stack.summary.some((entry) => entry.includes("frontend"))).toBe(true);
  });
});
