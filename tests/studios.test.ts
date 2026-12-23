import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attachAvinnaErrorHandler, createAvinnaApp } from '../src/server/app.ts';
import { resetStoreForTesting } from '../src/server/db/index.ts';
import { clearIdempotencyCacheForTesting } from '../src/server/middleware/idempotency.ts';
import { quotaManager } from '../src/services/ai/quota-manager.ts';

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

describe('AVINNA Complete Studio Workflows & Persistence Tests', () => {
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avinna-studios-test-'));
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

  it('supports Character Studio DNA, categorized references, primary portrait toggle, duplication, and deletion', async () => {
    const app = buildTestApp();

    const created = await request(app).post('/api/characters').send({
      name: 'Lyra Vance',
      archetype: 'Cyberpunk Courier',
      description: 'Agile high-altitude runner in rain-soaked neo-districts.',
      visualTraits: 'silver bob hair, amber eyes, obsidian tactical jacket',
      collection: 'Main Cast',
      tags: ['cyberpunk', 'protagonist'],
      dna: {
        identity: { fullName: 'Lyra Vance', alias: 'Vesper', ageRange: '24-28', role: 'Lead' },
        facial: { eyeColor: 'Amber', faceShape: 'Angular' },
        hair: { color: 'Silver', style: 'Asymmetric bob' },
        voice: { tone: 'Calm', cadence: 'Crisp' },
        consistencyInstructions: 'Keep asymmetric silver bob and amber iris lock.',
      },
    });

    expect(created.status).toBe(201);
    const charId = created.body.character.id;
    expect(created.body.character.dna.identity.alias).toBe('Vesper');
    expect(created.body.character.history.length).toBeGreaterThanOrEqual(1);

    const refRes = await request(app)
      .post(`/api/characters/${charId}/references`)
      .send({
        imageDataUrl: VALID_PNG_DATA_URL,
        caption: 'Front headshot',
        category: 'portrait',
        isPortrait: true,
      });
    expect(refRes.status).toBe(201);
    const refId = refRes.body.reference.id;
    expect(refRes.body.reference.isPortrait).toBe(true);
    expect(refRes.body.reference.category).toBe('portrait');

    const portraitRes = await request(app).post(`/api/characters/${charId}/references/${refId}/portrait`);
    expect(portraitRes.status).toBe(200);
    expect(portraitRes.body.character.consistencyStatus).toBe('reference_ready');

    const dupRes = await request(app).post(`/api/characters/${charId}/duplicate`);
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.character.name).toContain('Copy');

    const delRefRes = await request(app).delete(`/api/characters/${charId}/references/${refId}`);
    expect(delRefRes.status).toBe(200);

    const delCharRes = await request(app).delete(`/api/characters/${charId}`);
    expect(delCharRes.status).toBe(200);
  });

  it('supports Outfit, Location, and Pose Creative Libraries CRUD, image upload, and duplication', async () => {
    const app = buildTestApp();

    // Outfit
    const outfit = await request(app).post('/api/outfits').send({
      name: 'Obsidian Trench',
      category: 'editorial',
      description: 'Matte black waterproof wool trench with silver buckles',
      styleTags: ['minimalist', 'noir'],
      colorsFabrics: 'Matte wool, brushed steel',
      imageDataUrl: VALID_PNG_DATA_URL,
    });
    expect(outfit.status).toBe(201);
    expect(outfit.body.outfit.referenceImageUrl).toBeTruthy();

    const outfitDup = await request(app).post(`/api/outfits/${outfit.body.outfit.id}/duplicate`);
    expect(outfitDup.status).toBe(201);

    // Location
    const location = await request(app).post('/api/locations').send({
      name: 'Rainy Neon Rooftop',
      category: 'exterior',
      description: 'Wet concrete helipad overlooking fogged skyscrapers',
      lighting: 'Magenta & cyan rim light',
      atmosphere: 'Misty rain',
      timeOfDay: 'Midnight',
    });
    expect(location.status).toBe(201);
    const locImg = await request(app)
      .post(`/api/locations/${location.body.location.id}/image`)
      .send({ imageDataUrl: VALID_PNG_DATA_URL });
    expect(locImg.status).toBe(200);
    expect(locImg.body.location.referenceImageUrl).toBeTruthy();

    // Pose
    const pose = await request(app).post('/api/poses').send({
      name: 'Over-the-Shoulder Glance',
      category: 'editorial',
      description: 'Subject turns chin over left shoulder',
      cameraAngle: 'eye_level',
      framing: 'medium_closeup',
    });
    expect(pose.status).toBe(201);

    const listOutfits = await request(app).get('/api/outfits');
    const listLocs = await request(app).get('/api/locations');
    const listPoses = await request(app).get('/api/poses');
    expect(listOutfits.body.outfits.length).toBe(2);
    expect(listLocs.body.locations.length).toBe(1);
    expect(listPoses.body.poses.length).toBe(1);
  });

  it('persists Video Projects & Video Jobs with honest 503 PROVIDER_NOT_CONFIGURED state and supports regenerate/delete', async () => {
    const app = buildTestApp();

    const vpRes = await request(app).post('/api/video/projects').send({
      title: 'Pilot Teaser Reel',
      description: 'Three-scene cyberpunk intro',
      aspectRatio: '16:9',
      defaultDurationSeconds: 5,
      scenes: [
        {
          id: 'scene-1',
          orderIndex: 0,
          title: 'Opening Roof Shot',
          sceneDescription: 'Wide city skyline at midnight',
          shotDescription: 'Slow crane down onto courier',
          cameraMovement: 'crane_down',
          durationSeconds: 5,
          aspectRatio: '16:9',
          characterId: null,
          characterLock: true,
          outfitId: null,
          locationId: null,
          poseId: null,
          referenceImageUrl: null,
        },
      ],
    });
    expect(vpRes.status).toBe(201);
    expect(vpRes.body.videoProject.scenes).toHaveLength(1);

    // Submitting a video job without configured external provider must honestly fail with 503 and persist failed job
    const jobRes = await request(app).post('/api/video/jobs').send({
      videoProjectId: vpRes.body.videoProject.id,
      mode: 'text_to_video',
      prompt: 'Slow cinematic push-in across wet rooftop in neon rain',
      sceneDescription: 'Rooftop dusk',
      shotDescription: 'Wide establishing',
      cameraMovement: 'slow_push_in',
      durationSeconds: 5,
      aspectRatio: '16:9',
    });
    expect(jobRes.status).toBe(503);
    expect(jobRes.body.code).toBe('PROVIDER_NOT_CONFIGURED');
    expect(jobRes.body.job.status).toBe('failed');

    const jobsList = await request(app).get('/api/video/jobs');
    expect(jobsList.status).toBe(200);
    expect(jobsList.body.jobs).toHaveLength(1);
    const jobId = jobsList.body.jobs[0].id;

    const regenRes = await request(app).post(`/api/video/jobs/${jobId}/regenerate`);
    expect(regenRes.status).toBe(503);
    expect(regenRes.body.code).toBe('PROVIDER_NOT_CONFIGURED');

    const delJob = await request(app).delete(`/api/video/jobs/${jobId}`);
    expect(delJob.status).toBe(200);
  });

  it('supports Advertising Products/Campaigns, Short Film Projects/Exports, Project Details & Duplicate, and Provider/Model Configs', async () => {
    const app = buildTestApp();

    // Project duplicate, thumbnail, details
    const proj = await request(app).post('/api/projects').send({
      name: 'Autumn Campaign',
      description: 'Editorial luxury lookbook',
      category: 'advertising',
      tags: ['luxury', 'studio'],
      notes: 'Shoot at 16:9 and 9:16',
    });
    expect(proj.status).toBe(201);
    const projId = proj.body.project.id;

    const thumb = await request(app)
      .post(`/api/projects/${projId}/thumbnail`)
      .send({ imageDataUrl: VALID_PNG_DATA_URL });
    expect(thumb.status).toBe(200);
    expect(thumb.body.project.coverImageUrl).toBeTruthy();

    const dupProj = await request(app).post(`/api/projects/${projId}/duplicate`);
    expect(dupProj.status).toBe(201);

    // Advertising product + campaign + export
    const prod = await request(app).post('/api/advertising/products').send({
      name: 'Noir Chrono Watch',
      category: 'accessories',
      description: 'Brushed titanium chronograph watch',
      brandNotes: 'Minimal matte black aesthetic',
      targetAudience: 'Design collectors',
    });
    expect(prod.status).toBe(201);

    const prodImg = await request(app)
      .post(`/api/advertising/products/${prod.body.product.id}/images`)
      .send({ imageDataUrl: VALID_PNG_DATA_URL, caption: 'Dial macro' });
    expect(prodImg.status).toBe(201);
    expect(prodImg.body.product.referenceImages).toHaveLength(1);

    const camp = await request(app).post('/api/advertising/campaigns').send({
      projectId: projId,
      productId: prod.body.product.id,
      name: 'Noir Launch 2027',
      objective: 'Product Launch',
      format: 'multi',
      status: 'in_production',
      brief: 'Crisp studio macro reveal',
      script: 'Voiceover: Precision carved from shadow.',
      callToAction: 'Explore Noir Chrono',
      scenes: [
        {
          id: 'ad-s1',
          orderIndex: 0,
          title: 'Macro Bezel Reveal',
          visualPrompt: 'Macro close up on matte titanium bezel with rim light',
          placementNotes: 'Center product frame',
          copyLine: 'Precision in shadow.',
          durationSeconds: 4,
        },
      ],
    });
    expect(camp.status).toBe(201);

    const campExport = await request(app).get(`/api/advertising/campaigns/${camp.body.campaign.id}/export`);
    expect(campExport.status).toBe(200);
    expect(campExport.body.campaign.name).toBe('Noir Launch 2027');
    expect(campExport.body.resolvedLinks.product.name).toBe('Noir Chrono Watch');

    // Short Film Project + scenes/shots + export
    const film = await request(app).post('/api/films').send({
      projectId: projId,
      title: 'The Quiet Signal',
      logline: 'An orbital listener decodes a recurring signal from Earth.',
      genre: 'Sci-Fi Drama',
      aspectRatio: '2.39:1',
      scriptText: 'INT. LISTENING POST - NIGHT\nMIRA stares at the waveform.',
      scenes: [
        {
          id: 'fs-1',
          orderIndex: 0,
          title: 'Listening Post',
          summary: 'Mira hears the anomaly',
          scriptExcerpt: 'INT. LISTENING POST - NIGHT',
          locationId: null,
          characterIds: [],
          outfitIds: [],
          storyboardPrompt: 'Dim tungsten console, glowing green oscilloscope',
          referenceImageUrl: null,
          status: 'planned',
          shots: [
            {
              id: 'shot-1',
              orderIndex: 0,
              shotNumber: '1A',
              framing: 'close_up',
              cameraMovement: 'static',
              description: 'Eyes lit by green CRT reflection',
              dialogue: 'Wait... repeat that.',
              durationSeconds: 6,
              referenceUrl: null,
              status: 'planned',
            },
          ],
        },
      ],
    });
    expect(film.status).toBe(201);

    const filmExport = await request(app).get(`/api/films/${film.body.film.id}/export`);
    expect(filmExport.status).toBe(200);
    expect(filmExport.body.productionSummary.estimatedRuntimeSeconds).toBe(6);

    const detailsRes = await request(app).get(`/api/projects/${projId}/details`);
    expect(detailsRes.status).toBe(200);
    expect(detailsRes.body.adCampaigns).toHaveLength(1);
    expect(detailsRes.body.filmProjects).toHaveLength(1);

    // Custom AI provider & model configs
    const provCfg = await request(app).post('/api/ai/provider-configs').send({
      id: 'custom-open-image',
      name: 'Custom Open Image Engine',
      category: 'image',
      isEnabled: true,
      isFreeTier: true,
      priority: 5,
      baseUrl: 'https://inference.example.org/v1',
    });
    expect(provCfg.status).toBe(201);

    const modelCfg = await request(app).post('/api/ai/model-configs').send({
      id: 'custom-sdxl',
      providerId: 'custom-open-image',
      modelIdentifier: 'stability/sdxl-base',
      displayName: 'Custom SDXL',
      modality: 'image',
      supportsImageReference: true,
      supportsNegativePrompt: true,
      supportedAspectRatios: ['1:1', '16:9'],
      supportedResolutions: ['1024x1024'],
      isFreeTier: true,
      isActive: true,
    });
    expect(modelCfg.status).toBe(201);

    const providersRes = await request(app).get('/api/ai/providers');
    expect(providersRes.body.providers.some((p: { id: string }) => p.id === 'custom-open-image')).toBe(true);

    const modelsRes = await request(app).get('/api/ai/models');
    expect(modelsRes.body.models.some((m: { id: string }) => m.id === 'custom-sdxl')).toBe(true);
  });
});
