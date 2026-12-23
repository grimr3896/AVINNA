import { Router } from 'express';
import { z } from 'zod';
import { decodeReferenceDataUrl } from '../../services/ai/router.ts';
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

const imagePayloadSchema = z.object({
  imageDataUrl: z.string().min(20).max(12_000_000),
});

async function validateOwnershipLinks(
  userId: string,
  links: { projectId?: string | null; characterId?: string | null },
): Promise<string | null> {
  const store = getStore();
  if (links.projectId) {
    const proj = await store.getProject(userId, links.projectId);
    if (!proj) return 'Linked project not found.';
  }
  if (links.characterId) {
    const char = await store.getCharacter(userId, links.characterId);
    if (!char) return 'Linked character not found.';
  }
  return null;
}

// === OUTFIT LIBRARY ===
const outfitCreateSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  characterId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Outfit name is required.').max(140),
  category: z.string().trim().max(80).default('editorial'),
  description: z.string().trim().max(2500).default(''),
  styleTags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  colorsFabrics: z.string().trim().max(600).default(''),
  imageDataUrl: z.string().max(12_000_000).nullable().optional(),
});

const outfitUpdateSchema = outfitCreateSchema.partial().omit({ imageDataUrl: true });

router.get('/outfits', requireMcpScope('libraries:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const outfits = await getStore().listOutfits(req.authUser!.id);
    res.json({ outfits });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list outfits.', code: 'DATABASE_ERROR' });
  }
});

router.post('/outfits', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = outfitCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid outfit payload.', code: 'VALIDATION_ERROR' });
    return;
  }

  try {
    const store = getStore();
    const linkErr = await validateOwnershipLinks(req.authUser!.id, parsed.data);
    if (linkErr) {
      res.status(404).json({ error: linkErr, code: 'NOT_FOUND' });
      return;
    }

    let referenceImagePath: string | null = null;
    let referenceImageUrl: string | null = null;
    if (parsed.data.imageDataUrl) {
      const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
      if (decoded) {
        const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
        const saved = await store.saveAsset({
          userId: req.authUser!.id,
          folder: 'outfits',
          filename: `outfit_${Date.now()}.${ext}`,
          mimeType: decoded.mimeType,
          buffer: decoded.buffer,
        });
        referenceImagePath = saved.storagePath;
        referenceImageUrl = saved.publicUrl;
      }
    }

    const outfit = await store.createOutfit(req.authUser!.id, {
      projectId: parsed.data.projectId ?? null,
      characterId: parsed.data.characterId ?? null,
      name: parsed.data.name,
      category: parsed.data.category,
      description: parsed.data.description,
      styleTags: parsed.data.styleTags,
      colorsFabrics: parsed.data.colorsFabrics,
      referenceImagePath,
      referenceImageUrl,
    });
    res.status(201).json({ outfit });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create outfit.', code: 'VALIDATION_ERROR' });
  }
});

router.patch('/outfits/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid outfit ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = outfitUpdateSchema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Valid outfit update fields are required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const linkErr = await validateOwnershipLinks(req.authUser!.id, parsed.data);
    if (linkErr) {
      res.status(404).json({ error: linkErr, code: 'NOT_FOUND' });
      return;
    }
    const outfit = await getStore().updateOutfit(req.authUser!.id, idCheck.data, parsed.data);
    if (!outfit) {
      res.status(404).json({ error: 'Outfit not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ outfit });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update outfit.', code: 'DATABASE_ERROR' });
  }
});

router.post('/outfits/:id/duplicate', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid outfit ID.', code: 'INVALID_ID' });
    return;
  }
  const outfit = await getStore().duplicateOutfit(req.authUser!.id, idCheck.data);
  if (!outfit) {
    res.status(404).json({ error: 'Outfit not found.', code: 'NOT_FOUND' });
    return;
  }
  res.status(201).json({ outfit });
});

router.post('/outfits/:id/image', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid outfit ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = imagePayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image upload payload is required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const store = getStore();
    const existing = await store.getOutfit(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Outfit not found.', code: 'NOT_FOUND' });
      return;
    }
    const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
    if (!decoded) {
      res.status(400).json({ error: 'Invalid image.', code: 'INVALID_IMAGE_BYTES' });
      return;
    }
    if (existing.referenceImagePath) await store.deleteStoredAsset(existing.referenceImagePath);
    const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const saved = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'outfits',
      filename: `outfit_${idCheck.data}.${ext}`,
      mimeType: decoded.mimeType,
      buffer: decoded.buffer,
    });
    const outfit = await store.updateOutfit(req.authUser!.id, idCheck.data, {
      referenceImagePath: saved.storagePath,
      referenceImageUrl: saved.publicUrl,
    });
    res.json({ outfit });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to upload outfit image.', code: 'INVALID_IMAGE_BYTES' });
  }
});

