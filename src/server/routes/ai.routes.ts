import { Router } from 'express';
import { z } from 'zod';
import { getStore } from '../../server/db/index.ts';
import { generationQueue } from '../../services/ai/generation-queue.ts';
import {
  describeReferenceImage,
  enhanceCreativePrompt,
  generateCharacterConcept,
  generateCreativeBrief,
} from '../../services/ai/providers/gemini.provider.ts';
import { avinnaAiRouter, isValidImageMagicBytes } from '../../services/ai/router.ts';
import { AvinnaAIError } from '../../services/ai/types.ts';
import {
  requireAuth,
  requireInteractiveUser,
  requireMcpScope,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { idempotencyGuard } from '../middleware/idempotency.ts';
import { createRateLimiter } from '../middleware/rate-limit.ts';

const router = Router();
const uuidSchema = z.string().uuid();
const aiLimiter = createRateLimiter({ name: 'ai', windowMs: 60_000, maxRequests: 25 });

const enhancePromptSchema = z.object({
  prompt: z.string().trim().min(2, 'Prompt is required.').max(2000),
  styleDirection: z.string().trim().max(300).optional(),
  aspectRatio: z.string().trim().max(20).optional(),
});

const generateImageSchema = z.object({
  prompt: z.string().trim().min(2, 'Prompt must be at least 2 characters.').max(3500),
  enhancedPrompt: z.string().trim().max(4000).nullable().optional(),
  negativePrompt: z.string().trim().max(1500).nullable().optional(),
  modelId: z.string().trim().max(120).optional(),
  aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).default('1:1'),
  resolution: z.string().trim().max(24).default('1024x1024'),
  projectId: z.string().uuid().nullable().optional(),
  seed: z.number().int().min(0).max(2_147_483_647).optional(),
  referenceImageDataUrl: z.string().max(12_000_000).nullable().optional(),
  extraReferenceDataUrls: z.array(z.string().max(12_000_000)).max(4).optional(),
  characterId: z.string().uuid().nullable().optional(),
  characterLock: z.boolean().optional(),
  outfitId: z.string().uuid().nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  poseId: z.string().uuid().nullable().optional(),
  assetCategory: z.string().trim().max(60).optional(),
});

const describeImageSchema = z.object({
  imageDataUrl: z.string().min(20).max(12_000_000),
  goal: z.string().trim().max(500).optional(),
});

const characterConceptSchema = z.object({
  concept: z.string().trim().min(3).max(1000),
  archetype: z.string().trim().max(120).optional(),
});

const creativeBriefSchema = z.object({
  mode: z.enum(['video_script', 'ad_campaign', 'short_film_storyboard']),
  brief: z.string().trim().min(5).max(2000),
  format: z.string().trim().max(100).optional(),
});

const providerConfigSchema = z.object({
  id: z.string().trim().min(2).max(60).regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  category: z.enum(['text', 'image', 'video', 'audio']).default('image'),
  isEnabled: z.boolean().default(true),
  isFreeTier: z.boolean().default(true),
  priority: z.number().int().min(1).max(999).default(10),
  baseUrl: z.string().trim().max(300).default(''),
});

const modelConfigSchema = z.object({
  id: z.string().trim().min(2).max(80).regex(/^[a-z0-9._-]+$/),
  providerId: z.string().trim().min(2).max(60),
  modelIdentifier: z.string().trim().min(2).max(200),
  displayName: z.string().trim().min(2).max(140),
  modality: z.enum(['text', 'image', 'video', 'audio']).default('image'),
  supportsImageReference: z.boolean().default(false),
  supportsNegativePrompt: z.boolean().default(true),
  supportedAspectRatios: z.array(z.string().max(20)).default(['1:1', '16:9', '9:16']),
  supportedResolutions: z.array(z.string().max(24)).default(['1024x1024']),
  isFreeTier: z.boolean().default(true),
  isActive: z.boolean().default(true),
  description: z.string().trim().max(500).default(''),
});

