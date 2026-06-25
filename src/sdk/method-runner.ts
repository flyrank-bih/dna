import type { ExtractionArtifactMetadata } from "./artifacts";
import { type NormalizedSdkConfig } from "./config";
import { normalizeSdkError, type SdkErrorCode } from "./errors";
import { type SdkAnalyticsHooks } from "./analytics";
import {
  logError,
  logInfo,
  type SdkLogger,
} from "./logging";
import {
  createResponseMeta,
  errorResponse,
  successResponse,
  type SdkResponse,
} from "./response";
import type { ExtractionRuntimeMetadata } from "./runtime";

export type SdkFallbackErrorCode = SdkErrorCode;

export interface SdkMethodRunContext {
  input?: unknown;
  runtime?: ExtractionRuntimeMetadata;
  artifacts?: ExtractionArtifactMetadata;
  cached?: boolean;
}

interface SdkObservedMetadata {
  runtime?: ExtractionRuntimeMetadata;
  artifacts?: ExtractionArtifactMetadata;
  cached?: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

function metadataCandidates(value: unknown): Array<Record<string, unknown>> {
  const root = asRecord(value);
  if (!root) return [];

  const nestedCandidates = ["design", "data", "result"]
    .map((key) => asRecord(root[key]))
    .filter((candidate): candidate is Record<string, unknown> => Boolean(candidate));

  return [root, ...nestedCandidates];
}

function isRuntimeMetadata(value: unknown): value is ExtractionRuntimeMetadata {
  const record = asRecord(value);
  return Boolean(
    record &&
      typeof record.browserMode === "string" &&
      typeof record.browserTarget === "string" &&
      typeof record.timeoutMs === "number",
  );
}

function isArtifactMetadata(value: unknown): value is ExtractionArtifactMetadata {
  const record = asRecord(value);
  return Boolean(
    record &&
      typeof record.captureInMemory === "boolean" &&
      typeof record.writeToDisk === "boolean",
  );
}

function artifactMetadataFromPayload(
  value: unknown,
): ExtractionArtifactMetadata | undefined {
  const record = asRecord(value);
  if (
    !record ||
    (record.mode !== "memory" && record.mode !== "both") ||
    !Array.isArray(record.files)
  ) {
    return undefined;
  }

  return {
    mode: record.mode,
    captureInMemory: true,
    writeToDisk: record.mode === "both",
    outputDir:
      typeof record.outputDir === "string" ? record.outputDir : undefined,
    fileCount: record.files.length,
  };
}

function extractRuntimeMetadata(
  value: unknown,
): ExtractionRuntimeMetadata | undefined {
  for (const candidate of metadataCandidates(value)) {
    const meta = asRecord(candidate.meta);
    if (isRuntimeMetadata(meta?.runtime)) return meta.runtime;
    if (isRuntimeMetadata(candidate.runtime)) return candidate.runtime;
  }

  return undefined;
}

function extractArtifactMetadata(
  value: unknown,
): ExtractionArtifactMetadata | undefined {
  for (const candidate of metadataCandidates(value)) {
    const meta = asRecord(candidate.meta);
    if (isArtifactMetadata(meta?.artifacts)) return meta.artifacts;
    if (isArtifactMetadata(candidate.artifacts)) return candidate.artifacts;

    const fromMetaPayload = artifactMetadataFromPayload(meta?.artifacts);
    if (fromMetaPayload) return fromMetaPayload;

    const fromPayload = artifactMetadataFromPayload(candidate.artifacts);
    if (fromPayload) return fromPayload;
  }

  return undefined;
}

function extractCachedState(value: unknown): boolean | undefined {
  for (const candidate of metadataCandidates(value)) {
    const meta = asRecord(candidate.meta);
    if (typeof meta?.cached === "boolean") return meta.cached;
    if (typeof candidate.cached === "boolean") return candidate.cached;
  }

  return undefined;
}

function resolveObservedMetadata(
  value: unknown,
  context: SdkMethodRunContext,
): SdkObservedMetadata {
  const cached = extractCachedState(value);

  return {
    runtime: extractRuntimeMetadata(value) || context.runtime,
    artifacts: extractArtifactMetadata(value) || context.artifacts,
    cached: typeof cached === "boolean" ? cached : context.cached,
  };
}

function buildMetricTags(
  observed: SdkObservedMetadata,
  durationMs: number,
): Record<string, string | number | boolean> | undefined {
  const tags: Record<string, string | number | boolean> = {
    durationMs,
  };

  if (observed.runtime) {
    tags.browserMode = observed.runtime.browserMode;
    tags.browserTarget = observed.runtime.browserTarget;
    tags.profile = observed.runtime.profile || "default";
  }

  const artifactMode = observed.artifacts?.mode || observed.runtime?.artifactMode;
  if (artifactMode) {
    tags.artifactMode = artifactMode;
  }

  if (typeof observed.cached === "boolean") {
    tags.cached = observed.cached;
    tags.cacheState = observed.cached ? "hit" : "miss";
  }

  return Object.keys(tags).length > 0 ? tags : undefined;
}

export function createSdkMethodRunner(
  version: string,
  config: NormalizedSdkConfig,
): <TData>(
  method: string,
  source: string,
  action: () => Promise<TData>,
  fallbackError?: { code: SdkFallbackErrorCode; message: string },
  context?: SdkMethodRunContext,
) => Promise<SdkResponse<TData>> {
  const logger: SdkLogger | undefined = config.logging.logger;
  const analytics: SdkAnalyticsHooks = config.analytics;

  return async function runMethod<TData>(
    method: string,
    source: string,
    action: () => Promise<TData>,
    fallbackError: { code: SdkFallbackErrorCode; message: string } = {
      code: "analysis_failed",
      message: `${method} failed`,
    },
    context: SdkMethodRunContext = {},
  ): Promise<SdkResponse<TData>> {
    const startedAt = Date.now();
    const requestId = `${method}-${startedAt}`;
    await config.logging.onRequest?.({
      method,
      requestId,
      lifecycle: "start",
      input: context.input,
      runtime: context.runtime,
      artifacts: context.artifacts,
      cached: context.cached,
    });
    logInfo(logger, `flydesign:${method}:start`, {
      method,
      requestId,
      lifecycle: "start",
      payload: context.input,
      runtime: context.runtime,
      artifacts: context.artifacts,
      cached: context.cached,
    });

    try {
      const data = await action();
      const durationMs = Date.now() - startedAt;
      const observed = resolveObservedMetadata(data, context);
      const meta = createResponseMeta({
        requestId,
        durationMs,
        version,
        source,
        cached: observed.cached,
        runtime: observed.runtime,
        artifacts: observed.artifacts,
      });
      const response = successResponse(data, meta);
      await config.logging.onResponse?.({
        method,
        requestId,
        lifecycle: "success",
        durationMs,
        cached: observed.cached,
        runtime: observed.runtime,
        artifacts: observed.artifacts,
        output: data,
        meta,
      });
      await analytics.onMetric?.({
        method,
        requestId,
        lifecycle: "success",
        ok: true,
        durationMs,
        cached: observed.cached,
        runtime: observed.runtime,
        artifacts: observed.artifacts,
        meta,
        tags: buildMetricTags(observed, durationMs),
      });
      logInfo(logger, `flydesign:${method}:success`, {
        method,
        requestId,
        lifecycle: "success",
        durationMs: meta.durationMs,
        cached: observed.cached,
        runtime: meta.runtime,
        artifacts: meta.artifacts,
      });
      return response;
    } catch (error) {
      const sdkError = normalizeSdkError(error, {
        code: fallbackError.code,
        source,
        message: fallbackError.message,
      });
      const meta = createResponseMeta({
        requestId,
        durationMs: Date.now() - startedAt,
        version,
        source,
        cached: context.cached,
        runtime: context.runtime,
        artifacts: context.artifacts,
      });
      await config.logging.onError?.({
        method,
        requestId,
        lifecycle: "error",
        durationMs: meta.durationMs,
        cached: context.cached,
        runtime: meta.runtime,
        artifacts: meta.artifacts,
        error: sdkError,
        meta,
      });
      await analytics.onMetric?.({
        method,
        requestId,
        lifecycle: "error",
        ok: false,
        durationMs: meta.durationMs,
        cached: context.cached,
        runtime: meta.runtime,
        artifacts: meta.artifacts,
        meta,
        tags: buildMetricTags(
          {
            runtime: meta.runtime,
            artifacts: meta.artifacts,
            cached: context.cached,
          },
          meta.durationMs,
        ),
      });
      logError(logger, `flydesign:${method}:error`, {
        method,
        requestId,
        lifecycle: "error",
        durationMs: meta.durationMs,
        cached: context.cached,
        error: sdkError,
        runtime: meta.runtime,
        artifacts: meta.artifacts,
      });
      return errorResponse(sdkError, meta);
    }
  };
}
