import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { avinnaAiRouter, decodeReferenceDataUrl } from '../../services/ai/router.ts';
import {
  detectFfmpegCapabilities,
  isValidVideoMagicBytes,
  probeVideoMetadata,
  processVideoClip,
} from '../../services/media/ffmpeg.ts';
import { getStore } from '../db/index.ts';
import {
  requireAuth,
  requireInteractiveUser,
  requireMcpScope,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';

const router = Router();
const uuidSchema = z.string().uuid();

router.use(requireAuth);

// === VIDEO STUDIO: PROJECTS & JOBS ===
const videoSceneSchema = z.object({
  id: z.string().min(1),
  orderIndex: z.number().int().min(0),
  title: z.string().trim().max(140),
  sceneDescription: z.string().trim().max(2500).default(''),
  shotDescription: z.string().trim().max(2500).default(''),
  cameraMovement: z.string().trim().max(200).default('static'),
  durationSeconds: z.number().min(1).max(60).default(5),
  aspectRatio: z.string().trim().max(20).default('16:9'),
  characterId: z.string().uuid().nullable().default(null),
  characterLock: z.boolean().default(true),
  outfitId: z.string().uuid().nullable().default(null),
  locationId: z.string().uuid().nullable().default(null),
  poseId: z.string().uuid().nullable().default(null),
  referenceImageUrl: z.string().nullable().default(null),
});

const videoProjectCreateSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1, 'Video project title is required.').max(140),
  description: z.string().trim().max(2500).default(''),
  aspectRatio: z.string().trim().max(20).default('16:9'),
  defaultDurationSeconds: z.number().min(1).max(60).default(5),
  scenes: z.array(videoSceneSchema).max(60).default([]),
});

const videoJobCreateSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  videoProjectId: z.string().uuid().nullable().optional(),
  mode: z.enum(['text_to_video', 'image_to_video']).default('text_to_video'),
  prompt: z.string().trim().min(2, 'Video prompt is required.').max(3500),
  negativePrompt: z.string().trim().max(1500).nullable().optional(),
  sceneDescription: z.string().trim().max(2500).default(''),
  shotDescription: z.string().trim().max(2500).default(''),
  cameraMovement: z.string().trim().max(200).default('static'),
  durationSeconds: z.number().min(1).max(60).default(5),
  aspectRatio: z.string().trim().max(20).default('16:9'),
  characterId: z.string().uuid().nullable().optional(),
  characterLock: z.boolean().optional(),
  outfitId: z.string().uuid().nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  poseId: z.string().uuid().nullable().optional(),
  modelId: z.string().trim().max(120).optional(),
  referenceImageDataUrl: z.string().max(12_000_000).nullable().optional(),
});

router.get('/video/projects', requireMcpScope('productions:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const videoProjects = await getStore().listVideoProjects(req.authUser!.id);
    res.json({ videoProjects });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list video projects.', code: 'DATABASE_ERROR' });
  }
});

router.post('/video/projects', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = videoProjectCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid video project payload.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const store = getStore();
    if (parsed.data.projectId) {
      const proj = await store.getProject(req.authUser!.id, parsed.data.projectId);
      if (!proj) {
        res.status(404).json({ error: 'Linked project not found.', code: 'NOT_FOUND' });
        return;
      }
    }
    const videoProject = await store.createVideoProject(req.authUser!.id, {
      projectId: parsed.data.projectId ?? null,
      title: parsed.data.title,
      description: parsed.data.description,
      aspectRatio: parsed.data.aspectRatio,
      defaultDurationSeconds: parsed.data.defaultDurationSeconds,
      scenes: parsed.data.scenes,
    });
    res.status(201).json({ videoProject });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create video project.', code: 'DATABASE_ERROR' });
  }
});

