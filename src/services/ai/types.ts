import type { AIModelDefinition, ProviderSlug } from '../../shared/types.ts';

export type AIErrorCode =
  | 'PROVIDER_NOT_CONFIGURED'
  | 'QUOTA_EXHAUSTED'
  | 'PROVIDER_TIMEOUT'
  | 'INVALID_CREDENTIALS'
  | 'UNSUPPORTED_MODEL'
  | 'UPSTREAM_ERROR';

export class AvinnaAIError extends Error {
  readonly code: AIErrorCode;
  readonly providerId: ProviderSlug;
  readonly httpStatus: number;
  readonly retryAfterSeconds: number | null;

  constructor(
    message: string,
    options: {
      code: AIErrorCode;
      providerId: ProviderSlug;
      httpStatus?: number;
      retryAfterSeconds?: number | null;
    },
  ) {
    super(message);
    this.name = 'AvinnaAIError';
    this.code = options.code;
    this.providerId = options.providerId;
    this.httpStatus =
      options.httpStatus ??
      (options.code === 'QUOTA_EXHAUSTED'
        ? 429
        : options.code === 'PROVIDER_NOT_CONFIGURED'
          ? 503
          : options.code === 'PROVIDER_TIMEOUT'
            ? 504
            : options.code === 'INVALID_CREDENTIALS'
              ? 401
              : 502);
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

export interface NormalizedImageRequest {
  prompt: string;
  negativePrompt?: string;
  aspectRatio: string;
  resolution: string;
  width: number;
  height: number;
  seed?: number;
  referenceImageBuffer?: Buffer;
  referenceImageMimeType?: string;
  extraReferenceBuffers?: Array<{ buffer: Buffer; mimeType: string }>;
  model: AIModelDefinition;
}

export interface NormalizedImageResult {
  buffer: Buffer;
  mimeType: string;
  width: number;
  height: number;
  seed: number | null;
  providerId: ProviderSlug;
  modelId: string;
  rawMetadata?: Record<string, unknown>;
}

export interface ImageProviderAdapter {
  readonly id: ProviderSlug;
  isConfigured(): boolean;
  generateImage(request: NormalizedImageRequest): Promise<NormalizedImageResult>;
}

export interface NormalizedVideoRequest {
  mode: 'text_to_video' | 'image_to_video';
  prompt: string;
  negativePrompt?: string;
  sceneDescription: string;
  shotDescription: string;
  cameraMovement: string;
  durationSeconds: number;
  aspectRatio: string;
  referenceImageBuffer?: Buffer;
  referenceImageMimeType?: string;
  characterLockSnapshot?: Record<string, unknown> | null;
  model: AIModelDefinition;
}

export interface NormalizedVideoResult {
  buffer: Buffer;
  mimeType: string;
  durationSeconds: number;
  providerId: ProviderSlug;
  modelId: string;
  rawMetadata?: Record<string, unknown>;
}

export interface VideoProviderAdapter {
  readonly id: ProviderSlug;
  isConfigured(): boolean;
  generateVideo(request: NormalizedVideoRequest): Promise<NormalizedVideoResult>;
}
