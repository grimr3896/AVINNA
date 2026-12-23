import type {
  AIUsageLogRecord,
  CharacterRecord,
  CharacterReference,
  GenerationAsset,
  GenerationRecord,
  MCPClientType,
  MCPConnectionRecord,
  Project,
  ProjectCategory,
  UserProfile,
} from '../../shared/types.ts';

export interface AuthSessionResult {
  user: UserProfile;
  accessToken: string;
}

export interface CreateProjectInput {
  name: string;
  description: string;
  category: ProjectCategory;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  category?: ProjectCategory;
  status?: 'active' | 'archived';
  coverImageUrl?: string | null;
}

export interface CreateGenerationInput {
  id?: string;
  userId: string;
  projectId: string | null;
  type: GenerationRecord['type'];
  status: GenerationRecord['status'];
  prompt: string;
  enhancedPrompt: string | null;
  negativePrompt: string | null;
  providerId: string | null;
  modelId: string | null;
  aspectRatio: string;
  resolution: string;
  referenceImageUrl: string | null;
  seed: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMs?: number | null;
  metadata?: Record<string, unknown>;
}

export interface SaveAssetInput {
  userId: string;
  folder: 'generations' | 'references' | 'characters';
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface StoredAssetLocation {
  storageBucket: string;
  storagePath: string;
  publicUrl: string;
  fileSizeBytes: number;
}

export interface AvinnaStore {
  readonly backendName: 'supabase' | 'local_file_store';
  readonly storageName: 'supabase_storage' | 'local_disk_storage';
  readonly authMode: 'supabase_auth' | 'avinna_session_auth';

  // Workspace Profile
  getOrCreateDefaultUser(): Promise<UserProfile>;
  verifyAccessToken(token: string): Promise<UserProfile | null>;
  getProfile(userId: string): Promise<UserProfile | null>;
  updateProfile(
    userId: string,
    patch: {
      displayName?: string;
      preferences?: Partial<UserProfile['preferences']>;
    },
  ): Promise<UserProfile>;

  // Projects
  listProjects(userId: string): Promise<Project[]>;
  getProject(userId: string, projectId: string): Promise<Project | null>;
  createProject(userId: string, input: CreateProjectInput): Promise<Project>;
  updateProject(userId: string, projectId: string, input: UpdateProjectInput): Promise<Project | null>;
  deleteProject(userId: string, projectId: string): Promise<boolean>;

  // Generations & Assets
  listGenerations(
    userId: string,
    filters?: { projectId?: string; favoritesOnly?: boolean; search?: string; type?: string },
  ): Promise<GenerationRecord[]>;
  getGeneration(userId: string, generationId: string): Promise<GenerationRecord | null>;
  createGeneration(input: CreateGenerationInput): Promise<GenerationRecord>;
  updateGeneration(
    userId: string,
    generationId: string,
    patch: Partial<
      Pick<
        GenerationRecord,
        'projectId' | 'status' | 'enhancedPrompt' | 'providerId' | 'modelId' | 'seed' | 'errorCode' | 'errorMessage' | 'durationMs' | 'metadata'
      >
    >,
  ): Promise<GenerationRecord | null>;
  addGenerationAsset(
    input: Omit<GenerationAsset, 'id' | 'createdAt'>,
  ): Promise<GenerationAsset>;
  deleteGeneration(userId: string, generationId: string): Promise<boolean>;

  // Favorites
  toggleFavorite(userId: string, generationId: string): Promise<{ isFavorite: boolean }>;

  // Characters
  listCharacters(userId: string): Promise<CharacterRecord[]>;
  getCharacter(userId: string, characterId: string): Promise<CharacterRecord | null>;
  createCharacter(
    userId: string,
    input: {
      projectId: string | null;
      name: string;
      archetype: string;
      description: string;
      visualTraits: string;
    },
  ): Promise<CharacterRecord>;
  updateCharacter(
    userId: string,
    characterId: string,
    patch: Partial<Pick<CharacterRecord, 'projectId' | 'name' | 'archetype' | 'description' | 'visualTraits' | 'consistencyStatus'>>,
  ): Promise<CharacterRecord | null>;
  addCharacterReference(
    userId: string,
    characterId: string,
    input: { storagePath: string; publicUrl: string; caption: string },
  ): Promise<CharacterReference>;
  deleteCharacter(userId: string, characterId: string): Promise<boolean>;

  // MCP Connections
  listMcpConnections(userId: string): Promise<MCPConnectionRecord[]>;
  createMcpConnection(
    userId: string,
    input: {
      name: string;
      clientType: MCPClientType;
      tokenHash: string;
      tokenPrefix: string;
      scopes: string[];
    },
  ): Promise<MCPConnectionRecord>;
  verifyMcpTokenHash(tokenHash: string): Promise<{ user: UserProfile; connection: MCPConnectionRecord } | null>;
  revokeMcpConnection(userId: string, connectionId: string): Promise<boolean>;

  // AI Usage Logs
  logAiUsage(entry: Omit<AIUsageLogRecord, 'id' | 'createdAt'>): Promise<AIUsageLogRecord>;
  listAiUsageLogs(userId: string, limit?: number): Promise<AIUsageLogRecord[]>;

  // Binary Storage
  saveAsset(input: SaveAssetInput): Promise<StoredAssetLocation>;
  deleteStoredAsset(storagePath: string): Promise<void>;
  resolveLocalAssetPath(storagePath: string): string | null;
}
