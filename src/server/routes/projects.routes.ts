import { Router } from 'express';
import { z } from 'zod';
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
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name cannot be empty.').max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  category: z
    .enum(['general', 'image', 'character', 'video', 'advertising', 'short_film'])
    .optional(),
  status: z.enum(['active', 'archived']).optional(),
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

