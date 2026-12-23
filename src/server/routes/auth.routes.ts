import { Router } from 'express';
import { z } from 'zod';
import { getStore } from '../db/index.ts';
import { requireAuth, requireInteractiveUser, type AuthenticatedRequest } from '../middleware/auth.ts';

const router = Router();

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  preferences: z
    .object({
      defaultAspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional(),
      defaultResolution: z.string().min(3).max(20).optional(),
      autoEnhancePrompts: z.boolean().optional(),
      theme: z.enum(['obsidian', 'slate', 'midnight']).optional(),
      compactDensity: z.boolean().optional(),
      sessionTimeoutMinutes: z.number().int().min(5).max(1440).optional(),
      notifyOnJobComplete: z.boolean().optional(),
      notifyOnQuotaWarning: z.boolean().optional(),
      notifyOnMcpActivity: z.boolean().optional(),
    })
    .optional(),
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json({ user: req.authUser });
});

router.patch('/profile', requireAuth, requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid profile update.',
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  try {
    const store = getStore();
    const updated = await store.updateProfile(req.authUser!.id, parsed.data);
    res.json({ user: updated });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Update failed.',
      code: 'PROFILE_UPDATE_FAILED',
    });
  }
});

export default router;
