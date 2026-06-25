import type { ExtractArtifactMode } from "./extraction/extract-options";

export type ExtractionArtifactMediaType =
  | "application/json"
  | "text/markdown";

export type ExtractionArtifactResponseMode = "memory" | "both";

export interface ExtractionArtifactFile {
  fileName: string;
  relativePath: string;
  absolutePath: string;
  mediaType: ExtractionArtifactMediaType;
  content: string;
}

export interface ExtractionArtifactsPayload {
  mode: ExtractionArtifactResponseMode;
  outputDir: string;
  files: ExtractionArtifactFile[];
}

export interface ArtifactDeliveryPlan {
  artifactMode?: ExtractArtifactMode;
  captureInMemory: boolean;
  writeToDisk: boolean;
}

export interface ExtractionArtifactMetadata {
  mode?: ExtractArtifactMode;
  captureInMemory: boolean;
  writeToDisk: boolean;
  outputDir?: string;
  fileCount?: number;
}

export function resolveArtifactDelivery(input: {
  artifactMode?: ExtractArtifactMode;
  emitFiles?: boolean;
}): ArtifactDeliveryPlan {
  if (input.artifactMode === "both") {
    return {
      artifactMode: "both",
      captureInMemory: true,
      writeToDisk: true,
    };
  }

  if (input.artifactMode === "memory") {
    return {
      artifactMode: input.emitFiles === true ? "both" : "memory",
      captureInMemory: true,
      writeToDisk: input.emitFiles === true,
    };
  }

  if (input.artifactMode === "disk") {
    return {
      artifactMode: "disk",
      captureInMemory: false,
      writeToDisk: true,
    };
  }

  return {
    artifactMode: input.emitFiles ? "disk" : undefined,
    captureInMemory: false,
    writeToDisk: input.emitFiles !== false,
  };
}

export function toExtractionArtifactMetadata(
  plan: ArtifactDeliveryPlan,
  input: {
    outputDir?: string;
    fileCount?: number;
  } = {},
): ExtractionArtifactMetadata {
  return {
    mode: plan.artifactMode,
    captureInMemory: plan.captureInMemory,
    writeToDisk: plan.writeToDisk,
    outputDir: input.outputDir,
    fileCount: input.fileCount,
  };
}
