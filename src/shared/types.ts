export type ProjectCategory =
  | 'general'
  | 'image'
  | 'character'
  | 'video'
  | 'advertising'
  | 'short_film';

export type GenerationType = 'image' | 'video' | 'character' | 'script';
export type GenerationStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type AIModality = 'text' | 'image' | 'video' | 'audio';
export type ProviderSlug = 'gemini' | 'cloudflare' | 'huggingface' | 'video_planned' | string;
export type MCPClientType = 'claude' | 'chatgpt' | 'custom_http';

export type AssetCategory =
  | 'generated_image'
  | 'generated_video'
  | 'uploaded_reference'
  | 'character_asset'
  | 'advertising_asset'
  | 'film_asset'
  | 'clipper_export';

export interface UserPreferences {
  defaultAspectRatio: string;
  defaultResolution: string;
  autoEnhancePrompts: boolean;
  theme?: 'obsidian' | 'slate' | 'midnight';
  compactDensity?: boolean;
  sessionTimeoutMinutes?: number;
  notifyOnJobComplete?: boolean;
  notifyOnQuotaWarning?: boolean;
  notifyOnMcpActivity?: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: 'creator' | 'admin';
  preferences: UserPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  description: string;
  category: ProjectCategory;
  status: 'active' | 'archived';
  coverImageUrl: string | null;
  tags?: string[];
  notes?: string;
  generationCount?: number;
  characterCount?: number;
  videoProjectCount?: number;
  adCampaignCount?: number;
  filmProjectCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface GenerationAsset {
  id: string;
  generationId: string;
  userId: string;
  storageBucket: string;
  storagePath: string;
  publicUrl: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  fileSizeBytes: number;
  isPrimary: boolean;
  fileExists?: boolean;
  createdAt: string;
}

export interface GenerationRecord {
  id: string;
  userId: string;
  projectId: string | null;
  type: GenerationType;
  status: GenerationStatus;
  prompt: string;
  enhancedPrompt: string | null;
  negativePrompt: string | null;
  providerId: string | null;
  modelId: string | null;
  aspectRatio: string;
  resolution: string;
  referenceImageUrl: string | null;
  seed: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  metadata: Record<string, unknown>;
  assets: GenerationAsset[];
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AIProviderStatus {
  id: ProviderSlug;
  name: string;
  category: AIModality;
  isEnabled: boolean;
  isConfigured: boolean;
  isFreeTier: boolean;
  priority: number;
  baseUrl?: string;
  status: 'ready' | 'unconfigured' | 'quota_exhausted' | 'planned' | 'disabled';
  statusNote: string;
  quotaResetAt: string | null;
  modelsCount: number;
  isCustom?: boolean;
}

export interface AIModelDefinition {
  id: string;
  providerId: ProviderSlug;
  modelIdentifier: string;
  displayName: string;
  modality: AIModality;
  supportsImageReference: boolean;
  supportsNegativePrompt: boolean;
  supportedAspectRatios: string[];
  supportedResolutions: string[];
  isFreeTier: boolean;
  isActive: boolean;
  isAvailable: boolean;
  description: string;
  isCustom?: boolean;
}

export type CharacterReferenceCategory =
  | 'portrait'
  | 'full_body'
  | 'expression'
  | 'outfit'
  | 'detail'
  | 'other';

export interface CharacterReference {
  id: string;
  characterId: string;
  userId: string;
  storagePath: string;
  publicUrl: string;
  caption: string;
  category: CharacterReferenceCategory;
  isPortrait: boolean;
  fileExists?: boolean;
  createdAt: string;
}

export interface CharacterDNA {
  identity: {
    fullName: string;
    alias: string;
    ageRange: string;
    gender: string;
    ethnicity: string;
    nationality: string;
    role: string;
  };
  facial: {
    faceShape: string;
    eyeColor: string;
    eyebrows: string;
    nose: string;
    lips: string;
    skinTone: string;
    expressionBaseline: string;
  };
  hair: {
    color: string;
    length: string;
    style: string;
    texture: string;
  };
  body: {
    height: string;
    build: string;
    posture: string;
    proportions: string;
  };
  distinguishingFeatures: string;
  clothingPreferences: string;
  personality: string;
  voice: {
    tone: string;
    pitch: string;
    cadence: string;
    accent: string;
    speakingStyle: string;
  };
  consistencyInstructions: string;
  defaultOutfitId: string | null;
  defaultPoseId: string | null;
  defaultLocationId: string | null;
}

export interface CharacterHistoryEntry {
  id: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface CharacterRecord {
  id: string;
  userId: string;
  projectId: string | null;
  name: string;
  archetype: string;
  description: string;
  visualTraits: string;
  consistencyStatus: 'draft_foundation' | 'reference_ready' | 'workflow_planned';
  collection: string;
  tags: string[];
  dna: CharacterDNA;
  history: CharacterHistoryEntry[];
  references: CharacterReference[];
  createdAt: string;
  updatedAt: string;
}

export interface OutfitRecord {
  id: string;
  userId: string;
  projectId: string | null;
  characterId: string | null;
  name: string;
  category: string;
  description: string;
  styleTags: string[];
  colorsFabrics: string;
  referenceImagePath: string | null;
  referenceImageUrl: string | null;
  fileExists?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LocationRecord {
  id: string;
  userId: string;
  projectId: string | null;
  name: string;
  category: string;
  description: string;
  lighting: string;
  atmosphere: string;
  timeOfDay: string;
  referenceImagePath: string | null;
  referenceImageUrl: string | null;
  fileExists?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PoseRecord {
  id: string;
  userId: string;
  projectId: string | null;
  characterId: string | null;
  name: string;
  category: string;
  description: string;
  cameraAngle: string;
  framing: string;
  referenceImagePath: string | null;
  referenceImageUrl: string | null;
  fileExists?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VideoSceneItem {
  id: string;
  orderIndex: number;
  title: string;
  sceneDescription: string;
  shotDescription: string;
  cameraMovement: string;
  durationSeconds: number;
  aspectRatio: string;
  characterId: string | null;
  characterLock: boolean;
  outfitId: string | null;
  locationId: string | null;
  poseId: string | null;
  referenceImageUrl: string | null;
}

export interface VideoProjectRecord {
  id: string;
  userId: string;
  projectId: string | null;
  title: string;
  description: string;
  aspectRatio: string;
  defaultDurationSeconds: number;
  scenes: VideoSceneItem[];
  createdAt: string;
  updatedAt: string;
}

export interface VideoJobRecord {
  id: string;
  userId: string;
  projectId: string | null;
  videoProjectId: string | null;
  mode: 'text_to_video' | 'image_to_video';
  prompt: string;
  negativePrompt: string | null;
  sceneDescription: string;
  shotDescription: string;
  cameraMovement: string;
  durationSeconds: number;
  aspectRatio: string;
  characterId: string | null;
  characterLockSnapshot: Record<string, unknown> | null;
  referenceImagePath: string | null;
  referenceImageUrl: string | null;
  providerId: string | null;
  modelId: string | null;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  errorCode: string | null;
  errorMessage: string | null;
  outputStoragePath: string | null;
  outputPublicUrl: string | null;
  fileExists?: boolean;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdProductImage {
  id: string;
  storagePath: string;
  publicUrl: string;
  caption: string;
  fileExists?: boolean;
  createdAt: string;
}

export interface AdProductRecord {
  id: string;
  userId: string;
  name: string;
  category: string;
  description: string;
  brandNotes: string;
  targetAudience: string;
  referenceImages: AdProductImage[];
  createdAt: string;
  updatedAt: string;
}

export interface AdScenePlan {
  id: string;
  orderIndex: number;
  title: string;
  visualPrompt: string;
  placementNotes: string;
  copyLine: string;
  durationSeconds: number;
}

export interface AdCampaignRecord {
  id: string;
  userId: string;
  projectId: string | null;
  productId: string | null;
  characterId: string | null;
  outfitId: string | null;
  locationId: string | null;
  name: string;
  objective: string;
  format: 'image' | 'video' | 'multi';
  status: 'draft' | 'in_production' | 'ready' | 'archived';
  brief: string;
  script: string;
  callToAction: string;
  scenes: AdScenePlan[];
  assetIds: string[];
  history: CharacterHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export type ClipAspectRatio = 'original' | '16:9' | '9:16' | '1:1' | '4:5';
export type ClipCropPosition = 'center' | 'left' | 'right' | 'top' | 'bottom';

export interface ClipItemRecord {
  id: string;
  name: string;
  startSec: number;
  endSec: number;
  aspectRatio: ClipAspectRatio;
  cropPosition: ClipCropPosition;
  subtitleText: string;
  exportStatus: 'pending' | 'processing' | 'completed' | 'failed';
  outputStoragePath: string | null;
  outputPublicUrl: string | null;
  fileExists?: boolean;
  fileSizeBytes: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface ClipperJobRecord {
  id: string;
  userId: string;
  projectId: string | null;
  title: string;
  sourceStoragePath: string;
  sourcePublicUrl: string;
  fileExists?: boolean;
  sourceFilename: string;
  sourceMimeType: string;
  sourceFileSizeBytes: number;
  sourceDurationSec: number;
  sourceWidth: number;
  sourceHeight: number;
  sourceFps: number;
  clips: ClipItemRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface FilmShotItem {
  id: string;
  orderIndex: number;
  shotNumber: string;
  framing: string;
  cameraMovement: string;
  description: string;
  dialogue: string;
  durationSeconds: number;
  referenceUrl: string | null;
  status: 'planned' | 'storyboarded' | 'ready';
}

export interface FilmSceneItem {
  id: string;
  orderIndex: number;
  title: string;
  summary: string;
  scriptExcerpt: string;
  locationId: string | null;
  characterIds: string[];
  outfitIds: string[];
  storyboardPrompt: string;
  referenceImageUrl: string | null;
  shots: FilmShotItem[];
  status: 'draft' | 'planned' | 'assembled';
}

export interface FilmProjectRecord {
  id: string;
  userId: string;
  projectId: string | null;
  title: string;
  logline: string;
  genre: string;
  aspectRatio: string;
  scriptText: string;
  characterIds: string[];
  locationIds: string[];
  outfitIds: string[];
  scenes: FilmSceneItem[];
  assemblyStatus: 'not_started' | 'ready_for_render' | 'requires_video_provider';
  history: CharacterHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface AIProviderConfigRecord {
  id: string;
  userId: string;
  name: string;
  category: AIModality;
  isEnabled: boolean;
  isFreeTier: boolean;
  priority: number;
  baseUrl: string;
  quotaConfig: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AIModelConfigRecord {
  id: string;
  userId: string;
  providerId: string;
  modelIdentifier: string;
  displayName: string;
  modality: AIModality;
  supportsImageReference: boolean;
  supportsNegativePrompt: boolean;
  supportedAspectRatios: string[];
  supportedResolutions: string[];
  isFreeTier: boolean;
  isActive: boolean;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface MCPConnectionRecord {
  id: string;
  userId: string;
  name: string;
  clientType: MCPClientType;
  tokenPrefix: string;
  scopes: string[];
  isActive: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AIUsageLogRecord {
  id: string;
  userId: string;
  providerId: string;
  modelId: string;
  operation: string;
  status: 'success' | 'failed' | 'quota_exhausted' | 'timeout';
  latencyMs: number;
  errorCode: string | null;
  createdAt: string;
}

export interface SystemCapabilities {
  persistenceBackend: 'supabase' | 'local_file_store';
  storageBackend: 'supabase_storage' | 'local_disk_storage';
  authMode: 'supabase_auth' | 'avinna_session_auth';
  providers: AIProviderStatus[];
  ffmpegAvailable: boolean;
  mcpEndpointUrl: string;
  configurationWarnings?: string[];
}
