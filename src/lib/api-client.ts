import type {
  AIModelDefinition,
  AIProviderStatus,
  AIUsageLogRecord,
  CharacterRecord,
  CharacterReference,
  GenerationRecord,
  MCPClientType,
  MCPConnectionRecord,
  Project,
  ProjectCategory,
  SystemCapabilities,
  UserProfile,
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
  getHealth: () => apiFetch<SystemCapabilities & { status: string; platform: string }>('/api/health'),

  me: () => apiFetch<{ user: UserProfile }>('/api/auth/me'),

  updateProfile: (body: {
    displayName?: string;
    preferences?: Partial<UserProfile['preferences']>;
  }) =>
    apiFetch<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listProjects: () => apiFetch<{ projects: Project[] }>('/api/projects'),

  createProject: (body: { name: string; description: string; category: ProjectCategory }) =>
    apiFetch<{ project: Project }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateProject: (
    id: string,
    body: { name?: string; description?: string; category?: ProjectCategory; status?: 'active' | 'archived' },
  ) =>
    apiFetch<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteProject: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listProviders: () => apiFetch<{ providers: AIProviderStatus[] }>('/api/ai/providers'),
  listModels: () => apiFetch<{ models: AIModelDefinition[] }>('/api/ai/models'),
  listUsage: () => apiFetch<{ logs: AIUsageLogRecord[] }>('/api/ai/usage'),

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
  }) =>
    apiFetch<{ generation: GenerationRecord }>('/api/ai/generate/image', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listGenerations: (params?: { projectId?: string; favoritesOnly?: boolean; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.projectId) qs.set('projectId', params.projectId);
    if (params?.favoritesOnly) qs.set('favoritesOnly', 'true');
    if (params?.search) qs.set('search', params.search);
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

  listCharacters: () => apiFetch<{ characters: CharacterRecord[] }>('/api/characters'),

  createCharacter: (body: {
    projectId?: string | null;
    name: string;
    archetype: string;
    description: string;
    visualTraits: string;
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
    },
  ) =>
    apiFetch<{ character: CharacterRecord }>(`/api/characters/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  uploadCharacterReference: (id: string, body: { imageDataUrl: string; caption: string }) =>
    apiFetch<{ reference: CharacterReference }>(`/api/characters/${encodeURIComponent(id)}/references`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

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

  listMcpConnections: () => apiFetch<{ connections: MCPConnectionRecord[] }>('/api/mcp/connections'),

  createMcpConnection: (body: { name: string; clientType: MCPClientType; scopes?: string[] }) =>
    apiFetch<{ connection: MCPConnectionRecord; accessToken: string }>('/api/mcp/connections', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  revokeMcpConnection: (id: string) =>
    apiFetch<{ revoked: boolean }>(`/api/mcp/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