router.patch('/video/projects/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid video project ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = videoProjectCreateSchema.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Valid update payload is required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const videoProject = await getStore().updateVideoProject(req.authUser!.id, idCheck.data, parsed.data);
    if (!videoProject) {
      res.status(404).json({ error: 'Video project not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ videoProject });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update video project.', code: 'DATABASE_ERROR' });
  }
});

router.delete('/video/projects/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid video project ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteVideoProject(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Video project not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

router.get('/video/jobs', requireMcpScope('productions:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const jobs = await getStore().listVideoJobs(req.authUser!.id);
    res.json({ jobs });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list video jobs.', code: 'DATABASE_ERROR' });
  }
});

router.post('/video/jobs', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = videoJobCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid video job payload.', code: 'VALIDATION_ERROR' });
    return;
  }

  try {
    const store = getStore();
    if (parsed.data.projectId) {
      const proj = await store.getProject(req.authUser!.id, parsed.data.projectId);
      if (!proj) {
        res.status(404).json({ error: 'Linked project not found.', code: 'NOT_FOUND' });
        return;
      }
    }

    const { job, error } = await avinnaAiRouter.routeVideoGeneration({
      userId: req.authUser!.id,
      projectId: parsed.data.projectId ?? null,
      videoProjectId: parsed.data.videoProjectId ?? null,
      mode: parsed.data.mode,
      prompt: parsed.data.prompt,
      negativePrompt: parsed.data.negativePrompt ?? null,
      sceneDescription: parsed.data.sceneDescription,
      shotDescription: parsed.data.shotDescription,
      cameraMovement: parsed.data.cameraMovement,
      durationSeconds: parsed.data.durationSeconds,
      aspectRatio: parsed.data.aspectRatio,
      characterId: parsed.data.characterId ?? null,
      characterLock: parsed.data.characterLock,
      outfitId: parsed.data.outfitId ?? null,
      locationId: parsed.data.locationId ?? null,
      poseId: parsed.data.poseId ?? null,
      modelId: parsed.data.modelId,
      referenceImageDataUrl: parsed.data.referenceImageDataUrl ?? null,
    });

    if (error) {
      res.status(error.httpStatus).json({
        error: error.message,
        code: error.code,
        provider: error.providerId,
        job,
      });
      return;
    }

    res.status(201).json({ job });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create video job.', code: 'GENERATION_ERROR' });
  }
});

router.post('/video/jobs/:id/regenerate', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid video job ID.', code: 'INVALID_ID' });
    return;
  }

  try {
    const existing = await getStore().getVideoJob(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Video job not found.', code: 'NOT_FOUND' });
      return;
    }

    const { job, error } = await avinnaAiRouter.routeVideoGeneration({
      userId: req.authUser!.id,
      projectId: existing.projectId,
      videoProjectId: existing.videoProjectId,
      mode: existing.mode,
      prompt: existing.prompt,
      negativePrompt: existing.negativePrompt,
      sceneDescription: existing.sceneDescription,
      shotDescription: existing.shotDescription,
      cameraMovement: existing.cameraMovement,
      durationSeconds: existing.durationSeconds,
      aspectRatio: existing.aspectRatio,
      characterId: existing.characterId,
      characterLock: Boolean(existing.characterLockSnapshot),
      modelId: existing.modelId ?? undefined,
    });

    if (error) {
      res.status(error.httpStatus).json({ error: error.message, code: error.code, provider: error.providerId, job });
      return;
    }
    res.status(201).json({ job });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to retry video job.', code: 'GENERATION_ERROR' });
  }
});

router.delete('/video/jobs/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid video job ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteVideoJob(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Video job not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

// === ADVERTISING STUDIO ===
const adProductSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required.').max(140),
  category: z.string().trim().max(100).default('general'),
  description: z.string().trim().max(2500).default(''),
  brandNotes: z.string().trim().max(2000).default(''),
  targetAudience: z.string().trim().max(1000).default(''),
});

const adProductImageSchema = z.object({
  imageDataUrl: z.string().min(20).max(12_000_000),
  caption: z.string().trim().max(200).default('Product Reference'),
});

