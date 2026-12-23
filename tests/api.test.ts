import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attachAvinnaErrorHandler, createAvinnaApp } from '../src/server/app.ts';
import { getStore, resetStoreForTesting } from '../src/server/db/index.ts';
import { clearIdempotencyCacheForTesting } from '../src/server/middleware/idempotency.ts';
import { quotaManager } from '../src/services/ai/quota-manager.ts';

// Valid 1x1 transparent PNG binary for upload validation tests (not an AI output)
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_PNG_BASE64}`;

const SAVED_ENV = {
  AVINNA_DATA_DIR: process.env.AVINNA_DATA_DIR,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
  CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
  HUGGINGFACE_API_TOKEN: process.env.HUGGINGFACE_API_TOKEN,
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  NODE_ENV: process.env.NODE_ENV,
};

let tempDir = '';

function buildTestApp() {
  const app = createAvinnaApp({ enableRateLimiter: false });
  attachAvinnaErrorHandler(app);
  return app;
}

describe('AVINNA Core API & Security Integration Tests', () => {
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avinna-api-test-'));
    process.env.AVINNA_DATA_DIR = tempDir;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    delete process.env.HUGGINGFACE_API_TOKEN;
    process.env.NODE_ENV = 'test';

    resetStoreForTesting();
    clearIdempotencyCacheForTesting();
    quotaManager.resetForTesting();
  });

  afterEach(() => {
    resetStoreForTesting();
    clearIdempotencyCacheForTesting();
    quotaManager.resetForTesting();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  afterAll(() => {
    for (const [key, val] of Object.entries(SAVED_ENV)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
    resetStoreForTesting();
  });

  it('returns health status, storage mode, and configuration warnings without exposing secrets', async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = 'partial-only';
    const app = buildTestApp();

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.platform).toBe('AVINNA');
    expect(res.body.persistenceBackend).toBe('local_file_store');
    expect(res.body.storageBackend).toBe('local_disk_storage');
    expect(Array.isArray(res.body.providers)).toBe(true);
    expect(Array.isArray(res.body.configurationWarnings)).toBe(true);
    expect(res.body.configurationWarnings.some((w: string) => w.includes('Partial Cloudflare'))).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('partial-only');
  });

  it('enforces authentication and MCP scopes strictly without silent fallback on bad headers', async () => {
    const app = buildTestApp();

    // Default studio workspace access works when no Authorization header is passed
    const meRes = await request(app).get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user?.id).toBe('00000000-0000-4000-8000-000000000001');

    // Non-Bearer scheme rejected with 401
    const badScheme = await request(app)
      .get('/api/projects')
      .set('Authorization', 'Basic dXNlcjpwYXNz');
    expect(badScheme.status).toBe(401);
    expect(badScheme.body.code).toBe('UNSUPPORTED_AUTH_SCHEME');

    // Invalid / forged Bearer access token rejected with 401 (no fallback to default user)
    const badToken = await request(app)
      .get('/api/projects')
      .set('Authorization', 'Bearer forged-access-token');
    expect(badToken.status).toBe(401);
    expect(badToken.body.code).toBe('INVALID_ACCESS_TOKEN');

    // Empty Bearer token rejected with 401
    const emptyBearer = await request(app)
      .get('/api/projects')
      .set('Authorization', 'Bearer   ');
    expect(emptyBearer.status).toBe(401);
    expect(emptyBearer.body.code).toBe('UNAUTHORIZED');

    // Create scoped MCP connection (projects:read only)
    const mcpCreate = await request(app)
      .post('/api/mcp/connections')
      .send({ name: 'Read-Only Connector', clientType: 'claude', scopes: ['projects:read'] });
    expect(mcpCreate.status).toBe(201);
    const mcpToken = mcpCreate.body.accessToken as string;
    const mcpId = mcpCreate.body.connection.id as string;
    expect(mcpToken.startsWith('avinna_mcp_')).toBe(true);

    // Allowed scope succeeds
    const mcpRead = await request(app)
      .get('/api/projects')
      .set('Authorization', `Bearer ${mcpToken}`);
    expect(mcpRead.status).toBe(200);

    // Missing scope rejected with 403
    const mcpWrite = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${mcpToken}`)
      .send({ name: 'Blocked Write', description: '', category: 'general' });
    expect(mcpWrite.status).toBe(403);
    expect(mcpWrite.body.code).toBe('INSUFFICIENT_MCP_SCOPE');

    // Admin MCP management endpoints blocked for MCP tokens
    const mcpAdmin = await request(app)
      .get('/api/mcp/connections')
      .set('Authorization', `Bearer ${mcpToken}`);
    expect(mcpAdmin.status).toBe(403);
    expect(mcpAdmin.body.code).toBe('MCP_FORBIDDEN');

    // Revoke MCP token and confirm immediate rejection
    const revoke = await request(app).delete(`/api/mcp/connections/${mcpId}`);
    expect(revoke.status).toBe(200);

    const revokedUse = await request(app)
      .get('/api/projects')
      .set('Authorization', `Bearer ${mcpToken}`);
    expect(revokedUse.status).toBe(401);
    expect(revokedUse.body.code).toBe('INVALID_MCP_TOKEN');
  });

  it('supports project CRUD, idempotent creation, and strict cross-user ownership isolation', async () => {
    const app = buildTestApp();
    const idemKey = 'proj-create-key-1';

    // Create project with Idempotency-Key
    const first = await request(app)
      .post('/api/projects')
      .set('Idempotency-Key', idemKey)
      .send({ name: 'Aurora Keyframes', description: 'Lookdev shots', category: 'image' });
    expect(first.status).toBe(201);
    const projectId = first.body.project.id as string;

    // Duplicate retry with same Idempotency-Key returns same project without creating duplicate
    const replay = await request(app)
      .post('/api/projects')
      .set('Idempotency-Key', idemKey)
      .send({ name: 'Aurora Keyframes', description: 'Lookdev shots', category: 'image' });
    expect(replay.status).toBe(201);
    expect(replay.headers['x-idempotent-replay']).toBe('true');
    expect(replay.body.project.id).toBe(projectId);

    const listRes = await request(app).get('/api/projects');
    expect(listRes.status).toBe(200);
    expect(listRes.body.projects).toHaveLength(1);

    const getRes = await request(app).get(`/api/projects/${projectId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.project.name).toBe('Aurora Keyframes');

    const patchRes = await request(app)
      .patch(`/api/projects/${projectId}`)
      .send({ status: 'archived', name: 'Aurora Keyframes v2' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.project.status).toBe('archived');

    // Cross-user ownership check: another user's project cannot be read, modified, deleted, or linked
    const store = getStore();
    const otherUserId = crypto.randomUUID();
    const otherProject = await store.createProject(otherUserId, {
      name: 'Foreign Studio Project',
      description: 'Owned by another account',
      category: 'general',
    });

    const foreignGet = await request(app).get(`/api/projects/${otherProject.id}`);
    expect(foreignGet.status).toBe(404);

    const foreignPatch = await request(app)
      .patch(`/api/projects/${otherProject.id}`)
      .send({ name: 'Hijacked' });
    expect(foreignPatch.status).toBe(404);

    const foreignDelete = await request(app).delete(`/api/projects/${otherProject.id}`);
    expect(foreignDelete.status).toBe(404);

    const foreignCharLink = await request(app)
      .post('/api/characters')
      .send({
        projectId: otherProject.id,
        name: 'Linked Spy',
        archetype: 'Scout',
        description: '',
        visualTraits: '',
      });
    expect(foreignCharLink.status).toBe(404);

    // Delete owned project cleanly
    const delRes = await request(app).delete(`/api/projects/${projectId}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    const afterDel = await request(app).get(`/api/projects/${projectId}`);
    expect(afterDel.status).toBe(404);
  });

  it('supports character creation, editing, magic-byte validated asset upload, and cleanup on delete', async () => {
    const app = buildTestApp();

    const created = await request(app).post('/api/characters').send({
      name: 'Kaelen Vance',
      archetype: 'Archivist',
      description: 'Field researcher in rain-soaked Brutalist archives.',
      visualTraits: 'Charcoal trench coat, silver spectacles',
    });
    expect(created.status).toBe(201);
    const charId = created.body.character.id as string;

    const listRes = await request(app).get('/api/characters');
    expect(listRes.status).toBe(200);
    expect(listRes.body.characters).toHaveLength(1);

    const patchRes = await request(app).patch(`/api/characters/${charId}`).send({
      visualTraits: 'Charcoal trench coat, brass compass',
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.character.visualTraits).toContain('brass compass');

    // Spoofed PNG bytes rejected with 400
    const spoofed = await request(app)
      .post(`/api/characters/${charId}/references`)
      .send({
        imageDataUrl: `data:image/png;base64,${Buffer.from('plain-text-not-png').toString('base64')}`,
        caption: 'Spoofed',
      });
    expect(spoofed.status).toBe(400);
    expect(spoofed.body.code).toBe('INVALID_IMAGE_BYTES');

    // Valid PNG upload stored & served via signed URL
    const uploaded = await request(app)
      .post(`/api/characters/${charId}/references`)
      .send({
        imageDataUrl: VALID_PNG_DATA_URL,
        caption: 'Primary Portrait',
      });
    expect(uploaded.status).toBe(201);
    const signedUrl = uploaded.body.reference.publicUrl as string;
    const storagePath = uploaded.body.reference.storagePath as string;

    // Unsigned access is blocked
    const unsignedAsset = await request(app).get(`/api/assets/${encodeURIComponent(storagePath)}`);
    expect(unsignedAsset.status).toBe(403);

    // Signed asset URL returns 200 PNG with nosniff header
    const signedAsset = await request(app).get(signedUrl);
    expect(signedAsset.status).toBe(200);
    expect(signedAsset.headers['x-content-type-options']).toBe('nosniff');

    // Delete character cleans up both record and stored disk file
    const deleted = await request(app).delete(`/api/characters/${charId}`);
    expect(deleted.status).toBe(200);

    const afterDeleteAsset = await request(app).get(signedUrl);
    expect(afterDeleteAsset.status).toBe(404);
  });

  it('retrieves, filters, favorites, and deletes generations cleanly including stored files', async () => {
    const app = buildTestApp();
    const store = getStore();
    const user = await store.getOrCreateDefaultUser();

    const project = await store.createProject(user.id, {
      name: 'Lookbook Alpha',
      description: 'Test project',
      category: 'image',
    });

    const assetLoc = await store.saveAsset({
      userId: user.id,
      folder: 'generations',
      filename: 'frame.png',
      mimeType: 'image/png',
      buffer: Buffer.from(VALID_PNG_BASE64, 'base64'),
    });

    const gen = await store.createGeneration({
      userId: user.id,
      projectId: project.id,
      type: 'image',
      status: 'completed',
      prompt: 'Monolithic basalt gallery lit by soft skylight',
      enhancedPrompt: null,
      negativePrompt: null,
      providerId: 'cloudflare',
      modelId: 'cf-flux-1-schnell',
      aspectRatio: '1:1',
      resolution: '1024x1024',
      referenceImageUrl: null,
      seed: 42,
    });

    await store.addGenerationAsset({
      generationId: gen.id,
      userId: user.id,
      storageBucket: assetLoc.storageBucket,
      storagePath: assetLoc.storagePath,
      publicUrl: assetLoc.publicUrl,
      mimeType: 'image/png',
      width: 1024,
      height: 1024,
      fileSizeBytes: assetLoc.fileSizeBytes,
      isPrimary: true,
    });

    // Retrieve and filter by projectId and search
    const listAll = await request(app).get(`/api/generations?projectId=${project.id}&search=basalt`);
    expect(listAll.status).toBe(200);
    expect(listAll.body.generations).toHaveLength(1);
    expect(listAll.body.generations[0].assets[0].fileExists).toBe(true);

    // Toggle favorite and verify favoritesOnly filter
    const favToggle = await request(app).post(`/api/generations/${gen.id}/favorite`);
    expect(favToggle.status).toBe(200);
    expect(favToggle.body.isFavorite).toBe(true);

    const favList = await request(app).get('/api/generations?favoritesOnly=true');
    expect(favList.status).toBe(200);
    expect(favList.body.generations).toHaveLength(1);

    // Job inspection endpoint returns persisted generation
    const jobRes = await request(app).get(`/api/ai/jobs/${gen.id}`);
    expect(jobRes.status).toBe(200);
    expect(jobRes.body.generation.id).toBe(gen.id);

    // Delete generation and confirm DB + disk asset cleanup
    const delRes = await request(app).delete(`/api/generations/${gen.id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    const getDeleted = await request(app).get(`/api/generations/${gen.id}`);
    expect(getDeleted.status).toBe(404);

    const deletedDiskPath = store.resolveLocalAssetPath(assetLoc.storagePath);
    expect(deletedDiskPath && fs.existsSync(deletedDiskPath)).toBe(false);
  });

  it('rejects invalid identifiers, malformed JSON, malformed URL encoding, and unknown API paths predictably', async () => {
    const app = buildTestApp();

    const invalidProjId = await request(app).get('/api/projects/not-a-uuid');
    expect(invalidProjId.status).toBe(400);
    expect(invalidProjId.body.code).toBe('INVALID_ID');

    const invalidGenFilter = await request(app).get('/api/generations?projectId=bad-uuid');
    expect(invalidGenFilter.status).toBe(400);
    expect(invalidGenFilter.body.code).toBe('INVALID_ID');

    const emptyPatch = await request(app)
      .patch('/api/projects/00000000-0000-4000-8000-000000000001')
      .send({});
    expect(emptyPatch.status).toBe(400);
    expect(emptyPatch.body.code).toBe('EMPTY_UPDATE');

    const malformedJson = await request(app)
      .post('/api/projects')
      .set('Content-Type', 'application/json')
      .send('{broken-json');
    expect(malformedJson.status).toBe(400);
    expect(malformedJson.body.code).toBe('INVALID_JSON');

    const malformedUri = await request(app).get('/api/assets/%ZZ');
    expect(malformedUri.status).toBe(400);
    expect(malformedUri.body.code).toBe('INVALID_URL_ENCODING');

    const unknownApi = await request(app).get('/api/nonexistent-route');
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.body.code).toBe('NOT_FOUND');
  });

  it('reports honest AI router failure states without fabricating outputs or switching to paid tiers', async () => {
    const app = buildTestApp();

    // 1. Unconfigured image providers return 503 PROVIDER_NOT_CONFIGURED and record failed job cleanly
    const unconfiguredImg = await request(app).post('/api/ai/generate/image').send({
      prompt: 'Studio glass cube under soft northern light',
      aspectRatio: '1:1',
      resolution: '1024x1024',
    });
    expect(unconfiguredImg.status).toBe(503);
    expect(unconfiguredImg.body.code).toBe('PROVIDER_NOT_CONFIGURED');

    const gens = await request(app).get('/api/generations');
    expect(gens.status).toBe(200);
    expect(gens.body.generations).toHaveLength(1);
    expect(gens.body.generations[0].status).toBe('failed');
    expect(gens.body.generations[0].errorCode).toBe('PROVIDER_NOT_CONFIGURED');

    // 2. Unsupported model returns 400 UNSUPPORTED_MODEL
    const badModel = await request(app).post('/api/ai/generate/image').send({
      prompt: 'Test prompt',
      modelId: 'nonexistent-model',
      aspectRatio: '1:1',
      resolution: '1024x1024',
    });
    expect(badModel.status).toBe(400);
    expect(badModel.body.code).toBe('UNSUPPORTED_MODEL');

    // 3. Quota exhaustion on a configured provider returns 429 QUOTA_EXHAUSTED (no silent paid switch)
    process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account';
    process.env.CLOUDFLARE_API_TOKEN = 'test-token';
    quotaManager.markQuotaExhausted('cloudflare', 600, 'Daily limit reached');

    const quotaImg = await request(app).post('/api/ai/generate/image').send({
      prompt: 'Test quota guard',
      modelId: 'cf-flux-1-schnell',
      aspectRatio: '1:1',
      resolution: '1024x1024',
    });
    expect(quotaImg.status).toBe(429);
    expect(quotaImg.body.code).toBe('QUOTA_EXHAUSTED');

    // 4. Gemini missing API key returns 503 PROVIDER_NOT_CONFIGURED; quota exhaustion returns 429
    delete process.env.GEMINI_API_KEY;
    const missingGemini = await request(app).post('/api/ai/enhance-prompt').send({
      prompt: 'Minimal ceramic studio',
    });
    expect(missingGemini.status).toBe(503);
    expect(missingGemini.body.code).toBe('PROVIDER_NOT_CONFIGURED');

    process.env.GEMINI_API_KEY = 'dummy-key';
    quotaManager.markQuotaExhausted('gemini', 600, 'Gemini free quota hit');
    const exhaustedGemini = await request(app).post('/api/ai/enhance-prompt').send({
      prompt: 'Minimal ceramic studio',
    });
    expect(exhaustedGemini.status).toBe(429);
    expect(exhaustedGemini.body.code).toBe('QUOTA_EXHAUSTED');

    // 5. Planned video pipeline returns honest 501
    const videoRes = await request(app).post('/api/ai/generate/video').send({ prompt: 'Drone shot' });
    expect(videoRes.status).toBe(501);
    expect(videoRes.body.code).toBe('VIDEO_PIPELINE_PLANNED');
  });
});
