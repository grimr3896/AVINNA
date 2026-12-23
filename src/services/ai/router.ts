import crypto from 'node:crypto';
import type { AIModelDefinition, GenerationRecord, ProviderSlug } from '../../shared/types.ts';
import { getStore } from '../../server/db/index.ts';
import { generationQueue } from './generation-queue.ts';
import { findModelById, getRegisteredModels } from './model-registry.ts';
import { getProviderAvailabilityMap, getProviderStatuses } from './provider-registry.ts';
import { CloudflareWorkersAIProvider } from './providers/cloudflare.provider.ts';
import { HuggingFaceProvider } from './providers/huggingface.provider.ts';
import { quotaManager } from './quota-manager.ts';
import { AvinnaAIError, type ImageProviderAdapter, type NormalizedImageResult } from './types.ts';

const imageAdapters: Record<string, ImageProviderAdapter> = {
  cloudflare: new CloudflareWorkersAIProvider(),
  huggingface: new HuggingFaceProvider(),
};

function parseDimensions(resolution: string, aspectRatio: string): { width: number; height: number } {
  const match = /^(\d{3,4})x(\d{3,4})$/.exec(resolution.trim());
  if (match) {
    const width = Math.min(1536, Math.max(256, Number(match[1])));
    const height = Math.min(1536, Math.max(256, Number(match[2])));
    return { width, height };
  }
  switch (aspectRatio) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '9:16':
      return { width: 720, height: 1280 };
    case '4:3':
      return { width: 1152, height: 896 };
    case '3:4':
      return { width: 896, height: 1152 };
    default:
      return { width: 1024, height: 1024 };
  }
}

function selectCandidateModels(requestedModelId?: string): AIModelDefinition[] {
  const availability = getProviderAvailabilityMap();
  const models = getRegisteredModels(availability).filter((m) => m.modality === 'image' && m.isActive);

  if (requestedModelId && requestedModelId !== 'auto') {
    const exact = models.find((m) => m.id === requestedModelId);
    if (!exact) {
      const def = findModelById(requestedModelId);
      if (!def || def.modality !== 'image') {
        throw new AvinnaAIError(`Unknown or inactive image model: ${requestedModelId}`, {
          code: 'UNSUPPORTED_MODEL',
          providerId: 'cloudflare',
          httpStatus: 400,
        });
      }
      return [{ ...def, isAvailable: Boolean(availability[def.providerId]) }];
    }
    return [exact];
  }

  // Auto-route: honor optional AI_DEFAULT_IMAGE_PROVIDER env hint if configured, else prioritize Cloudflare then other configured free providers
  const configured = models.filter((m) => m.isAvailable);
  if (configured.length > 0) {
    const preferredProvider = process.env.AI_DEFAULT_IMAGE_PROVIDER?.trim() || 'cloudflare';
    return [
      ...configured.filter((m) => m.providerId === preferredProvider),
      ...configured.filter((m) => m.providerId !== preferredProvider),
    ];
  }
  // Fall back to default registered entry so a clear PROVIDER_NOT_CONFIGURED error is raised
  return models.slice(0, 1);
}

async function runWithBoundedRetry(
  adapter: ImageProviderAdapter,
  fn: () => Promise<NormalizedImageResult>,
  maxRetries = 1,
): Promise<NormalizedImageResult> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AvinnaAIError) {
        if (
          error.code === 'PROVIDER_NOT_CONFIGURED' ||
          error.code === 'QUOTA_EXHAUSTED' ||
          error.code === 'INVALID_CREDENTIALS'
        ) {
          throw error;
        }
      }
      if (attempt >= maxRetries) throw error;
      attempt += 1;
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}

export interface RouteImageGenerationInput {
  userId: string;
  projectId: string | null;
  prompt: string;
  enhancedPrompt?: string | null;
  negativePrompt?: string | null;
  modelId?: string;
  aspectRatio: string;
  resolution: string;
  seed?: number;
  referenceImageDataUrl?: string | null;
}

