import type { AIModelDefinition, ProviderSlug } from '../../shared/types.ts';

export const REGISTERED_MODELS: Omit<AIModelDefinition, 'isAvailable'>[] = [
  // Cloudflare Workers AI (Initial Free-Tier Image Generation Provider)
  {
    id: 'cf-flux-1-schnell',
    providerId: 'cloudflare',
    modelIdentifier: '@cf/black-forest-labs/flux-1-schnell',
    displayName: 'FLUX.1 Schnell (Workers AI)',
    modality: 'image',
    supportsImageReference: false,
    supportsNegativePrompt: false,
    supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    supportedResolutions: ['1024x1024', '1280x720', '720x1280', '1152x896', '896x1152'],
    isFreeTier: true,
    isActive: true,
    description: 'Fast 4-step rectified flow text-to-image model hosted on Cloudflare Workers AI free tier.',
  },
  {
    id: 'cf-sdxl-base-1.0',
    providerId: 'cloudflare',
    modelIdentifier: '@cf/stabilityai/stable-diffusion-xl-base-1.0',
    displayName: 'Stable Diffusion XL 1.0 (Workers AI)',
    modality: 'image',
    supportsImageReference: true,
    supportsNegativePrompt: true,
    supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    supportedResolutions: ['1024x1024', '1152x896', '896x1152', '1216x832', '832x1216'],
    isFreeTier: true,
    isActive: true,
    description: 'High-detail diffusion model supporting negative prompts and reference image conditioning.',
  },
  {
    id: 'cf-sdxl-lightning',
    providerId: 'cloudflare',
    modelIdentifier: '@cf/bytedance/stable-diffusion-xl-lightning',
    displayName: 'SDXL Lightning (Workers AI)',
    modality: 'image',
    supportsImageReference: false,
    supportsNegativePrompt: true,
    supportedAspectRatios: ['1:1', '4:3', '3:4'],
    supportedResolutions: ['1024x1024', '1152x896', '896x1152'],
    isFreeTier: true,
    isActive: true,
    description: 'Distilled rapid SDXL generator with negative prompt guidance.',
  },

  // Hugging Face Inference (Alternative Free-Tier Image Provider)
  {
    id: 'hf-flux-1-schnell',
    providerId: 'huggingface',
    modelIdentifier: 'black-forest-labs/FLUX.1-schnell',
    displayName: 'FLUX.1 Schnell (Hugging Face)',
    modality: 'image',
    supportsImageReference: false,
    supportsNegativePrompt: false,
    supportedAspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4'],
    supportedResolutions: ['1024x1024', '1280x720', '720x1280', '1152x896', '896x1152'],
    isFreeTier: true,
    isActive: true,
    description: 'Alternative open-weights FLUX.1 Schnell endpoint via Hugging Face Serverless Inference.',
  },
  {
    id: 'hf-sdxl-base-1.0',
    providerId: 'huggingface',
    modelIdentifier: 'stabilityai/stable-diffusion-xl-base-1.0',
    displayName: 'Stable Diffusion XL 1.0 (Hugging Face)',
    modality: 'image',
    supportsImageReference: false,
    supportsNegativePrompt: true,
    supportedAspectRatios: ['1:1', '16:9', '4:3', '3:4'],
    supportedResolutions: ['1024x1024', '1152x896', '896x1152'],
    isFreeTier: true,
    isActive: true,
    description: 'Alternative SDXL 1.0 open-weights inference via Hugging Face free tier.',
  },

  // Google Gemini (Free-Tier Creative Intelligence & Text/Multimodal Assistance)
  {
    id: 'gemini-helium',
    providerId: 'gemini',
    modelIdentifier: 'gemini-helium',
    displayName: 'Gemini Helium (Creative Intelligence)',
    modality: 'text',
    supportsImageReference: true,
    supportsNegativePrompt: false,
    supportedAspectRatios: [],
    supportedResolutions: [],
    isFreeTier: true,
    isActive: true,
    description: 'Primary Gemini model for prompt enhancement, image analysis, character bios, and storyboards.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    providerId: 'gemini',
    modelIdentifier: 'gemini-3.5-flash-lite',
    displayName: 'Gemini Flash Lite',
    modality: 'text',
    supportsImageReference: true,
    supportsNegativePrompt: false,
    supportedAspectRatios: [],
    supportedResolutions: [],
    isFreeTier: true,
    isActive: true,
    description: 'Ultra-low-latency Gemini text engine for rapid prompt variations and creative tagging.',
  },

  // Future Video Provider Placeholder (Honest Planned Status)
  {
    id: 'video-pipeline-planned',
    providerId: 'video_planned',
    modelIdentifier: 'open-video-adapter-planned',
    displayName: 'Open-Source Video Pipeline (Planned)',
    modality: 'video',
    supportsImageReference: true,
    supportsNegativePrompt: true,
    supportedAspectRatios: ['16:9', '9:16', '1:1'],
    supportedResolutions: ['1280x720', '720x1280'],
    isFreeTier: true,
    isActive: false,
    description: 'Reserved video provider adapter slot for Phase 2 open-source text-to-video and image-to-video.',
  },
];

export function getRegisteredModels(providerAvailability: Record<ProviderSlug, boolean>): AIModelDefinition[] {
  return REGISTERED_MODELS.map((model) => ({
    ...model,
    isAvailable: model.isActive && Boolean(providerAvailability[model.providerId]),
  }));
}

export function findModelById(modelId: string): Omit<AIModelDefinition, 'isAvailable'> | undefined {
  return REGISTERED_MODELS.find((m) => m.id === modelId);
}