const adScenePlanSchema = z.object({
  id: z.string().min(1),
  orderIndex: z.number().int().min(0),
  title: z.string().trim().max(140),
  visualPrompt: z.string().trim().max(2500).default(''),
  placementNotes: z.string().trim().max(1200).default(''),
  copyLine: z.string().trim().max(600).default(''),
  durationSeconds: z.number().min(1).max(120).default(5),
});

const adCampaignSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  productId: z.string().uuid().nullable().optional(),
  characterId: z.string().uuid().nullable().optional(),
  outfitId: z.string().uuid().nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Campaign name is required.').max(140),
  objective: z.string().trim().max(400).default(''),
  format: z.enum(['image', 'video', 'multi']).default('multi'),
  status: z.enum(['draft', 'in_production', 'ready', 'archived']).default('draft'),
  brief: z.string().trim().max(4000).default(''),
  script: z.string().trim().max(6000).default(''),
  callToAction: z.string().trim().max(240).default(''),
  scenes: z.array(adScenePlanSchema).max(40).default([]),
  assetIds: z.array(z.string().uuid()).max(100).default([]),
});

router.get('/advertising/products', requireMcpScope('productions:read'), async (req: AuthenticatedRequest, res) => {
  const products = await getStore().listAdProducts(req.authUser!.id);
  res.json({ products });
});

router.post('/advertising/products', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = adProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product payload.', code: 'VALIDATION_ERROR' });
    return;
  }
  const product = await getStore().createAdProduct(req.authUser!.id, parsed.data);
  res.status(201).json({ product });
});

router.patch('/advertising/products/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid product ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = adProductSchema.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Valid update fields required.', code: 'VALIDATION_ERROR' });
    return;
  }
  const product = await getStore().updateAdProduct(req.authUser!.id, idCheck.data, parsed.data);
  if (!product) {
    res.status(404).json({ error: 'Product not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ product });
});

router.post('/advertising/products/:id/images', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid product ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = adProductImageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid product image payload is required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const store = getStore();
    const existing = await store.getAdProduct(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Product not found.', code: 'NOT_FOUND' });
      return;
    }
    const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
    if (!decoded) {
      res.status(400).json({ error: 'Invalid image.', code: 'INVALID_IMAGE_BYTES' });
      return;
    }
    const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const saved = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'products',
      filename: `prod_${idCheck.data}_${Date.now()}.${ext}`,
      mimeType: decoded.mimeType,
      buffer: decoded.buffer,
    });
    const product = await store.addAdProductImage(req.authUser!.id, idCheck.data, {
      storagePath: saved.storagePath,
      publicUrl: saved.publicUrl,
      caption: parsed.data.caption,
    });
    res.status(201).json({ product });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to upload product image.', code: 'INVALID_IMAGE_BYTES' });
  }
});

router.delete('/advertising/products/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid product ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteAdProduct(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Product not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

router.get('/advertising/campaigns', requireMcpScope('productions:read'), async (req: AuthenticatedRequest, res) => {
  const campaigns = await getStore().listAdCampaigns(req.authUser!.id);
  res.json({ campaigns });
});

router.post('/advertising/campaigns', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = adCampaignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campaign payload.', code: 'VALIDATION_ERROR' });
    return;
  }
  const campaign = await getStore().createAdCampaign(req.authUser!.id, {
    projectId: parsed.data.projectId ?? null,
    productId: parsed.data.productId ?? null,
    characterId: parsed.data.characterId ?? null,
    outfitId: parsed.data.outfitId ?? null,
    locationId: parsed.data.locationId ?? null,
    name: parsed.data.name,
    objective: parsed.data.objective,
    format: parsed.data.format,
    status: parsed.data.status,
    brief: parsed.data.brief,
    script: parsed.data.script,
    callToAction: parsed.data.callToAction,
    scenes: parsed.data.scenes,
    assetIds: parsed.data.assetIds,
  });
  res.status(201).json({ campaign });
});

