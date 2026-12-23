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
  ProjectCategory,
  UserProfile,
  VideoJobRecord,
  VideoProjectRecord,
} from '../../shared/types.ts';

export interface AuthSessionResult {
  user: UserProfile;
  accessToken: string;
}

export interface CreateProjectInput {
  name: string;
  description: string;
  category: ProjectCategory;
  tags?: string[];
  notes?: string;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  category?: ProjectCategory;
  status?: 'active' | 'archived';
  coverImageUrl?: string | null;
  tags?: string[];
  notes?: string;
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

export type AssetStorageFolder =
  | 'generations'
  | 'references'
  | 'characters'
  | 'outfits'
  | 'locations'
  | 'poses'
  | 'products'
  | 'clipper_sources'
  | 'clipper_exports'
  | 'videos';

export interface SaveAssetInput {
  userId: string;
  folder: AssetStorageFolder;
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

export function createEmptyCharacterDna(name = ''): CharacterDNA {
  return {
    identity: {
      fullName: name,
      alias: '',
      ageRange: '',
      gender: '',
      ethnicity: '',
      nationality: '',
      role: '',
    },
    facial: {
      faceShape: '',
      eyeColor: '',
      eyebrows: '',
      nose: '',
      lips: '',
      skinTone: '',
      expressionBaseline: '',
    },
    hair: {
      color: '',
      length: '',
      style: '',
      texture: '',
    },
    body: {
      height: '',
      build: '',
      posture: '',
      proportions: '',
    },
    distinguishingFeatures: '',
    clothingPreferences: '',
    personality: '',
    voice: {
      tone: '',
      pitch: '',
      cadence: '',
      accent: '',
      speakingStyle: '',
    },
    consistencyInstructions: '',
    defaultOutfitId: null,
    defaultPoseId: null,
    defaultLocationId: null,
  };
}

export interface AvinnaStore {
  readonly backendName: 'supabase' | 'local_file_store';
  readonly storageName: 'supabase_storage' | 'local_disk_storage';
  readonly authMode: 'supabase_auth' | 'avinna_session_auth';

  // Workspace Profile & Sessions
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
  duplicateProject(userId: string, projectId: string): Promise<Project | null>;
  deleteProject(userId: string, projectId: string): Promise<boolean>;

  // Generations & Assets
  listGenerations(
    userId: string,
    filters?: { projectId?: string; favoritesOnly?: boolean; search?: string; type?: string; category?: string },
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
  addGenerationAsset(input: Omit<GenerationAsset, 'id' | 'createdAt'>): Promise<GenerationAsset>;
  deleteGeneration(userId: string, generationId: string): Promise<boolean>;

  // Favorites
  toggleFavorite(userId: string, generationId: string): Promise<{ isFavorite: boolean }>;

  // Characters & Character DNA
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
      collection?: string;
      tags?: string[];
      dna?: Partial<CharacterDNA>;
    },
  ): Promise<CharacterRecord>;
  updateCharacter(
    userId: string,
    characterId: string,
    patch: Partial<
      Pick<
        CharacterRecord,
        'projectId' | 'name' | 'archetype' | 'description' | 'visualTraits' | 'consistencyStatus' | 'collection' | 'tags' | 'dna'
      >
    >,
  ): Promise<CharacterRecord | null>;
  duplicateCharacter(userId: string, characterId: string): Promise<CharacterRecord | null>;
  addCharacterReference(
    userId: string,
    characterId: string,
    input: {
      storagePath: string;
      publicUrl: string;
      caption: string;
      category?: CharacterReferenceCategory;
      isPortrait?: boolean;
    },
  ): Promise<CharacterReference>;
  setCharacterPortrait(userId: string, characterId: string, referenceId: string): Promise<CharacterRecord | null>;
  deleteCharacterReference(userId: string, characterId: string, referenceId: string): Promise<boolean>;
  deleteCharacter(userId: string, characterId: string): Promise<boolean>;

