import type {
  ExtractArtifactMode,
  ExtractProfile,
} from "./extraction/extract-options";

export type BrowserRuntimeMode = "local" | "remote";

export type BrowserRuntimeTarget =
  | "playwright"
  | "serverless-chromium"
  | "remote-cdp";

export interface BrowserRuntimeMetadata {
  browserMode: BrowserRuntimeMode;
  browserTarget: BrowserRuntimeTarget;
  timeoutMs: number;
  serverless?: boolean;
  wsEndpoint?: string;
  browserArgs: string[];
}

export interface ExtractionRuntimeMetadata extends BrowserRuntimeMetadata {
  artifactMode?: ExtractArtifactMode;
  profile?: ExtractProfile;
}
