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
export type ProviderSlug = 'gemini' | 'cloudflare' | 'huggingface' | 'video_planned';
export type MCPClientType = 'claude' | 'chatgpt' | 'custom_http';

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: 'creator' | 'admin';
  preferences: {
    defaultAspectRatio: string;
    defaultResolution: string;
    autoEnhancePrompts: boolean;
  };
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
  generationCount?: number;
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
  status: 'ready' | 'unconfigured' | 'quota_exhausted' | 'planned';
  statusNote: string;
  quotaResetAt: string | null;
  modelsCount: number;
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
}

export interface CharacterReference {
  id: string;
  characterId: string;
  userId: string;
  storagePath: string;
  publicUrl: string;
  caption: string;
  fileExists?: boolean;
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
  references: CharacterReference[];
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
