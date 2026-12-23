import crypto from 'node:crypto';
import type {
  AIModelDefinition,
  CharacterRecord,
  GenerationRecord,
  LocationRecord,
  OutfitRecord,
  PoseRecord,
  VideoJobRecord,
} from '../../shared/types.ts';
import { getStore } from '../../server/db/index.ts';
import { generationQueue } from './generation-queue.ts';
import { findModelById, getRegisteredModels } from './model-registry.ts';
import { getProviderAvailabilityMap, getProviderStatuses } from './provider-registry.ts';
import { CloudflareWorkersAIProvider } from './providers/cloudflare.provider.ts';
import { HuggingFaceProvider } from './providers/huggingface.provider.ts';
import { quotaManager } from './quota-manager.ts';
import {
  AvinnaAIError,
  type ImageProviderAdapter,
  type NormalizedImageResult,
  type VideoProviderAdapter,
} from './types.ts';

const imageAdapters: Record<string, ImageProviderAdapter> = {
  cloudflare: new CloudflareWorkersAIProvider(),
  huggingface: new HuggingFaceProvider(),
};

const videoAdapters: Record<string, VideoProviderAdapter> = {};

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

  const configured = models.filter((m) => m.isAvailable);
  if (configured.length > 0) {
    const preferredProvider = process.env.AI_DEFAULT_IMAGE_PROVIDER?.trim() || 'cloudflare';
    return [
      ...configured.filter((m) => m.providerId === preferredProvider),
      ...configured.filter((m) => m.providerId !== preferredProvider),
    ];
  }
  return models.slice(0, 1);
}

