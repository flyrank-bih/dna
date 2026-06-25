import { describe, expect, it } from "@rstest/core";
import { resolveBrowserRuntimePlan } from "../playwright-runtime.helper";

describe("playwright runtime helper", () => {
  it("preserves the remote browser path when wsEndpoint is provided", () => {
    const plan = resolveBrowserRuntimePlan({
      wsEndpoint: "wss://browserless.example/playwright",
      timeoutMs: 12_000,
      browserArgs: ["--ignored-remote-arg"],
      serverless: true,
    });

    expect(plan.connectOptions).toEqual({
      wsEndpoint: "wss://browserless.example/playwright",
      timeout: 12_000,
    });
    expect(plan.launchOptions).toBeUndefined();
    expect(plan.metadata.browserMode).toBe("remote");
    expect(plan.metadata.browserTarget).toBe("remote-cdp");
    expect(plan.metadata.browserArgs).toEqual([]);
  });

  it("keeps the local path configurable between playwright and bundled chromium", () => {
    const localPlan = resolveBrowserRuntimePlan({
      browserArgs: ["--foo"],
      serverless: false,
      platform: "linux",
    });
    const bundledPlan = resolveBrowserRuntimePlan({
      browserArgs: ["--bar"],
      serverless: true,
      platform: "linux",
    });

    expect(localPlan.metadata.browserMode).toBe("local");
    expect(localPlan.metadata.browserTarget).toBe("playwright");
    expect(localPlan.metadata.browserArgs).toEqual(["--foo"]);
    expect(localPlan.launchOptions?.serverless).toBe(false);

    expect(bundledPlan.metadata.browserMode).toBe("local");
    expect(bundledPlan.metadata.browserTarget).toBe("serverless-chromium");
    expect(bundledPlan.metadata.browserArgs).toEqual(["--bar"]);
    expect(bundledPlan.launchOptions?.serverless).toBe(true);
  });

  it("falls back to playwright on macOS even when serverless is requested", () => {
    const plan = resolveBrowserRuntimePlan({
      browserArgs: ["--mac-flag"],
      serverless: true,
      platform: "darwin",
    });

    expect(plan.metadata.browserMode).toBe("local");
    expect(plan.metadata.browserTarget).toBe("playwright");
    expect(plan.metadata.browserArgs).toEqual(["--mac-flag"]);
    expect(plan.launchOptions?.serverless).toBe(false);
  });
});
