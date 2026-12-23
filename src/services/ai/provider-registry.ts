import type { AIProviderConfigRecord, AIProviderStatus, ProviderSlug } from '../../shared/types.ts';
import { REGISTERED_MODELS } from './model-registry.ts';
import { quotaManager } from './quota-manager.ts';

export interface ProviderConfigDescriptor {
  id: ProviderSlug;
  name: string;
  category: AIProviderStatus['category'];
  isEnabled: boolean;
  isFreeTier: boolean;
  priority: number;
  isConfigured: () => boolean;
  planned?: boolean;
  unconfiguredNote: string;
  readyNote: string;
}

const PROVIDERS: ProviderConfigDescriptor[] = [
  {
    id: 'cloudflare',
    name: 'Cloudflare Workers AI',
    category: 'image',
    isEnabled: true,
    isFreeTier: true,
    priority: 1,
    isConfigured: () =>
      Boolean(process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim()),
    unconfiguredNote: 'Unconfigured. Set server-side credentials in deployment secrets when enabling Workers AI.',
    readyNote: 'Configured for free-tier Workers AI image generation.',
  },
  {
    id: 'huggingface',
    name: 'Hugging Face Inference',
    category: 'image',
    isEnabled: true,
    isFreeTier: true,
    priority: 2,
    isConfigured: () => Boolean(process.env.HUGGINGFACE_API_TOKEN?.trim()),
    unconfiguredNote: 'Unconfigured. Set server-side inference token in deployment secrets when enabling Hugging Face.',
    readyNote: 'Configured for free-tier Serverless Inference.',
  },
  {
    id: 'gemini',
    name: 'Google Gemini API',
    category: 'text',
    isEnabled: true,
    isFreeTier: true,
    priority: 1,
    isConfigured: () => Boolean(process.env.GEMINI_API_KEY?.trim()),
    unconfiguredNote: 'Unconfigured. Set GEMINI_API_KEY in server secrets for prompt enhancement and creative intelligence.',
    readyNote: 'Active for prompt enhancement, image analysis, character concepts, and storyboards.',
  },
  {
    id: 'video_planned',
    name: 'Modular Video Provider Adapter',
    category: 'video',
    isEnabled: false,
    isFreeTier: true,
    priority: 99,
    planned: true,
    isConfigured: () => false,
    unconfiguredNote: 'Unconfigured video adapter slot. Connect an external video generation provider to execute renders.',
    readyNote: 'Ready.',
  },
];

export function getProviderStatuses(customConfigs: AIProviderConfigRecord[] = []): AIProviderStatus[] {
  const builtin = PROVIDERS.map((provider) => {
    const configured = provider.isConfigured();
    const quotaOk = quotaManager.isQuotaAvailable(provider.id);
    const resetAt = quotaManager.getResetIso(provider.id);
    const modelsCount = REGISTERED_MODELS.filter((m) => m.providerId === provider.id).length;

    let status: AIProviderStatus['status'];
    let statusNote: string;

    if (provider.planned) {
      status = 'planned';
      statusNote = provider.unconfiguredNote;
    } else if (!configured) {
      status = 'unconfigured';
      statusNote = provider.unconfiguredNote;
    } else if (!quotaOk) {
      status = 'quota_exhausted';
      statusNote = 'Free-tier quota exhausted. Waiting for quota window reset.';
    } else {
      status = 'ready';
      statusNote = provider.readyNote;
    }

    return {
      id: provider.id,
      name: provider.name,
      category: provider.category,
      isEnabled: provider.isEnabled,
      isConfigured: configured,
      isFreeTier: provider.isFreeTier,
      priority: provider.priority,
      status,
      statusNote,
      quotaResetAt: resetAt,
      modelsCount,
      isCustom: false,
    };
  });

  const builtinIds = new Set(builtin.map((b) => b.id));
  const customStatuses: AIProviderStatus[] = customConfigs
    .filter((c) => !builtinIds.has(c.id))
    .map((cfg) => ({
      id: cfg.id,
      name: cfg.name,
      category: cfg.category,
      isEnabled: cfg.isEnabled,
      isConfigured: false,
      isFreeTier: cfg.isFreeTier,
      priority: cfg.priority,
      baseUrl: cfg.baseUrl,
      status: cfg.isEnabled ? 'unconfigured' : 'disabled',
      statusNote: cfg.isEnabled
        ? 'Custom provider registered without server-side API credentials. Add adapter & server secret to activate.'
        : 'Disabled in provider registry.',
      quotaResetAt: null,
      modelsCount: 0,
      isCustom: true,
    }));

  return [...builtin, ...customStatuses];
}

export function getProviderAvailabilityMap(customConfigs: AIProviderConfigRecord[] = []): Record<ProviderSlug, boolean> {
  const statuses = getProviderStatuses(customConfigs);
  return statuses.reduce(
    (acc, item) => {
      acc[item.id] = item.status === 'ready';
      return acc;
    },
    {} as Record<ProviderSlug, boolean>,
  );
}
