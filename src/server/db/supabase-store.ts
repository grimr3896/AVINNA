import crypto from 'node:crypto';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AIUsageLogRecord,
  CharacterRecord,
  CharacterReference,
  GenerationAsset,
  GenerationRecord,
  MCPClientType,
  MCPConnectionRecord,
  Project,
  UserProfile,
} from '../../shared/types.ts';
import type {
  AvinnaStore,
  CreateGenerationInput,
  CreateProjectInput,
  SaveAssetInput,
  StoredAssetLocation,
  UpdateProjectInput,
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

  private async resolveFreshAssetUrl(storageBucket: string, storagePath: string, fallbackUrl: string): Promise<string> {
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

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const { error, count } = await this.admin
      .from('projects')
      .delete({ count: 'exact' })
      .eq('id', projectId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return (count ?? 0) > 0;
  }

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
    filters?: { projectId?: string; favoritesOnly?: boolean; search?: string; type?: string },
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
          createdAt: String(refRow.created_at),
        };
      }),
    );
    return {
      id: String(raw.id),
      userId: String(raw.user_id),
      projectId: raw.project_id ? String(raw.project_id) : null,
      name: String(raw.name),
      archetype: String(raw.archetype ?? ''),
      description: String(raw.description ?? ''),
      visualTraits: String(raw.visual_traits ?? ''),
      consistencyStatus:
        (raw.consistency_status as CharacterRecord['consistencyStatus']) ?? 'draft_foundation',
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
    },
  ): Promise<CharacterRecord> {
    const { data, error } = await this.admin
      .from('characters')
      .insert({
        user_id: userId,
        project_id: input.projectId,
        name: input.name.trim(),
        archetype: input.archetype.trim(),
        description: input.description.trim(),
        visual_traits: input.visualTraits.trim(),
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
    patch: Partial<Pick<CharacterRecord, 'projectId' | 'name' | 'archetype' | 'description' | 'visualTraits' | 'consistencyStatus'>>,
  ): Promise<CharacterRecord | null> {
    const updatePayload: Record<string, unknown> = {};
    if (patch.projectId !== undefined) updatePayload.project_id = patch.projectId;
    if (patch.name !== undefined) updatePayload.name = patch.name.trim();
    if (patch.archetype !== undefined) updatePayload.archetype = patch.archetype.trim();
    if (patch.description !== undefined) updatePayload.description = patch.description.trim();
    if (patch.visualTraits !== undefined) updatePayload.visual_traits = patch.visualTraits.trim();
    if (patch.consistencyStatus !== undefined) updatePayload.consistency_status = patch.consistencyStatus;

    if (Object.keys(updatePayload).length === 0) {
      return this.getCharacter(userId, characterId);
    }

    const { error } = await this.admin
      .from('characters')
      .update(updatePayload)
      .eq('id', characterId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return this.getCharacter(userId, characterId);
  }

  async addCharacterReference(
    userId: string,
    characterId: string,
    input: { storagePath: string; publicUrl: string; caption: string },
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

    const { data, error } = await this.admin
      .from('character_references')
      .insert({
        character_id: characterId,
        user_id: userId,
        storage_path: input.storagePath,
        public_url: input.publicUrl,
        caption: input.caption.trim(),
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
      createdAt: String(data.created_at),
    };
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
