import crypto from 'node:crypto';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdCampaignRecord,
  AdProductImage,
  AdProductRecord,
  AIModelConfigRecord,
  AIProviderConfigRecord,
  AIUsageLogRecord,
  CharacterDNA,
  CharacterHistoryEntry,
  CharacterRecord,
  CharacterReference,
  CharacterReferenceCategory,
  ClipItemRecord,
  ClipperJobRecord,
  FilmProjectRecord,
  GenerationAsset,
  GenerationRecord,
  LocationRecord,
  MCPClientType,
  MCPConnectionRecord,
  OutfitRecord,
  PoseRecord,
  Project,
  UserProfile,
  VideoJobRecord,
  VideoProjectRecord,
} from '../../shared/types.ts';
import {
  createEmptyCharacterDna,
  type AvinnaStore,
  type CreateGenerationInput,
  type CreateProjectInput,
  type SaveAssetInput,
  type StoredAssetLocation,
  type UpdateProjectInput,
} from './types.ts';

const MEDIA_BUCKET = 'avinna-media';

function mapProfileRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email),
    displayName: String(row.display_name ?? 'Creator'),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    role: row.role === 'admin' ? 'admin' : 'creator',
    preferences: (row.preferences as UserProfile['preferences']) ?? {
      defaultAspectRatio: '1:1',
      defaultResolution: '1024x1024',
      autoEnhancePrompts: false,
    },
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapProjectRow(row: Record<string, unknown>): Project {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    description: String(row.description ?? ''),
    category: (row.category as Project['category']) ?? 'general',
    status: row.status === 'archived' ? 'archived' : 'active',
    coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : null,
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    notes: row.notes ? String(row.notes) : '',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapAssetRow(row: Record<string, unknown>): GenerationAsset {
  return {
    id: String(row.id),
    generationId: String(row.generation_id),
    userId: String(row.user_id),
    storageBucket: String(row.storage_bucket),
    storagePath: String(row.storage_path),
    publicUrl: String(row.public_url),
    mimeType: String(row.mime_type),
    width: typeof row.width === 'number' ? row.width : null,
    height: typeof row.height === 'number' ? row.height : null,
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    isPrimary: Boolean(row.is_primary),
    createdAt: String(row.created_at),
  };
}

function mergeCharacterDna(name: string, raw: unknown): CharacterDNA {
  const base = createEmptyCharacterDna(name);
  if (!raw || typeof raw !== 'object') return base;
  const partial = raw as Partial<CharacterDNA>;
  return {
    ...base,
    ...partial,
    identity: { ...base.identity, ...(partial.identity ?? {}) },
    facial: { ...base.facial, ...(partial.facial ?? {}) },
    hair: { ...base.hair, ...(partial.hair ?? {}) },
    body: { ...base.body, ...(partial.body ?? {}) },
    voice: { ...base.voice, ...(partial.voice ?? {}) },
  };
}

export class SupabaseStore implements AvinnaStore {
  readonly backendName = 'supabase' as const;
  readonly storageName = 'supabase_storage' as const;
  readonly authMode = 'supabase_auth' as const;

  private admin: SupabaseClient;
  private anon: SupabaseClient;

  constructor(url: string, anonKey: string, serviceRoleKey: string, clientOverride?: SupabaseClient) {
    this.admin =
      clientOverride ??
      createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    this.anon =
      clientOverride ??
      createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
  }

  private async resolveFreshAssetUrl(
    storageBucket: string,
    storagePath: string | null | undefined,
    fallbackUrl: string,
  ): Promise<string> {
    if (storageBucket !== MEDIA_BUCKET || !storagePath) {
      return fallbackUrl;
    }
    try {
      const { data } = await this.admin.storage
        .from(MEDIA_BUCKET)
        .createSignedUrl(storagePath, 60 * 60 * 24 * 7);
      return data?.signedUrl || fallbackUrl;
    } catch {
      return fallbackUrl;
    }
  }

  async getOrCreateDefaultUser(): Promise<UserProfile> {
    const configuredId = process.env.SUPABASE_DEFAULT_USER_ID?.trim();
    if (configuredId) {
      const existing = await this.getProfile(configuredId);
      if (existing) return existing;
    }

    const { data } = await this.admin
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (data) {
      return mapProfileRow(data as Record<string, unknown>);
    }

    throw new Error(
      'No Supabase profile exists yet. Create a workspace profile row or set SUPABASE_DEFAULT_USER_ID.',
    );
  }

  async verifyAccessToken(token: string): Promise<UserProfile | null> {
    const { data, error } = await this.admin.auth.getUser(token);
    if (error || !data.user) return null;
    const profile = await this.getProfile(data.user.id);
    if (profile) return profile;

    const { data: created } = await this.admin
      .from('profiles')
      .upsert({
        id: data.user.id,
        email: data.user.email ?? '',
        display_name: data.user.email?.split('@')[0] ?? 'Creator',
      })
      .select('*')
      .single();
    return created ? mapProfileRow(created as Record<string, unknown>) : null;
  }

  async getProfile(userId: string): Promise<UserProfile | null> {
    const { data, error } = await this.admin.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error || !data) return null;
    return mapProfileRow(data as Record<string, unknown>);
  }

  async updateProfile(
    userId: string,
    patch: { displayName?: string; preferences?: Partial<UserProfile['preferences']> },
  ): Promise<UserProfile> {
    const existing = await this.getProfile(userId);
    if (!existing) throw new Error('Profile not found.');

    const { data, error } = await this.admin
      .from('profiles')
      .update({
        ...(patch.displayName !== undefined ? { display_name: patch.displayName.trim() } : {}),
        ...(patch.preferences ? { preferences: { ...existing.preferences, ...patch.preferences } } : {}),
      })
      .eq('id', userId)
      .select('*')
      .single();

    if (error || !data) throw new Error(error?.message || 'Failed to update profile.');
    return mapProfileRow(data as Record<string, unknown>);
  }

  // --- Projects ---
  async listProjects(userId: string): Promise<Project[]> {
    const [{ data, error }, { data: genRows }] = await Promise.all([
      this.admin
        .from('projects')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      this.admin
        .from('generations')
        .select('project_id')
        .eq('user_id', userId)
        .not('project_id', 'is', null),
    ]);
    if (error) throw new Error(error.message);

    const counts = new Map<string, number>();
    for (const row of genRows ?? []) {
      const pid = row.project_id ? String(row.project_id) : '';
      if (pid) counts.set(pid, (counts.get(pid) ?? 0) + 1);
    }

    return (data ?? []).map((row) => {
      const project = mapProjectRow(row as Record<string, unknown>);
      return {
        ...project,
        generationCount: counts.get(project.id) ?? 0,
      };
    });
  }

  async getProject(userId: string, projectId: string): Promise<Project | null> {
    const [{ data }, { count }] = await Promise.all([
      this.admin
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .eq('user_id', userId)
        .maybeSingle(),
      this.admin
        .from('generations')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('project_id', projectId),
    ]);
    if (!data) return null;
    return {
      ...mapProjectRow(data as Record<string, unknown>),
      generationCount: count ?? 0,
    };
  }

  async createProject(userId: string, input: CreateProjectInput): Promise<Project> {
    const { data, error } = await this.admin
      .from('projects')
      .insert({
        user_id: userId,
        name: input.name.trim(),
        description: input.description.trim(),
        category: input.category,
        tags: input.tags ?? [],
        notes: input.notes?.trim() ?? '',
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create project.');
    return mapProjectRow(data as Record<string, unknown>);
  }

  async updateProject(userId: string, projectId: string, input: UpdateProjectInput): Promise<Project | null> {
    const updatePayload: Record<string, unknown> = {};
    if (input.name !== undefined) updatePayload.name = input.name.trim();
    if (input.description !== undefined) updatePayload.description = input.description.trim();
    if (input.category !== undefined) updatePayload.category = input.category;
    if (input.status !== undefined) updatePayload.status = input.status;
    if (input.coverImageUrl !== undefined) updatePayload.cover_image_url = input.coverImageUrl;
    if (input.tags !== undefined) updatePayload.tags = input.tags;
    if (input.notes !== undefined) updatePayload.notes = input.notes.trim();

    if (Object.keys(updatePayload).length === 0) {
      return this.getProject(userId, projectId);
    }

    const { data, error } = await this.admin
      .from('projects')
      .update(updatePayload)
      .eq('id', projectId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapProjectRow(data as Record<string, unknown>) : null;
  }

  async duplicateProject(userId: string, projectId: string): Promise<Project | null> {
    const existing = await this.getProject(userId, projectId);
    if (!existing) return null;
    return this.createProject(userId, {
      name: `${existing.name} (Copy)`.slice(0, 140),
      description: existing.description,
      category: existing.category,
      tags: existing.tags,
      notes: existing.notes,
    });
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('projects')
      .delete({ count: 'exact' })
      .eq('id', projectId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  // --- Generations & Assets ---
  private async mapGenerationRecord(
    raw: Record<string, unknown>,
    favIds: Set<string>,
  ): Promise<GenerationRecord> {
    const rawAssets = Array.isArray(raw.generation_assets) ? raw.generation_assets : [];
    const assets = await Promise.all(
      rawAssets.map(async (item) => {
        const mapped = mapAssetRow(item as Record<string, unknown>);
        const publicUrl = await this.resolveFreshAssetUrl(
          mapped.storageBucket,
          mapped.storagePath,
          mapped.publicUrl,
        );
        return { ...mapped, publicUrl };
      }),
    );
    const id = String(raw.id);
    return {
      id,
      userId: String(raw.user_id),
      projectId: raw.project_id ? String(raw.project_id) : null,
      type: (raw.type as GenerationRecord['type']) ?? 'image',
      status: (raw.status as GenerationRecord['status']) ?? 'pending',
      prompt: String(raw.prompt),
      enhancedPrompt: raw.enhanced_prompt ? String(raw.enhanced_prompt) : null,
      negativePrompt: raw.negative_prompt ? String(raw.negative_prompt) : null,
      providerId: raw.provider_id ? String(raw.provider_id) : null,
      modelId: raw.model_id ? String(raw.model_id) : null,
      aspectRatio: String(raw.aspect_ratio ?? '1:1'),
      resolution: String(raw.resolution ?? '1024x1024'),
      referenceImageUrl: raw.reference_image_url ? String(raw.reference_image_url) : null,
      seed: typeof raw.seed === 'number' ? raw.seed : null,
      errorCode: raw.error_code ? String(raw.error_code) : null,
      errorMessage: raw.error_message ? String(raw.error_message) : null,
      durationMs: typeof raw.duration_ms === 'number' ? raw.duration_ms : null,
      metadata: (raw.metadata as Record<string, unknown>) ?? {},
      assets,
      isFavorite: favIds.has(id),
      createdAt: String(raw.created_at),
      updatedAt: String(raw.updated_at),
    };
  }

  async listGenerations(
    userId: string,
    filters?: { projectId?: string; favoritesOnly?: boolean; search?: string; type?: string; category?: string },
  ): Promise<GenerationRecord[]> {
    let query = this.admin
      .from('generations')
      .select('*, generation_assets(*)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (filters?.projectId) query = query.eq('project_id', filters.projectId);
    if (filters?.type) query = query.eq('type', filters.type);

    const [{ data, error }, { data: favRows }] = await Promise.all([
      query,
      this.admin.from('favorites').select('generation_id').eq('user_id', userId),
    ]);
    if (error) throw new Error(error.message);

    const favIds = new Set((favRows ?? []).map((r) => String(r.generation_id)));
    const search = filters?.search?.trim().toLowerCase();

    const mapped = await Promise.all(
      (data ?? []).map((row) => this.mapGenerationRecord(row as Record<string, unknown>, favIds)),
    );

    return mapped.filter((gen) => {
      if (filters?.favoritesOnly && !gen.isFavorite) return false;
      if (filters?.category) {
        const cat = typeof gen.metadata?.assetCategory === 'string' ? gen.metadata.assetCategory : '';
        const matchesTypeFallback =
          (filters.category === 'generated_image' && gen.type === 'image') ||
          (filters.category === 'generated_video' && gen.type === 'video');
        if (cat !== filters.category && !(cat === '' && matchesTypeFallback)) return false;
      }
      if (search) {
        const hay = `${gen.prompt} ${gen.enhancedPrompt ?? ''} ${gen.modelId ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
  }

  async getGeneration(userId: string, generationId: string): Promise<GenerationRecord | null> {
    const [{ data, error }, { data: fav }] = await Promise.all([
      this.admin
        .from('generations')
        .select('*, generation_assets(*)')
        .eq('id', generationId)
        .eq('user_id', userId)
        .maybeSingle(),
      this.admin
        .from('favorites')
        .select('id')
        .eq('user_id', userId)
        .eq('generation_id', generationId)
        .maybeSingle(),
    ]);
    if (error) throw new Error(error.message);
    if (!data) return null;
    const favIds = new Set(fav ? [generationId] : []);
    return this.mapGenerationRecord(data as Record<string, unknown>, favIds);
  }

  async createGeneration(input: CreateGenerationInput): Promise<GenerationRecord> {
    const { data, error } = await this.admin
      .from('generations')
      .insert({
        ...(input.id ? { id: input.id } : {}),
        user_id: input.userId,
        project_id: input.projectId,
        type: input.type,
        status: input.status,
        prompt: input.prompt,
        enhanced_prompt: input.enhancedPrompt,
        negative_prompt: input.negativePrompt,
        provider_id: input.providerId,
        model_id: input.modelId,
        aspect_ratio: input.aspectRatio,
        resolution: input.resolution,
        reference_image_url: input.referenceImageUrl,
        seed: input.seed,
        error_code: input.errorCode ?? null,
        error_message: input.errorMessage ?? null,
        duration_ms: input.durationMs ?? null,
        metadata: input.metadata ?? {},
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create generation.');

    const created = await this.getGeneration(input.userId, String(data.id));
    if (!created) throw new Error('Failed to load created generation.');
    return created;
  }

  async updateGeneration(
    userId: string,
    generationId: string,
    patch: Partial<
      Pick<
        GenerationRecord,
        'projectId' | 'status' | 'enhancedPrompt' | 'providerId' | 'modelId' | 'seed' | 'errorCode' | 'errorMessage' | 'durationMs' | 'metadata'
      >
    >,
  ): Promise<GenerationRecord | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) updatePayload.project_id = patch.projectId;
    if (patch.status !== undefined) updatePayload.status = patch.status;
    if (patch.enhancedPrompt !== undefined) updatePayload.enhanced_prompt = patch.enhancedPrompt;
    if (patch.providerId !== undefined) updatePayload.provider_id = patch.providerId;
    if (patch.modelId !== undefined) updatePayload.model_id = patch.modelId;
    if (patch.seed !== undefined) updatePayload.seed = patch.seed;
    if (patch.errorCode !== undefined) updatePayload.error_code = patch.errorCode;
    if (patch.errorMessage !== undefined) updatePayload.error_message = patch.errorMessage;
    if (patch.durationMs !== undefined) updatePayload.duration_ms = patch.durationMs;
    if (patch.metadata !== undefined) updatePayload.metadata = patch.metadata;

    if (Object.keys(updatePayload).length === 0) {
      return this.getGeneration(userId, generationId);
    }

    const { error } = await this.admin
      .from('generations')
      .update(updatePayload)
      .eq('id', generationId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return this.getGeneration(userId, generationId);
  }

  async addGenerationAsset(input: Omit<GenerationAsset, 'id' | 'createdAt'>): Promise<GenerationAsset> {
    const { data: gen } = await this.admin
      .from('generations')
      .select('id')
      .eq('id', input.generationId)
      .eq('user_id', input.userId)
      .maybeSingle();
    if (!gen) {
      throw new Error('Generation not found for asset attachment.');
    }

    const { data, error } = await this.admin
      .from('generation_assets')
      .insert({
        generation_id: input.generationId,
        user_id: input.userId,
        storage_bucket: input.storageBucket,
        storage_path: input.storagePath,
        public_url: input.publicUrl,
        mime_type: input.mimeType,
        width: input.width,
        height: input.height,
        file_size_bytes: input.fileSizeBytes,
        is_primary: input.isPrimary,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to save generation asset.');
    return mapAssetRow(data as Record<string, unknown>);
  }

  async deleteGeneration(userId: string, generationId: string): Promise<boolean> {
    const gen = await this.getGeneration(userId, generationId);
    if (!gen) return false;
    for (const asset of gen.assets) {
      await this.deleteStoredAsset(asset.storagePath);
    }
    const refStoragePath =
      typeof gen.metadata?.referenceStoragePath === 'string'
        ? gen.metadata.referenceStoragePath
        : null;
    if (refStoragePath) {
      await this.deleteStoredAsset(refStoragePath);
    }
    const { error } = await this.admin
      .from('generations')
      .delete()
      .eq('id', generationId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  async toggleFavorite(userId: string, generationId: string): Promise<{ isFavorite: boolean }> {
    const { data: gen } = await this.admin
      .from('generations')
      .select('id')
      .eq('id', generationId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!gen) {
      throw new Error('Generation not found.');
    }

    const { data: existing } = await this.admin
      .from('favorites')
      .select('id')
      .eq('user_id', userId)
      .eq('generation_id', generationId)
      .maybeSingle();

    if (existing) {
      await this.admin.from('favorites').delete().eq('id', existing.id).eq('user_id', userId);
      return { isFavorite: false };
    }

    const { error } = await this.admin.from('favorites').insert({
      user_id: userId,
      generation_id: generationId,
    });
    if (error) throw new Error(error.message);
    return { isFavorite: true };
  }

  // --- Characters & DNA ---
  private async mapCharacterRow(raw: Record<string, unknown>): Promise<CharacterRecord> {
    const rawRefs = Array.isArray(raw.character_references) ? raw.character_references : [];
    const references: CharacterReference[] = await Promise.all(
      rawRefs.map(async (r) => {
        const refRow = r as Record<string, unknown>;
        const storagePath = String(refRow.storage_path);
        const fallbackUrl = String(refRow.public_url);
        const publicUrl = await this.resolveFreshAssetUrl(MEDIA_BUCKET, storagePath, fallbackUrl);
        return {
          id: String(refRow.id),
          characterId: String(refRow.character_id),
          userId: String(refRow.user_id),
          storagePath,
          publicUrl,
          caption: String(refRow.caption ?? ''),
          category: (refRow.category as CharacterReferenceCategory) ?? 'portrait',
          isPortrait: Boolean(refRow.is_portrait),
          createdAt: String(refRow.created_at),
        };
      }),
    );
    const name = String(raw.name);
    return {
      id: String(raw.id),
      userId: String(raw.user_id),
      projectId: raw.project_id ? String(raw.project_id) : null,
      name,
      archetype: String(raw.archetype ?? ''),
      description: String(raw.description ?? ''),
      visualTraits: String(raw.visual_traits ?? ''),
      consistencyStatus:
        (raw.consistency_status as CharacterRecord['consistencyStatus']) ?? 'draft_foundation',
      collection: raw.collection ? String(raw.collection) : 'Core Cast',
      tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
      dna: mergeCharacterDna(name, raw.dna),
      history: Array.isArray(raw.history) ? (raw.history as CharacterHistoryEntry[]) : [],
      references,
      createdAt: String(raw.created_at),
      updatedAt: String(raw.updated_at),
    };
  }

  async listCharacters(userId: string): Promise<CharacterRecord[]> {
    const { data, error } = await this.admin
      .from('characters')
      .select('*, character_references(*)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);

    return Promise.all((data ?? []).map((row) => this.mapCharacterRow(row as Record<string, unknown>)));
  }

  async getCharacter(userId: string, characterId: string): Promise<CharacterRecord | null> {
    const { data, error } = await this.admin
      .from('characters')
      .select('*, character_references(*)')
      .eq('id', characterId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapCharacterRow(data as Record<string, unknown>) : null;
  }

  async createCharacter(
    userId: string,
    input: {
      projectId: string | null;
      name: string;
      archetype: string;
      description: string;
      visualTraits: string;
      collection?: string;
      tags?: string[];
      dna?: Partial<CharacterDNA>;
    },
  ): Promise<CharacterRecord> {
    const now = new Date().toISOString();
    const { data, error } = await this.admin
      .from('characters')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        name: input.name.trim(),
        archetype: input.archetype.trim(),
        description: input.description.trim(),
        visual_traits: input.visualTraits.trim(),
        collection: input.collection?.trim() || 'Core Cast',
        tags: input.tags ?? [],
        dna: mergeCharacterDna(input.name.trim(), input.dna),
        history: [
          {
            id: crypto.randomUUID(),
            action: 'created',
            detail: 'Character foundation and DNA initialized.',
            createdAt: now,
          },
        ],
      })
      .select('id')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create character.');
    const created = await this.getCharacter(userId, String(data.id));
    if (!created) throw new Error('Failed to load character.');
    return created;
  }

  async updateCharacter(
    userId: string,
    characterId: string,
    patch: Partial<
      Pick<
        CharacterRecord,
        'projectId' | 'name' | 'archetype' | 'description' | 'visualTraits' | 'consistencyStatus' | 'collection' | 'tags' | 'dna'
      >
    >,
  ): Promise<CharacterRecord | null> {
    const existing = await this.getCharacter(userId, characterId);
    if (!existing) return null;

    const updatePayload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) updatePayload.project_id = patch.projectId;
    if (patch.name !== undefined) updatePayload.name = patch.name.trim();
    if (patch.archetype !== undefined) updatePayload.archetype = patch.archetype.trim();
    if (patch.description !== undefined) updatePayload.description = patch.description.trim();
    if (patch.visualTraits !== undefined) updatePayload.visual_traits = patch.visualTraits.trim();
    if (patch.consistencyStatus !== undefined) updatePayload.consistency_status = patch.consistencyStatus;
    if (patch.collection !== undefined) updatePayload.collection = patch.collection.trim() || 'Core Cast';
    if (patch.tags !== undefined) updatePayload.tags = patch.tags;
    if (patch.dna !== undefined) updatePayload.dna = mergeCharacterDna(existing.name, patch.dna);

    if (Object.keys(updatePayload).length === 0) return existing;

    updatePayload.history = [
      {
        id: crypto.randomUUID(),
        action: 'updated',
        detail: 'Updated character attributes and DNA.',
        createdAt: new Date().toISOString(),
      },
      ...existing.history,
    ].slice(0, 40);

    const { error } = await this.admin
      .from('characters')
      .update(updatePayload)
      .eq('id', characterId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return this.getCharacter(userId, characterId);
  }

  async duplicateCharacter(userId: string, characterId: string): Promise<CharacterRecord | null> {
    const existing = await this.getCharacter(userId, characterId);
    if (!existing) return null;
    const cloned = await this.createCharacter(userId, {
      projectId: existing.projectId,
      name: `${existing.name} (Copy)`.slice(0, 120),
      archetype: existing.archetype,
      description: existing.description,
      visualTraits: existing.visualTraits,
      collection: existing.collection,
      tags: existing.tags,
      dna: existing.dna,
    });
    return cloned;
  }

  async addCharacterReference(
    userId: string,
    characterId: string,
    input: {
      storagePath: string;
      publicUrl: string;
      caption: string;
      category?: CharacterReferenceCategory;
      isPortrait?: boolean;
    },
  ): Promise<CharacterReference> {
    const { data: char } = await this.admin
      .from('characters')
      .select('id')
      .eq('id', characterId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!char) {
      throw new Error('Character not found.');
    }

    const { count } = await this.admin
      .from('character_references')
      .select('id', { count: 'exact', head: true })
      .eq('character_id', characterId)
      .eq('user_id', userId);
    const shouldBePortrait = input.isPortrait ?? (count ?? 0) === 0;
    if (shouldBePortrait) {
      await this.admin
        .from('character_references')
        .update({ is_portrait: false })
        .eq('character_id', characterId)
        .eq('user_id', userId);
    }

    const { data, error } = await this.admin
      .from('character_references')
      .insert({
        character_id: characterId,
        user_id: userId,
        storage_path: input.storagePath,
        public_url: input.publicUrl,
        caption: input.caption.trim(),
        category: input.category ?? 'portrait',
        is_portrait: shouldBePortrait,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to add character reference.');
    await this.admin
      .from('characters')
      .update({ consistency_status: 'reference_ready' })
      .eq('id', characterId)
      .eq('user_id', userId);
    return {
      id: String(data.id),
      characterId: String(data.character_id),
      userId: String(data.user_id),
      storagePath: String(data.storage_path),
      publicUrl: String(data.public_url),
      caption: String(data.caption ?? ''),
      category: (data.category as CharacterReferenceCategory) ?? 'portrait',
      isPortrait: Boolean(data.is_portrait),
      createdAt: String(data.created_at),
    };
  }

  async setCharacterPortrait(
    userId: string,
    characterId: string,
    referenceId: string,
  ): Promise<CharacterRecord | null> {
    const existing = await this.getCharacter(userId, characterId);
    if (!existing) return null;
    if (!existing.references.some((r) => r.id === referenceId)) return null;
    await this.admin
      .from('character_references')
      .update({ is_portrait: false })
      .eq('character_id', characterId)
      .eq('user_id', userId);
    await this.admin
      .from('character_references')
      .update({ is_portrait: true })
      .eq('id', referenceId)
      .eq('character_id', characterId)
      .eq('user_id', userId);
    return this.getCharacter(userId, characterId);
  }

  async deleteCharacterReference(
    userId: string,
    characterId: string,
    referenceId: string,
  ): Promise<boolean> {
    const { data: ref } = await this.admin
      .from('character_references')
      .select('*')
      .eq('id', referenceId)
      .eq('character_id', characterId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!ref) return false;
    await this.deleteStoredAsset(String(ref.storage_path));
    await this.admin
      .from('character_references')
      .delete()
      .eq('id', referenceId)
      .eq('user_id', userId);
    return true;
  }

  async deleteCharacter(userId: string, characterId: string): Promise<boolean> {
    const char = await this.getCharacter(userId, characterId);
    if (!char) return false;
    for (const ref of char.references) {
      await this.deleteStoredAsset(ref.storagePath);
    }
    const { error } = await this.admin
      .from('characters')
      .delete()
      .eq('id', characterId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  // --- Outfit Library ---
  private async mapOutfitRow(row: Record<string, unknown>): Promise<OutfitRecord> {
    const refPath = row.reference_image_path ? String(row.reference_image_path) : null;
    const rawUrl = row.reference_image_url ? String(row.reference_image_url) : null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      characterId: row.character_id ? String(row.character_id) : null,
      name: String(row.name),
      category: String(row.category ?? 'everyday'),
      description: String(row.description ?? ''),
      styleTags: Array.isArray(row.style_tags) ? row.style_tags.map(String) : [],
      colorsFabrics: String(row.colors_fabrics ?? ''),
      referenceImagePath: refPath,
      referenceImageUrl: refPath ? await this.resolveFreshAssetUrl(MEDIA_BUCKET, refPath, rawUrl || '') : rawUrl,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listOutfits(userId: string): Promise<OutfitRecord[]> {
    const { data, error } = await this.admin
      .from('outfits')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return Promise.all((data ?? []).map((r) => this.mapOutfitRow(r as Record<string, unknown>)));
  }

  async getOutfit(userId: string, outfitId: string): Promise<OutfitRecord | null> {
    const { data, error } = await this.admin
      .from('outfits')
      .select('*')
      .eq('id', outfitId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapOutfitRow(data as Record<string, unknown>) : null;
  }

  async createOutfit(
    userId: string,
    input: Omit<OutfitRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<OutfitRecord> {
    const { data, error } = await this.admin
      .from('outfits')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        character_id: input.characterId,
        name: input.name.trim(),
        category: input.category.trim() || 'everyday',
        description: input.description.trim(),
        style_tags: input.styleTags ?? [],
        colors_fabrics: input.colorsFabrics.trim(),
        reference_image_path: input.referenceImagePath,
        reference_image_url: input.referenceImageUrl,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create outfit.');
    return this.mapOutfitRow(data as Record<string, unknown>);
  }

  async updateOutfit(
    userId: string,
    outfitId: string,
    patch: Partial<Omit<OutfitRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<OutfitRecord | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) updatePayload.project_id = patch.projectId;
    if (patch.characterId !== undefined) updatePayload.character_id = patch.characterId;
    if (patch.name !== undefined) updatePayload.name = patch.name.trim();
    if (patch.category !== undefined) updatePayload.category = patch.category.trim();
    if (patch.description !== undefined) updatePayload.description = patch.description.trim();
    if (patch.styleTags !== undefined) updatePayload.style_tags = patch.styleTags;
    if (patch.colorsFabrics !== undefined) updatePayload.colors_fabrics = patch.colorsFabrics.trim();
    if (patch.referenceImagePath !== undefined) updatePayload.reference_image_path = patch.referenceImagePath;
    if (patch.referenceImageUrl !== undefined) updatePayload.reference_image_url = patch.referenceImageUrl;

    if (Object.keys(updatePayload).length === 0) return this.getOutfit(userId, outfitId);
    const { data, error } = await this.admin
      .from('outfits')
      .update(updatePayload)
      .eq('id', outfitId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapOutfitRow(data as Record<string, unknown>) : null;
  }

  async duplicateOutfit(userId: string, outfitId: string): Promise<OutfitRecord | null> {
    const existing = await this.getOutfit(userId, outfitId);
    if (!existing) return null;
    return this.createOutfit(userId, {
      projectId: existing.projectId,
      characterId: existing.characterId,
      name: `${existing.name} (Copy)`.slice(0, 140),
      category: existing.category,
      description: existing.description,
      styleTags: existing.styleTags,
      colorsFabrics: existing.colorsFabrics,
      referenceImagePath: null,
      referenceImageUrl: existing.referenceImageUrl,
    });
  }

  async deleteOutfit(userId: string, outfitId: string): Promise<boolean> {
    const existing = await this.getOutfit(userId, outfitId);
    if (!existing) return false;
    if (existing.referenceImagePath) await this.deleteStoredAsset(existing.referenceImagePath);
    const { error } = await this.admin
      .from('outfits')
      .delete()
      .eq('id', outfitId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  // --- Location Library ---
  private async mapLocationRow(row: Record<string, unknown>): Promise<LocationRecord> {
    const refPath = row.reference_image_path ? String(row.reference_image_path) : null;
    const rawUrl = row.reference_image_url ? String(row.reference_image_url) : null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      name: String(row.name),
      category: String(row.category ?? 'interior'),
      description: String(row.description ?? ''),
      lighting: String(row.lighting ?? ''),
      atmosphere: String(row.atmosphere ?? ''),
      timeOfDay: String(row.time_of_day ?? ''),
      referenceImagePath: refPath,
      referenceImageUrl: refPath ? await this.resolveFreshAssetUrl(MEDIA_BUCKET, refPath, rawUrl || '') : rawUrl,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listLocations(userId: string): Promise<LocationRecord[]> {
    const { data, error } = await this.admin
      .from('locations')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return Promise.all((data ?? []).map((r) => this.mapLocationRow(r as Record<string, unknown>)));
  }

  async getLocation(userId: string, locationId: string): Promise<LocationRecord | null> {
    const { data, error } = await this.admin
      .from('locations')
      .select('*')
      .eq('id', locationId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapLocationRow(data as Record<string, unknown>) : null;
  }

  async createLocation(
    userId: string,
    input: Omit<LocationRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<LocationRecord> {
    const { data, error } = await this.admin
      .from('locations')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        name: input.name.trim(),
        category: input.category.trim() || 'interior',
        description: input.description.trim(),
        lighting: input.lighting.trim(),
        atmosphere: input.atmosphere.trim(),
        time_of_day: input.timeOfDay.trim(),
        reference_image_path: input.referenceImagePath,
        reference_image_url: input.referenceImageUrl,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create location.');
    return this.mapLocationRow(data as Record<string, unknown>);
  }

  async updateLocation(
    userId: string,
    locationId: string,
    patch: Partial<Omit<LocationRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<LocationRecord | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) updatePayload.project_id = patch.projectId;
    if (patch.name !== undefined) updatePayload.name = patch.name.trim();
    if (patch.category !== undefined) updatePayload.category = patch.category.trim();
    if (patch.description !== undefined) updatePayload.description = patch.description.trim();
    if (patch.lighting !== undefined) updatePayload.lighting = patch.lighting.trim();
    if (patch.atmosphere !== undefined) updatePayload.atmosphere = patch.atmosphere.trim();
    if (patch.timeOfDay !== undefined) updatePayload.time_of_day = patch.timeOfDay.trim();
    if (patch.referenceImagePath !== undefined) updatePayload.reference_image_path = patch.referenceImagePath;
    if (patch.referenceImageUrl !== undefined) updatePayload.reference_image_url = patch.referenceImageUrl;

    if (Object.keys(updatePayload).length === 0) return this.getLocation(userId, locationId);
    const { data, error } = await this.admin
      .from('locations')
      .update(updatePayload)
      .eq('id', locationId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapLocationRow(data as Record<string, unknown>) : null;
  }

  async duplicateLocation(userId: string, locationId: string): Promise<LocationRecord | null> {
    const existing = await this.getLocation(userId, locationId);
    if (!existing) return null;
    return this.createLocation(userId, {
      projectId: existing.projectId,
      name: `${existing.name} (Copy)`.slice(0, 140),
      category: existing.category,
      description: existing.description,
      lighting: existing.lighting,
      atmosphere: existing.atmosphere,
      timeOfDay: existing.timeOfDay,
      referenceImagePath: null,
      referenceImageUrl: existing.referenceImageUrl,
    });
  }

  async deleteLocation(userId: string, locationId: string): Promise<boolean> {
    const existing = await this.getLocation(userId, locationId);
    if (!existing) return false;
    if (existing.referenceImagePath) await this.deleteStoredAsset(existing.referenceImagePath);
    const { error } = await this.admin
      .from('locations')
      .delete()
      .eq('id', locationId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  // --- Pose Library ---
  private async mapPoseRow(row: Record<string, unknown>): Promise<PoseRecord> {
    const refPath = row.reference_image_path ? String(row.reference_image_path) : null;
    const rawUrl = row.reference_image_url ? String(row.reference_image_url) : null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      characterId: row.character_id ? String(row.character_id) : null,
      name: String(row.name),
      category: String(row.category ?? 'portrait'),
      description: String(row.description ?? ''),
      cameraAngle: String(row.camera_angle ?? ''),
      framing: String(row.framing ?? ''),
      referenceImagePath: refPath,
      referenceImageUrl: refPath ? await this.resolveFreshAssetUrl(MEDIA_BUCKET, refPath, rawUrl || '') : rawUrl,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listPoses(userId: string): Promise<PoseRecord[]> {
    const { data, error } = await this.admin
      .from('poses')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return Promise.all((data ?? []).map((r) => this.mapPoseRow(r as Record<string, unknown>)));
  }

  async getPose(userId: string, poseId: string): Promise<PoseRecord | null> {
    const { data, error } = await this.admin
      .from('poses')
      .select('*')
      .eq('id', poseId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapPoseRow(data as Record<string, unknown>) : null;
  }

  async createPose(
    userId: string,
    input: Omit<PoseRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<PoseRecord> {
    const { data, error } = await this.admin
      .from('poses')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        character_id: input.characterId,
        name: input.name.trim(),
        category: input.category.trim() || 'portrait',
        description: input.description.trim(),
        camera_angle: input.cameraAngle.trim(),
        framing: input.framing.trim(),
        reference_image_path: input.referenceImagePath,
        reference_image_url: input.referenceImageUrl,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create pose.');
    return this.mapPoseRow(data as Record<string, unknown>);
  }

  async updatePose(
    userId: string,
    poseId: string,
    patch: Partial<Omit<PoseRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<PoseRecord | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) updatePayload.project_id = patch.projectId;
    if (patch.characterId !== undefined) updatePayload.character_id = patch.characterId;
    if (patch.name !== undefined) updatePayload.name = patch.name.trim();
    if (patch.category !== undefined) updatePayload.category = patch.category.trim();
    if (patch.description !== undefined) updatePayload.description = patch.description.trim();
    if (patch.cameraAngle !== undefined) updatePayload.camera_angle = patch.cameraAngle.trim();
    if (patch.framing !== undefined) updatePayload.framing = patch.framing.trim();
    if (patch.referenceImagePath !== undefined) updatePayload.reference_image_path = patch.referenceImagePath;
    if (patch.referenceImageUrl !== undefined) updatePayload.reference_image_url = patch.referenceImageUrl;

    if (Object.keys(updatePayload).length === 0) return this.getPose(userId, poseId);
    const { data, error } = await this.admin
      .from('poses')
      .update(updatePayload)
      .eq('id', poseId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapPoseRow(data as Record<string, unknown>) : null;
  }

  async duplicatePose(userId: string, poseId: string): Promise<PoseRecord | null> {
    const existing = await this.getPose(userId, poseId);
    if (!existing) return null;
    return this.createPose(userId, {
      projectId: existing.projectId,
      characterId: existing.characterId,
      name: `${existing.name} (Copy)`.slice(0, 140),
      category: existing.category,
      description: existing.description,
      cameraAngle: existing.cameraAngle,
      framing: existing.framing,
      referenceImagePath: null,
      referenceImageUrl: existing.referenceImageUrl,
    });
  }

  async deletePose(userId: string, poseId: string): Promise<boolean> {
    const existing = await this.getPose(userId, poseId);
    if (!existing) return false;
    if (existing.referenceImagePath) await this.deleteStoredAsset(existing.referenceImagePath);
    const { error } = await this.admin
      .from('poses')
      .delete()
      .eq('id', poseId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  // --- Video Studio ---
  private mapVideoProjectRow(row: Record<string, unknown>): VideoProjectRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      title: String(row.title),
      description: String(row.description ?? ''),
      aspectRatio: String(row.aspect_ratio ?? '16:9'),
      defaultDurationSeconds: Number(row.default_duration_seconds ?? 6),
      scenes: Array.isArray(row.scenes) ? (row.scenes as VideoProjectRecord['scenes']) : [],
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listVideoProjects(userId: string): Promise<VideoProjectRecord[]> {
    const { data, error } = await this.admin
      .from('video_projects')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => this.mapVideoProjectRow(r as Record<string, unknown>));
  }

  async getVideoProject(userId: string, videoProjectId: string): Promise<VideoProjectRecord | null> {
    const { data, error } = await this.admin
      .from('video_projects')
      .select('*')
      .eq('id', videoProjectId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapVideoProjectRow(data as Record<string, unknown>) : null;
  }

  async createVideoProject(
    userId: string,
    input: Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<VideoProjectRecord> {
    const { data, error } = await this.admin
      .from('video_projects')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        title: input.title.trim(),
        description: input.description.trim(),
        aspect_ratio: input.aspectRatio,
        default_duration_seconds: input.defaultDurationSeconds,
        scenes: input.scenes ?? [],
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create video project.');
    return this.mapVideoProjectRow(data as Record<string, unknown>);
  }

  async updateVideoProject(
    userId: string,
    videoProjectId: string,
    patch: Partial<Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<VideoProjectRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) payload.project_id = patch.projectId;
    if (patch.title !== undefined) payload.title = patch.title.trim();
    if (patch.description !== undefined) payload.description = patch.description.trim();
    if (patch.aspectRatio !== undefined) payload.aspect_ratio = patch.aspectRatio;
    if (patch.defaultDurationSeconds !== undefined) payload.default_duration_seconds = patch.defaultDurationSeconds;
    if (patch.scenes !== undefined) payload.scenes = patch.scenes;
    if (Object.keys(payload).length === 0) return this.getVideoProject(userId, videoProjectId);
    const { data, error } = await this.admin
      .from('video_projects')
      .update(payload)
      .eq('id', videoProjectId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapVideoProjectRow(data as Record<string, unknown>) : null;
  }

  async deleteVideoProject(userId: string, videoProjectId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('video_projects')
      .delete({ count: 'exact' })
      .eq('id', videoProjectId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  private async mapVideoJobRow(row: Record<string, unknown>): Promise<VideoJobRecord> {
    const refPath = row.reference_image_path ? String(row.reference_image_path) : null;
    const outPath = row.output_storage_path ? String(row.output_storage_path) : null;
    const rawRefUrl = row.reference_image_url ? String(row.reference_image_url) : null;
    const rawOutUrl = row.output_public_url ? String(row.output_public_url) : null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      videoProjectId: row.video_project_id ? String(row.video_project_id) : null,
      mode: row.mode === 'image_to_video' ? 'image_to_video' : 'text_to_video',
      prompt: String(row.prompt),
      negativePrompt: row.negative_prompt ? String(row.negative_prompt) : null,
      sceneDescription: String(row.scene_description ?? ''),
      shotDescription: String(row.shot_description ?? ''),
      cameraMovement: String(row.camera_movement ?? 'static'),
      durationSeconds: Number(row.duration_seconds ?? 5),
      aspectRatio: String(row.aspect_ratio ?? '16:9'),
      characterId: row.character_id ? String(row.character_id) : null,
      characterLockSnapshot: (row.character_lock_snapshot as Record<string, unknown> | null) ?? null,
      referenceImagePath: refPath,
      referenceImageUrl: refPath ? await this.resolveFreshAssetUrl(MEDIA_BUCKET, refPath, rawRefUrl || '') : rawRefUrl,
      providerId: row.provider_id ? String(row.provider_id) : null,
      modelId: row.model_id ? String(row.model_id) : null,
      status: (row.status as VideoJobRecord['status']) ?? 'pending',
      errorCode: row.error_code ? String(row.error_code) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
      outputStoragePath: outPath,
      outputPublicUrl: outPath ? await this.resolveFreshAssetUrl(MEDIA_BUCKET, outPath, rawOutUrl || '') : rawOutUrl,
      durationMs: typeof row.duration_ms === 'number' ? row.duration_ms : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listVideoJobs(userId: string): Promise<VideoJobRecord[]> {
    const { data, error } = await this.admin
      .from('video_jobs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return Promise.all((data ?? []).map((r) => this.mapVideoJobRow(r as Record<string, unknown>)));
  }

  async getVideoJob(userId: string, jobId: string): Promise<VideoJobRecord | null> {
    const { data, error } = await this.admin
      .from('video_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapVideoJobRow(data as Record<string, unknown>) : null;
  }

  async createVideoJob(
    userId: string,
    input: Omit<VideoJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<VideoJobRecord> {
    const { data, error } = await this.admin
      .from('video_jobs')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        video_project_id: input.videoProjectId,
        mode: input.mode,
        prompt: input.prompt,
        negative_prompt: input.negativePrompt,
        scene_description: input.sceneDescription,
        shot_description: input.shotDescription,
        camera_movement: input.cameraMovement,
        duration_seconds: input.durationSeconds,
        aspect_ratio: input.aspectRatio,
        character_id: input.characterId,
        character_lock_snapshot: input.characterLockSnapshot,
        reference_image_path: input.referenceImagePath,
        reference_image_url: input.referenceImageUrl,
        provider_id: input.providerId,
        model_id: input.modelId,
        status: input.status,
        error_code: input.errorCode,
        error_message: input.errorMessage,
        output_storage_path: input.outputStoragePath,
        output_public_url: input.outputPublicUrl,
        duration_ms: input.durationMs,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create video job.');
    return this.mapVideoJobRow(data as Record<string, unknown>);
  }

  async updateVideoJob(
    userId: string,
    jobId: string,
    patch: Partial<Omit<VideoJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<VideoJobRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.providerId !== undefined) payload.provider_id = patch.providerId;
    if (patch.modelId !== undefined) payload.model_id = patch.modelId;
    if (patch.errorCode !== undefined) payload.error_code = patch.errorCode;
    if (patch.errorMessage !== undefined) payload.error_message = patch.errorMessage;
    if (patch.outputStoragePath !== undefined) payload.output_storage_path = patch.outputStoragePath;
    if (patch.outputPublicUrl !== undefined) payload.output_public_url = patch.outputPublicUrl;
    if (patch.durationMs !== undefined) payload.duration_ms = patch.durationMs;
    if (Object.keys(payload).length === 0) return this.getVideoJob(userId, jobId);

    const { data, error } = await this.admin
      .from('video_jobs')
      .update(payload)
      .eq('id', jobId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapVideoJobRow(data as Record<string, unknown>) : null;
  }

  async deleteVideoJob(userId: string, jobId: string): Promise<boolean> {
    const existing = await this.getVideoJob(userId, jobId);
    if (!existing) return false;
    if (existing.referenceImagePath) await this.deleteStoredAsset(existing.referenceImagePath);
    if (existing.outputStoragePath) await this.deleteStoredAsset(existing.outputStoragePath);
    const { error } = await this.admin
      .from('video_jobs')
      .delete()
      .eq('id', jobId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  // --- Advertising Studio ---
  private async mapAdProductRow(row: Record<string, unknown>): Promise<AdProductRecord> {
    const rawImgs = Array.isArray(row.reference_images) ? (row.reference_images as AdProductImage[]) : [];
    const referenceImages = await Promise.all(
      rawImgs.map(async (img) => ({
        ...img,
        publicUrl: await this.resolveFreshAssetUrl(MEDIA_BUCKET, img.storagePath, img.publicUrl),
      })),
    );
    return {
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      category: String(row.category ?? 'general'),
      description: String(row.description ?? ''),
      brandNotes: String(row.brand_notes ?? ''),
      targetAudience: String(row.target_audience ?? ''),
      referenceImages,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listAdProducts(userId: string): Promise<AdProductRecord[]> {
    const { data, error } = await this.admin
      .from('ad_products')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return Promise.all((data ?? []).map((r) => this.mapAdProductRow(r as Record<string, unknown>)));
  }

  async getAdProduct(userId: string, productId: string): Promise<AdProductRecord | null> {
    const { data, error } = await this.admin
      .from('ad_products')
      .select('*')
      .eq('id', productId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapAdProductRow(data as Record<string, unknown>) : null;
  }

  async createAdProduct(
    userId: string,
    input: Omit<AdProductRecord, 'id' | 'userId' | 'referenceImages' | 'createdAt' | 'updatedAt'>,
  ): Promise<AdProductRecord> {
    const { data, error } = await this.admin
      .from('ad_products')
      .insert({
        user_id: userId,
        name: input.name.trim(),
        category: input.category.trim() || 'general',
        description: input.description.trim(),
        brand_notes: input.brandNotes.trim(),
        target_audience: input.targetAudience.trim(),
        reference_images: [],
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create product.');
    return this.mapAdProductRow(data as Record<string, unknown>);
  }

  async updateAdProduct(
    userId: string,
    productId: string,
    patch: Partial<Omit<AdProductRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AdProductRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.category !== undefined) payload.category = patch.category.trim();
    if (patch.description !== undefined) payload.description = patch.description.trim();
    if (patch.brandNotes !== undefined) payload.brand_notes = patch.brandNotes.trim();
    if (patch.targetAudience !== undefined) payload.target_audience = patch.targetAudience.trim();
    if (patch.referenceImages !== undefined) payload.reference_images = patch.referenceImages;
    if (Object.keys(payload).length === 0) return this.getAdProduct(userId, productId);
    const { data, error } = await this.admin
      .from('ad_products')
      .update(payload)
      .eq('id', productId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapAdProductRow(data as Record<string, unknown>) : null;
  }

  async addAdProductImage(
    userId: string,
    productId: string,
    image: Omit<AdProductImage, 'id' | 'createdAt' | 'fileExists'>,
  ): Promise<AdProductRecord | null> {
    const existing = await this.getAdProduct(userId, productId);
    if (!existing) return null;
    const nextImgs: AdProductImage[] = [
      ...existing.referenceImages,
      { ...image, id: crypto.randomUUID(), createdAt: new Date().toISOString() },
    ];
    return this.updateAdProduct(userId, productId, { referenceImages: nextImgs });
  }

  async deleteAdProduct(userId: string, productId: string): Promise<boolean> {
    const existing = await this.getAdProduct(userId, productId);
    if (!existing) return false;
    for (const img of existing.referenceImages) {
      await this.deleteStoredAsset(img.storagePath);
    }
    const { error } = await this.admin
      .from('ad_products')
      .delete()
      .eq('id', productId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  private mapAdCampaignRow(row: Record<string, unknown>): AdCampaignRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      productId: row.product_id ? String(row.product_id) : null,
      characterId: row.character_id ? String(row.character_id) : null,
      outfitId: row.outfit_id ? String(row.outfit_id) : null,
      locationId: row.location_id ? String(row.location_id) : null,
      name: String(row.name),
      objective: String(row.objective ?? ''),
      format: (row.format as AdCampaignRecord['format']) ?? 'multi',
      status: (row.status as AdCampaignRecord['status']) ?? 'draft',
      brief: String(row.brief ?? ''),
      script: String(row.script ?? ''),
      callToAction: String(row.call_to_action ?? ''),
      scenes: Array.isArray(row.scenes) ? (row.scenes as AdCampaignRecord['scenes']) : [],
      assetIds: Array.isArray(row.asset_ids) ? row.asset_ids.map(String) : [],
      history: Array.isArray(row.history) ? (row.history as CharacterHistoryEntry[]) : [],
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listAdCampaigns(userId: string): Promise<AdCampaignRecord[]> {
    const { data, error } = await this.admin
      .from('ad_campaigns')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => this.mapAdCampaignRow(r as Record<string, unknown>));
  }

  async getAdCampaign(userId: string, campaignId: string): Promise<AdCampaignRecord | null> {
    const { data, error } = await this.admin
      .from('ad_campaigns')
      .select('*')
      .eq('id', campaignId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapAdCampaignRow(data as Record<string, unknown>) : null;
  }

  async createAdCampaign(
    userId: string,
    input: Omit<AdCampaignRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>,
  ): Promise<AdCampaignRecord> {
    const now = new Date().toISOString();
    const { data, error } = await this.admin
      .from('ad_campaigns')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        product_id: input.productId,
        character_id: input.characterId,
        outfit_id: input.outfitId,
        location_id: input.locationId,
        name: input.name.trim(),
        objective: input.objective,
        format: input.format,
        status: input.status,
        brief: input.brief,
        script: input.script,
        call_to_action: input.callToAction,
        scenes: input.scenes ?? [],
        asset_ids: input.assetIds ?? [],
        history: [
          {
            id: crypto.randomUUID(),
            action: 'created',
            detail: `Campaign "${input.name.trim()}" created.`,
            createdAt: now,
          },
        ],
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create campaign.');
    return this.mapAdCampaignRow(data as Record<string, unknown>);
  }

  async updateAdCampaign(
    userId: string,
    campaignId: string,
    patch: Partial<Omit<AdCampaignRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AdCampaignRecord | null> {
    const existing = await this.getAdCampaign(userId, campaignId);
    if (!existing) return null;
    const payload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) payload.project_id = patch.projectId;
    if (patch.productId !== undefined) payload.product_id = patch.productId;
    if (patch.characterId !== undefined) payload.character_id = patch.characterId;
    if (patch.outfitId !== undefined) payload.outfit_id = patch.outfitId;
    if (patch.locationId !== undefined) payload.location_id = patch.locationId;
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.objective !== undefined) payload.objective = patch.objective;
    if (patch.format !== undefined) payload.format = patch.format;
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.brief !== undefined) payload.brief = patch.brief;
    if (patch.script !== undefined) payload.script = patch.script;
    if (patch.callToAction !== undefined) payload.call_to_action = patch.callToAction;
    if (patch.scenes !== undefined) payload.scenes = patch.scenes;
    if (patch.assetIds !== undefined) payload.asset_ids = patch.assetIds;
    if (Object.keys(payload).length === 0) return existing;

    payload.history = [
      {
        id: crypto.randomUUID(),
        action: 'updated',
        detail: 'Campaign brief, placement, or scenes updated.',
        createdAt: new Date().toISOString(),
      },
      ...existing.history,
    ].slice(0, 40);

    const { data, error } = await this.admin
      .from('ad_campaigns')
      .update(payload)
      .eq('id', campaignId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapAdCampaignRow(data as Record<string, unknown>) : null;
  }

  async deleteAdCampaign(userId: string, campaignId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('ad_campaigns')
      .delete({ count: 'exact' })
      .eq('id', campaignId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  // --- AI Clipper ---
  private async mapClipperJobRow(row: Record<string, unknown>): Promise<ClipperJobRecord> {
    const srcPath = String(row.source_storage_path);
    const rawClips = Array.isArray(row.clips) ? (row.clips as ClipItemRecord[]) : [];
    const clips = await Promise.all(
      rawClips.map(async (c) => ({
        ...c,
        outputPublicUrl: c.outputStoragePath
          ? await this.resolveFreshAssetUrl(MEDIA_BUCKET, c.outputStoragePath, c.outputPublicUrl || '')
          : c.outputPublicUrl,
      })),
    );
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      title: String(row.title),
      sourceStoragePath: srcPath,
      sourcePublicUrl: await this.resolveFreshAssetUrl(MEDIA_BUCKET, srcPath, String(row.source_public_url)),
      sourceFilename: String(row.source_filename),
      sourceMimeType: String(row.source_mime_type),
      sourceFileSizeBytes: Number(row.source_file_size_bytes ?? 0),
      sourceDurationSec: Number(row.source_duration_sec ?? 0),
      sourceWidth: Number(row.source_width ?? 0),
      sourceHeight: Number(row.source_height ?? 0),
      sourceFps: Number(row.source_fps ?? 30),
      clips,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listClipperJobs(userId: string): Promise<ClipperJobRecord[]> {
    const { data, error } = await this.admin
      .from('clipper_jobs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return Promise.all((data ?? []).map((r) => this.mapClipperJobRow(r as Record<string, unknown>)));
  }

  async getClipperJob(userId: string, jobId: string): Promise<ClipperJobRecord | null> {
    const { data, error } = await this.admin
      .from('clipper_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapClipperJobRow(data as Record<string, unknown>) : null;
  }

  async createClipperJob(
    userId: string,
    input: Omit<ClipperJobRecord, 'id' | 'userId' | 'fileExists' | 'clips' | 'createdAt' | 'updatedAt'>,
  ): Promise<ClipperJobRecord> {
    const { data, error } = await this.admin
      .from('clipper_jobs')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        title: input.title,
        source_storage_path: input.sourceStoragePath,
        source_public_url: input.sourcePublicUrl,
        source_filename: input.sourceFilename,
        source_mime_type: input.sourceMimeType,
        source_file_size_bytes: input.sourceFileSizeBytes,
        source_duration_sec: input.sourceDurationSec,
        source_width: input.sourceWidth,
        source_height: input.sourceHeight,
        source_fps: input.sourceFps,
        clips: [],
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create clipper job.');
    return this.mapClipperJobRow(data as Record<string, unknown>);
  }

  async updateClipperJob(
    userId: string,
    jobId: string,
    patch: Partial<Omit<ClipperJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<ClipperJobRecord | null> {
    const payload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) payload.project_id = patch.projectId;
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.clips !== undefined) payload.clips = patch.clips;
    if (Object.keys(payload).length === 0) return this.getClipperJob(userId, jobId);

    const { data, error } = await this.admin
      .from('clipper_jobs')
      .update(payload)
      .eq('id', jobId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapClipperJobRow(data as Record<string, unknown>) : null;
  }

  async upsertClipperClip(
    userId: string,
    jobId: string,
    clip: ClipItemRecord,
  ): Promise<ClipperJobRecord | null> {
    const existing = await this.getClipperJob(userId, jobId);
    if (!existing) return null;
    const nextClips = [...existing.clips];
    const idx = nextClips.findIndex((c) => c.id === clip.id);
    if (idx >= 0) nextClips[idx] = clip;
    else nextClips.unshift(clip);
    return this.updateClipperJob(userId, jobId, { clips: nextClips });
  }

  async deleteClipperClip(userId: string, jobId: string, clipId: string): Promise<ClipperJobRecord | null> {
    const existing = await this.getClipperJob(userId, jobId);
    if (!existing) return null;
    const target = existing.clips.find((c) => c.id === clipId);
    if (!target) return null;
    if (target.outputStoragePath) await this.deleteStoredAsset(target.outputStoragePath);
    const nextClips = existing.clips.filter((c) => c.id !== clipId);
    return this.updateClipperJob(userId, jobId, { clips: nextClips });
  }

  async deleteClipperJob(userId: string, jobId: string): Promise<boolean> {
    const existing = await this.getClipperJob(userId, jobId);
    if (!existing) return false;
    await this.deleteStoredAsset(existing.sourceStoragePath);
    for (const clip of existing.clips) {
      if (clip.outputStoragePath) await this.deleteStoredAsset(clip.outputStoragePath);
    }
    const { error } = await this.admin
      .from('clipper_jobs')
      .delete()
      .eq('id', jobId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return true;
  }

  // --- Short Film Studio ---
  private mapFilmRow(row: Record<string, unknown>): FilmProjectRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      projectId: row.project_id ? String(row.project_id) : null,
      title: String(row.title),
      logline: String(row.logline ?? ''),
      genre: String(row.genre ?? 'drama'),
      aspectRatio: String(row.aspect_ratio ?? '2.39:1'),
      scriptText: String(row.script_text ?? ''),
      characterIds: Array.isArray(row.character_ids) ? row.character_ids.map(String) : [],
      locationIds: Array.isArray(row.location_ids) ? row.location_ids.map(String) : [],
      outfitIds: Array.isArray(row.outfit_ids) ? row.outfit_ids.map(String) : [],
      scenes: Array.isArray(row.scenes) ? (row.scenes as FilmProjectRecord['scenes']) : [],
      assemblyStatus:
        (row.assembly_status as FilmProjectRecord['assemblyStatus']) ?? 'not_started',
      history: Array.isArray(row.history) ? (row.history as CharacterHistoryEntry[]) : [],
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listFilmProjects(userId: string): Promise<FilmProjectRecord[]> {
    const { data, error } = await this.admin
      .from('film_projects')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => this.mapFilmRow(r as Record<string, unknown>));
  }

  async getFilmProject(userId: string, filmId: string): Promise<FilmProjectRecord | null> {
    const { data, error } = await this.admin
      .from('film_projects')
      .select('*')
      .eq('id', filmId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapFilmRow(data as Record<string, unknown>) : null;
  }

  async createFilmProject(
    userId: string,
    input: Omit<FilmProjectRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>,
  ): Promise<FilmProjectRecord> {
    const now = new Date().toISOString();
    const { data, error } = await this.admin
      .from('film_projects')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        title: input.title.trim(),
        logline: input.logline,
        genre: input.genre,
        aspect_ratio: input.aspectRatio,
        script_text: input.scriptText,
        character_ids: input.characterIds ?? [],
        location_ids: input.locationIds ?? [],
        outfit_ids: input.outfitIds ?? [],
        scenes: input.scenes ?? [],
        assembly_status: input.assemblyStatus,
        history: [
          {
            id: crypto.randomUUID(),
            action: 'created',
            detail: `Film project "${input.title.trim()}" created.`,
            createdAt: now,
          },
        ],
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create film project.');
    return this.mapFilmRow(data as Record<string, unknown>);
  }

  async updateFilmProject(
    userId: string,
    filmId: string,
    patch: Partial<Omit<FilmProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<FilmProjectRecord | null> {
    const existing = await this.getFilmProject(userId, filmId);
    if (!existing) return null;
    const payload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) payload.project_id = patch.projectId;
    if (patch.title !== undefined) payload.title = patch.title.trim();
    if (patch.logline !== undefined) payload.logline = patch.logline;
    if (patch.genre !== undefined) payload.genre = patch.genre;
    if (patch.aspectRatio !== undefined) payload.aspect_ratio = patch.aspectRatio;
    if (patch.scriptText !== undefined) payload.script_text = patch.scriptText;
    if (patch.characterIds !== undefined) payload.character_ids = patch.characterIds;
    if (patch.locationIds !== undefined) payload.location_ids = patch.locationIds;
    if (patch.outfitIds !== undefined) payload.outfit_ids = patch.outfitIds;
    if (patch.scenes !== undefined) payload.scenes = patch.scenes;
    if (patch.assemblyStatus !== undefined) payload.assembly_status = patch.assemblyStatus;
    if (Object.keys(payload).length === 0) return existing;

    payload.history = [
      {
        id: crypto.randomUUID(),
        action: 'updated',
        detail: 'Updated script, cast, or scene storyboard.',
        createdAt: new Date().toISOString(),
      },
      ...existing.history,
    ].slice(0, 40);

    const { data, error } = await this.admin
      .from('film_projects')
      .update(payload)
      .eq('id', filmId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapFilmRow(data as Record<string, unknown>) : null;
  }

  async deleteFilmProject(userId: string, filmId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('film_projects')
      .delete({ count: 'exact' })
      .eq('id', filmId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  // --- AI Provider & Model Configs ---
  async listAiProviderConfigs(userId: string): Promise<AIProviderConfigRecord[]> {
    const { data, error } = await this.admin
      .from('user_ai_provider_configs')
      .select('*')
      .eq('user_id', userId)
      .order('priority', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      name: String(r.name),
      category: (r.category as AIProviderConfigRecord['category']) ?? 'image',
      isEnabled: Boolean(r.is_enabled),
      isFreeTier: Boolean(r.is_free_tier),
      priority: Number(r.priority ?? 10),
      baseUrl: String(r.base_url ?? ''),
      quotaConfig: (r.quota_config as Record<string, unknown>) ?? {},
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async upsertAiProviderConfig(
    userId: string,
    config: Omit<AIProviderConfigRecord, 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AIProviderConfigRecord> {
    const { data, error } = await this.admin
      .from('user_ai_provider_configs')
      .upsert({
        id: config.id,
        user_id: userId,
        name: config.name,
        category: config.category,
        is_enabled: config.isEnabled,
        is_free_tier: config.isFreeTier,
        priority: config.priority,
        base_url: config.baseUrl,
        quota_config: config.quotaConfig ?? {},
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to save provider config.');
    return {
      id: String(data.id),
      userId: String(data.user_id),
      name: String(data.name),
      category: (data.category as AIProviderConfigRecord['category']) ?? 'image',
      isEnabled: Boolean(data.is_enabled),
      isFreeTier: Boolean(data.is_free_tier),
      priority: Number(data.priority ?? 10),
      baseUrl: String(data.base_url ?? ''),
      quotaConfig: (data.quota_config as Record<string, unknown>) ?? {},
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    };
  }

  async deleteAiProviderConfig(userId: string, providerId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('user_ai_provider_configs')
      .delete({ count: 'exact' })
      .eq('id', providerId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  async listAiModelConfigs(userId: string): Promise<AIModelConfigRecord[]> {
    const { data, error } = await this.admin
      .from('user_ai_model_configs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      providerId: String(r.provider_id),
      modelIdentifier: String(r.model_identifier),
      displayName: String(r.display_name),
      modality: (r.modality as AIModelConfigRecord['modality']) ?? 'image',
      supportsImageReference: Boolean(r.supports_image_reference),
      supportsNegativePrompt: Boolean(r.supports_negative_prompt),
      supportedAspectRatios: Array.isArray(r.supported_aspect_ratios)
        ? r.supported_aspect_ratios.map(String)
        : ['1:1'],
      supportedResolutions: Array.isArray(r.supported_resolutions)
        ? r.supported_resolutions.map(String)
        : ['1024x1024'],
      isFreeTier: Boolean(r.is_free_tier),
      isActive: Boolean(r.is_active),
      description: String(r.description ?? ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async upsertAiModelConfig(
    userId: string,
    config: Omit<AIModelConfigRecord, 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AIModelConfigRecord> {
    const { data, error } = await this.admin
      .from('user_ai_model_configs')
      .upsert({
        id: config.id,
        user_id: userId,
        provider_id: config.providerId,
        model_identifier: config.modelIdentifier,
        display_name: config.displayName,
        modality: config.modality,
        supports_image_reference: config.supportsImageReference,
        supports_negative_prompt: config.supportsNegativePrompt,
        supported_aspect_ratios: config.supportedAspectRatios,
        supported_resolutions: config.supportedResolutions,
        is_free_tier: config.isFreeTier,
        is_active: config.isActive,
        description: config.description,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to save model config.');
    return {
      id: String(data.id),
      userId: String(data.user_id),
      providerId: String(data.provider_id),
      modelIdentifier: String(data.model_identifier),
      displayName: String(data.display_name),
      modality: (data.modality as AIModelConfigRecord['modality']) ?? 'image',
      supportsImageReference: Boolean(data.supports_image_reference),
      supportsNegativePrompt: Boolean(data.supports_negative_prompt),
      supportedAspectRatios: Array.isArray(data.supported_aspect_ratios)
        ? data.supported_aspect_ratios.map(String)
        : ['1:1'],
      supportedResolutions: Array.isArray(data.supported_resolutions)
        ? data.supported_resolutions.map(String)
        : ['1024x1024'],
      isFreeTier: Boolean(data.is_free_tier),
      isActive: Boolean(data.is_active),
      description: String(data.description ?? ''),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    };
  }

  async deleteAiModelConfig(userId: string, modelId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('user_ai_model_configs')
      .delete({ count: 'exact' })
      .eq('id', modelId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  // --- MCP Connections ---
  async listMcpConnections(userId: string): Promise<MCPConnectionRecord[]> {
    const { data, error } = await this.admin
      .from('mcp_connections')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      clientType: (row.client_type as MCPClientType) ?? 'custom_http',
      tokenPrefix: String(row.token_prefix),
      scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : [],
      isActive: Boolean(row.is_active),
      lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
  }

  async createMcpConnection(
    userId: string,
    input: {
      name: string;
      clientType: MCPClientType;
      tokenHash: string;
      tokenPrefix: string;
      scopes: string[];
    },
  ): Promise<MCPConnectionRecord> {
    const { data, error } = await this.admin
      .from('mcp_connections')
      .insert({
        user_id: userId,
        name: input.name.trim(),
        client_type: input.clientType,
        token_hash: input.tokenHash,
        token_prefix: input.tokenPrefix,
        scopes: input.scopes,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Failed to create MCP connection.');
    return {
      id: String(data.id),
      userId: String(data.user_id),
      name: String(data.name),
      clientType: (data.client_type as MCPClientType) ?? 'custom_http',
      tokenPrefix: String(data.token_prefix),
      scopes: Array.isArray(data.scopes) ? data.scopes.map(String) : [],
      isActive: Boolean(data.is_active),
      lastUsedAt: null,
      expiresAt: null,
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    };
  }

  async verifyMcpTokenHash(
    tokenHash: string,
  ): Promise<{ user: UserProfile; connection: MCPConnectionRecord } | null> {
    const { data } = await this.admin
      .from('mcp_connections')
      .select('*')
      .eq('token_hash', tokenHash)
      .eq('is_active', true)
      .maybeSingle();
    if (!data) return null;
    if (data.expires_at && new Date(String(data.expires_at)).getTime() < Date.now()) return null;

    const user = await this.getProfile(String(data.user_id));
    if (!user) return null;

    await this.admin
      .from('mcp_connections')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', data.id);

    return {
      user,
      connection: {
        id: String(data.id),
        userId: String(data.user_id),
        name: String(data.name),
        clientType: (data.client_type as MCPClientType) ?? 'custom_http',
        tokenPrefix: String(data.token_prefix),
        scopes: Array.isArray(data.scopes) ? data.scopes.map(String) : [],
        isActive: Boolean(data.is_active),
        lastUsedAt: new Date().toISOString(),
        expiresAt: data.expires_at ? String(data.expires_at) : null,
        createdAt: String(data.created_at),
        updatedAt: String(data.updated_at),
      },
    };
  }

  async revokeMcpConnection(userId: string, connectionId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('mcp_connections')
      .update({ is_active: false }, { count: 'exact' })
      .eq('id', connectionId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

  // --- AI Usage Logs ---
  async logAiUsage(entry: Omit<AIUsageLogRecord, 'id' | 'createdAt'>): Promise<AIUsageLogRecord> {
    const { data, error } = await this.admin
      .from('ai_usage_logs')
      .insert({
        user_id: entry.userId,
        provider_id: entry.providerId,
        model_id: entry.modelId,
        operation: entry.operation,
        status: entry.status,
        latency_ms: entry.latencyMs,
        error_code: entry.errorCode,
      })
      .select('*')
      .single();
    if (error || !data) {
      return { ...entry, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    }
    return {
      id: String(data.id),
      userId: String(data.user_id),
      providerId: String(data.provider_id),
      modelId: String(data.model_id),
      operation: String(data.operation),
      status: data.status as AIUsageLogRecord['status'],
      latencyMs: Number(data.latency_ms ?? 0),
      errorCode: data.error_code ? String(data.error_code) : null,
      createdAt: String(data.created_at),
    };
  }

  async listAiUsageLogs(userId: string, limit = 50): Promise<AIUsageLogRecord[]> {
    const { data } = await this.admin
      .from('ai_usage_logs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    return (data ?? []).map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      providerId: String(row.provider_id),
      modelId: String(row.model_id),
      operation: String(row.operation),
      status: row.status as AIUsageLogRecord['status'],
      latencyMs: Number(row.latency_ms ?? 0),
      errorCode: row.error_code ? String(row.error_code) : null,
      createdAt: String(row.created_at),
    }));
  }

  // --- Binary Storage ---
  async saveAsset(input: SaveAssetInput): Promise<StoredAssetLocation> {
    const safeName = path.basename(input.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${input.userId}/${input.folder}/${crypto.randomUUID()}_${safeName}`;
    const { error } = await this.admin.storage.from(MEDIA_BUCKET).upload(storagePath, input.buffer, {
      contentType: input.mimeType,
      upsert: false,
    });
    if (error) {
      throw new Error(`Supabase Storage upload failed: ${error.message}`);
    }
    const { data: signed } = await this.admin.storage
      .from(MEDIA_BUCKET)
      .createSignedUrl(storagePath, 60 * 60 * 24 * 30);

    return {
      storageBucket: MEDIA_BUCKET,
      storagePath,
      publicUrl: signed?.signedUrl || this.admin.storage.from(MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl,
      fileSizeBytes: input.buffer.byteLength,
    };
  }

  async deleteStoredAsset(storagePath: string): Promise<void> {
    if (!storagePath) return;
    try {
      await this.admin.storage.from(MEDIA_BUCKET).remove([storagePath]);
    } catch {
      // Gracefully ignore missing remote asset during cleanup
    }
  }

  resolveLocalAssetPath(): string | null {
    return null;
  }
}
