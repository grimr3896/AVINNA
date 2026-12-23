import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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
import {
  signAssetPath,
  verifySessionToken,
} from '../security/crypto.ts';
import type {
  AvinnaStore,
  CreateGenerationInput,
  CreateProjectInput,
  SaveAssetInput,
  StoredAssetLocation,
  UpdateProjectInput,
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
    mcpConnections: [],
    aiUsageLogs: [],
  };
}

function sanitizeUser(user: StoredUser): UserProfile {
  const { passwordHash: _ignored, ...profile } = user;
  return profile;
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
      // Preserve corrupted store file for forensic recovery before re-initializing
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

  async listProjects(userId: string): Promise<Project[]> {
    return this.state.projects
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((project) => ({
        ...project,
        generationCount: this.state.generations.filter(
          (g) => g.userId === userId && g.projectId === project.id,
        ).length,
      }));
  }

  async getProject(userId: string, projectId: string): Promise<Project | null> {
    const project = this.state.projects.find((p) => p.id === projectId && p.userId === userId);
    if (!project) return null;
    return {
      ...project,
      generationCount: this.state.generations.filter(
        (g) => g.userId === userId && g.projectId === project.id,
      ).length,
    };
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
      createdAt: now,
      updatedAt: now,
    };
    this.state.projects.push(project);
    this.persist();
    return { ...project, generationCount: 0 };
  }

  async updateProject(userId: string, projectId: string, input: UpdateProjectInput): Promise<Project | null> {
    const project = this.state.projects.find((p) => p.id === projectId && p.userId === userId);
    if (!project) return null;

    if (input.name !== undefined) project.name = input.name.trim();
    if (input.description !== undefined) project.description = input.description.trim();
    if (input.category !== undefined) project.category = input.category;
    if (input.status !== undefined) project.status = input.status;
    if (input.coverImageUrl !== undefined) project.coverImageUrl = input.coverImageUrl;
    project.updatedAt = new Date().toISOString();
    this.persist();
    return this.getProject(userId, projectId);
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    const idx = this.state.projects.findIndex((p) => p.id === projectId && p.userId === userId);
    if (idx === -1) return false;
    this.state.projects.splice(idx, 1);
    const now = new Date().toISOString();
    // Detach generations and characters cleanly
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
    this.persist();
    return true;
  }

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
    filters?: { projectId?: string; favoritesOnly?: boolean; search?: string; type?: string },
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

  private hydrateCharacter(char: Omit<CharacterRecord, 'references'>): CharacterRecord {
    const references = this.state.characterReferences
      .filter((r) => r.characterId === char.id)
      .map((r) => {
        const resolved = r.storagePath ? this.resolveLocalAssetPath(r.storagePath) : null;
        const fileExists = r.storagePath ? Boolean(resolved && fs.existsSync(resolved)) : true;
        return {
          ...r,
          fileExists,
          publicUrl: r.storagePath ? signAssetPath(r.storagePath) : r.publicUrl,
        };
      });
    return { ...char, references };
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
    patch: Partial<Pick<CharacterRecord, 'projectId' | 'name' | 'archetype' | 'description' | 'visualTraits' | 'consistencyStatus'>>,
  ): Promise<CharacterRecord | null> {
    const char = this.state.characters.find((c) => c.id === characterId && c.userId === userId);
    if (!char) return null;
    if (patch.projectId !== undefined) char.projectId = patch.projectId;
    if (patch.name !== undefined) char.name = patch.name.trim();
    if (patch.archetype !== undefined) char.archetype = patch.archetype.trim();
    if (patch.description !== undefined) char.description = patch.description.trim();
    if (patch.visualTraits !== undefined) char.visualTraits = patch.visualTraits.trim();
    if (patch.consistencyStatus !== undefined) char.consistencyStatus = patch.consistencyStatus;
    char.updatedAt = new Date().toISOString();
    this.persist();
    return this.hydrateCharacter(char);
  }

  async addCharacterReference(
    userId: string,
    characterId: string,
    input: { storagePath: string; publicUrl: string; caption: string },
  ): Promise<CharacterReference> {
    const char = this.state.characters.find((c) => c.id === characterId && c.userId === userId);
    if (!char) throw new Error('Character not found.');

    const ref: CharacterReference = {
      id: crypto.randomUUID(),
      characterId,
      userId,
      storagePath: input.storagePath,
      publicUrl: input.publicUrl,
      caption: input.caption.trim(),
      createdAt: new Date().toISOString(),
    };
    this.state.characterReferences.push(ref);
    if (char.consistencyStatus === 'draft_foundation') {
      char.consistencyStatus = 'reference_ready';
      char.updatedAt = new Date().toISOString();
    }
    this.persist();
    return ref;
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