router.patch('/advertising/campaigns/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid campaign ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = adCampaignSchema.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Valid update fields required.', code: 'VALIDATION_ERROR' });
    return;
  }
  const campaign = await getStore().updateAdCampaign(req.authUser!.id, idCheck.data, parsed.data);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ campaign });
});

router.get('/advertising/campaigns/:id/export', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid campaign ID.', code: 'INVALID_ID' });
    return;
  }
  const store = getStore();
  const userId = req.authUser!.id;
  const campaign = await store.getAdCampaign(userId, idCheck.data);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found.', code: 'NOT_FOUND' });
    return;
  }

  const [product, character, outfit, location] = await Promise.all([
    campaign.productId ? store.getAdProduct(userId, campaign.productId) : Promise.resolve(null),
    campaign.characterId ? store.getCharacter(userId, campaign.characterId) : Promise.resolve(null),
    campaign.outfitId ? store.getOutfit(userId, campaign.outfitId) : Promise.resolve(null),
    campaign.locationId ? store.getLocation(userId, campaign.locationId) : Promise.resolve(null),
  ]);

  res.json({
    exportedAt: new Date().toISOString(),
    platform: 'AVINNA Advertising Studio',
    campaign,
    resolvedLinks: {
      product: product ? { id: product.id, name: product.name, category: product.category, brandNotes: product.brandNotes } : null,
      character: character ? { id: character.id, name: character.name, archetype: character.archetype } : null,
      outfit: outfit ? { id: outfit.id, name: outfit.name } : null,
      location: location ? { id: location.id, name: location.name } : null,
    },
  });
});

router.delete('/advertising/campaigns/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid campaign ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteAdCampaign(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Campaign not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

// === SHORT FILM STUDIO ===
const filmShotSchema = z.object({
  id: z.string().min(1),
  orderIndex: z.number().int().min(0),
  shotNumber: z.string().trim().max(40),
  framing: z.string().trim().max(100),
  cameraMovement: z.string().trim().max(120),
  description: z.string().trim().max(2500).default(''),
  dialogue: z.string().trim().max(2500).default(''),
  durationSeconds: z.number().min(1).max(300).default(4),
  referenceUrl: z.string().nullable().default(null),
  status: z.enum(['planned', 'storyboarded', 'ready']).default('planned'),
});

const filmSceneSchema = z.object({
  id: z.string().min(1),
  orderIndex: z.number().int().min(0),
  title: z.string().trim().max(140),
  summary: z.string().trim().max(2500).default(''),
  scriptExcerpt: z.string().trim().max(5000).default(''),
  locationId: z.string().uuid().nullable().default(null),
  characterIds: z.array(z.string().uuid()).max(30).default([]),
  outfitIds: z.array(z.string().uuid()).max(30).default([]),
  storyboardPrompt: z.string().trim().max(2500).default(''),
  referenceImageUrl: z.string().nullable().default(null),
  shots: z.array(filmShotSchema).max(60).default([]),
  status: z.enum(['draft', 'planned', 'assembled']).default('draft'),
});

const filmCreateSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1, 'Film title is required.').max(140),
  logline: z.string().trim().max(2000).default(''),
  genre: z.string().trim().max(80).default('Sci-Fi'),
  aspectRatio: z.string().trim().max(20).default('16:9'),
  scriptText: z.string().trim().max(40000).default(''),
  characterIds: z.array(z.string().uuid()).max(40).default([]),
  locationIds: z.array(z.string().uuid()).max(40).default([]),
  outfitIds: z.array(z.string().uuid()).max(40).default([]),
  scenes: z.array(filmSceneSchema).max(80).default([]),
  assemblyStatus: z.enum(['not_started', 'ready_for_render', 'requires_video_provider']).default('requires_video_provider'),
});

