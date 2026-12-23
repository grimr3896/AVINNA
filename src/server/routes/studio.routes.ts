import { Router } from 'express';
import { z } from 'zod';
import { getStore } from '../db/index.ts';
import { requireAuth, requireInteractiveUser, type AuthenticatedRequest } from '../middleware/auth.ts';
import { generateMcpToken } from '../security/crypto.ts';

const router = Router();

router.use(requireAuth);

// --- Generations & Favorites ---
router.get('/generations', async (req: AuthenticatedRequest, res) => {
  try {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const favoritesOnly = req.query.favoritesOnly === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;

    const generations = await getStore().listGenerations(req.authUser!.id, {
      projectId,
      favoritesOnly,
      search,
      type,
    });
    res.json({ generations });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list generations.' });
  }
});

router.get('/generations/:id', async (req: AuthenticatedRequest, res) => {
  const generation = await getStore().getGeneration(req.authUser!.id, String(req.params.id));
  if (!generation) {
    res.status(404).json({ error: 'Generation not found.' });
    return;
  }
  res.json({ generation });
});

router.patch('/generations/:id/project', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ projectId: z.string().uuid().nullable() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid projectId.' });
    return;
  }

  const store = getStore();
  if (parsed.data.projectId) {
    const proj = await store.getProject(req.authUser!.id, parsed.data.projectId);
    if (!proj) {
      res.status(404).json({ error: 'Target project not found.' });
      return;
    }
  }

  const updated = await store.updateGeneration(req.authUser!.id, String(req.params.id), {
    projectId: parsed.data.projectId,
  });
  if (!updated) {
    res.status(404).json({ error: 'Generation not found.' });
    return;
  }
  res.json({ generation: updated });
});

router.post('/generations/:id/favorite', async (req: AuthenticatedRequest, res) => {
  try {
    const result = await getStore().toggleFavorite(req.authUser!.id, String(req.params.id));
    res.json(result);
  } catch (error) {
    res.status(404).json({ error: error instanceof Error ? error.message : 'Generation not found.' });
  }
});

router.delete('/generations/:id', async (req: AuthenticatedRequest, res) => {
  const deleted = await getStore().deleteGeneration(req.authUser!.id, String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: 'Generation not found.' });
    return;
  }
  res.json({ deleted: true });
});

// --- Characters ---
const createCharacterSchema = z.object({
  projectId: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, 'Character name is required.').max(120),
  archetype: z.string().trim().max(120).default(''),
  description: z.string().trim().max(2500).default(''),
  visualTraits: z.string().trim().max(2000).default(''),
});

const uploadRefSchema = z.object({
  imageDataUrl: z.string().min(20).max(12_000_000),
  caption: z.string().trim().max(240).default('Reference Frame'),
});

router.get('/characters', async (req: AuthenticatedRequest, res) => {
  const characters = await getStore().listCharacters(req.authUser!.id);
  res.json({ characters });
});

router.post('/characters', async (req: AuthenticatedRequest, res) => {
  const parsed = createCharacterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid character payload.' });
    return;
  }

  const store = getStore();
  if (parsed.data.projectId) {
    const proj = await store.getProject(req.authUser!.id, parsed.data.projectId);
    if (!proj) {
      res.status(404).json({ error: 'Project not found.' });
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
});

router.post('/characters/:id/references', async (req: AuthenticatedRequest, res) => {
  const parsed = uploadRefSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image upload payload is required.' });
    return;
  }

  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    parsed.data.imageDataUrl.trim(),
  );
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPEG, and WEBP images up to 8MB are accepted.' });
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > 8 * 1024 * 1024) {
    res.status(400).json({ error: 'Uploaded reference image exceeds 8MB limit.' });
    return;
  }

  const store = getStore();
  const charId = String(req.params.id);
  const existing = await store.getCharacter(req.authUser!.id, charId);
  if (!existing) {
    res.status(404).json({ error: 'Character not found.' });
    return;
  }

  const ext = match[1] === 'image/png' ? 'png' : match[1] === 'image/webp' ? 'webp' : 'jpg';
  const stored = await store.saveAsset({
    userId: req.authUser!.id,
    folder: 'characters',
    filename: `char_${charId}.${ext}`,
    mimeType: match[1],
    buffer,
  });

  const reference = await store.addCharacterReference(req.authUser!.id, charId, {
    storagePath: stored.storagePath,
    publicUrl: stored.publicUrl,
    caption: parsed.data.caption,
  });
  res.status(201).json({ reference });
});

router.delete('/characters/:id', async (req: AuthenticatedRequest, res) => {
  const deleted = await getStore().deleteCharacter(req.authUser!.id, String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: 'Character not found.' });
    return;
  }
  res.json({ deleted: true });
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
  const connections = await getStore().listMcpConnections(req.authUser!.id);
  res.json({ connections });
});

router.post('/mcp/connections', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const parsed = createMcpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid MCP connection payload.' });
    return;
  }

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
});

router.delete('/mcp/connections/:id', requireInteractiveUser, async (req: AuthenticatedRequest, res) => {
  const revoked = await getStore().revokeMcpConnection(req.authUser!.id, String(req.params.id));
  if (!revoked) {
    res.status(404).json({ error: 'MCP connection not found.' });
    return;
  }
  res.json({ revoked: true });
});

export default router;
