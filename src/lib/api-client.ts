import type {
  AdCampaignRecord,
  AdProductRecord,
  AIModelConfigRecord,
  AIModelDefinition,
  AIProviderConfigRecord,
  AIProviderStatus,
  AIUsageLogRecord,
  CharacterDNA,
  CharacterRecord,
  CharacterReference,
  CharacterReferenceCategory,
  ClipAspectRatio,
  ClipCropPosition,
  ClipperJobRecord,
  FilmProjectRecord,
  GenerationRecord,
  LocationRecord,
  MCPClientType,
  MCPConnectionRecord,
  OutfitRecord,
  PoseRecord,
  Project,
  ProjectCategory,
  SystemCapabilities,
  UserProfile,
  VideoJobRecord,
  VideoProjectRecord,
} from '../shared/types.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly provider?: string;

  constructor(message: string, status: number, code?: string, provider?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.provider = provider;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
    provider?: string;
  };

  if (!response.ok) {
    throw new ApiError(
      data.error || `Request failed with HTTP ${response.status}`,
      response.status,
      data.code,
      data.provider,
    );
  }
  return data;
}

export const avinnaApi = {
  getHealth: () =>
    apiFetch<SystemCapabilities & { status: string; platform: string; ffprobeAvailable?: boolean }>('/api/health'),

  me: () => apiFetch<{ user: UserProfile }>('/api/auth/me'),

  updateProfile: (body: {
    displayName?: string;
    preferences?: Partial<UserProfile['preferences']>;
  }) =>
    apiFetch<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Projects
  listProjects: () => apiFetch<{ projects: Project[] }>('/api/projects'),

  getProjectDetails: (id: string) =>
    apiFetch<{
      project: Project;
      generations: GenerationRecord[];
      characters: CharacterRecord[];
      videoProjects: VideoProjectRecord[];
      adCampaigns: AdCampaignRecord[];
      filmProjects: FilmProjectRecord[];
      clipperJobs: ClipperJobRecord[];
    }>(`/api/projects/${encodeURIComponent(id)}/details`),

  createProject: (body: {
    name: string;
    description: string;
    category: ProjectCategory;
    tags?: string[];
    notes?: string;
  }) =>
    apiFetch<{ project: Project }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateProject: (
    id: string,
    body: {
      name?: string;
      description?: string;
      category?: ProjectCategory;
      status?: 'active' | 'archived';
      coverImageUrl?: string | null;
      tags?: string[];
      notes?: string;
    },
  ) =>
    apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  duplicateProject: (id: string) =>
    apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),

  uploadProjectThumbnail: (id: string, imageDataUrl: string) =>
    apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify({ imageDataUrl }),
    }),

  deleteProject: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // AI Providers, Models & Jobs
  listProviders: () => apiFetch<{ providers: AIProviderStatus[] }>('/api/ai/providers'),
  listModels: () => apiFetch<{ models: AIModelDefinition[] }>('/api/ai/models'),
  listUsage: () => apiFetch<{ logs: AIUsageLogRecord[] }>('/api/ai/usage'),
  listAiJobs: () =>
    apiFetch<{ queue: unknown[]; generations: GenerationRecord[]; videoJobs: VideoJobRecord[] }>('/api/ai/jobs'),

  listProviderConfigs: () => apiFetch<{ configs: AIProviderConfigRecord[] }>('/api/ai/provider-configs'),
  saveProviderConfig: (body: Omit<AIProviderConfigRecord, 'userId' | 'createdAt' | 'updatedAt' | 'quotaConfig'>) =>
    apiFetch<{ config: AIProviderConfigRecord }>('/api/ai/provider-configs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteProviderConfig: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/ai/provider-configs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listModelConfigs: () => apiFetch<{ configs: AIModelConfigRecord[] }>('/api/ai/model-configs'),
  saveModelConfig: (body: Omit<AIModelConfigRecord, 'userId' | 'createdAt' | 'updatedAt'>) =>
    apiFetch<{ config: AIModelConfigRecord }>('/api/ai/model-configs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteModelConfig: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/ai/model-configs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  enhancePrompt: (body: { prompt: string; styleDirection?: string; aspectRatio?: string }) =>
    apiFetch<{
      enhancedPrompt: string;
      negativePromptSuggestion: string;
      creativeNotes: string;
      modelUsed: string;
    }>('/api/ai/enhance-prompt', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  describeImage: (body: { imageDataUrl: string; goal?: string }) =>
    apiFetch<{ description: string; visualTraits: string; modelUsed: string }>('/api/ai/describe-image', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  generateImage: (body: {
    prompt: string;
    enhancedPrompt?: string | null;
    negativePrompt?: string | null;
    modelId?: string;
    aspectRatio: string;
    resolution: string;
    projectId?: string | null;
    seed?: number;
    referenceImageDataUrl?: string | null;
    extraReferenceDataUrls?: string[];
    characterId?: string | null;
    characterLock?: boolean;
    outfitId?: string | null;
    locationId?: string | null;
    poseId?: string | null;
    assetCategory?: string;
  }) =>
    apiFetch<{ generation: GenerationRecord }>('/api/ai/generate/image', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  retryGenerationJob: (id: string) =>
    apiFetch<{ generation: GenerationRecord }>(`/api/ai/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' }),

  // Generations Library
  listGenerations: (params?: {
    projectId?: string;
    favoritesOnly?: boolean;
    search?: string;
    category?: string;
    sort?: 'newest' | 'oldest' | 'prompt';
  }) => {
    const qs = new URLSearchParams();
    if (params?.projectId) qs.set('projectId', params.projectId);
    if (params?.favoritesOnly) qs.set('favoritesOnly', 'true');
    if (params?.search) qs.set('search', params.search);
    if (params?.category && params.category !== 'all') qs.set('category', params.category);
    if (params?.sort) qs.set('sort', params.sort);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ generations: GenerationRecord[] }>(`/api/generations${suffix}`);
  },

  assignGenerationProject: (id: string, projectId: string | null) =>
    apiFetch<{ generation: GenerationRecord }>(`/api/generations/${encodeURIComponent(id)}/project`, {
      method: 'PATCH',
      body: JSON.stringify({ projectId }),
    }),

  toggleFavorite: (id: string) =>
    apiFetch<{ isFavorite: boolean }>(`/api/generations/${encodeURIComponent(id)}/favorite`, {
      method: 'POST',
    }),

  deleteGeneration: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/generations/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  bulkDeleteGenerations: (ids: string[]) =>
    apiFetch<{ deletedCount: number }>('/api/generations/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  // Character Studio & DNA
  listCharacters: () => apiFetch<{ characters: CharacterRecord[] }>('/api/characters'),

  createCharacter: (body: {
    projectId?: string | null;
    name: string;
    archetype: string;
    description: string;
    visualTraits: string;
    collection?: string;
    tags?: string[];
    dna?: Partial<CharacterDNA>;
  }) =>
    apiFetch<{ character: CharacterRecord }>('/api/characters', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateCharacter: (
    id: string,
    body: {
      projectId?: string | null;
      name?: string;
      archetype?: string;
      description?: string;
      visualTraits?: string;
      consistencyStatus?: CharacterRecord['consistencyStatus'];
      collection?: string;
      tags?: string[];
      dna?: Partial<CharacterDNA>;
    },
  ) =>
    apiFetch<{ character: CharacterRecord }>(`/api/characters/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  duplicateCharacter: (id: string) =>
    apiFetch<{ character: CharacterRecord }>(`/api/characters/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    }),

  uploadCharacterReference: (
    id: string,
    body: { imageDataUrl: string; caption: string; category?: CharacterReferenceCategory; isPortrait?: boolean },
  ) =>
    apiFetch<{ reference: CharacterReference }>(`/api/characters/${encodeURIComponent(id)}/references`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  setCharacterPortrait: (characterId: string, referenceId: string) =>
    apiFetch<{ character: CharacterRecord }>(
      `/api/characters/${encodeURIComponent(characterId)}/references/${encodeURIComponent(referenceId)}/portrait`,
      { method: 'POST' },
    ),

  deleteCharacterReference: (characterId: string, referenceId: string) =>
    apiFetch<{ deleted: boolean }>(
      `/api/characters/${encodeURIComponent(characterId)}/references/${encodeURIComponent(referenceId)}`,
      { method: 'DELETE' },
    ),

  deleteCharacter: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/characters/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  generateCharacterConcept: (body: { concept: string; archetype?: string }) =>
    apiFetch<{ name: string; archetype: string; description: string; visualTraits: string; modelUsed: string }>(
      '/api/ai/character-concept',
      { method: 'POST', body: JSON.stringify(body) },
    ),

  generateCreativeBrief: (body: {
    mode: 'video_script' | 'ad_campaign' | 'short_film_storyboard';
    brief: string;
    format?: string;
  }) =>
    apiFetch<{
      title: string;
      summary: string;
      sections: Array<{ heading: string; content: string }>;
      modelUsed: string;
    }>('/api/ai/creative-brief', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Outfit Library
  listOutfits: () => apiFetch<{ outfits: OutfitRecord[] }>('/api/outfits'),
  createOutfit: (body: {
    projectId?: string | null;
    characterId?: string | null;
    name: string;
    category: string;
    description: string;
    styleTags?: string[];
    colorsFabrics?: string;
    imageDataUrl?: string | null;
  }) => apiFetch<{ outfit: OutfitRecord }>('/api/outfits', { method: 'POST', body: JSON.stringify(body) }),
  updateOutfit: (id: string, body: Partial<Omit<OutfitRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>) =>
    apiFetch<{ outfit: OutfitRecord }>(`/api/outfits/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  duplicateOutfit: (id: string) =>
    apiFetch<{ outfit: OutfitRecord }>(`/api/outfits/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  uploadOutfitImage: (id: string, imageDataUrl: string) =>
    apiFetch<{ outfit: OutfitRecord }>(`/api/outfits/${encodeURIComponent(id)}/image`, {
      method: 'POST',
      body: JSON.stringify({ imageDataUrl }),
    }),
  deleteOutfit: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/outfits/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Location Library
  listLocations: () => apiFetch<{ locations: LocationRecord[] }>('/api/locations'),
  createLocation: (body: {
    projectId?: string | null;
    name: string;
    category: string;
    description: string;
    lighting?: string;
    atmosphere?: string;
    timeOfDay?: string;
    imageDataUrl?: string | null;
  }) => apiFetch<{ location: LocationRecord }>('/api/locations', { method: 'POST', body: JSON.stringify(body) }),
  updateLocation: (id: string, body: Partial<Omit<LocationRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>) =>
    apiFetch<{ location: LocationRecord }>(`/api/locations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  duplicateLocation: (id: string) =>
    apiFetch<{ location: LocationRecord }>(`/api/locations/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  uploadLocationImage: (id: string, imageDataUrl: string) =>
    apiFetch<{ location: LocationRecord }>(`/api/locations/${encodeURIComponent(id)}/image`, {
      method: 'POST',
      body: JSON.stringify({ imageDataUrl }),
    }),
  deleteLocation: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/locations/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Pose Library
  listPoses: () => apiFetch<{ poses: PoseRecord[] }>('/api/poses'),
  createPose: (body: {
    projectId?: string | null;
    characterId?: string | null;
    name: string;
    category: string;
    description: string;
    cameraAngle?: string;
    framing?: string;
    imageDataUrl?: string | null;
  }) => apiFetch<{ pose: PoseRecord }>('/api/poses', { method: 'POST', body: JSON.stringify(body) }),
  updatePose: (id: string, body: Partial<Omit<PoseRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>) =>
    apiFetch<{ pose: PoseRecord }>(`/api/poses/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  duplicatePose: (id: string) =>
    apiFetch<{ pose: PoseRecord }>(`/api/poses/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  uploadPoseImage: (id: string, imageDataUrl: string) =>
    apiFetch<{ pose: PoseRecord }>(`/api/poses/${encodeURIComponent(id)}/image`, {
      method: 'POST',
      body: JSON.stringify({ imageDataUrl }),
    }),
  deletePose: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/poses/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Video Studio
  listVideoProjects: () => apiFetch<{ videoProjects: VideoProjectRecord[] }>('/api/video/projects'),
  createVideoProject: (body: Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>) =>
    apiFetch<{ videoProject: VideoProjectRecord }>('/api/video/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateVideoProject: (id: string, body: Partial<Omit<VideoProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>) =>
    apiFetch<{ videoProject: VideoProjectRecord }>(`/api/video/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteVideoProject: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/video/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listVideoJobs: () => apiFetch<{ jobs: VideoJobRecord[] }>('/api/video/jobs'),
  createVideoJob: (body: {
    projectId?: string | null;
    videoProjectId?: string | null;
    mode: 'text_to_video' | 'image_to_video';
    prompt: string;
    negativePrompt?: string | null;
    sceneDescription: string;
    shotDescription: string;
    cameraMovement: string;
    durationSeconds: number;
    aspectRatio: string;
    characterId?: string | null;
    characterLock?: boolean;
    outfitId?: string | null;
    locationId?: string | null;
    poseId?: string | null;
    modelId?: string;
    referenceImageDataUrl?: string | null;
  }) =>
    apiFetch<{ job: VideoJobRecord }>('/api/video/jobs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  regenerateVideoJob: (id: string) =>
    apiFetch<{ job: VideoJobRecord }>(`/api/video/jobs/${encodeURIComponent(id)}/regenerate`, { method: 'POST' }),
  deleteVideoJob: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/video/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Advertising Studio
  listAdProducts: () => apiFetch<{ products: AdProductRecord[] }>('/api/advertising/products'),
  createAdProduct: (body: Omit<AdProductRecord, 'id' | 'userId' | 'referenceImages' | 'createdAt' | 'updatedAt'>) =>
    apiFetch<{ product: AdProductRecord }>('/api/advertising/products', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAdProduct: (id: string, body: Partial<Omit<AdProductRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>) =>
    apiFetch<{ product: AdProductRecord }>(`/api/advertising/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  uploadAdProductImage: (id: string, body: { imageDataUrl: string; caption?: string }) =>
    apiFetch<{ product: AdProductRecord }>(`/api/advertising/products/${encodeURIComponent(id)}/images`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteAdProduct: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/advertising/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listAdCampaigns: () => apiFetch<{ campaigns: AdCampaignRecord[] }>('/api/advertising/campaigns'),
  createAdCampaign: (body: Omit<AdCampaignRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>) =>
    apiFetch<{ campaign: AdCampaignRecord }>('/api/advertising/campaigns', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAdCampaign: (id: string, body: Partial<Omit<AdCampaignRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>) =>
    apiFetch<{ campaign: AdCampaignRecord }>(`/api/advertising/campaigns/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  exportAdCampaign: (id: string) =>
    apiFetch<Record<string, unknown>>(`/api/advertising/campaigns/${encodeURIComponent(id)}/export`),
  deleteAdCampaign: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/advertising/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Short Film Studio
  listFilmProjects: () => apiFetch<{ films: FilmProjectRecord[] }>('/api/films'),
  createFilmProject: (body: Omit<FilmProjectRecord, 'id' | 'userId' | 'history' | 'createdAt' | 'updatedAt'>) =>
    apiFetch<{ film: FilmProjectRecord }>('/api/films', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateFilmProject: (id: string, body: Partial<Omit<FilmProjectRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>) =>
    apiFetch<{ film: FilmProjectRecord }>(`/api/films/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  exportFilmProject: (id: string) =>
    apiFetch<Record<string, unknown>>(`/api/films/${encodeURIComponent(id)}/export`),
  deleteFilmProject: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/films/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // AI Clipper (Real FFmpeg)
  listClipperJobs: () =>
    apiFetch<{
      jobs: ClipperJobRecord[];
      capabilities: { ffmpegAvailable: boolean; ffprobeAvailable: boolean; summary: string };
    }>('/api/clipper/jobs'),

  uploadClipperVideo: async (
    file: File,
    options?: { title?: string; projectId?: string | null },
  ): Promise<{ job: ClipperJobRecord }> => {
    const mimeType =
      file.type && ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)
        ? file.type
        : 'application/octet-stream';
    const headers: Record<string, string> = {
      'Content-Type': mimeType,
      'x-clipper-filename': encodeURIComponent(file.name || 'video.mp4'),
      'x-clipper-title': encodeURIComponent(options?.title || file.name.replace(/\.[^.]+$/, '') || 'Video Clip'),
    };
    if (options?.projectId) headers['x-project-id'] = options.projectId;

    const response = await fetch('/api/clipper/jobs/upload', {
      method: 'POST',
      headers,
      body: file,
    });
    const data = (await response.json().catch(() => ({}))) as {
      job?: ClipperJobRecord;
      error?: string;
      code?: string;
    };
    if (!response.ok || !data.job) {
      throw new ApiError(data.error || `Upload failed with HTTP ${response.status}`, response.status, data.code);
    }
    return { job: data.job };
  },

  exportClipperClip: (
    jobId: string,
    body: {
      clipId?: string;
      name: string;
      startSec: number;
      endSec: number;
      aspectRatio: ClipAspectRatio;
      cropPosition: ClipCropPosition;
      subtitleText: string;
    },
  ) =>
    apiFetch<{ job: ClipperJobRecord; clip: ClipperJobRecord['clips'][number] }>(
      `/api/clipper/jobs/${encodeURIComponent(jobId)}/clips`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  deleteClipperClip: (jobId: string, clipId: string) =>
    apiFetch<{ job: ClipperJobRecord }>(
      `/api/clipper/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(clipId)}`,
      { method: 'DELETE' },
    ),

  deleteClipperJob: (jobId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/clipper/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' }),

  // MCP Connections
  listMcpConnections: () => apiFetch<{ connections: MCPConnectionRecord[] }>('/api/mcp/connections'),

  createMcpConnection: (body: { name: string; clientType: MCPClientType; scopes?: string[] }) =>
    apiFetch<{ connection: MCPConnectionRecord; accessToken: string }>('/api/mcp/connections', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  revokeMcpConnection: (id: string) =>
    apiFetch<{ revoked: boolean }>(`/api/mcp/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