router.get('/films', requireMcpScope('productions:read'), async (req: AuthenticatedRequest, res) => {
  const films = await getStore().listFilmProjects(req.authUser!.id);
  res.json({ films });
});

router.post('/films', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = filmCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid film payload.', code: 'VALIDATION_ERROR' });
    return;
  }
  const film = await getStore().createFilmProject(req.authUser!.id, {
    projectId: parsed.data.projectId ?? null,
    title: parsed.data.title,
    logline: parsed.data.logline,
    genre: parsed.data.genre,
    aspectRatio: parsed.data.aspectRatio,
    scriptText: parsed.data.scriptText,
    characterIds: parsed.data.characterIds,
    locationIds: parsed.data.locationIds,
    outfitIds: parsed.data.outfitIds,
    scenes: parsed.data.scenes,
    assemblyStatus: parsed.data.assemblyStatus,
  });
  res.status(201).json({ film });
});

router.patch('/films/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid film ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = filmCreateSchema.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Valid update fields required.', code: 'VALIDATION_ERROR' });
    return;
  }
  const film = await getStore().updateFilmProject(req.authUser!.id, idCheck.data, parsed.data);
  if (!film) {
    res.status(404).json({ error: 'Film project not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ film });
});

router.get('/films/:id/export', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid film ID.', code: 'INVALID_ID' });
    return;
  }
  const store = getStore();
  const film = await store.getFilmProject(req.authUser!.id, idCheck.data);
  if (!film) {
    res.status(404).json({ error: 'Film project not found.', code: 'NOT_FOUND' });
    return;
  }
  const totalShots = film.scenes.reduce((sum, s) => sum + s.shots.length, 0);
  const totalRuntimeSeconds = film.scenes.reduce(
    (sum, s) => sum + s.shots.reduce((shotSum, sh) => shotSum + (sh.durationSeconds || 0), 0),
    0,
  );
  res.json({
    exportedAt: new Date().toISOString(),
    platform: 'AVINNA Short Film Studio',
    productionSummary: {
      totalScenes: film.scenes.length,
      totalShots,
      estimatedRuntimeSeconds: totalRuntimeSeconds,
      assemblyReadiness: film.assemblyStatus,
      renderRequirementNote:
        'Timeline, scenes, shots, script, and cast DNA are complete. Full rendered video assembly requires connecting an external video generation provider.',
    },
    film,
  });
});

router.delete('/films/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid film ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteFilmProject(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Film project not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

// === AI CLIPPER (REAL FFMPEG PIPELINE) ===
const createClipSchema = z.object({
  clipId: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Clip name is required.').max(140),
  startSec: z.number().min(0),
  endSec: z.number().min(0.25),
  aspectRatio: z.enum(['original', '16:9', '9:16', '1:1', '4:5']).default('original'),
  cropPosition: z.enum(['center', 'left', 'right', 'top', 'bottom']).default('center'),
  subtitleText: z.string().max(4000).default(''),
});

router.get('/clipper/jobs', requireMcpScope('productions:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const jobs = await getStore().listClipperJobs(req.authUser!.id);
    const capabilities = detectFfmpegCapabilities();
    res.json({ jobs, capabilities });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list clipper jobs.', code: 'DATABASE_ERROR' });
  }
});

