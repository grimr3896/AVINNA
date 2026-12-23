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

    const generations = await getStore().listGenerations(req.authUser!.id, {
      projectId: rawProjectId,
      favoritesOnly,
      search,
      type,
    });
    res.json({ generations });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to list generations.',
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

// --- Characters ---
const createCharacterSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Character name is required.').max(120),
  archetype: z.string().trim().max(120).default(''),
  description: z.string().trim().max(2500).default(''),
  visualTraits: z.string().trim().max(2000).default(''),
});

const updateCharacterSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Character name cannot be empty.').max(120).optional(),
  archetype: z.string().trim().max(120).optional(),
  description: z.string().trim().max(2500).optional(),
  visualTraits: z.string().trim().max(2000).optional(),
});

const uploadRefSchema = z.object({
  imageDataUrl: z.string().min(20).max(12_000_000),
  caption: z.string().trim().max(240).default('Reference Frame'),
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

    const character = await store.updateCharacter(req.authUser!.id, idCheck.data, parsed.data);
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
    });
    res.status(201).json({ reference });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to store reference image.',
      code: 'STORAGE_ERROR',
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
      ]),
    )
    .min(1)
    .default(['projects:read', 'projects:write', 'generations:read', 'generations:write', 'models:read', 'characters:read']),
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

