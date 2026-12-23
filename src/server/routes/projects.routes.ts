import { Router } from 'express';
import { z } from 'zod';
import { decodeReferenceDataUrl } from '../../services/ai/router.ts';
import { getStore } from '../db/index.ts';
import { requireAuth, requireMcpScope, type AuthenticatedRequest } from '../middleware/auth.ts';
import { idempotencyGuard } from '../middleware/idempotency.ts';

const router = Router();
const uuidSchema = z.string().uuid();

const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required.').max(140),
  description: z.string().trim().max(1000).default(''),
  category: z
    .enum(['general', 'image', 'character', 'video', 'advertising', 'short_film'])
    .default('general'),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  notes: z.string().trim().max(4000).optional(),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name cannot be empty.').max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  category: z
    .enum(['general', 'image', 'character', 'video', 'advertising', 'short_film'])
    .optional(),
  status: z.enum(['active', 'archived']).optional(),
  coverImageUrl: z.string().trim().max(1500).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  notes: z.string().trim().max(4000).optional(),
});

const thumbnailSchema = z.object({
  imageDataUrl: z.string().min(20).max(12_000_000),
});

router.use(requireAuth);

router.get('/', requireMcpScope('projects:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const projects = await getStore().listProjects(req.authUser!.id);
    res.json({ projects });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list projects.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/', requireMcpScope('projects:write'), idempotencyGuard(), async (req: AuthenticatedRequest, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid project data.',
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  try {
    const project = await getStore().createProject(req.authUser!.id, {
      name: parsed.data.name,
      description: parsed.data.description,
      category: parsed.data.category,
      tags: parsed.data.tags,
      notes: parsed.data.notes,
    });
    res.status(201).json({ project });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create project.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.get('/:id', requireMcpScope('projects:read'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid project ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const project = await getStore().getProject(req.authUser!.id, idCheck.data);
    if (!project) {
      res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ project });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load project.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.get('/:id/details', requireMcpScope('projects:read'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid project ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const store = getStore();
    const userId = req.authUser!.id;
    const project = await store.getProject(userId, idCheck.data);
    if (!project) {
      res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
      return;
    }

    const [generations, characters, videoProjects, adCampaigns, filmProjects, clipperJobs] = await Promise.all([
      store.listGenerations(userId, { projectId: project.id }),
      store.listCharacters(userId),
      store.listVideoProjects(userId),
      store.listAdCampaigns(userId),
      store.listFilmProjects(userId),
      store.listClipperJobs(userId),
    ]);

    res.json({
      project,
      generations,
      characters: characters.filter((c) => c.projectId === project.id),
      videoProjects: videoProjects.filter((v) => v.projectId === project.id),
      adCampaigns: adCampaigns.filter((a) => a.projectId === project.id),
      filmProjects: filmProjects.filter((f) => f.projectId === project.id),
      clipperJobs: clipperJobs.filter((j) => j.projectId === project.id),
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load project details.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.patch('/:id', requireMcpScope('projects:write'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid project ID format.', code: 'INVALID_ID' });
    return;
  }

  const parsed = updateProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid project update.',
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({
      error: 'At least one project field must be provided for update.',
      code: 'EMPTY_UPDATE',
    });
    return;
  }

  try {
    const project = await getStore().updateProject(req.authUser!.id, idCheck.data, parsed.data);
    if (!project) {
      res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ project });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update project.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/:id/duplicate', requireMcpScope('projects:write'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid project ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const project = await getStore().duplicateProject(req.authUser!.id, idCheck.data);
    if (!project) {
      res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
      return;
    }
    res.status(201).json({ project });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to duplicate project.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/:id/thumbnail', requireMcpScope('projects:write'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid project ID format.', code: 'INVALID_ID' });
    return;
  }

  const parsed = thumbnailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image upload payload is required.', code: 'VALIDATION_ERROR' });
    return;
  }

  try {
    const decoded = decodeReferenceDataUrl(parsed.data.imageDataUrl);
    if (!decoded) {
      res.status(400).json({ error: 'Invalid image payload.', code: 'INVALID_IMAGE_BYTES' });
      return;
    }
    const store = getStore();
    const existing = await store.getProject(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
      return;
    }

    const ext = decoded.mimeType === 'image/png' ? 'png' : decoded.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const saved = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'references',
      filename: `proj_cover_${idCheck.data}.${ext}`,
      mimeType: decoded.mimeType,
      buffer: decoded.buffer,
    });

    const project = await store.updateProject(req.authUser!.id, idCheck.data, {
      coverImageUrl: saved.publicUrl,
    });
    res.json({ project });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to upload cover image.',
      code: 'INVALID_IMAGE_BYTES',
    });
  }
});

router.delete('/:id', requireMcpScope('projects:write'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid project ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const deleted = await getStore().deleteProject(req.authUser!.id, idCheck.data);
    if (!deleted) {
      res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete project.',
      code: 'DATABASE_ERROR',
    });
  }
});

export default router;