router.post('/clipper/jobs/upload', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const caps = detectFfmpegCapabilities();
  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
    res.status(503).json({
      error: caps.summary,
      code: 'FFMPEG_UNAVAILABLE',
    });
    return;
  }

  const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : null;
  if (!bodyBuffer || bodyBuffer.byteLength < 12) {
    res.status(400).json({
      error: 'Upload a valid MP4, WebM, or MOV video file in the request body.',
      code: 'INVALID_VIDEO_UPLOAD',
    });
    return;
  }

  const rawContentType = String(req.headers['content-type'] || 'video/mp4').split(';')[0].trim().toLowerCase();
  const rawFilename = decodeURIComponent(String(req.headers['x-clipper-filename'] || 'source.mp4')).slice(0, 140);
  const title = decodeURIComponent(String(req.headers['x-clipper-title'] || rawFilename.replace(/\.[^.]+$/, '') || 'Untitled Video')).slice(0, 140);
  const projectHeader = typeof req.headers['x-project-id'] === 'string' ? req.headers['x-project-id'].trim() : '';
  let projectId: string | null = null;
  if (projectHeader) {
    if (!uuidSchema.safeParse(projectHeader).success) {
      res.status(400).json({ error: 'Invalid x-project-id header.', code: 'INVALID_ID' });
      return;
    }
    const proj = await getStore().getProject(req.authUser!.id, projectHeader);
    if (!proj) {
      res.status(404).json({ error: 'Linked project not found.', code: 'NOT_FOUND' });
      return;
    }
    projectId = proj.id;
  }

  let mimeType = rawContentType;
  if (mimeType === 'application/octet-stream') {
    const ext = path.extname(rawFilename).toLowerCase();
    mimeType = ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';
  }

  if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(mimeType)) {
    res.status(400).json({
      error: 'Unsupported video format. Upload MP4, WebM, or MOV.',
      code: 'UNSUPPORTED_VIDEO_FORMAT',
    });
    return;
  }

  if (!isValidVideoMagicBytes(bodyBuffer, mimeType)) {
    res.status(400).json({
      error: 'Uploaded binary does not match MP4, WebM, or MOV file signatures.',
      code: 'INVALID_VIDEO_BYTES',
    });
    return;
  }

  const tempFile = path.join(os.tmpdir(), `avinna-upload-${crypto.randomUUID()}.bin`);
  try {
    fs.writeFileSync(tempFile, bodyBuffer);
    const meta = await probeVideoMetadata(tempFile);

    const store = getStore();
    const ext = mimeType === 'video/webm' ? 'webm' : mimeType === 'video/quicktime' ? 'mov' : 'mp4';
    const stored = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'clipper_sources',
      filename: `clipsrc_${crypto.randomUUID()}.${ext}`,
      mimeType,
      buffer: bodyBuffer,
    });

    const job = await store.createClipperJob(req.authUser!.id, {
      projectId,
      title: title || 'Uploaded Video',
      sourceStoragePath: stored.storagePath,
      sourcePublicUrl: stored.publicUrl,
      sourceFilename: rawFilename,
      sourceMimeType: mimeType,
      sourceFileSizeBytes: bodyBuffer.byteLength,
      sourceDurationSec: meta.durationSec,
      sourceWidth: meta.width,
      sourceHeight: meta.height,
      sourceFps: meta.fps,
    });

    res.status(201).json({ job });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to inspect or store uploaded video.',
      code: 'VIDEO_PROCESSING_ERROR',
    });
  } finally {
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
  }
});