router.delete('/outfits/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid outfit ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteOutfit(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Outfit not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

// === LOCATION LIBRARY ===
const locationCreateSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Location name is required.').max(140),
  category: z.string().trim().max(80).default('interior'),
  description: z.string().trim().max(2500).default(''),
  lighting: z.string().trim().max(400).default(''),
  atmosphere: z.string().trim().max(400).default(''),
  timeOfDay: z.string().trim().max(100).default(''),
  imageDataUrl: z.string().max(12_000_000).nullable().optional(),
});

const locationUpdateSchema = locationCreateSchema.partial().omit({ imageDataUrl: true });

router.get('/locations', requireMcpScope('libraries:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const locations = await getStore().listLocations(req.authUser!.id);
    res.json({ locations });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list locations.', code: 'DATABASE_ERROR' });
  }
});

router.post('/locations', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = locationCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid location payload.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const store = getStore();
    const linkErr = await validateOwnershipLinks(req.authUser!.id, parsed.data);
    if (linkErr) {
      res.status(404).json({ error: linkErr, code: 'NOT_FOUND' });
      return;
    }
    let referenceImagePath: string | null = null;
    let referenceImageUrl: string | null = null;
    if (parsed.data.imageDataUrl) {
      const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
      if (decoded) {
        const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
        const saved = await store.saveAsset({
          userId: req.authUser!.id,
          folder: 'locations',
          filename: `loc_${Date.now()}.${ext}`,
          mimeType: decoded.mimeType,
          buffer: decoded.buffer,
        });
        referenceImagePath = saved.storagePath;
        referenceImageUrl = saved.publicUrl;
      }
    }
    const location = await store.createLocation(req.authUser!.id, {
      projectId: parsed.data.projectId ?? null,
      name: parsed.data.name,
      category: parsed.data.category,
      description: parsed.data.description,
      lighting: parsed.data.lighting,
      atmosphere: parsed.data.atmosphere,
      timeOfDay: parsed.data.timeOfDay,
      referenceImagePath,
      referenceImageUrl,
    });
    res.status(201).json({ location });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create location.', code: 'VALIDATION_ERROR' });
  }
});

router.patch('/locations/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid location ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = locationUpdateSchema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Valid location update fields are required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const linkErr = await validateOwnershipLinks(req.authUser!.id, parsed.data);
    if (linkErr) {
      res.status(404).json({ error: linkErr, code: 'NOT_FOUND' });
      return;
    }
    const location = await getStore().updateLocation(req.authUser!.id, idCheck.data, parsed.data);
    if (!location) {
      res.status(404).json({ error: 'Location not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ location });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update location.', code: 'DATABASE_ERROR' });
  }
});

router.post('/locations/:id/duplicate', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid location ID.', code: 'INVALID_ID' });
    return;
  }
  const location = await getStore().duplicateLocation(req.authUser!.id, idCheck.data);
  if (!location) {
    res.status(404).json({ error: 'Location not found.', code: 'NOT_FOUND' });
    return;
  }
  res.status(201).json({ location });
});

router.post('/locations/:id/image', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid location ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = imagePayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image upload payload is required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const store = getStore();
    const existing = await store.getLocation(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Location not found.', code: 'NOT_FOUND' });
      return;
    }
    const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
    if (!decoded) {
      res.status(400).json({ error: 'Invalid image.', code: 'INVALID_IMAGE_BYTES' });
      return;
    }
    if (existing.referenceImagePath) await store.deleteStoredAsset(existing.referenceImagePath);
    const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const saved = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'locations',
      filename: `loc_${idCheck.data}.${ext}`,
      mimeType: decoded.mimeType,
      buffer: decoded.buffer,
    });
    const location = await store.updateLocation(req.authUser!.id, idCheck.data, {
      referenceImagePath: saved.storagePath,
      referenceImageUrl: saved.publicUrl,
    });
    res.json({ location });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to upload location image.', code: 'INVALID_IMAGE_BYTES' });
  }
});