export function isValidImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.byteLength < 12) return false;
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function decodeReferenceDataUrl(dataUrl: string): { buffer: Buffer; mimeType: string } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new AvinnaAIError('Reference image must be a valid PNG, JPEG, or WEBP upload.', {
      code: 'UNSUPPORTED_MODEL',
      providerId: 'cloudflare',
      httpStatus: 400,
    });
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > 8 * 1024 * 1024) {
    throw new AvinnaAIError('Reference image exceeds 8MB limit.', {
      code: 'UNSUPPORTED_MODEL',
      providerId: 'cloudflare',
      httpStatus: 400,
    });
  }
  if (!isValidImageMagicBytes(buffer, match[1])) {
    throw new AvinnaAIError('Uploaded file contents do not match PNG, JPEG, or WEBP format.', {
      code: 'UNSUPPORTED_MODEL',
      providerId: 'cloudflare',
      httpStatus: 400,
    });
  }
  return { buffer, mimeType: match[1] };
}

export class AvinnaAIRouter {
  listProviders() {
    return getProviderStatuses();
  }

  listModels() {
    return getRegisteredModels(getProviderAvailabilityMap());
  }

  async routeImageGeneration(input: RouteImageGenerationInput): Promise<GenerationRecord> {
    const store = getStore();
    const generationId = crypto.randomUUID();
    const { width, height } = parseDimensions(input.resolution, input.aspectRatio);
    const candidates = selectCandidateModels(input.modelId);
    const primaryModel = candidates[0];
    const startedAt = Date.now();

    let refDecoded: { buffer: Buffer; mimeType: string } | null = null;
    let savedRefUrl: string | null = null;
    let savedRefStoragePath: string | null = null;
    if (input.referenceImageDataUrl) {
      refDecoded = decodeReferenceDataUrl(input.referenceImageDataUrl);
      if (refDecoded) {
        const ext = refDecoded.mimeType === 'image/png' ? 'png' : refDecoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
        const refAsset = await store.saveAsset({
          userId: input.userId,
          folder: 'references',
          filename: `ref_${generationId}.${ext}`,
          mimeType: refDecoded.mimeType,
          buffer: refDecoded.buffer,
        });
        savedRefUrl = refAsset.publicUrl;
        savedRefStoragePath = refAsset.storagePath;
      }
    }

    try {
      await store.createGeneration({
        id: generationId,
        userId: input.userId,
        projectId: input.projectId,
        type: 'image',
        status: 'processing',
        prompt: input.prompt,
        enhancedPrompt: input.enhancedPrompt ?? null,
        negativePrompt: input.negativePrompt ?? null,
        providerId: primaryModel?.providerId ?? 'cloudflare',
        modelId: primaryModel?.id ?? null,
        aspectRatio: input.aspectRatio,
        resolution: `${width}x${height}`,
        referenceImageUrl: savedRefUrl,
        seed: input.seed ?? null,
        metadata: {
          requestedModelId: input.modelId ?? 'auto',
          ...(savedRefStoragePath ? { referenceStoragePath: savedRefStoragePath } : {}),
        },
      });
    } catch (error) {
      if (savedRefStoragePath) {
        await store.deleteStoredAsset(savedRefStoragePath);
      }
      throw error;
    }

    generationQueue.register({
      id: generationId,
      userId: input.userId,
      status: 'processing',
      providerId: primaryModel?.providerId ?? null,
      modelId: primaryModel?.id ?? null,
      errorCode: null,
      errorMessage: null,
      startedAt: new Date(startedAt).toISOString(),
      completedAt: null,
    });

    const effectivePrompt = (input.enhancedPrompt?.trim() || input.prompt).trim();
    let lastError: AvinnaAIError | null = null;

    for (const candidate of candidates) {
      const adapter = imageAdapters[candidate.providerId];
      if (!adapter) continue;

      if (!adapter.isConfigured()) {
        lastError = new AvinnaAIError(
          `${candidate.displayName} requires server-side provider credentials (${
            candidate.providerId === 'cloudflare'
              ? 'CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN'
              : 'HUGGINGFACE_API_TOKEN'
          }).`,
          {
            code: 'PROVIDER_NOT_CONFIGURED',
            providerId: candidate.providerId,
            httpStatus: 503,
          },
        );
        continue;
      }

      if (!quotaManager.isQuotaAvailable(candidate.providerId)) {
        lastError = new AvinnaAIError(
          `Free-tier quota exhausted for ${candidate.providerId}. AVINNA does not auto-switch to paid tiers.`,
          {
            code: 'QUOTA_EXHAUSTED',
            providerId: candidate.providerId,
            httpStatus: 429,
          },
        );
        continue;
      }

      try {
        const result = await runWithBoundedRetry(adapter, () =>
          adapter.generateImage({
            prompt: effectivePrompt,
            negativePrompt: input.negativePrompt ?? undefined,
            aspectRatio: input.aspectRatio,
            resolution: `${width}x${height}`,
            width,
            height,
            seed: input.seed,
            referenceImageBuffer: refDecoded?.buffer,
            referenceImageMimeType: refDecoded?.mimeType,
            model: candidate,
          }),
        );

        const ext =
          result.mimeType === 'image/png' ? 'png' : result.mimeType === 'image/webp' ? 'webp' : 'jpg';
        const stored = await store.saveAsset({
          userId: input.userId,
          folder: 'generations',
          filename: `gen_${generationId}.${ext}`,
          mimeType: result.mimeType,
          buffer: result.buffer,
        });

        await store.addGenerationAsset({
          generationId,
          userId: input.userId,
          storageBucket: stored.storageBucket,
          storagePath: stored.storagePath,
          publicUrl: stored.publicUrl,
          mimeType: result.mimeType,
          width: result.width,
          height: result.height,
          fileSizeBytes: stored.fileSizeBytes,
          isPrimary: true,
        });

        const durationMs = Date.now() - startedAt;
        const completed = await store.updateGeneration(input.userId, generationId, {
          status: 'completed',
          providerId: result.providerId,
          modelId: result.modelId,
          seed: result.seed,
          durationMs,
        });

        await store.logAiUsage({
          userId: input.userId,
          providerId: result.providerId,
          modelId: result.modelId,
          operation: 'image.generate',
          status: 'success',
          latencyMs: durationMs,
          errorCode: null,
        });

        generationQueue.update(generationId, {
          status: 'completed',
          providerId: result.providerId,
          modelId: result.modelId,
          completedAt: new Date().toISOString(),
        });

        if (!completed) {
          throw new Error('Completed generation could not be retrieved.');
        }
        return completed;
      } catch (error) {
        const aiErr =
          error instanceof AvinnaAIError
            ? error
            : new AvinnaAIError(error instanceof Error ? error.message : String(error), {
                code: 'UPSTREAM_ERROR',
                providerId: candidate.providerId,
              });
        lastError = aiErr;

        await store.logAiUsage({
          userId: input.userId,
          providerId: candidate.providerId,
          modelId: candidate.id,
          operation: 'image.generate',
          status:
            aiErr.code === 'QUOTA_EXHAUSTED'
              ? 'quota_exhausted'
              : aiErr.code === 'PROVIDER_TIMEOUT'
                ? 'timeout'
                : 'failed',
          latencyMs: Date.now() - startedAt,
          errorCode: aiErr.code,
        });

        // If user explicitly picked a specific model/provider, do not silently switch providers
        if (input.modelId && input.modelId !== 'auto') {
          break;
        }
      }
    }

    const finalError =
      lastError ??
      new AvinnaAIError(
        'No free-tier image provider is currently configured. Add CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN or HUGGINGFACE_API_TOKEN to server Secrets.',
        { code: 'PROVIDER_NOT_CONFIGURED', providerId: 'cloudflare', httpStatus: 503 },
      );

    await store.updateGeneration(input.userId, generationId, {
      status: 'failed',
      errorCode: finalError.code,
      errorMessage: finalError.message,
      durationMs: Date.now() - startedAt,
    });

    generationQueue.update(generationId, {
      status: 'failed',
      errorCode: finalError.code,
      errorMessage: finalError.message,
      completedAt: new Date().toISOString(),
    });

    throw finalError;
  }
}

export const avinnaAiRouter = new AvinnaAIRouter();