router.get('/providers', async (_req, res) => {
  try {
    const store = getStore();
    const defaultUser = await store.getOrCreateDefaultUser();
    const providers = await avinnaAiRouter.listProvidersForUser(defaultUser.id);
    res.json({ providers });
  } catch {
    res.json({ providers: avinnaAiRouter.listProviders() });
  }
});

router.get('/models', async (_req, res) => {
  try {
    const store = getStore();
    const defaultUser = await store.getOrCreateDefaultUser();
    const models = await avinnaAiRouter.listModelsForUser(defaultUser.id);
    res.json({ models });
  } catch {
    res.json({ models: avinnaAiRouter.listModels() });
  }
});

router.get('/provider-configs', requireAuth, requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const configs = await getStore().listAiProviderConfigs(req.authUser!.id);
  res.json({ configs });
});

router.post('/provider-configs', requireAuth, requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = providerConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid provider configuration.', code: 'VALIDATION_ERROR' });
    return;
  }
  const config = await getStore().upsertAiProviderConfig(req.authUser!.id, {
    ...parsed.data,
    quotaConfig: {},
  });
  res.status(201).json({ config });
});

router.delete('/provider-configs/:id', requireAuth, requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id || '').trim();
  const deleted = await getStore().deleteAiProviderConfig(req.authUser!.id, id);
  if (!deleted) {
    res.status(404).json({ error: 'Provider config not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

router.get('/model-configs', requireAuth, requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const configs = await getStore().listAiModelConfigs(req.authUser!.id);
  res.json({ configs });
});

router.post('/model-configs', requireAuth, requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = modelConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid model configuration.', code: 'VALIDATION_ERROR' });
    return;
  }
  const config = await getStore().upsertAiModelConfig(req.authUser!.id, parsed.data);
  res.status(201).json({ config });
});

