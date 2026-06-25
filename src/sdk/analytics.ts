import type { ExtractionArtifactMetadata } from "./artifacts";
import type { SdkRequestLifecycle } from "./logging";
import { type SdkResponseMeta } from "./response";
import type { ExtractionRuntimeMetadata } from "./runtime";

export interface SdkMetricEvent {
  method: string;
  requestId: string;
  lifecycle: Exclude<SdkRequestLifecycle, "start">;
  ok: boolean;
  durationMs: number;
  cached?: boolean;
  runtime?: ExtractionRuntimeMetadata;
  artifacts?: ExtractionArtifactMetadata;
  meta: SdkResponseMeta;
  tags?: Record<string, string | number | boolean>;
}

export interface SdkAnalyticsHooks {
  onMetric?(event: SdkMetricEvent): void | Promise<void>;
}
