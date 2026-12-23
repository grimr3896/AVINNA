import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdCampaignRecord,
  AdProductImage,
  AdProductRecord,
  AIModelConfigRecord,
  AIProviderConfigRecord,
  AIUsageLogRecord,
  CharacterDNA,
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
  signAssetPath,
  verifySessionToken,
} from '../security/crypto.ts';
import {
  createEmptyCharacterDna,
  type AssetStorageFolder,
  type AvinnaStore,
  type CreateGenerationInput,
  type CreateProjectInput,
  type SaveAssetInput,
  type StoredAssetLocation,
  type UpdateProjectInput,
} from './types.ts';

interface StoredUser extends UserProfile {
  passwordHash: string;
}

interface StoredFavorite {
  id: string;
  userId: string;
  generationId: string;
  createdAt: string;
}

interface StoredMcpConnection extends MCPConnectionRecord {
  tokenHash: string;
}

interface LocalDatabaseState {
  users: StoredUser[];
  projects: Project[];
  generations: Omit<GenerationRecord, 'assets' | 'isFavorite'>[];
  generationAssets: GenerationAsset[];
  favorites: StoredFavorite[];
  characters: Omit<CharacterRecord, 'references'>[];
  characterReferences: CharacterReference[];
  outfits: OutfitRecord[];
  locations: LocationRecord[];
  poses: PoseRecord[];
  videoProjects: VideoProjectRecord[];
  videoJobs: VideoJobRecord[];
  adProducts: AdProductRecord[];
  adCampaigns: AdCampaignRecord[];
  clipperJobs: ClipperJobRecord[];
  filmProjects: FilmProjectRecord[];
  aiProviderConfigs: AIProviderConfigRecord[];
  aiModelConfigs: AIModelConfigRecord[];
  mcpConnections: StoredMcpConnection[];
  aiUsageLogs: AIUsageLogRecord[];
}

function emptyState(): LocalDatabaseState {
  return {
    users: [],
    projects: [],
    generations: [],
    generationAssets: [],
    favorites: [],
    characters: [],
    characterReferences: [],
    outfits: [],
    locations: [],
    poses: [],
    videoProjects: [],
    videoJobs: [],
    adProducts: [],
    adCampaigns: [],
    clipperJobs: [],
    filmProjects: [],
    aiProviderConfigs: [],
    aiModelConfigs: [],
    mcpConnections: [],
    aiUsageLogs: [],
  };
}

function sanitizeUser(user: StoredUser): UserProfile {
  const { passwordHash: _ignored, ...profile } = user;
  return profile;
}