router.delete('/model-configs/:id', requireAuth, requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id || '').trim();
  const deleted = await getStore().deleteAiModelConfig(req.authUser!.id, id);
  if (!deleted) {
    res.status(404).json({ error: 'Model config not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

router.get('/usage', requireAuth, requireMcpScope('models:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const logs = await getStore().listAiUsageLogs(req.authUser!.id, 50);
    res.json({ logs });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load AI usage logs.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.get('/jobs', requireAuth, requireMcpScope('generations:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const [generations, videoJobs] = await Promise.all([
      getStore().listGenerations(req.authUser!.id),
      getStore().listVideoJobs(req.authUser!.id),
    ]);
    res.json({
      queue: generationQueue.list(req.authUser!.id),
      generations: generations.slice(0, 30),
      videoJobs: videoJobs.slice(0, 30),
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list AI jobs.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post(
  '/enhance-prompt',
  requireAuth,
  requireMcpScope('generations:write'),
  aiLimiter,
  async (req: AuthenticatedRequest, res) => {
    const parsed = enhancePromptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid prompt request.',
        code: 'VALIDATION_ERROR',
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const result = await enhanceCreativePrompt(parsed.data);
      await getStore().logAiUsage({
        userId: req.authUser!.id,
        providerId: 'gemini',
        modelId: result.modelUsed,
        operation: 'prompt.enhance',
        status: 'success',
        latencyMs: Date.now() - startedAt,
        errorCode: null,
      });
      res.json(result);
    } catch (error) {
      if (error instanceof AvinnaAIError) {
        await getStore().logAiUsage({
          userId: req.authUser!.id,
          providerId: error.providerId,
          modelId: 'gemini-helium',
          operation: 'prompt.enhance',
          status: error.code === 'QUOTA_EXHAUSTED' ? 'quota_exhausted' : 'failed',
          latencyMs: Date.now() - startedAt,
          errorCode: error.code,
        });
        res.status(error.httpStatus).json({ error: error.message, code: error.code, provider: error.providerId });
        return;
      }
      res.status(500).json({ error: 'Prompt enhancement failed.' });
    }
  },
);

router.post('/describe-image', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const parsed = describeImageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image data URL is required.' });
    return;
  }
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    parsed.data.imageDataUrl.trim(),
  );
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPEG, and WEBP image uploads are supported.' });
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > 8 * 1024 * 1024) {
    res.status(400).json({ error: 'Reference image exceeds 8MB limit.' });
    return;
  }
  if (!isValidImageMagicBytes(buffer, match[1])) {
    res.status(400).json({ error: 'Uploaded file contents do not match PNG, JPEG, or WEBP format.' });
    return;
  }

  const startedAt = Date.now();
  try {
    const result = await describeReferenceImage({
      mimeType: match[1],
      base64Data: match[2],
      goal: parsed.data.goal,
    });
    await getStore().logAiUsage({
      userId: req.authUser!.id,
      providerId: 'gemini',
      modelId: result.modelUsed,
      operation: 'image.describe',
      status: 'success',
      latencyMs: Date.now() - startedAt,
      errorCode: null,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof AvinnaAIError) {
      await getStore().logAiUsage({
        userId: req.authUser!.id,
        providerId: error.providerId,
        modelId: 'gemini-helium',
        operation: 'image.describe',
        status: error.code === 'QUOTA_EXHAUSTED' ? 'quota_exhausted' : 'failed',
        latencyMs: Date.now() - startedAt,
        errorCode: error.code,
      });
      res.status(error.httpStatus).json({ error: error.message, code: error.code, provider: error.providerId });
      return;
    }
    res.status(500).json({ error: 'Image analysis failed.' });
  }
});

router.post('/character-concept', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const parsed = characterConceptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid concept.' });
    return;
  }

  const startedAt = Date.now();
  try {
    const result = await generateCharacterConcept(parsed.data);
    await getStore().logAiUsage({
      userId: req.authUser!.id,
      providerId: 'gemini',
      modelId: result.modelUsed,
      operation: 'character.concept',
      status: 'success',
      latencyMs: Date.now() - startedAt,
      errorCode: null,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof AvinnaAIError) {
      await getStore().logAiUsage({
        userId: req.authUser!.id,
        providerId: error.providerId,
        modelId: 'gemini-helium',
        operation: 'character.concept',
        status: error.code === 'QUOTA_EXHAUSTED' ? 'quota_exhausted' : 'failed',
        latencyMs: Date.now() - startedAt,
        errorCode: error.code,
      });
      res.status(error.httpStatus).json({ error: error.message, code: error.code, provider: error.providerId });
      return;
    }
    res.status(500).json({ error: 'Character concept generation failed.' });
  }
});

router.post('/creative-brief', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
  const parsed = creativeBriefSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid brief.' });
    return;
  }

  const startedAt = Date.now();
  try {
    const result = await generateCreativeBrief(parsed.data);
    await getStore().logAiUsage({
      userId: req.authUser!.id,
      providerId: 'gemini',
      modelId: result.modelUsed,
      operation: 'creative.brief',
      status: 'success',
      latencyMs: Date.now() - startedAt,
      errorCode: null,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof AvinnaAIError) {
      await getStore().logAiUsage({
        userId: req.authUser!.id,
        providerId: error.providerId,
        modelId: 'gemini-helium',
        operation: 'creative.brief',
        status: error.code === 'QUOTA_EXHAUSTED' ? 'quota_exhausted' : 'failed',
        latencyMs: Date.now() - startedAt,
        errorCode: error.code,
      });
      res.status(error.httpStatus).json({ error: error.message, code: error.code, provider: error.providerId });
      return;
    }
    res.status(500).json({ error: 'Creative brief generation failed.' });
  }
});

router.post(
  '/generate/image',
  requireAuth,
  requireMcpScope('generations:write'),
  aiLimiter,
  idempotencyGuard(),
  async (req: AuthenticatedRequest, res) => {
    const parsed = generateImageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid generation payload.',
        code: 'VALIDATION_ERROR',
      });
      return;
    }

    try {
      const store = getStore();
      if (parsed.data.projectId) {
        const project = await store.getProject(req.authUser!.id, parsed.data.projectId);
        if (!project) {
          res.status(404).json({
            error: 'Selected project was not found or belongs to another account.',
            code: 'NOT_FOUND',
          });
          return;
        }
      }

      const generation = await avinnaAiRouter.routeImageGeneration({
        userId: req.authUser!.id,
        projectId: parsed.data.projectId ?? null,
        prompt: parsed.data.prompt,
        enhancedPrompt: parsed.data.enhancedPrompt ?? null,
        negativePrompt: parsed.data.negativePrompt ?? null,
        modelId: parsed.data.modelId,
        aspectRatio: parsed.data.aspectRatio,
        resolution: parsed.data.resolution,
        seed: parsed.data.seed,
        referenceImageDataUrl: parsed.data.referenceImageDataUrl ?? null,
        extraReferenceDataUrls: parsed.data.extraReferenceDataUrls,
        characterId: parsed.data.characterId ?? null,
        characterLock: parsed.data.characterLock,
        outfitId: parsed.data.outfitId ?? null,
        locationId: parsed.data.locationId ?? null,
        poseId: parsed.data.poseId ?? null,
        assetCategory: parsed.data.assetCategory,
      });

      res.status(201).json({ generation });
    } catch (error) {
      if (error instanceof AvinnaAIError) {
        res.status(error.httpStatus).json({
          error: error.message,
          code: error.code,
          provider: error.providerId,
          retryAfterSeconds: error.retryAfterSeconds,
        });
        return;
      }
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Image generation failed.',
        code: 'GENERATION_ERROR',
      });
    }
  },
);