  // Outfit Library
  listOutfits(userId: string): Promise<OutfitRecord[]>;
  getOutfit(userId: string, outfitId: string): Promise<OutfitRecord | null>;
  createOutfit(
    userId: string,
    input: Omit<OutfitRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<OutfitRecord>;
  updateOutfit(
    userId: string,
    outfitId: string,
    patch: Partial<Omit<OutfitRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<OutfitRecord | null>;
  duplicateOutfit(userId: string, outfitId: string): Promise<OutfitRecord | null>;
  deleteOutfit(userId: string, outfitId: string): Promise<boolean>;

  // Location Library
  listLocations(userId: string): Promise<LocationRecord[]>;
  getLocation(userId: string, locationId: string): Promise<LocationRecord | null>;
  createLocation(
    userId: string,
    input: Omit<LocationRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<LocationRecord>;
  updateLocation(
    userId: string,
    locationId: string,
    patch: Partial<Omit<LocationRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<LocationRecord | null>;
  duplicateLocation(userId: string, locationId: string): Promise<LocationRecord | null>;
  deleteLocation(userId: string, locationId: string): Promise<boolean>;

  // Pose Library
  listPoses(userId: string): Promise<PoseRecord[]>;
  getPose(userId: string, poseId: string): Promise<PoseRecord | null>;
  createPose(
    userId: string,
    input: Omit<PoseRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<PoseRecord>;
  updatePose(
    userId: string,
    poseId: string,
    patch: Partial<Omit<PoseRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<PoseRecord | null>;
  duplicatePose(userId: string, poseId: string): Promise<PoseRecord | null>;
  deletePose(userId: string, poseId: string): Promise<boolean>;

  // Video Studio
  listVideoProjects(userId: string): Promise<VideoProjectRecord[]>;
  getVideoProject(userId: string, videoProjectId: string): Promise<VideoProjectRecord | null>;
  createVideoProject(
    userId: string,
    input: Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<VideoProjectRecord>;
  updateVideoProject(
    userId: string,
    videoProjectId: string,
    patch: Partial<Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<VideoProjectRecord | null>;
  deleteVideoProject(userId: string, videoProjectId: string): Promise<boolean>;

  listVideoJobs(userId: string): Promise<VideoJobRecord[]>;
  getVideoJob(userId: string, jobId: string): Promise<VideoJobRecord | null>;
  createVideoJob(
    userId: string,
    input: Omit<VideoJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>,
  ): Promise<VideoJobRecord>;
  updateVideoJob(
    userId: string,
    jobId: string,
    patch: Partial<Omit<VideoJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<VideoJobRecord | null>;
  deleteVideoJob(userId: string, jobId: string): Promise<boolean>;

  // Advertising Studio
  listAdProducts(userId: string): Promise<AdProductRecord[]>;
  getAdProduct(userId: string, productId: string): Promise<AdProductRecord | null>;
  createAdProduct(
    userId: string,
    input: Omit<AdProductRecord, 'id' | 'userId' | 'referenceImages' | 'createdAt' | 'updatedAt'>,
  ): Promise<AdProductRecord>;
  updateAdProduct(
    userId: string,
    productId: string,
    patch: Partial<Omit<AdProductRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AdProductRecord | null>;
  addAdProductImage(
    userId: string,
    productId: string,
    image: Omit<AdProductImage, 'id' | 'createdAt' | 'fileExists'>,
  ): Promise<AdProductRecord | null>;
  deleteAdProduct(userId: string, productId: string): Promise<boolean>;

  listAdCampaigns(userId: string): Promise<AdCampaignRecord[]>;
  getAdCampaign(userId: string, campaignId: string): Promise<AdCampaignRecord | null>;
  createAdCampaign(
    userId: string,
    input: Omit<AdCampaignRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>,
  ): Promise<AdCampaignRecord>;
  updateAdCampaign(
    userId: string,
    campaignId: string,
    patch: Partial<Omit<AdCampaignRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<AdCampaignRecord | null>;
  deleteAdCampaign(userId: string, campaignId: string): Promise<boolean>;

  // AI Clipper
  listClipperJobs(userId: string): Promise<ClipperJobRecord[]>;
  getClipperJob(userId: string, jobId: string): Promise<ClipperJobRecord | null>;
  createClipperJob(
    userId: string,
    input: Omit<ClipperJobRecord, 'id' | 'userId' | 'fileExists' | 'clips' | 'createdAt' | 'updatedAt'>,
  ): Promise<ClipperJobRecord>;
  updateClipperJob(
    userId: string,
    jobId: string,
    patch: Partial<Omit<ClipperJobRecord, 'id' | 'userId' | 'fileExists' | 'createdAt' | 'updatedAt'>>,
  ): Promise<ClipperJobRecord | null>;
  upsertClipperClip(userId: string, jobId: string, clip: ClipItemRecord): Promise<ClipperJobRecord | null>;
  deleteClipperClip(userId: string, jobId: string, clipId: string): Promise<ClipperJobRecord | null>;
  deleteClipperJob(userId: string, jobId: string): Promise<boolean>;

  // Short Film Studio
  listFilmProjects(userId: string): Promise<FilmProjectRecord[]>;
  getFilmProject(userId: string, filmId: string): Promise<FilmProjectRecord | null>;
  createFilmProject(
    userId: string,
    input: Omit<FilmProjectRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>,
  ): Promise<FilmProjectRecord>;
  updateFilmProject(
    userId: string,
    filmId: string,
    patch: Partial<Omit<FilmProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<FilmProjectRecord | null>;
  deleteFilmProject(userId: string, filmId: string): Promise<boolean>;

  // AI Provider & Model Configs (per-user modular registry, zero secrets)
  listAiProviderConfigs(userId: string): Promise<AIProviderConfigRecord[]>;
  upsertAiProviderConfig(
    userId: string,
    config: Omit<AIProviderConfigRecord, 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AIProviderConfigRecord>;
  deleteAiProviderConfig(userId: string, providerId: string): Promise<boolean>;

  listAiModelConfigs(userId: string): Promise<AIModelConfigRecord[]>;
  upsertAiModelConfig(
    userId: string,
    config: Omit<AIModelConfigRecord, 'userId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AIModelConfigRecord>;
  deleteAiModelConfig(userId: string, modelId: string): Promise<boolean>;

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
