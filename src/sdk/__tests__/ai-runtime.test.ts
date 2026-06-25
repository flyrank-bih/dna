import { describe, expect, it } from "@rstest/core";
import {
  init,
  type DesignLanguageResult,
} from "../../index";
import { type AiRuntimeOptions } from "../ai/ai.types";

function createDesignFixture(): DesignLanguageResult {
  return {
    meta: {
      url: "https://example.com",
      title: "Example",
      timestamp: new Date().toISOString(),
      elementCount: 10,
      pagesAnalyzed: 1,
    },
    colors: { primary: { hex: "#2563eb" } },
    typography: { families: ["Inter"] },
    spacing: {},
    shadows: {},
    borders: {},
    variables: {},
    breakpoints: [],
    animations: {},
    components: {},
    accessibility: {},
    gradients: {},
    zIndex: {},
    icons: {},
    fonts: {},
    images: {},
    componentScreenshots: {},
    stack: {},
    cssHealth: null,
    regions: [],
    componentClusters: [],
    layout: { pattern: "split-hero" },
    modernCss: {},
    wideGamut: {},
    tokenSources: [],
    interactionStates: {},
    motion: {},
    componentAnatomy: [],
    voice: { tone: "confident" },
    composition: { density: "balanced" },
    artDirection: {},
    messagingArchitecture: { headlineFormula: "outcome-led" },
    brandIdentity: { primaryLogo: { label: "Example" } },
    assets: {
      meta: { url: "https://example.com", title: "Example" },
      logos: [],
      fonts: [],
      images: [],
      manifest: null,
      themeColor: null,
    },
    warnings: [],
    score: null,
  } as unknown as DesignLanguageResult;
}

function createInsightsFixture() {
  return {
    summary: "Use a tighter system.",
    priorities: ["Standardize hero rhythm."],
    paletteApproach: ["Limit CTA accents to one primary action color."],
    typographyApproach: ["Use one display family and one body family."],
    layoutApproach: ["Reuse one landing-page grid."],
    brandScalingApproach: ["Normalize logo lockups across surfaces."],
    voiceApproach: ["Reuse the same CTA verb pattern."],
    confidence: 91,
    provider: "mock-provider",
  };
}

describe("ai runtime controls", () => {
  it("forwards inline fetch and retry controls to AI providers", async () => {
    const calls: AiRuntimeOptions[] = [];
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const adapter = {
      name: "capturing-adapter",
      async generateJson<TOutput>(
        _input: unknown,
        runtime?: AiRuntimeOptions,
      ) {
        calls.push(runtime || {});
        return {
          data: createInsightsFixture() as TOutput,
          usage: { model: "captured-model" },
        };
      },
    };

    const result = await init({ ai: { adapter } }).extractAiInsights(
      createDesignFixture(),
      {
        ai: { mode: "inline", fetch: fetchImpl, maxRetries: 4 },
      },
    );

    if (!result.ok) {
      throw new Error("Expected extractAiInsights to succeed.");
    }
    if ("items" in result.data) {
      throw new Error("Expected a single extractAiInsights result.");
    }

    expect(calls.length).toBe(1);
    expect(calls[0]?.mode).toBe("inline");
    expect(calls[0]?.fetch).toBe(fetchImpl);
    expect(calls[0]?.maxRetries).toBe(4);
    expect(result.data.provider).toBe("captured-model");
  });

  it("keeps deferred AI execution deterministic without calling the provider", async () => {
    let callCount = 0;
    const adapter = {
      name: "deferred-adapter",
      async generateJson<TOutput>() {
        callCount += 1;
        return {
          data: createInsightsFixture() as TOutput,
          usage: { model: "should-not-run" },
        };
      },
    };

    const result = await init({ ai: { adapter } }).extractAiInsights(
      createDesignFixture(),
      {
        ai: { mode: "deferred" },
      },
    );

    if (!result.ok) {
      throw new Error("Expected extractAiInsights to succeed.");
    }
    if ("items" in result.data) {
      throw new Error("Expected a single extractAiInsights result.");
    }

    expect(callCount).toBe(0);
    expect(result.data.provider).toBe("deterministic");
  });

  it("keeps combined AI methods operational when AI mode is off", async () => {
    let callCount = 0;
    const adapter = {
      name: "off-adapter",
      async generateJson<TOutput>() {
        callCount += 1;
        return {
          data: createInsightsFixture() as TOutput,
          usage: { model: "should-not-run" },
        };
      },
    };

    const result = await init({
      ai: { adapter, mode: "off" },
    }).runCombinedAiMethods(createDesignFixture());

    if (!result.ok) {
      throw new Error("Expected runCombinedAiMethods to succeed.");
    }
    if ("items" in result.data) {
      throw new Error("Expected a single runCombinedAiMethods result.");
    }

    expect(callCount).toBe(0);
    expect(result.data.extractAiInsights.provider).toBe("deterministic");
    expect(result.data.suggestEnhancements.suggestions.length).toBeGreaterThan(0);
  });

  it("preserves the legacy boolean AI toggle for existing adapters", async () => {
    let callCount = 0;
    const legacyAdapter = {
      name: "legacy-adapter",
      async generateJson<TOutput>(_input: unknown) {
        callCount += 1;
        return {
          data: createInsightsFixture() as TOutput,
          usage: { model: "legacy-inline" },
        };
      },
    };

    const result = await init({ ai: { adapter: legacyAdapter } }).extractAiInsights(
      createDesignFixture(),
      {
        ai: true,
      },
    );

    if (!result.ok) {
      throw new Error("Expected extractAiInsights to succeed.");
    }
    if ("items" in result.data) {
      throw new Error("Expected a single extractAiInsights result.");
    }

    expect(callCount).toBe(1);
    expect(result.data.provider).toBe("legacy-inline");
  });

  it("inherits init-level AI fetch and retry controls for boolean per-call requests", async () => {
    const calls: AiRuntimeOptions[] = [];
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const adapter = {
      name: "default-runtime-adapter",
      async generateJson<TOutput>(
        _input: unknown,
        runtime?: AiRuntimeOptions,
      ) {
        calls.push(runtime || {});
        return {
          data: createInsightsFixture() as TOutput,
          usage: { model: "default-runtime-model" },
        };
      },
    };

    const result = await init({
      ai: {
        adapter,
        mode: "inline",
        fetch: fetchImpl,
        maxRetries: 2,
      },
    }).extractAiInsights(createDesignFixture(), {
      ai: true,
    });

    if (!result.ok) {
      throw new Error("Expected extractAiInsights to succeed.");
    }
    if ("items" in result.data) {
      throw new Error("Expected a single extractAiInsights result.");
    }

    expect(calls.length).toBe(1);
    expect(calls[0]?.mode).toBe("inline");
    expect(calls[0]?.fetch).toBe(fetchImpl);
    expect(calls[0]?.maxRetries).toBe(2);
    expect(result.data.provider).toBe("default-runtime-model");
  });
});