function mergeCharacterDna(name: string, partial?: Partial<CharacterDNA>): CharacterDNA {
  const base = createEmptyCharacterDna(name);
  if (!partial) return base;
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

export class LocalFileStore implements AvinnaStore {
  readonly backendName = 'local_file_store' as const;
  readonly storageName = 'local_disk_storage' as const;
  readonly authMode = 'avinna_session_auth' as const;
  private readonly dataRoot: string;
  private readonly dbFile: string;
  private readonly uploadsRoot: string;
  private state: LocalDatabaseState;

  constructor(dataDir?: string) {
    this.dataRoot = path.resolve(dataDir || process.env.AVINNA_DATA_DIR?.trim() || path.join(process.cwd(), 'data'));
    this.dbFile = path.join(this.dataRoot, 'avinna-store.json');
    this.uploadsRoot = path.join(this.dataRoot, 'uploads');
    this.ensureDirectories();
    this.state = this.loadFromDisk();
  }

  private ensureDirectories(): void {
    fs.mkdirSync(this.dataRoot, { recursive: true });
    fs.mkdirSync(this.uploadsRoot, { recursive: true });
  }

  private loadFromDisk(): LocalDatabaseState {
    if (!fs.existsSync(this.dbFile)) {
      const initial = emptyState();
      fs.writeFileSync(this.dbFile, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    try {
      const raw = fs.readFileSync(this.dbFile, 'utf8');
      if (!raw.trim()) {
        return emptyState();
      }
      const parsed = JSON.parse(raw) as Partial<LocalDatabaseState>;
      return {
        ...emptyState(),
        ...parsed,
      };
    } catch (error) {
      const backupFile = path.join(
        this.dataRoot,
        `avinna-store.corrupt.${Date.now()}.json`,
      );
      try {
        fs.copyFileSync(this.dbFile, backupFile);
      } catch {
        // Best-effort backup copy
      }
      console.error(
        `[avinna-store] Corrupted local store JSON backed up to ${backupFile}:`,
        error instanceof Error ? error.message : String(error),
      );
      return emptyState();
    }
  }

  private persist(): void {
    this.ensureDirectories();
    const tempFile = `${this.dbFile}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tempFile, this.dbFile);
  }

  private checkLocalFileExists(storagePath: string | null | undefined): boolean {
    if (!storagePath) return false;
    const resolved = this.resolveLocalAssetPath(storagePath);
    return Boolean(resolved && fs.existsSync(resolved));
  }

  private signIfLocal(storagePath: string | null | undefined, fallbackUrl: string | null): string | null {
    if (!storagePath) return fallbackUrl;
    return signAssetPath(storagePath);
  }

  private async cloneLocalAssetIfExists(
    userId: string,
    folder: AssetStorageFolder,
    sourcePath: string | null,
    fallbackUrl: string | null,
  ): Promise<{ path: string | null; url: string | null }> {
    if (!sourcePath) return { path: null, url: fallbackUrl };
    const resolved = this.resolveLocalAssetPath(sourcePath);
    if (!resolved || !fs.existsSync(resolved)) {
      return { path: sourcePath, url: fallbackUrl };
    }
    const buf = fs.readFileSync(resolved);
    const saved = await this.saveAsset({
      userId,
      folder,
      filename: path.basename(resolved),
      mimeType: 'application/octet-stream',
      buffer: buf,
    });
    return { path: saved.storagePath, url: saved.publicUrl };
  }

  // --- Workspace Profile ---
  async getOrCreateDefaultUser(): Promise<UserProfile> {
    if (this.state.users.length > 0) {
      return sanitizeUser(this.state.users[0]);
    }

    const now = new Date().toISOString();
    const studioUser: StoredUser = {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'studio@avinna.local',
      displayName: 'AVINNA Studio',
      avatarUrl: null,
      role: 'admin',
      preferences: {
        defaultAspectRatio: '1:1',
        defaultResolution: '1024x1024',
        autoEnhancePrompts: false,
        theme: 'obsidian',
        compactDensity: false,
        sessionTimeoutMinutes: 480,
        notifyOnJobComplete: true,
        notifyOnQuotaWarning: true,
        notifyOnMcpActivity: true,
      },
      passwordHash: '',
      createdAt: now,
      updatedAt: now,
    };

    this.state.users.push(studioUser);
    this.persist();
    return sanitizeUser(studioUser);
  }

  async verifyAccessToken(token: string): Promise<UserProfile | null> {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const user = this.state.users.find((u) => u.id === payload.sub);
    return user ? sanitizeUser(user) : null;
  }

  async getProfile(userId: string): Promise<UserProfile | null> {
    const user = this.state.users.find((u) => u.id === userId);
    return user ? sanitizeUser(user) : null;
  }

  async updateProfile(
    userId: string,
    patch: { displayName?: string; preferences?: Partial<UserProfile['preferences']> },
  ): Promise<UserProfile> {
    const user = this.state.users.find((u) => u.id === userId);
    if (!user) throw new Error('Profile not found.');

    if (patch.displayName !== undefined) {
      user.displayName = patch.displayName.trim();
    }
    if (patch.preferences) {
      user.preferences = { ...user.preferences, ...patch.preferences };
    }
    user.updatedAt = new Date().toISOString();
    this.persist();
    return sanitizeUser(user);
  }

  // --- Projects ---
  private hydrateProject(userId: string, project: Project): Project {
    return {
      ...project,
      tags: project.tags ?? [],
      notes: project.notes ?? '',
      generationCount: this.state.generations.filter(
        (g) => g.userId === userId && g.projectId === project.id,
      ).length,
      characterCount: this.state.characters.filter(
        (c) => c.userId === userId && c.projectId === project.id,
      ).length,
      videoProjectCount: this.state.videoProjects.filter(
        (v) => v.userId === userId && v.projectId === project.id,
      ).length,
      adCampaignCount: this.state.adCampaigns.filter(
        (a) => a.userId === userId && a.projectId === project.id,
      ).length,
      filmProjectCount: this.state.filmProjects.filter(
        (f) => f.userId === userId && f.projectId === project.id,
      ).length,
    };
  }

  async listProjects(userId: string): Promise<Project[]> {
    return this.state.projects
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((project) => this.hydrateProject(userId, project));
  }

  async getProject(userId: string, projectId: string): Promise<Project | null> {
    const project = this.state.projects.find((p) => p.id === projectId && p.userId === userId);
    if (!project) return null;
    return this.hydrateProject(userId, project);
  }

  async createProject(userId: string, input: CreateProjectInput): Promise<Project> {
    const now = new Date().toISOString();
    const project: Project = {
      id: crypto.randomUUID(),
      userId,
      name: input.name.trim(),
      description: input.description.trim(),
      category: input.category,
      status: 'active',
      coverImageUrl: null,
      tags: input.tags ?? [],
      notes: input.notes?.trim() ?? '',
      createdAt: now,
      updatedAt: now,
    };
    this.state.projects.push(project);
    this.persist();
    return this.hydrateProject(userId, project);
  }

  async updateProject(userId: string, projectId: string, input: UpdateProjectInput): Promise<Project | null> {
    const project = this.state.projects.find((p) => p.id === projectId && p.userId === userId);
    if (!project) return null;

    if (input.name !== undefined) project.name = input.name.trim();
    if (input.description !== undefined) project.description = input.description.trim();
    if (input.category !== undefined) project.category = input.category;
    if (input.status !== undefined) project.status = input.status;
    if (input.coverImageUrl !== undefined) project.coverImageUrl = input.coverImageUrl;
    if (input.tags !== undefined) project.tags = input.tags;
    if (input.notes !== undefined) project.notes = input.notes.trim();
    project.updatedAt = new Date().toISOString();
    this.persist();
    return this.getProject(userId, projectId);
  }

  async duplicateProject(userId: string, projectId: string): Promise<Project | null> {
    const existing = this.state.projects.find((p) => p.id === projectId && p.userId === userId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const clone: Project = {
      ...existing,
      id: crypto.randomUUID(),
      name: `${existing.name} (Copy)`.slice(0, 140),
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.state.projects.push(clone);
    this.persist();
    return this.hydrateProject(userId, clone);
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const idx = this.state.projects.findIndex((p) => p.id === projectId && p.userId === userId);
    if (idx === -1) return false;
    this.state.projects.splice(idx, 1);
    const now = new Date().toISOString();
    for (const gen of this.state.generations) {
      if (gen.userId === userId && gen.projectId === projectId) {
        gen.projectId = null;
        gen.updatedAt = now;
      }
    }
    for (const char of this.state.characters) {
      if (char.userId === userId && char.projectId === projectId) {
        char.projectId = null;
        char.updatedAt = now;
      }
    }
    for (const outfit of this.state.outfits) {
      if (outfit.userId === userId && outfit.projectId === projectId) outfit.projectId = null;
    }
    for (const loc of this.state.locations) {
      if (loc.userId === userId && loc.projectId === projectId) loc.projectId = null;
    }
    for (const pose of this.state.poses) {
      if (pose.userId === userId && pose.projectId === projectId) pose.projectId = null;
    }
    for (const vp of this.state.videoProjects) {
      if (vp.userId === userId && vp.projectId === projectId) vp.projectId = null;
    }
    for (const vj of this.state.videoJobs) {
      if (vj.userId === userId && vj.projectId === projectId) vj.projectId = null;
    }
    for (const camp of this.state.adCampaigns) {
      if (camp.userId === userId && camp.projectId === projectId) camp.projectId = null;
    }
    for (const film of this.state.filmProjects) {
      if (film.userId === userId && film.projectId === projectId) film.projectId = null;
    }
    for (const clip of this.state.clipperJobs) {
      if (clip.userId === userId && clip.projectId === projectId) clip.projectId = null;
    }
    this.persist();
    return true;
  }

  // --- Generations & Assets ---
  private hydrateGeneration(
    userId: string,
    gen: Omit<GenerationRecord, 'assets' | 'isFavorite'>,
  ): GenerationRecord {
    const assets = this.state.generationAssets
      .filter((a) => a.generationId === gen.id)
      .map((a) => {
        const resolved =
          a.storageBucket === 'local_disk_storage'
            ? this.resolveLocalAssetPath(a.storagePath)
            : null;
        const fileExists =
          a.storageBucket === 'local_disk_storage'
            ? Boolean(resolved && fs.existsSync(resolved))
            : true;
        return {
          ...a,
          fileExists,
          publicUrl:
            a.storageBucket === 'local_disk_storage' ? signAssetPath(a.storagePath) : a.publicUrl,
        };
      });
    const isFavorite = this.state.favorites.some(
      (f) => f.userId === userId && f.generationId === gen.id,
    );
    return {
      ...gen,
      assets,
      isFavorite,
    };
  }

  async listGenerations(
    userId: string,
    filters?: { projectId?: string; favoritesOnly?: boolean; search?: string; type?: string; category?: string },
  ): Promise<GenerationRecord[]> {
    const favSet = new Set(
      this.state.favorites.filter((f) => f.userId === userId).map((f) => f.generationId),
    );
    const search = filters?.search?.trim().toLowerCase();

    return this.state.generations
      .filter((g) => {
        if (g.userId !== userId) return false;
        if (filters?.projectId && g.projectId !== filters.projectId) return false;
        if (filters?.favoritesOnly && !favSet.has(g.id)) return false;
        if (filters?.type && g.type !== filters.type) return false;
        if (filters?.category) {
          const cat = typeof g.metadata?.assetCategory === 'string' ? g.metadata.assetCategory : '';
          const matchesTypeFallback =
            (filters.category === 'generated_image' && g.type === 'image') ||
            (filters.category === 'generated_video' && g.type === 'video');
          if (cat !== filters.category && !(cat === '' && matchesTypeFallback)) return false;
        }
        if (search) {
          const hay = `${g.prompt} ${g.enhancedPrompt ?? ''} ${g.modelId ?? ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((g) => this.hydrateGeneration(userId, g));
  }

  async getGeneration(userId: string, generationId: string): Promise<GenerationRecord | null> {
    const gen = this.state.generations.find((g) => g.id === generationId && g.userId === userId);
    if (!gen) return null;
    return this.hydrateGeneration(userId, gen);
  }

  async createGeneration(input: CreateGenerationInput): Promise<GenerationRecord> {
    const now = new Date().toISOString();
    const record: Omit<GenerationRecord, 'assets' | 'isFavorite'> = {
      id: input.id ?? crypto.randomUUID(),
      userId: input.userId,
      projectId: input.projectId,
      type: input.type,
      status: input.status,
      prompt: input.prompt,
      enhancedPrompt: input.enhancedPrompt,
      negativePrompt: input.negativePrompt,
      providerId: input.providerId,
      modelId: input.modelId,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      referenceImageUrl: input.referenceImageUrl,
      seed: input.seed,
      errorCode: input.errorCode ?? null,
      errorMessage: input.errorMessage ?? null,
      durationMs: input.durationMs ?? null,
      metadata: input.metadata ?? {},
      createdAt: now,
      updatedAt: now,
    };
    this.state.generations.push(record);
    this.persist();
    return this.hydrateGeneration(input.userId, record);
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
    const gen = this.state.generations.find((g) => g.id === generationId && g.userId === userId);
    if (!gen) return null;
    Object.assign(gen, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return this.hydrateGeneration(userId, gen);
  }

  async addGenerationAsset(input: Omit<GenerationAsset, 'id' | 'createdAt'>): Promise<GenerationAsset> {
    const ownsGeneration = this.state.generations.some(
      (g) => g.id === input.generationId && g.userId === input.userId,
    );
    if (!ownsGeneration) {
      throw new Error('Generation not found for asset attachment.');
    }
    const asset: GenerationAsset = {
      ...input,
      id: crypto.randomUUID(),
      fileExists: true,
      createdAt: new Date().toISOString(),
    };
    this.state.generationAssets.push(asset);
    this.persist();
    return asset;
  }

  async deleteGeneration(userId: string, generationId: string): Promise<boolean> {
    const idx = this.state.generations.findIndex((g) => g.id === generationId && g.userId === userId);
    if (idx === -1) return false;

    const gen = this.state.generations[idx];
    const assetsToRemove = this.state.generationAssets.filter(
      (a) => a.generationId === generationId && a.userId === userId,
    );
    for (const asset of assetsToRemove) {
      await this.deleteStoredAsset(asset.storagePath);
    }

    const refStoragePath =
      typeof gen.metadata?.referenceStoragePath === 'string'
        ? gen.metadata.referenceStoragePath
        : null;
    if (refStoragePath) {
      await this.deleteStoredAsset(refStoragePath);
    }
    const extraRefPaths = Array.isArray(gen.metadata?.extraReferenceStoragePaths)
      ? gen.metadata.extraReferenceStoragePaths.filter((p): p is string => typeof p === 'string')
      : [];
    for (const extraPath of extraRefPaths) {
      await this.deleteStoredAsset(extraPath);
    }

    this.state.generationAssets = this.state.generationAssets.filter(
      (a) => !(a.generationId === generationId && a.userId === userId),
    );
    this.state.favorites = this.state.favorites.filter(
      (f) => !(f.generationId === generationId && f.userId === userId),
    );
    this.state.generations.splice(idx, 1);
    this.persist();
    return true;
  }

  async toggleFavorite(userId: string, generationId: string): Promise<{ isFavorite: boolean }> {
    const ownsGen = this.state.generations.some((g) => g.id === generationId && g.userId === userId);
    if (!ownsGen) {
      throw new Error('Generation not found.');
    }
    const existingIdx = this.state.favorites.findIndex(
      (f) => f.userId === userId && f.generationId === generationId,
    );
    if (existingIdx >= 0) {
      this.state.favorites.splice(existingIdx, 1);
      this.persist();
      return { isFavorite: false };
    }
    this.state.favorites.push({
      id: crypto.randomUUID(),
      userId,
      generationId,
      createdAt: new Date().toISOString(),
    });
    this.persist();
    return { isFavorite: true };
  }

  // --- Characters & DNA ---
  private hydrateCharacter(char: Omit<CharacterRecord, 'references'>): CharacterRecord {
    const references = this.state.characterReferences
      .filter((r) => r.characterId === char.id)
      .map((r) => {
        const resolved = r.storagePath ? this.resolveLocalAssetPath(r.storagePath) : null;
        const fileExists = r.storagePath ? Boolean(resolved && fs.existsSync(resolved)) : true;
        return {
          ...r,
          category: r.category ?? 'portrait',
          isPortrait: Boolean(r.isPortrait),
          fileExists,
          publicUrl: r.storagePath ? signAssetPath(r.storagePath) : r.publicUrl,
        };
      });
    return {
      ...char,
      collection: char.collection ?? 'Core Cast',
      tags: char.tags ?? [],
      dna: mergeCharacterDna(char.name, char.dna),
      history: char.history ?? [],
      references,
    };
  }

  async listCharacters(userId: string): Promise<CharacterRecord[]> {
    return this.state.characters
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((c) => this.hydrateCharacter(c));
  }

  async getCharacter(userId: string, characterId: string): Promise<CharacterRecord | null> {
    const char = this.state.characters.find((c) => c.id === characterId && c.userId === userId);
    return char ? this.hydrateCharacter(char) : null;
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
    const record: Omit<CharacterRecord, 'references'> = {
      id: crypto.randomUUID(),
      userId,
      projectId: input.projectId,
      name: input.name.trim(),
      archetype: input.archetype.trim(),
      description: input.description.trim(),
      visualTraits: input.visualTraits.trim(),
      consistencyStatus: 'draft_foundation',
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
      createdAt: now,
      updatedAt: now,
    };
    this.state.characters.push(record);
    this.persist();
    return this.hydrateCharacter(record);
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
    const char = this.state.characters.find((c) => c.id === characterId && c.userId === userId);
    if (!char) return null;
    if (patch.projectId !== undefined) char.projectId = patch.projectId;
    if (patch.name !== undefined) char.name = patch.name.trim();
    if (patch.archetype !== undefined) char.archetype = patch.archetype.trim();
    if (patch.description !== undefined) char.description = patch.description.trim();
    if (patch.visualTraits !== undefined) char.visualTraits = patch.visualTraits.trim();
    if (patch.consistencyStatus !== undefined) char.consistencyStatus = patch.consistencyStatus;
    if (patch.collection !== undefined) char.collection = patch.collection.trim() || 'Core Cast';
    if (patch.tags !== undefined) char.tags = patch.tags;
    if (patch.dna !== undefined) char.dna = mergeCharacterDna(char.name, patch.dna);

    const now = new Date().toISOString();
    char.history = [
      {
        id: crypto.randomUUID(),
        action: 'updated',
        detail: 'Updated character identity attributes & DNA.',
        createdAt: now,
      },
      ...(char.history ?? []),
    ].slice(0, 40);
    char.updatedAt = now;
    this.persist();
    return this.hydrateCharacter(char);
  }

  async duplicateCharacter(userId: string, characterId: string): Promise<CharacterRecord | null> {
    const original = this.state.characters.find((c) => c.id === characterId && c.userId === userId);
    if (!original) return null;
    const now = new Date().toISOString();
    const newId = crypto.randomUUID();
    const clone: Omit<CharacterRecord, 'references'> = {
      ...original,
      id: newId,
      name: `${original.name} (Copy)`.slice(0, 120),
      dna: structuredClone(mergeCharacterDna(original.name, original.dna)),
      history: [
        {
          id: crypto.randomUUID(),
          action: 'duplicated',
          detail: `Duplicated from "${original.name}".`,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    this.state.characters.push(clone);

    const origRefs = this.state.characterReferences.filter(
      (r) => r.characterId === characterId && r.userId === userId,
    );
    for (const ref of origRefs) {
      const clonedAsset = await this.cloneLocalAssetIfExists(
        userId,
        'characters',
        ref.storagePath,
        ref.publicUrl,
      );
      this.state.characterReferences.push({
        ...ref,
        id: crypto.randomUUID(),
        characterId: newId,
        storagePath: clonedAsset.path ?? ref.storagePath,
        publicUrl: clonedAsset.url ?? ref.publicUrl,
        createdAt: now,
      });
    }
    this.persist();
    return this.hydrateCharacter(clone);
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
    const char = this.state.characters.find((c) => c.id === characterId && c.userId === userId);
    if (!char) throw new Error('Character not found.');

    const existingRefs = this.state.characterReferences.filter(
      (r) => r.characterId === characterId && r.userId === userId,
    );
    const shouldBePortrait = input.isPortrait ?? existingRefs.length === 0;
    if (shouldBePortrait) {
      for (const existing of existingRefs) {
        existing.isPortrait = false;
      }
    }

    const now = new Date().toISOString();
    const ref: CharacterReference = {
      id: crypto.randomUUID(),
      characterId,
      userId,
      storagePath: input.storagePath,
      publicUrl: input.publicUrl,
      caption: input.caption.trim(),
      category: input.category ?? 'portrait',
      isPortrait: shouldBePortrait,
      fileExists: true,
      createdAt: now,
    };
    this.state.characterReferences.push(ref);
    if (char.consistencyStatus === 'draft_foundation') {
      char.consistencyStatus = 'reference_ready';
    }
    char.history = [
      {
        id: crypto.randomUUID(),
        action: 'reference_added',
        detail: `Added ${ref.category} reference "${ref.caption}".`,
        createdAt: now,
      },
      ...(char.history ?? []),
    ].slice(0, 40);
    char.updatedAt = now;
    this.persist();
    return ref;
  }

  async setCharacterPortrait(
    userId: string,
    characterId: string,
    referenceId: string,
  ): Promise<CharacterRecord | null> {
    const char = this.state.characters.find((c) => c.id === characterId && c.userId === userId);
    if (!char) return null;
    const refs = this.state.characterReferences.filter(
      (r) => r.characterId === characterId && r.userId === userId,
    );
    const target = refs.find((r) => r.id === referenceId);
    if (!target) return null;
    for (const ref of refs) {
      ref.isPortrait = ref.id === referenceId;
    }
    char.updatedAt = new Date().toISOString();
    this.persist();
    return this.hydrateCharacter(char);
  }

  async deleteCharacterReference(
    userId: string,
    characterId: string,
    referenceId: string,
  ): Promise<boolean> {
    const idx = this.state.characterReferences.findIndex(
      (r) => r.id === referenceId && r.characterId === characterId && r.userId === userId,
    );
    if (idx === -1) return false;
    const [removed] = this.state.characterReferences.splice(idx, 1);
    await this.deleteStoredAsset(removed.storagePath);
    const remaining = this.state.characterReferences.filter(
      (r) => r.characterId === characterId && r.userId === userId,
    );
    if (removed.isPortrait && remaining.length > 0) {
      remaining[0].isPortrait = true;
    }
    this.persist();
    return true;
  }

  async deleteCharacter(userId: string, characterId: string): Promise<boolean> {
    const idx = this.state.characters.findIndex((c) => c.id === characterId && c.userId === userId);
    if (idx === -1) return false;
    const refs = this.state.characterReferences.filter(
      (r) => r.characterId === characterId && r.userId === userId,
    );
    for (const ref of refs) {
      await this.deleteStoredAsset(ref.storagePath);
    }
    this.state.characterReferences = this.state.characterReferences.filter(
      (r) => !(r.characterId === characterId && r.userId === userId),
    );
    this.state.characters.splice(idx, 1);
    this.persist();
    return true;
  }

  // --- Outfit Library ---
  private hydrateOutfit(outfit: OutfitRecord): OutfitRecord {
    return {
      ...outfit,
      fileExists: outfit.referenceImagePath
        ? this.checkLocalFileExists(outfit.referenceImagePath)
        : undefined,
      referenceImageUrl: this.signIfLocal(outfit.referenceImagePath, outfit.referenceImageUrl),
    };
  }

  async listOutfits(userId: string): Promise<OutfitRecord[]> {
    return this.state.outfits
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((o) => this.hydrateOutfit(o));
  }

  async getOutfit(userId: string, outfitId: string): Promise<OutfitRecord | null> {
    const item = this.state.outfits.find((o) => o.id === outfitId && o.userId === userId);
    return item ? this.hydrateOutfit(item) : null;
  }

  async createOutfit(
    userId: string,
    input: Omit<OutfitRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<OutfitRecord> {
    const now = new Date().toISOString();
    const record: OutfitRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      name: input.name.trim(),
      category: input.category.trim() || 'everyday',
      description: input.description.trim(),
      colorsFabrics: input.colorsFabrics.trim(),
      styleTags: input.styleTags ?? [],
      createdAt: now,
      updatedAt: now,
    };
    this.state.outfits.push(record);
    this.persist();
    return this.hydrateOutfit(record);
  }

  async updateOutfit(
    userId: string,
    outfitId: string,
    patch: Partial<Omit<OutfitRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<OutfitRecord | null> {
    const item = this.state.outfits.find((o) => o.id === outfitId && o.userId === userId);
    if (!item) return null;
    if (patch.referenceImagePath && item.referenceImagePath && patch.referenceImagePath !== item.referenceImagePath) {
      await this.deleteStoredAsset(item.referenceImagePath);
    }
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return this.hydrateOutfit(item);
  }

  async duplicateOutfit(userId: string, outfitId: string): Promise<OutfitRecord | null> {
    const item = this.state.outfits.find((o) => o.id === outfitId && o.userId === userId);
    if (!item) return null;
    const clonedAsset = await this.cloneLocalAssetIfExists(
      userId,
      'outfits',
      item.referenceImagePath,
      item.referenceImageUrl,
    );
    const now = new Date().toISOString();
    const clone: OutfitRecord = {
      ...item,
      id: crypto.randomUUID(),
      name: `${item.name} (Copy)`.slice(0, 140),
      referenceImagePath: clonedAsset.path,
      referenceImageUrl: clonedAsset.url,
      createdAt: now,
      updatedAt: now,
    };
    this.state.outfits.push(clone);
    this.persist();
    return this.hydrateOutfit(clone);
  }

  async deleteOutfit(userId: string, outfitId: string): Promise<boolean> {
    const idx = this.state.outfits.findIndex((o) => o.id === outfitId && o.userId === userId);
    if (idx === -1) return false;
    const [removed] = this.state.outfits.splice(idx, 1);
    if (removed.referenceImagePath) await this.deleteStoredAsset(removed.referenceImagePath);
    this.persist();
    return true;
  }

  // --- Location Library ---
  private hydrateLocation(loc: LocationRecord): LocationRecord {
    return {
      ...loc,
      fileExists: loc.referenceImagePath
        ? this.checkLocalFileExists(loc.referenceImagePath)
        : undefined,
      referenceImageUrl: this.signIfLocal(loc.referenceImagePath, loc.referenceImageUrl),
    };
  }

  async listLocations(userId: string): Promise<LocationRecord[]> {
    return this.state.locations
      .filter((l) => l.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((l) => this.hydrateLocation(l));
  }

  async getLocation(userId: string, locationId: string): Promise<LocationRecord | null> {
    const item = this.state.locations.find((l) => l.id === locationId && l.userId === userId);
    return item ? this.hydrateLocation(item) : null;
  }

  async createLocation(
    userId: string,
    input: Omit<LocationRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<LocationRecord> {
    const now = new Date().toISOString();
    const record: LocationRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      name: input.name.trim(),
      category: input.category.trim() || 'interior',
      description: input.description.trim(),
      lighting: input.lighting.trim(),
      atmosphere: input.atmosphere.trim(),
      timeOfDay: input.timeOfDay.trim(),
      createdAt: now,
      updatedAt: now,
    };
    this.state.locations.push(record);
    this.persist();
    return this.hydrateLocation(record);
  }

  async updateLocation(
    userId: string,
    locationId: string,
    patch: Partial<Omit<LocationRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<LocationRecord | null> {
    const item = this.state.locations.find((l) => l.id === locationId && l.userId === userId);
    if (!item) return null;
    if (patch.referenceImagePath && item.referenceImagePath && patch.referenceImagePath !== item.referenceImagePath) {
      await this.deleteStoredAsset(item.referenceImagePath);
    }
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return this.hydrateLocation(item);
  }

  async duplicateLocation(userId: string, locationId: string): Promise<LocationRecord | null> {
    const item = this.state.locations.find((l) => l.id === locationId && l.userId === userId);
    if (!item) return null;
    const clonedAsset = await this.cloneLocalAssetIfExists(
      userId,
      'locations',
      item.referenceImagePath,
      item.referenceImageUrl,
    );
    const now = new Date().toISOString();
    const clone: LocationRecord = {
      ...item,
      id: crypto.randomUUID(),
      name: `${item.name} (Copy)`.slice(0, 140),
      referenceImagePath: clonedAsset.path,
      referenceImageUrl: clonedAsset.url,
      createdAt: now,
      updatedAt: now,
    };
    this.state.locations.push(clone);
    this.persist();
    return this.hydrateLocation(clone);
  }

  async deleteLocation(userId: string, locationId: string): Promise<boolean> {
    const idx = this.state.locations.findIndex((l) => l.id === locationId && l.userId === userId);
    if (idx === -1) return false;
    const [removed] = this.state.locations.splice(idx, 1);
    if (removed.referenceImagePath) await this.deleteStoredAsset(removed.referenceImagePath);
    this.persist();
    return true;
  }

  // --- Pose Library ---
  private hydratePose(pose: PoseRecord): PoseRecord {
    return {
      ...pose,
      fileExists: pose.referenceImagePath
        ? this.checkLocalFileExists(pose.referenceImagePath)
        : undefined,
      referenceImageUrl: this.signIfLocal(pose.referenceImagePath, pose.referenceImageUrl),
    };
  }

  async listPoses(userId: string): Promise<PoseRecord[]> {
    return this.state.poses
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => this.hydratePose(p));
  }

  async getPose(userId: string, poseId: string): Promise<PoseRecord | null> {
    const item = this.state.poses.find((p) => p.id === poseId && p.userId === userId);
    return item ? this.hydratePose(item) : null;
  }

  async createPose(
    userId: string,
    input: Omit<PoseRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<PoseRecord> {
    const now = new Date().toISOString();
    const record: PoseRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      name: input.name.trim(),
      category: input.category.trim() || 'portrait',
      description: input.description.trim(),
      cameraAngle: input.cameraAngle.trim(),
      framing: input.framing.trim(),
      createdAt: now,
      updatedAt: now,
    };
    this.state.poses.push(record);
    this.persist();
    return this.hydratePose(record);
  }

  async updatePose(
    userId: string,
    poseId: string,
    patch: Partial<Omit<PoseRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<PoseRecord | null> {
    const item = this.state.poses.find((p) => p.id === poseId && p.userId === userId);
    if (!item) return null;
    if (patch.referenceImagePath && item.referenceImagePath && patch.referenceImagePath !== item.referenceImagePath) {
      await this.deleteStoredAsset(item.referenceImagePath);
    }
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return this.hydratePose(item);
  }

  async duplicatePose(userId: string, poseId: string): Promise<PoseRecord | null> {
    const item = this.state.poses.find((p) => p.id === poseId && p.userId === userId);
    if (!item) return null;
    const clonedAsset = await this.cloneLocalAssetIfExists(
      userId,
      'poses',
      item.referenceImagePath,
      item.referenceImageUrl,
    );
    const now = new Date().toISOString();
    const clone: PoseRecord = {
      ...item,
      id: crypto.randomUUID(),
      name: `${item.name} (Copy)`.slice(0, 140),
      referenceImagePath: clonedAsset.path,
      referenceImageUrl: clonedAsset.url,
      createdAt: now,
      updatedAt: now,
    };
    this.state.poses.push(clone);
    this.persist();
    return this.hydratePose(clone);
  }

  async deletePose(userId: string, poseId: string): Promise<boolean> {
    const idx = this.state.poses.findIndex((p) => p.id === poseId && p.userId === userId);
    if (idx === -1) return false;
    const [removed] = this.state.poses.splice(idx, 1);
    if (removed.referenceImagePath) await this.deleteStoredAsset(removed.referenceImagePath);
    this.persist();
    return true;
  }

  // --- Video Studio ---
  async listVideoProjects(userId: string): Promise<VideoProjectRecord[]> {
    return this.state.videoProjects
      .filter((v) => v.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getVideoProject(userId: string, videoProjectId: string): Promise<VideoProjectRecord | null> {
    return this.state.videoProjects.find((v) => v.id === videoProjectId && v.userId === userId) ?? null;
  }

  async createVideoProject(
    userId: string,
    input: Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<VideoProjectRecord> {
    const now = new Date().toISOString();
    const record: VideoProjectRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      title: input.title.trim(),
      description: input.description.trim(),
      scenes: input.scenes ?? [],
      createdAt: now,
      updatedAt: now,
    };
    this.state.videoProjects.push(record);
    this.persist();
    return record;
  }

  async updateVideoProject(
    userId: string,
    videoProjectId: string,
    patch: Partial<Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<VideoProjectRecord | null> {
    const item = this.state.videoProjects.find((v) => v.id === videoProjectId && v.userId === userId);
    if (!item) return null;
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return item;
  }

  async deleteVideoProject(userId: string, videoProjectId: string): Promise<boolean> {
    const idx = this.state.videoProjects.findIndex((v) => v.id === videoProjectId && v.userId === userId);
    if (idx === -1) return false;
    this.state.videoProjects.splice(idx, 1);
    this.persist();
    return true;
  }

  private hydrateVideoJob(job: VideoJobRecord): VideoJobRecord {
    return {
      ...job,
      referenceImageUrl: this.signIfLocal(job.referenceImagePath, job.referenceImageUrl),
      outputPublicUrl: this.signIfLocal(job.outputStoragePath, job.outputPublicUrl),
      fileExists: job.outputStoragePath ? this.checkLocalFileExists(job.outputStoragePath) : undefined,
    };
  }

  async listVideoJobs(userId: string): Promise<VideoJobRecord[]> {
    return this.state.videoJobs
      .filter((j) => j.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((j) => this.hydrateVideoJob(j));
  }

  async getVideoJob(userId: string, jobId: string): Promise<VideoJobRecord | null> {
    const job = this.state.videoJobs.find((j) => j.id === jobId && j.userId === userId);
    return job ? this.hydrateVideoJob(job) : null;
  }

  async createVideoJob(
    userId: string,
    input: Omit<VideoJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<VideoJobRecord> {
    const now = new Date().toISOString();
    const record: VideoJobRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      createdAt: now,
      updatedAt: now,
    };
    this.state.videoJobs.push(record);
    this.persist();
    return this.hydrateVideoJob(record);
  }

  async updateVideoJob(
    userId: string,
    jobId: string,
    patch: Partial<Omit<VideoJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<VideoJobRecord | null> {
    const job = this.state.videoJobs.find((j) => j.id === jobId && j.userId === userId);
    if (!job) return null;
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return this.hydrateVideoJob(job);
  }

  async deleteVideoJob(userId: string, jobId: string): Promise<boolean> {
    const idx = this.state.videoJobs.findIndex((j) => j.id === jobId && j.userId === userId);
    if (idx === -1) return false;
    const [removed] = this.state.videoJobs.splice(idx, 1);
    if (removed.referenceImagePath) await this.deleteStoredAsset(removed.referenceImagePath);
    if (removed.outputStoragePath) await this.deleteStoredAsset(removed.outputStoragePath);
    this.persist();
    return true;
  }

  // --- Advertising Studio ---
  private hydrateAdProduct(prod: AdProductRecord): AdProductRecord {
    return {
      ...prod,
      referenceImages: (prod.referenceImages ?? []).map((img) => ({
        ...img,
        fileExists: this.checkLocalFileExists(img.storagePath),
        publicUrl: signAssetPath(img.storagePath),
      })),
    };
  }

  async listAdProducts(userId: string): Promise<AdProductRecord[]> {
    return this.state.adProducts
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => this.hydrateAdProduct(p));
  }

  async getAdProduct(userId: string, productId: string): Promise<AdProductRecord | null> {
    const item = this.state.adProducts.find((p) => p.id === productId && p.userId === userId);
    return item ? this.hydrateAdProduct(item) : null;
  }

  async createAdProduct(
    userId: string,
    input: Omit<AdProductRecord, 'id' | 'userId' | 'referenceImages' | 'createdAt' | 'updatedAt'>,
  ): Promise<AdProductRecord> {
    const now = new Date().toISOString();
    const record: AdProductRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      name: input.name.trim(),
      category: input.category.trim() || 'general',
      description: input.description.trim(),
      brandNotes: input.brandNotes.trim(),
      targetAudience: input.targetAudience.trim(),
      referenceImages: [],
      createdAt: now,
      updatedAt: now,
    };
    this.state.adProducts.push(record);
    this.persist();
    return this.hydrateAdProduct(record);
  }

  async updateAdProduct(
    userId: string,
    productId: string,
    patch: Partial<Omit<AdProductRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AdProductRecord | null> {
    const item = this.state.adProducts.find((p) => p.id === productId && p.userId === userId);
    if (!item) return null;
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return this.hydrateAdProduct(item);
  }

  async addAdProductImage(
    userId: string,
    productId: string,
    image: Omit<AdProductImage, 'id' | 'createdAt' | 'fileExists'>,
  ): Promise<AdProductRecord | null> {
    const item = this.state.adProducts.find((p) => p.id === productId && p.userId === userId);
    if (!item) return null;
    const now = new Date().toISOString();
    item.referenceImages = [
      ...(item.referenceImages ?? []),
      {
        ...image,
        id: crypto.randomUUID(),
        fileExists: true,
        createdAt: now,
      },
    ];
    item.updatedAt = now;
    this.persist();
    return this.hydrateAdProduct(item);
  }

  async deleteAdProduct(userId: string, productId: string): Promise<boolean> {
    const idx = this.state.adProducts.findIndex((p) => p.id === productId && p.userId === userId);
    if (idx === -1) return false;
    const [removed] = this.state.adProducts.splice(idx, 1);
    for (const img of removed.referenceImages ?? []) {
      await this.deleteStoredAsset(img.storagePath);
    }
    this.persist();
    return true;
  }

  async listAdCampaigns(userId: string): Promise<AdCampaignRecord[]> {
    return this.state.adCampaigns
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getAdCampaign(userId: string, campaignId: string): Promise<AdCampaignRecord | null> {
    return this.state.adCampaigns.find((c) => c.id === campaignId && c.userId === userId) ?? null;
  }

  async createAdCampaign(
    userId: string,
    input: Omit<AdCampaignRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>,
  ): Promise<AdCampaignRecord> {
    const now = new Date().toISOString();
    const record: AdCampaignRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      name: input.name.trim(),
      scenes: input.scenes ?? [],
      assetIds: input.assetIds ?? [],
      history: [
        {
          id: crypto.randomUUID(),
          action: 'created',
          detail: `Campaign "${input.name.trim()}" created.`,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    this.state.adCampaigns.push(record);
    this.persist();
    return record;
  }

  async updateAdCampaign(
    userId: string,
    campaignId: string,
    patch: Partial<Omit<AdCampaignRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AdCampaignRecord | null> {
    const item = this.state.adCampaigns.find((c) => c.id === campaignId && c.userId === userId);
    if (!item) return null;
    const now = new Date().toISOString();
    Object.assign(item, patch, {
      history: [
        {
          id: crypto.randomUUID(),
          action: 'updated',
          detail: 'Campaign brief, placement, or scenes updated.',
          createdAt: now,
        },
        ...(item.history ?? []),
      ].slice(0, 40),
      updatedAt: now,
    });
    this.persist();
    return item;
  }

  async deleteAdCampaign(userId: string, campaignId: string): Promise<boolean> {
    const idx = this.state.adCampaigns.findIndex((c) => c.id === campaignId && c.userId === userId);
    if (idx === -1) return false;
    this.state.adCampaigns.splice(idx, 1);
    this.persist();
    return true;
  }

  // --- AI Clipper ---
  private hydrateClipperJob(job: ClipperJobRecord): ClipperJobRecord {
    return {
      ...job,
      fileExists: this.checkLocalFileExists(job.sourceStoragePath),
      sourcePublicUrl: signAssetPath(job.sourceStoragePath),
      clips: (job.clips ?? []).map((clip) => ({
        ...clip,
        fileExists: clip.outputStoragePath
          ? this.checkLocalFileExists(clip.outputStoragePath)
          : undefined,
        outputPublicUrl: clip.outputStoragePath
          ? signAssetPath(clip.outputStoragePath)
          : clip.outputPublicUrl,
      })),
    };
  }

  async listClipperJobs(userId: string): Promise<ClipperJobRecord[]> {
    return this.state.clipperJobs
      .filter((j) => j.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((j) => this.hydrateClipperJob(j));
  }

  async getClipperJob(userId: string, jobId: string): Promise<ClipperJobRecord | null> {
    const item = this.state.clipperJobs.find((j) => j.id === jobId && j.userId === userId);
    return item ? this.hydrateClipperJob(item) : null;
  }

  async createClipperJob(
    userId: string,
    input: Omit<ClipperJobRecord, 'id' | 'userId' | 'fileExists' | 'clips' | 'createdAt' | 'updatedAt'>,
  ): Promise<ClipperJobRecord> {
    const now = new Date().toISOString();
    const record: ClipperJobRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      clips: [],
      createdAt: now,
      updatedAt: now,
    };
    this.state.clipperJobs.push(record);
    this.persist();
    return this.hydrateClipperJob(record);
  }

  async updateClipperJob(
    userId: string,
    jobId: string,
    patch: Partial<Omit<ClipperJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<ClipperJobRecord | null> {
    const item = this.state.clipperJobs.find((j) => j.id === jobId && j.userId === userId);
    if (!item) return null;
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return this.hydrateClipperJob(item);
  }

  async upsertClipperClip(
    userId: string,
    jobId: string,
    clip: ClipItemRecord,
  ): Promise<ClipperJobRecord | null> {
    const item = this.state.clipperJobs.find((j) => j.id === jobId && j.userId === userId);
    if (!item) return null;
    const idx = item.clips.findIndex((c) => c.id === clip.id);
    if (idx >= 0) {
      item.clips[idx] = clip;
    } else {
      item.clips.unshift(clip);
    }
    item.updatedAt = new Date().toISOString();
    this.persist();
    return this.hydrateClipperJob(item);
  }

  async deleteClipperClip(userId: string, jobId: string, clipId: string): Promise<ClipperJobRecord | null> {
    const item = this.state.clipperJobs.find((j) => j.id === jobId && j.userId === userId);
    if (!item) return null;
    const idx = item.clips.findIndex((c) => c.id === clipId);
    if (idx === -1) return null;
    const [removed] = item.clips.splice(idx, 1);
    if (removed.outputStoragePath) await this.deleteStoredAsset(removed.outputStoragePath);
    item.updatedAt = new Date().toISOString();
    this.persist();
    return this.hydrateClipperJob(item);
  }

  async deleteClipperJob(userId: string, jobId: string): Promise<boolean> {
    const idx = this.state.clipperJobs.findIndex((j) => j.id === jobId && j.userId === userId);
    if (idx === -1) return false;
    const [removed] = this.state.clipperJobs.splice(idx, 1);
    await this.deleteStoredAsset(removed.sourceStoragePath);
    for (const clip of removed.clips) {
      if (clip.outputStoragePath) await this.deleteStoredAsset(clip.outputStoragePath);
    }
    this.persist();
    return true;
  }

  // --- Short Film Studio ---
  async listFilmProjects(userId: string): Promise<FilmProjectRecord[]> {
    return this.state.filmProjects
      .filter((f) => f.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getFilmProject(userId: string, filmId: string): Promise<FilmProjectRecord | null> {
    return this.state.filmProjects.find((f) => f.id === filmId && f.userId === userId) ?? null;
  }

  async createFilmProject(
    userId: string,
    input: Omit<FilmProjectRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>,
  ): Promise<FilmProjectRecord> {
    const now = new Date().toISOString();
    const record: FilmProjectRecord = {
      ...input,
      id: crypto.randomUUID(),
      userId,
      title: input.title.trim(),
      scenes: input.scenes ?? [],
      history: [
        {
          id: crypto.randomUUID(),
          action: 'created',
          detail: `Film project "${input.title.trim()}" created.`,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    this.state.filmProjects.push(record);
    this.persist();
    return record;
  }

  async updateFilmProject(
    userId: string,
    filmId: string,
    patch: Partial<Omit<FilmProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<FilmProjectRecord | null> {
    const item = this.state.filmProjects.find((f) => f.id === filmId && f.userId === userId);
    if (!item) return null;
    const now = new Date().toISOString();
    Object.assign(item, patch, {
      history: [
        {
          id: crypto.randomUUID(),
          action: 'updated',
          detail: 'Updated script, cast, or scene storyboard.',
          createdAt: now,
        },
        ...(item.history ?? []),
      ].slice(0, 40),
      updatedAt: now,
    });
    this.persist();
    return item;
  }

  async deleteFilmProject(userId: string, filmId: string): Promise<boolean> {
    const idx = this.state.filmProjects.findIndex((f) => f.id === filmId && f.userId === userId);
    if (idx === -1) return false;
    this.state.filmProjects.splice(idx, 1);
    this.persist();
    return true;
  }

  // --- AI Provider & Model Configs ---
  async listAiProviderConfigs(userId: string): Promise<AIProviderConfigRecord[]> {
    return this.state.aiProviderConfigs
      .filter((c) => c.userId === userId)
      .sort((a, b) => a.priority - b.priority);
  }

  async upsertAiProviderConfig(
    userId: string,
    config: Omit<AIProviderConfigRecord, 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AIProviderConfigRecord> {
    const now = new Date().toISOString();
    const existing = this.state.aiProviderConfigs.find(
      (c) => c.userId === userId && c.id === config.id,
    );
    if (existing) {
      Object.assign(existing, config, { updatedAt: now });
      this.persist();
      return existing;
    }
    const created: AIProviderConfigRecord = {
      ...config,
      userId,
      createdAt: now,
      updatedAt: now,
    };
    this.state.aiProviderConfigs.push(created);
    this.persist();
    return created;
  }

  async deleteAiProviderConfig(userId: string, providerId: string): Promise<boolean> {
    const idx = this.state.aiProviderConfigs.findIndex(
      (c) => c.userId === userId && c.id === providerId,
    );
    if (idx === -1) return false;
    this.state.aiProviderConfigs.splice(idx, 1);
    this.persist();
    return true;
  }

  async listAiModelConfigs(userId: string): Promise<AIModelConfigRecord[]> {
    return this.state.aiModelConfigs
      .filter((m) => m.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async upsertAiModelConfig(
    userId: string,
    config: Omit<AIModelConfigRecord, 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AIModelConfigRecord> {
    const now = new Date().toISOString();
    const existing = this.state.aiModelConfigs.find(
      (m) => m.userId === userId && m.id === config.id,
    );
    if (existing) {
      Object.assign(existing, config, { updatedAt: now });
      this.persist();
      return existing;
    }
    const created: AIModelConfigRecord = {
      ...config,
      userId,
      createdAt: now,
      updatedAt: now,
    };
    this.state.aiModelConfigs.push(created);
    this.persist();
    return created;
  }

  async deleteAiModelConfig(userId: string, modelId: string): Promise<boolean> {
    const idx = this.state.aiModelConfigs.findIndex(
      (m) => m.userId === userId && m.id === modelId,
    );
    if (idx === -1) return false;
    this.state.aiModelConfigs.splice(idx, 1);
    this.persist();
    return true;
  }

  // --- MCP Connections ---
  async listMcpConnections(userId: string): Promise<MCPConnectionRecord[]> {
    return this.state.mcpConnections
      .filter((c) => c.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(({ tokenHash: _h, ...rest }) => rest);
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
    const now = new Date().toISOString();
    const record: StoredMcpConnection = {
      id: crypto.randomUUID(),
      userId,
      name: input.name.trim(),
      clientType: input.clientType,
      tokenHash: input.tokenHash,
      tokenPrefix: input.tokenPrefix,
      scopes: input.scopes,
      isActive: true,
      lastUsedAt: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.state.mcpConnections.push(record);
    this.persist();
    const { tokenHash: _h, ...publicRecord } = record;
    return publicRecord;
  }

  async verifyMcpTokenHash(
    tokenHash: string,
  ): Promise<{ user: UserProfile; connection: MCPConnectionRecord } | null> {
    const conn = this.state.mcpConnections.find((c) => c.tokenHash === tokenHash && c.isActive);
    if (!conn) return null;
    if (conn.expiresAt && new Date(conn.expiresAt).getTime() < Date.now()) return null;

    const user = this.state.users.find((u) => u.id === conn.userId);
    if (!user) return null;

    conn.lastUsedAt = new Date().toISOString();
    conn.updatedAt = conn.lastUsedAt;
    this.persist();

    const { tokenHash: _h, ...publicConn } = conn;
    return { user: sanitizeUser(user), connection: publicConn };
  }

  async revokeMcpConnection(userId: string, connectionId: string): Promise<boolean> {
    const conn = this.state.mcpConnections.find((c) => c.id === connectionId && c.userId === userId);
    if (!conn) return false;
    conn.isActive = false;
    conn.updatedAt = new Date().toISOString();
    this.persist();
    return true;
  }

  // --- AI Usage Logs ---
  async logAiUsage(entry: Omit<AIUsageLogRecord, 'id' | 'createdAt'>): Promise<AIUsageLogRecord> {
    const record: AIUsageLogRecord = {
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.state.aiUsageLogs.unshift(record);
    if (this.state.aiUsageLogs.length > 500) {
      this.state.aiUsageLogs = this.state.aiUsageLogs.slice(0, 500);
    }
    this.persist();
    return record;
  }

  async listAiUsageLogs(userId: string, limit = 50): Promise<AIUsageLogRecord[]> {
    return this.state.aiUsageLogs.filter((l) => l.userId === userId).slice(0, limit);
  }

  // --- Binary Storage ---
  async saveAsset(input: SaveAssetInput): Promise<StoredAssetLocation> {
    this.ensureDirectories();
    const safeName = path.basename(input.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const relativePath = path.posix.join(input.userId, input.folder, `${crypto.randomUUID()}_${safeName}`);
    const fullPath = path.resolve(this.uploadsRoot, relativePath);
    if (!fullPath.startsWith(this.uploadsRoot + path.sep)) {
      throw new Error('Invalid asset storage path.');
    }
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, input.buffer);

    return {
      storageBucket: 'local_disk_storage',
      storagePath: relativePath,
      publicUrl: signAssetPath(relativePath),
      fileSizeBytes: input.buffer.byteLength,
    };
  }

  async deleteStoredAsset(storagePath: string): Promise<void> {
    try {
      const resolved = this.resolveLocalAssetPath(storagePath);
      if (resolved && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    } catch {
      // Gracefully ignore missing or already-removed disk files during cleanup
    }
  }

  resolveLocalAssetPath(storagePath: string): string | null {
    if (!storagePath || storagePath.includes('\0')) {
      return null;
    }
    const cleaned = storagePath.replace(/^\/+/, '');
    const resolved = path.resolve(this.uploadsRoot, cleaned);
    if (!resolved.startsWith(this.uploadsRoot + path.sep)) {
      return null;
    }
    return resolved;
  }
}
