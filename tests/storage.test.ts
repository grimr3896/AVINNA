import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalFileStore } from '../src/server/db/local-store.ts';
import { SupabaseStore } from '../src/server/db/supabase-store.ts';

describe('AVINNA Storage & Database Persistence Behaviour', () => {
  let tempDir = '';

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avinna-storage-test-'));
  });

  afterEach(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('persists data atomically across LocalFileStore reloads and handles missing disk files gracefully', async () => {
    const store1 = new LocalFileStore(tempDir);
    const user = await store1.getOrCreateDefaultUser();

    const project = await store1.createProject(user.id, {
      name: 'Studio Archive',
      description: 'Persistence check',
      category: 'image',
    });

    const saved = await store1.saveAsset({
      userId: user.id,
      folder: 'generations',
      filename: 'test image?.png',
      mimeType: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });

    const gen = await store1.createGeneration({
      userId: user.id,
      projectId: project.id,
      type: 'image',
      status: 'completed',
      prompt: 'Studio persistence test',
      enhancedPrompt: null,
      negativePrompt: null,
      providerId: 'cloudflare',
      modelId: 'cf-flux-1-schnell',
      aspectRatio: '1:1',
      resolution: '1024x1024',
      referenceImageUrl: null,
      seed: 7,
    });

    await store1.addGenerationAsset({
      generationId: gen.id,
      userId: user.id,
      storageBucket: saved.storageBucket,
      storagePath: saved.storagePath,
      publicUrl: saved.publicUrl,
      mimeType: 'image/png',
      width: 1024,
      height: 1024,
      fileSizeBytes: saved.fileSizeBytes,
      isPrimary: true,
    });

    // Simulate deleting the physical asset outside the DB
    const diskPath = store1.resolveLocalAssetPath(saved.storagePath);
    expect(diskPath && fs.existsSync(diskPath)).toBe(true);
    if (diskPath) fs.unlinkSync(diskPath);

    // Reload store from disk: records stay valid and report fileExists=false instead of crashing
    const store2 = new LocalFileStore(tempDir);
    const reloadedProjects = await store2.listProjects(user.id);
    expect(reloadedProjects).toHaveLength(1);
    expect(reloadedProjects[0].generationCount).toBe(1);

    const reloadedGen = await store2.getGeneration(user.id, gen.id);
    expect(reloadedGen).not.toBeNull();
    expect(reloadedGen!.assets[0].fileExists).toBe(false);

    // Deleting generation whose file is already missing succeeds cleanly
    const deleted = await store2.deleteGeneration(user.id, gen.id);
    expect(deleted).toBe(true);
  });

  it('backs up corrupted local JSON files rather than silently overwriting user data', () => {
    const dbFile = path.join(tempDir, 'avinna-store.json');
    fs.writeFileSync(dbFile, '{"projects": [BROKEN_JSON', 'utf8');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = new LocalFileStore(tempDir);
    errorSpy.mockRestore();

    const files = fs.readdirSync(tempDir);
    const backup = files.find((f) => f.startsWith('avinna-store.corrupt.'));
    expect(backup).toBeDefined();
    expect(fs.readFileSync(path.join(tempDir, backup!), 'utf8')).toContain('BROKEN_JSON');
    expect(store.backendName).toBe('local_file_store');
  });

  it('blocks path traversal and null bytes in resolveLocalAssetPath and enforces asset ownership', async () => {
    const store = new LocalFileStore(tempDir);
    expect(store.resolveLocalAssetPath('../etc/passwd')).toBeNull();
    expect(store.resolveLocalAssetPath('../../package.json')).toBeNull();
    expect(store.resolveLocalAssetPath('valid/path\0.png')).toBeNull();

    const user = await store.getOrCreateDefaultUser();
    const otherUserId = '11111111-1111-4111-8111-111111111111';
    const gen = await store.createGeneration({
      userId: user.id,
      projectId: null,
      type: 'image',
      status: 'pending',
      prompt: 'Owned generation',
      enhancedPrompt: null,
      negativePrompt: null,
      providerId: null,
      modelId: null,
      aspectRatio: '1:1',
      resolution: '1024x1024',
      referenceImageUrl: null,
      seed: null,
    });

    await expect(
      store.addGenerationAsset({
        generationId: gen.id,
        userId: otherUserId,
        storageBucket: 'local_disk_storage',
        storagePath: 'x/y.png',
        publicUrl: '/api/assets/x',
        mimeType: 'image/png',
        width: 100,
        height: 100,
        fileSizeBytes: 12,
        isPrimary: true,
      }),
    ).rejects.toThrow(/Generation not found/);
  });

  it('verifies SupabaseStore ownership checks, project generation counts, and storage cleanup resilience', async () => {
    const projectRow = {
      id: 'proj-1',
      user_id: 'user-1',
      name: 'Supabase Project',
      description: 'Cloud',
      category: 'image',
      status: 'active',
      cover_image_url: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };

    const removeMock = vi.fn().mockRejectedValue(new Error('Object already deleted'));
    const createSignedUrlMock = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://storage.example.supabase.co/signed/refreshed' },
    });

    const mockClient = {
      from: (table: string) => {
        const filters: Record<string, unknown> = {};
        const builder = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return builder;
          },
          not: () => builder,
          order: () => {
            if (table === 'projects') {
              return Promise.resolve({
                data: filters.user_id === 'user-1' ? [projectRow] : [],
                error: null,
              });
            }
            return Promise.resolve({ data: [], error: null });
          },
          maybeSingle: () => {
            if (table === 'projects') {
              const match = filters.id === 'proj-1' && filters.user_id === 'user-1';
              return Promise.resolve({ data: match ? projectRow : null, count: match ? 2 : 0, error: null });
            }
            if (table === 'generations' || table === 'characters') {
              return Promise.resolve({ data: null, error: null });
            }
            return Promise.resolve({ data: null, error: null });
          },
          then: (resolve: (val: unknown) => void) => {
            if (table === 'generations') {
              resolve({ data: [{ project_id: 'proj-1' }, { project_id: 'proj-1' }], count: 2, error: null });
              return;
            }
            resolve({ data: [], count: 0, error: null });
          },
        };
        return builder;
      },
      storage: {
        from: () => ({
          createSignedUrl: createSignedUrlMock,
          remove: removeMock,
        }),
      },
    } as unknown as SupabaseClient;

    const supaStore = new SupabaseStore('https://example.supabase.co', 'anon', 'service', mockClient);
    const projects = await supaStore.listProjects('user-1');
    expect(projects).toHaveLength(1);
    expect(projects[0].generationCount).toBe(2);

    // Non-owner gets null for getProject
    const foreignProject = await supaStore.getProject('other-user', 'proj-1');
    expect(foreignProject).toBeNull();

    // Missing favorite generation throws clear error
    await expect(supaStore.toggleFavorite('user-1', 'missing-gen')).rejects.toThrow(
      /Generation not found/,
    );

    // Missing remote asset during deleteStoredAsset does not throw
    await expect(supaStore.deleteStoredAsset('user-1/generations/missing.png')).resolves.toBeUndefined();
    expect(removeMock).toHaveBeenCalledWith(['user-1/generations/missing.png']);
  });
});