router.post('/clipper/jobs/:id/clips', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid clipper job ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = createClipSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid clip settings.', code: 'VALIDATION_ERROR' });
    return;
  }
  if (parsed.data.endSec <= parsed.data.startSec) {
    res.status(400).json({ error: 'End timestamp must be greater than start timestamp.', code: 'VALIDATION_ERROR' });
    return;
  }

  const caps = detectFfmpegCapabilities();
  if (!caps.ffmpegAvailable || !caps.ffprobeAvailable) {
    res.status(503).json({ error: caps.summary, code: 'FFMPEG_UNAVAILABLE' });
    return;
  }

  const store = getStore();
  const job = await store.getClipperJob(req.authUser!.id, idCheck.data);
  if (!job) {
    res.status(404).json({ error: 'Clipper job not found.', code: 'NOT_FOUND' });
    return;
  }

  const clipId = parsed.data.clipId ?? crypto.randomUUID();
  let tempSourcePath: string | null = null;
  const tempOutputPath = path.join(os.tmpdir(), `avinna-clip-out-${clipId}.mp4`);

  try {
    let sourcePath = store.resolveLocalAssetPath(job.sourceStoragePath);
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      if (!job.sourcePublicUrl.startsWith('http')) {
        res.status(404).json({ error: 'Source video binary is missing from storage.', code: 'ASSET_NOT_FOUND' });
        return;
      }
      const resp = await fetch(job.sourcePublicUrl);
      if (!resp.ok) {
        res.status(404).json({ error: 'Could not download source video from storage.', code: 'ASSET_NOT_FOUND' });
        return;
      }
      const arrBuf = await resp.arrayBuffer();
      tempSourcePath = path.join(os.tmpdir(), `avinna-clip-src-${clipId}.bin`);
      fs.writeFileSync(tempSourcePath, Buffer.from(arrBuf));
      sourcePath = tempSourcePath;
    }

    await processVideoClip({
      sourcePath,
      outputPath: tempOutputPath,
      startSec: parsed.data.startSec,
      endSec: parsed.data.endSec,
      aspectRatio: parsed.data.aspectRatio,
      cropPosition: parsed.data.cropPosition,
      subtitleText: parsed.data.subtitleText,
    });

    const outBuffer = fs.readFileSync(tempOutputPath);
    const saved = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'clipper_exports',
      filename: `clip_${clipId}.mp4`,
      mimeType: 'video/mp4',
      buffer: outBuffer,
    });

    const clipRecord = {
      id: clipId,
      name: parsed.data.name,
      startSec: parsed.data.startSec,
      endSec: parsed.data.endSec,
      aspectRatio: parsed.data.aspectRatio,
      cropPosition: parsed.data.cropPosition,
      subtitleText: parsed.data.subtitleText,
      exportStatus: 'completed' as const,
      outputStoragePath: saved.storagePath,
      outputPublicUrl: saved.publicUrl,
      fileExists: true,
      fileSizeBytes: saved.fileSizeBytes,
      errorMessage: null,
      createdAt: new Date().toISOString(),
    };

    const updatedJob = await store.upsertClipperClip(req.authUser!.id, job.id, clipRecord);
    res.status(201).json({ job: updatedJob, clip: clipRecord });
  } catch (error) {
    const failedClip = {
      id: clipId,
      name: parsed.data.name,
      startSec: parsed.data.startSec,
      endSec: parsed.data.endSec,
      aspectRatio: parsed.data.aspectRatio,
      cropPosition: parsed.data.cropPosition,
      subtitleText: parsed.data.subtitleText,
      exportStatus: 'failed' as const,
      outputStoragePath: null,
      outputPublicUrl: null,
      fileExists: false,
      fileSizeBytes: 0,
      errorMessage: error instanceof Error ? error.message : 'FFmpeg clip export failed.',
      createdAt: new Date().toISOString(),
    };
    await store.upsertClipperClip(req.authUser!.id, job.id, failedClip);
    res.status(500).json({ error: failedClip.errorMessage, code: 'CLIPPER_EXPORT_FAILED' });
  } finally {
    if (tempSourcePath && fs.existsSync(tempSourcePath)) fs.unlinkSync(tempSourcePath);
    if (fs.existsSync(tempOutputPath)) fs.unlinkSync(tempOutputPath);
  }
});

router.delete('/clipper/jobs/:id/clips/:clipId', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const jobCheck = uuidSchema.safeParse(req.params.id);
  const clipCheck = uuidSchema.safeParse(req.params.clipId);
  if (!jobCheck.success || !clipCheck.success) {
    res.status(400).json({ error: 'Invalid identifier format.', code: 'INVALID_ID' });
    return;
  }
  const job = await getStore().deleteClipperClip(req.authUser!.id, jobCheck.data, clipCheck.data);
  if (!job) {
    res.status(404).json({ error: 'Clip or job not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ job });
});

router.delete('/clipper/jobs/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid clipper job ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteClipperJob(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Clipper job not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

export default router;
