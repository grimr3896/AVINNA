import { Router } from 'express';
import { z } from 'zod';
import { getStore } from '../db/index.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';

const router = Router();

const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required.').max(140),
  description: z.string().trim().max(1000).default(''),
  category: z
    .enum(['general', 'image', 'character', 'video', 'advertising', 'short_film'])
    .default('general'),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  category: z
    .enum(['general', 'image', 'character', 'video', 'advertising', 'short_film'])
    .optional(),
  status: z.enum(['active', 'archived']).optional(),
});

router.use(requireAuth);

router.get('/', async (req: AuthenticatedRequest, res) => {
  try {
    const projects = await getStore().listProjects(req.authUser!.id);
    res.json({ projects });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list projects.' });
  }
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project data.' });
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
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create project.' });
  }
});

router.get('/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const projectId = String(req.params.id);
    const project = await getStore().getProject(req.authUser!.id, projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load project.' });
  }
});

router.patch('/:id', async (req: AuthenticatedRequest, res) => {
  const parsed = updateProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project update.' });
    return;
  }

  try {
    const projectId = String(req.params.id);
    const project = await getStore().updateProject(req.authUser!.id, projectId, parsed.data);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update project.' });
  }
});

router.delete('/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const projectId = String(req.params.id);
    const deleted = await getStore().deleteProject(req.authUser!.id, projectId);
    if (!deleted) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete project.' });
  }
});

export default router;
