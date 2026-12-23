import { Router } from 'express';
import { z } from 'zod';
import { isValidImageMagicBytes } from '../../services/ai/router.ts';
import { getStore } from '../db/index.ts';
import {
  requireAuth,
  requireInteractiveUser,
  requireMcpScope,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { idempotencyGuard } from '../middleware/idempotency.ts';
import { generateMcpToken } from '../security/crypto.ts';

const router = Router();
const uuidSchema = z.string().uuid();

router.use(requireAuth);

// --- Generations & Favorites ---
router.get('/generations', requireMcpScope('generations:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const rawProjectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : undefined;
    if (rawProjectId && !uuidSchema.safeParse(rawProjectId).success) {
      res.status(400).json({ error: 'Invalid projectId filter format.', code: 'INVALID_ID' });
      return;
    }

    const favoritesOnly = req.query.favoritesOnly === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';

    const generations = await getStore().listGenerations(req.authUser!.id, {
      projectId: rawProjectId,
      favoritesOnly,
      search,
      type,
      category,
    });

    if (sort === 'oldest') {
      generations.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } else if (sort === 'prompt') {
      generations.sort((a, b) => a.prompt.localeCompare(b.prompt));
    }

    res.json({ generations });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list generations.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/generations/bulk-delete', requireMcpScope('generations:write'), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid generation IDs array is required.', code: 'VALIDATION_ERROR' });
    return;
  }

  try {
    const store = getStore();
    let deletedCount = 0;
    for (const id of parsed.data.ids) {
      const ok = await store.deleteGeneration(req.authUser!.id, id);
      if (ok) deletedCount += 1;
    }
    res.json({ deletedCount });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Bulk delete failed.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.get('/generations/:id', requireMcpScope('generations:read'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid generation ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const generation = await getStore().getGeneration(req.authUser!.id, idCheck.data);
    if (!generation) {
      res.status(404).json({ error: 'Generation not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ generation });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load generation.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.patch('/generations/:id/project', requireMcpScope('generations:write'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid generation ID format.', code: 'INVALID_ID' });
    return;
  }

  const schema = z.object({ projectId: z.string().uuid().nullable() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid projectId.', code: 'VALIDATION_ERROR' });
    return;
  }

  try {
    const store = getStore();
    if (parsed.data.projectId) {
      const proj = await store.getProject(req.authUser!.id, parsed.data.projectId);
      if (!proj) {
        res.status(404).json({ error: 'Target project not found.', code: 'NOT_FOUND' });
        return;
      }
    }

    const updated = await store.updateGeneration(req.authUser!.id, idCheck.data, {
      projectId: parsed.data.projectId,
    });
    if (!updated) {
      res.status(404).json({ error: 'Generation not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ generation: updated });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update generation project.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/generations/:id/favorite', requireMcpScope('generations:write'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid generation ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const result = await getStore().toggleFavorite(req.authUser!.id, idCheck.data);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Generation not found.';
    const isNotFound = message.toLowerCase().includes('not found');
    res.status(isNotFound ? 404 : 500).json({
      error: message,
      code: isNotFound ? 'NOT_FOUND' : 'DATABASE_ERROR',
    });
  }
});

router.delete('/generations/:id', requireMcpScope('generations:write'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid generation ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const deleted = await getStore().deleteGeneration(req.authUser!.id, idCheck.data);
    if (!deleted) {
      res.status(404).json({ error: 'Generation not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete generation.',
      code: 'DATABASE_ERROR',
    });
  }
});

// --- Characters & Character DNA ---
const characterDnaSchema = z
  .object({
    identity: z
      .object({
        fullName: z.string().max(120).optional(),
        alias: z.string().max(120).optional(),
        ageRange: z.string().max(80).optional(),
        gender: z.string().max(80).optional(),
        ethnicity: z.string().max(100).optional(),
        nationality: z.string().max(100).optional(),
        role: z.string().max(120).optional(),
      })
      .optional(),
    facial: z
      .object({
        faceShape: z.string().max(120).optional(),
        eyeColor: z.string().max(80).optional(),
        eyebrows: z.string().max(120).optional(),
        nose: z.string().max(120).optional(),
        lips: z.string().max(120).optional(),
        skinTone: z.string().max(120).optional(),
        expressionBaseline: z.string().max(240).optional(),
      })
      .optional(),
    hair: z
      .object({
        color: z.string().max(80).optional(),
        length: z.string().max(80).optional(),
        style: z.string().max(140).optional(),
        texture: z.string().max(100).optional(),
      })
      .optional(),
    body: z
      .object({
        height: z.string().max(80).optional(),
        build: z.string().max(120).optional(),
        posture: z.string().max(120).optional(),
        proportions: z.string().max(160).optional(),
      })
      .optional(),
    distinguishingFeatures: z.string().max(1200).optional(),
    clothingPreferences: z.string().max(1200).optional(),
    personality: z.string().max(1500).optional(),
    voice: z
      .object({
        tone: z.string().max(120).optional(),
        pitch: z.string().max(80).optional(),
        cadence: z.string().max(120).optional(),
        accent: z.string().max(120).optional(),
        speakingStyle: z.string().max(300).optional(),
      })
      .optional(),
    consistencyInstructions: z.string().max(2000).optional(),
    defaultOutfitId: z.string().uuid().nullable().optional(),
    defaultPoseId: z.string().uuid().nullable().optional(),
    defaultLocationId: z.string().uuid().nullable().optional(),
  })
  .optional();

const createCharacterSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Character name is required.').max(120),
  archetype: z.string().trim().max(120).default(''),
  description: z.string().trim().max(2500).default(''),
  visualTraits: z.string().trim().max(2000).default(''),
  collection: z.string().trim().max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  dna: characterDnaSchema,
});

const updateCharacterSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Character name cannot be empty.').max(120).optional(),
  archetype: z.string().trim().max(120).optional(),
  description: z.string().trim().max(2500).optional(),
  visualTraits: z.string().trim().max(2000).optional(),
  consistencyStatus: z.enum(['draft_foundation', 'reference_ready', 'workflow_planned']).optional(),
  collection: z.string().trim().max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  dna: characterDnaSchema,
});

const uploadRefSchema = z.object({
  imageDataUrl: z.string().min(20).max(12_000_000),
  caption: z.string().trim().max(240).default('Reference Frame'),
  category: z.enum(['portrait', 'full_body', 'expression', 'outfit', 'detail', 'other']).default('portrait'),
  isPortrait: z.boolean().optional(),
});

router.get('/characters', requireMcpScope('characters:read'), async (req: AuthenticatedRequest, res) => {
  try {
    const characters = await getStore().listCharacters(req.authUser!.id);
    res.json({ characters });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list characters.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.get('/characters/:id', requireMcpScope('characters:read'), async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid character ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const character = await getStore().getCharacter(req.authUser!.id, idCheck.data);
    if (!character) {
      res.status(404).json({ error: 'Character not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ character });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load character.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/characters', requireInteractiveUser, idempotencyGuard(), async (req: AuthenticatedRequest, res) => {
  const parsed = createCharacterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid character payload.',
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  try {
    const store = getStore();
    if (parsed.data.projectId) {
      const proj = await store.getProject(req.authUser!.id, parsed.data.projectId);
      if (!proj) {
        res.status(404).json({ error: 'Project not found.', code: 'NOT_FOUND' });
        return;
      }
    }

    const character = await store.createCharacter(req.authUser!.id, {
      projectId: parsed.data.projectId ?? null,
      name: parsed.data.name,
      archetype: parsed.data.archetype,
      description: parsed.data.description,
      visualTraits: parsed.data.visualTraits,
      collection: parsed.data.collection,
      tags: parsed.data.tags,
      dna: parsed.data.dna as Record<string, unknown> | undefined,
    });
    res.status(201).json({ character });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create character.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.patch('/characters/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid character ID format.', code: 'INVALID_ID' });
    return;
  }

  const parsed = updateCharacterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid character update.',
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({
      error: 'At least one character field must be provided for update.',
      code: 'EMPTY_UPDATE',
    });
    return;
  }

  try {
    const store = getStore();
    if (parsed.data.projectId) {
      const proj = await store.getProject(req.authUser!.id, parsed.data.projectId);
      if (!proj) {
        res.status(404).json({ error: 'Target project not found.', code: 'NOT_FOUND' });
        return;
      }
    }

    const character = await store.updateCharacter(req.authUser!.id, idCheck.data, parsed.data as Record<string, unknown>);
    if (!character) {
      res.status(404).json({ error: 'Character not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ character });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update character.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/characters/:id/duplicate', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid character ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const character = await getStore().duplicateCharacter(req.authUser!.id, idCheck.data);
    if (!character) {
      res.status(404).json({ error: 'Character not found.', code: 'NOT_FOUND' });
      return;
    }
    res.status(201).json({ character });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to duplicate character.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/characters/:id/references', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid character ID format.', code: 'INVALID_ID' });
    return;
  }

  const parsed = uploadRefSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image upload payload is required.', code: 'VALIDATION_ERROR' });
    return;
  }

  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    parsed.data.imageDataUrl.trim(),
  );
  if (!match) {
    res.status(400).json({
      error: 'Only PNG, JPEG, and WEBP images up to 8MB are accepted.',
      code: 'UNSUPPORTED_IMAGE_FORMAT',
    });
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > 8 * 1024 * 1024) {
    res.status(400).json({
      error: 'Uploaded reference image exceeds 8MB limit.',
      code: 'FILE_TOO_LARGE',
    });
    return;
  }
  if (!isValidImageMagicBytes(buffer, match[1])) {
    res.status(400).json({
      error: 'File contents do not match declared PNG, JPEG, or WEBP format.',
      code: 'INVALID_IMAGE_BYTES',
    });
    return;
  }

  try {
    const store = getStore();
    const existing = await store.getCharacter(req.authUser!.id, idCheck.data);
    if (!existing) {
      res.status(404).json({ error: 'Character not found.', code: 'NOT_FOUND' });
      return;
    }

    const ext = match[1] === 'image/png' ? 'png' : match[1] === 'image/webp' ? 'webp' : 'jpg';
    const stored = await store.saveAsset({
      userId: req.authUser!.id,
      folder: 'characters',
      filename: `char_${idCheck.data}.${ext}`,
      mimeType: match[1],
      buffer,
    });

    const reference = await store.addCharacterReference(req.authUser!.id, idCheck.data, {
      storagePath: stored.storagePath,
      publicUrl: stored.publicUrl,
      caption: parsed.data.caption,
      category: parsed.data.category,
      isPortrait: parsed.data.isPortrait,
    });
    res.status(201).json({ reference });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to store reference image.',
      code: 'STORAGE_ERROR',
    });
  }
});

router.post('/characters/:id/references/:refId/portrait', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const charCheck = uuidSchema.safeParse(req.params.id);
  const refCheck = uuidSchema.safeParse(req.params.refId);
  if (!charCheck.success || !refCheck.success) {
    res.status(400).json({ error: 'Invalid identifier format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const character = await getStore().setCharacterPortrait(req.authUser!.id, charCheck.data, refCheck.data);
    if (!character) {
      res.status(404).json({ error: 'Character or reference not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ character });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update portrait.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.delete('/characters/:id/references/:refId', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const charCheck = uuidSchema.safeParse(req.params.id);
  const refCheck = uuidSchema.safeParse(req.params.refId);
  if (!charCheck.success || !refCheck.success) {
    res.status(400).json({ error: 'Invalid identifier format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const deleted = await getStore().deleteCharacterReference(req.authUser!.id, charCheck.data, refCheck.data);
    if (!deleted) {
      res.status(404).json({ error: 'Character reference not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete reference.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.delete('/characters/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid character ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const deleted = await getStore().deleteCharacter(req.authUser!.id, idCheck.data);
    if (!deleted) {
      res.status(404).json({ error: 'Character not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete character.',
      code: 'DATABASE_ERROR',
    });
  }
});

// --- MCP Connections (Interactive User Session Only) ---
const createMcpSchema = z.object({
  name: z.string().trim().min(1, 'Connection name is required.').max(100),
  clientType: z.enum(['claude', 'chatgpt', 'custom_http']).default('claude'),
  scopes: z
    .array(
      z.enum([
        'projects:read',
        'projects:write',
        'generations:read',
        'generations:write',
        'models:read',
        'characters:read',
        'libraries:read',
        'productions:read',
      ]),
    )
    .min(1)
    .default([
      'projects:read',
      'projects:write',
      'generations:read',
      'generations:write',
      'models:read',
      'characters:read',
      'libraries:read',
      'productions:read',
    ]),
});

router.get('/mcp/connections', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  try {
    const connections = await getStore().listMcpConnections(req.authUser!.id);
    res.json({ connections });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list MCP connections.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.post('/mcp/connections', requireInteractiveUser, idempotencyGuard(), async (req: AuthenticatedRequest, res) => {
  const parsed = createMcpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid MCP connection payload.',
      code: 'VALIDATION_ERROR',
    });
    return;
  }

  try {
    const { plaintext, hash, prefix } = generateMcpToken();
    const connection = await getStore().createMcpConnection(req.authUser!.id, {
      name: parsed.data.name,
      clientType: parsed.data.clientType,
      tokenHash: hash,
      tokenPrefix: prefix,
      scopes: parsed.data.scopes,
    });

    res.status(201).json({
      connection,
      accessToken: plaintext,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create MCP connection.',
      code: 'DATABASE_ERROR',
    });
  }
});

router.delete('/mcp/connections/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid MCP connection ID format.', code: 'INVALID_ID' });
    return;
  }

  try {
    const revoked = await getStore().revokeMcpConnection(req.authUser!.id, idCheck.data);
    if (!revoked) {
      res.status(404).json({ error: 'MCP connection not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({ revoked: true });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to revoke MCP connection.',
      code: 'DATABASE_ERROR',
    });
  }
});

export default router;