router.delete('/locations/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid location ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deleteLocation(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Location not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

// === POSE LIBRARY ===
const poseCreateSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  characterId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Pose name is required.').max(140),
  category: z.string().trim().max(80).default('editorial'),
  description: z.string().trim().max(2500).default(''),
  cameraAngle: z.string().trim().max(200).default(''),
  framing: z.string().trim().max(200).default(''),
  imageDataUrl: z.string().max(12_000_000).nullable().optional(),
});

const poseUpdateSchema = poseCreateSchema.partial().omit({ imageDataUrl: true });

router.get('/poses', requireMcpScope('libraries:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const poses = await getStore().listPoses(req.authUser!.id);
    res.json({ poses });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list poses.', code: 'DATABASE_ERROR' });
  }
});

router.post('/poses', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = poseCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid pose payload.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const store = getStore();
    const linkErr = await validateOwnershipLinks(req.authUser!.id, parsed.data);
    if (linkErr) {
      res.status(404).json({ error: linkErr, code: 'NOT_FOUND' });
      return;
    }
    let referenceImagePath: string | null = null;
    let referenceImageUrl: string | null = null;
    if (parsed.data.imageDataUrl) {
      const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
      if (decoded) {
        const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
        const saved = await store.saveAsset({
          userId: req.authUser!.id,
          folder: 'poses',
          filename: `pose_${Date.now()}.${ext}`,
          mimeType: decoded.mimeType,
          buffer: decoded.buffer,
        });
        referenceImagePath = saved.storagePath;
        referenceImageUrl = saved.publicUrl;
      }
    }
    const pose = await store.createPose(req.authUser!.id, {
      projectId: parsed.data.projectId ?? null,
      characterId: parsed.data.characterId ?? null,
      name: parsed.data.name,
      category: parsed.data.category,
      description: parsed.data.description,
      cameraAngle: parsed.data.cameraAngle,
      framing: parsed.data.framing,
      referenceImagePath,
      referenceImageUrl,
    });
    res.status(201).json({ pose });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create pose.', code: 'VALIDATION_ERROR' });
  }
});

router.patch('/poses/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid pose ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = poseUpdateSchema.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'Valid pose update fields are required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const linkErr = await validateOwnershipLinks(req.authUser!.id, parsed.data);
    if (linkErr) {
      res.status(404).json({ error: linkErr, code: 'NOT_FOUND' });
      return;
    }
    const pose = await getStore().updatePose(req.authUser!.id, idCheck.data, parsed.data);
    if (!pose) {
      res.status(404).json({ error: 'Pose not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ pose });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update pose.', code: 'DATABASE_ERROR' });
  }
});

router.post('/poses/:id/duplicate', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid pose ID.', code: 'INVALID_ID' });
    return;
  }
  const pose = await getStore().duplicatePose(req.authUser!.id, idCheck.data);
  if (!pose) {
    res.status(404).json({ error: 'Pose not found.', code: 'NOT_FOUND' });
    return;
  }
  res.status(201).json({ pose });
});

router.post('/poses/:id/image', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid pose ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = imagePayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image upload payload is required.', code: 'VALIDATION_ERROR' });
    return;
  }
  try {
    const store = getStore();
    const existing = await store.getPose(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Pose not found.', code: 'NOT_FOUND' });
      return;
    }
    const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
    if (!decoded) {
      res.status(400).json({ error: 'Invalid image.', code: 'INVALID_IMAGE_BYTES' });
      return;
    }
    if (existing.referenceImagePath) await store.deleteStoredAsset(existing.referenceImagePath);
    const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const saved = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'poses',
      filename: `pose_${idCheck.data}.${ext}`,
      mimeType: decoded.mimeType,
      buffer: decoded.buffer,
    });
    const pose = await store.updatePose(req.authUser!.id, idCheck.data, {
      referenceImagePath: saved.storagePath,
      referenceImageUrl: saved.publicUrl,
    });
    res.json({ pose });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to upload pose image.', code: 'INVALID_IMAGE_BYTES' });
  }
});

router.delete('/poses/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid pose ID.', code: 'INVALID_ID' });
    return;
  }
  const deleted = await getStore().deletePose(req.authUser!.id, idCheck.data);
  if (!deleted) {
    res.status(404).json({ error: 'Pose not found.', code: 'NOT_FOUND' });
    return;
  }
  res.json({ deleted: true });
});

export default router;