router.post('/jobs/:id/retry', requireAuth, requireMcpScope('generations:write'), aiLimiter, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid generation job ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const existing = await getStore().getGeneration(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Generation job not found.', code: 'NOT_FOUND' });
      return;
    }

    const generation = await avinnaAiRouter.routeImageGeneration({
      userId: req.authUser!.id,
      projectId: existing.projectId,
      prompt: existing.prompt,
      enhancedPrompt: existing.enhancedPrompt,
      negativePrompt: existing.negativePrompt,
      modelId: existing.modelId ?? undefined,
      aspectRatio: existing.aspectRatio,
      resolution: existing.resolution,
      seed: existing.seed ?? undefined,
    });
    res.status(201).json({ generation });
  } catch (error) {
    if (error instanceof AvinnaAIError) {
      res.status(error.httpStatus).json({
        error: error.message,
        code: error.code,
        provider: error.providerId,
      });
      return;
    }
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Retry failed.',
      code: 'GENERATION_ERROR',
    });
  }
});

router.post('/generate/video', requireAuth, requireMcpScope('generations:write'), (_req, res) => {
  res.status(501).json({
    error:
      'Video generation is currently in Phase 2 architecture planning. AVINNA does not fabricate video results until a real free-tier open-source video adapter and FFmpeg pipeline are configured.',
    code: 'VIDEO_PIPELINE_PLANNED',
    status: 'planned',
  });
});

router.get('/jobs/:id', requireAuth, requireMcpScope('generations:read'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid generation job ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const jobId = idCheck.data;
    const inMemory = generationQueue.get(req.authUser!.id, jobId);
    const persisted = await getStore().getGeneration(req.authUser!.id, jobId);

    if (!inMemory && !persisted) {
      res.status(404).json({ error: 'Generation job not found.', code: 'NOT_FOUND' });
      return;
    }

    res.json({
      job: inMemory ?? {
        id: persisted!.id,
        userId: persisted!.userId,
        status: persisted!.status,
        providerId: persisted!.providerId,
        modelId: persisted!.modelId,
        errorCode: persisted!.errorCode,
        errorMessage: persisted!.errorMessage,
        startedAt: persisted!.createdAt,
        completedAt: persisted!.status === 'completed' || persisted!.status === 'failed' ? persisted!.updatedAt : null,
      },
      generation: persisted,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load generation job.',
      code: 'DATABASE_ERROR',
    });
  }
});

export default router;