async function runWithBoundedRetry(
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

export function decodeReferenceDataUrl(dataUrl: string): { buffer: Buffer; mimeType: string } | null {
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

export function buildCharacterLockSnapshot(character: CharacterRecord): Record<string, unknown> {
  const portrait =
    character.references.find((r) => r.isPortrait) ?? character.references[0] ?? null;
  return {
    characterId: character.id,
    name: character.name,
    archetype: character.archetype,
    visualTraits: character.visualTraits,
    portraitUrl: portrait?.publicUrl ?? null,
    dna: character.dna,
    lockedAt: new Date().toISOString(),
  };
}

export function composeCreativeContextPrompt(options: {
  basePrompt: string;
  character?: CharacterRecord | null;
  characterLock?: boolean;
  outfit?: OutfitRecord | null;
  location?: LocationRecord | null;
  pose?: PoseRecord | null;
}): string {
  const segments: string[] = [options.basePrompt.trim()];
  if (options.character && options.characterLock !== false) {
    const dna = options.character.dna;
    const identityBits = [
      options.character.name,
      dna.identity.ageRange,
      dna.identity.gender,
      dna.identity.ethnicity,
      dna.facial.faceShape ? `${dna.facial.faceShape} face` : '',
      dna.facial.eyeColor ? `${dna.facial.eyeColor} eyes` : '',
      dna.hair.color || dna.hair.style ? `${dna.hair.color} ${dna.hair.length} ${dna.hair.style} hair`.trim() : '',
      dna.body.build,
      dna.distinguishingFeatures,
      options.character.visualTraits,
      dna.consistencyInstructions,
    ]
      .map((s) => s.trim())
      .filter(Boolean);
    if (identityBits.length > 0) {
      segments.push(`Character Identity Lock (${options.character.name}): ${identityBits.join(', ')}`);
    }
  }
  if (options.outfit) {
    segments.push(
      `Outfit (${options.outfit.name}): ${[options.outfit.description, options.outfit.colorsFabrics]
        .filter(Boolean)
        .join(', ')}`,
    );
  }
  if (options.location) {
    segments.push(
      `Location (${options.location.name}): ${[
        options.location.description,
        options.location.lighting,
        options.location.atmosphere,
        options.location.timeOfDay,
      ]
        .filter(Boolean)
        .join(', ')}`,
    );
  }
  if (options.pose) {
    segments.push(
      `Pose & Framing (${options.pose.name}): ${[
        options.pose.description,
        options.pose.cameraAngle,
        options.pose.framing,
      ]
        .filter(Boolean)
        .join(', ')}`,
    );
  }
  return segments.filter(Boolean).join('. ');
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
  extraReferenceDataUrls?: string[];
  characterId?: string | null;
  characterLock?: boolean;
  outfitId?: string | null;
  locationId?: string | null;
  poseId?: string | null;
  assetCategory?: string;
}

export interface RouteVideoGenerationInput {
  userId: string;
  projectId: string | null;
  videoProjectId?: string | null;
  mode: 'text_to_video' | 'image_to_video';
  prompt: string;
  negativePrompt?: string | null;
  sceneDescription: string;
  shotDescription: string;
  cameraMovement: string;
  durationSeconds: number;
  aspectRatio: string;
  characterId?: string | null;
  characterLock?: boolean;
  outfitId?: string | null;
  locationId?: string | null;
  poseId?: string | null;
  modelId?: string;
  referenceImageDataUrl?: string | null;
}

export class AvinnaAIRouter {
  listProviders() {
    return getProviderStatuses();
  }

  listModels() {
    return getRegisteredModels(getProviderAvailabilityMap());
  }

  async listProvidersForUser(userId: string) {
    const custom = await getStore().listAiProviderConfigs(userId);
    return getProviderStatuses(custom);
  }

  async listModelsForUser(userId: string) {
    const store = getStore();
    const [customProviders, customModels] = await Promise.all([
      store.listAiProviderConfigs(userId),
      store.listAiModelConfigs(userId),
    ]);
    return getRegisteredModels(getProviderAvailabilityMap(customProviders), customModels);
  }

  async routeImageGeneration(input: RouteImageGenerationInput): Promise<GenerationRecord> {
    const store = getStore();
    const generationId = crypto.randomUUID();
    const { width, height } = parseDimensions(input.resolution, input.aspectRatio);
    const candidates = selectCandidateModels(input.modelId);
    const primaryModel = candidates[0];
    const startedAt = Date.now();

    const [character, outfit, location, pose] = await Promise.all([
      input.characterId ? store.getCharacter(input.userId, input.characterId) : Promise.resolve(null),
      input.outfitId ? store.getOutfit(input.userId, input.outfitId) : Promise.resolve(null),
      input.locationId ? store.getLocation(input.userId, input.locationId) : Promise.resolve(null),
      input.poseId ? store.getPose(input.userId, input.poseId) : Promise.resolve(null),
    ]);

    const characterLockSnapshot =
      character && input.characterLock !== false ? buildCharacterLockSnapshot(character) : null;

    let refDecoded: { buffer: Buffer; mimeType: string } | null = null;
    let savedRefUrl: string | null = null;
    let savedRefStoragePath: string | null = null;
    const savedExtraRefUrls: string[] = [];
    const extraBuffers: Array<{ buffer: Buffer; mimeType: string }> = [];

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

    if (input.extraReferenceDataUrls && input.extraReferenceDataUrls.length > 0) {
      for (let i = 0; i < Math.min(4, input.extraReferenceDataUrls.length); i += 1) {
        const decoded = decodeReferenceDataUrl(input.extraReferenceDataUrls[i]);
        if (decoded) {
          extraBuffers.push(decoded);
          const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
          const saved = await store.saveAsset({
            userId: input.userId,
            folder: 'references',
            filename: `ref_${generationId}_extra_${i}.${ext}`,
            mimeType: decoded.mimeType,
            buffer: decoded.buffer,
          });
          savedExtraRefUrls.push(saved.publicUrl);
        }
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
          assetCategory: input.assetCategory ?? 'generated_image',
          ...(savedRefStoragePath ? { referenceStoragePath: savedRefStoragePath } : {}),
          ...(savedExtraRefUrls.length > 0 ? { extraReferenceUrls: savedExtraRefUrls } : {}),
          ...(characterLockSnapshot ? { characterLock: characterLockSnapshot } : {}),
          ...(outfit ? { outfitId: outfit.id, outfitName: outfit.name } : {}),
          ...(location ? { locationId: location.id, locationName: location.name } : {}),
          ...(pose ? { poseId: pose.id, poseName: pose.name } : {}),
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
      kind: 'image',
      status: 'processing',
      providerId: primaryModel?.providerId ?? null,
      modelId: primaryModel?.id ?? null,
      errorCode: null,
      errorMessage: null,
      startedAt: new Date(startedAt).toISOString(),
      completedAt: null,
    });

    const composedPrompt = composeCreativeContextPrompt({
      basePrompt: input.enhancedPrompt?.trim() || input.prompt,
      character,
      characterLock: input.characterLock,
      outfit,
      location,
      pose,
    });

    let lastError: AvinnaAIError | null = null;

    for (const candidate of candidates) {
      const adapter = imageAdapters[candidate.providerId];
      if (!adapter) continue;

      if (!adapter.isConfigured()) {
        lastError = new AvinnaAIError(
          `${candidate.displayName} is unconfigured. Configure server-side provider credentials to run live inference.`,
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
        const result = await runWithBoundedRetry(() =>
          adapter.generateImage({
            prompt: composedPrompt,
            negativePrompt: input.negativePrompt ?? undefined,
            aspectRatio: input.aspectRatio,
            resolution: `${width}x${height}`,
            width,
            height,
            seed: input.seed,
            referenceImageBuffer: refDecoded?.buffer,
            referenceImageMimeType: refDecoded?.mimeType,
            extraReferenceBuffers: extraBuffers,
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

        if (input.modelId && input.modelId !== 'auto') {
          break;
        }
      }
    }

    const finalError =
      lastError ??
      new AvinnaAIError(
        'No free-tier image provider is currently configured. Configure a provider in deployment secrets or AI Providers settings.',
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

  async routeVideoGeneration(input: RouteVideoGenerationInput): Promise<{ job: VideoJobRecord; error: AvinnaAIError | null }> {
    const store = getStore();
    const startedAt = Date.now();

    const [character, outfit, location, pose] = await Promise.all([
      input.characterId ? store.getCharacter(input.userId, input.characterId) : Promise.resolve(null),
      input.outfitId ? store.getOutfit(input.userId, input.outfitId) : Promise.resolve(null),
      input.locationId ? store.getLocation(input.userId, input.locationId) : Promise.resolve(null),
      input.poseId ? store.getPose(input.userId, input.poseId) : Promise.resolve(null),
    ]);

    const characterLockSnapshot =
      character && input.characterLock !== false ? buildCharacterLockSnapshot(character) : null;

    let refStoragePath: string | null = null;
    let refPublicUrl: string | null = null;
    if (input.referenceImageDataUrl) {
      const decoded = decodeReferenceDataUrl(input.referenceImageDataUrl);
      if (decoded) {
        const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
        const stored = await store.saveAsset({
          userId: input.userId,
          folder: 'references',
          filename: `vref_${crypto.randomUUID()}.${ext}`,
          mimeType: decoded.mimeType,
          buffer: decoded.buffer,
        });
        refStoragePath = stored.storagePath;
        refPublicUrl = stored.publicUrl;
      }
    }

    const composedPrompt = composeCreativeContextPrompt({
      basePrompt: input.prompt,
      character,
      characterLock: input.characterLock,
      outfit,
      location,
      pose,
    });

    const job = await store.createVideoJob(input.userId, {
      projectId: input.projectId,
      videoProjectId: input.videoProjectId ?? null,
      mode: input.mode,
      prompt: composedPrompt,
      negativePrompt: input.negativePrompt ?? null,
      sceneDescription: input.sceneDescription,
      shotDescription: input.shotDescription,
      cameraMovement: input.cameraMovement,
      durationSeconds: input.durationSeconds,
      aspectRatio: input.aspectRatio,
      characterId: character?.id ?? null,
      characterLockSnapshot,
      referenceImagePath: refStoragePath,
      referenceImageUrl: refPublicUrl,
      providerId: 'video_planned',
      modelId: input.modelId ?? 'video-pipeline-planned',
      status: 'processing',
      errorCode: null,
      errorMessage: null,
      outputStoragePath: null,
      outputPublicUrl: null,
      durationMs: null,
    });

    generationQueue.register({
      id: job.id,
      userId: input.userId,
      kind: 'video',
      status: 'processing',
      providerId: job.providerId,
      modelId: job.modelId,
      errorCode: null,
      errorMessage: null,
      startedAt: new Date(startedAt).toISOString(),
      completedAt: null,
    });

    const configuredVideoAdapters = Object.values(videoAdapters).filter((a) => a.isConfigured());
    if (configuredVideoAdapters.length === 0) {
      const err = new AvinnaAIError(
        'No external video generation provider is currently configured. Video job saved cleanly; connect a video provider adapter to render.',
        {
          code: 'PROVIDER_NOT_CONFIGURED',
          providerId: 'video_planned',
          httpStatus: 503,
        },
      );

      const updated = await store.updateVideoJob(input.userId, job.id, {
        status: 'failed',
        errorCode: err.code,
        errorMessage: err.message,
        durationMs: Date.now() - startedAt,
      });

      await store.logAiUsage({
        userId: input.userId,
        providerId: 'video_planned',
        modelId: input.modelId ?? 'video-pipeline-planned',
        operation: 'video.generate',
        status: 'failed',
        latencyMs: Date.now() - startedAt,
        errorCode: err.code,
      });

      generationQueue.update(job.id, {
        status: 'failed',
        errorCode: err.code,
        errorMessage: err.message,
        completedAt: new Date().toISOString(),
      });

      return { job: updated ?? job, error: err };
    }

    return { job, error: null };
  }
}

export const avinnaAiRouter = new AvinnaAIRouter();
