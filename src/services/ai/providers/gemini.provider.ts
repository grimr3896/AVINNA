import { GoogleGenAI } from '@google/genai';
import { quotaManager } from '../quota-manager.ts';
import { AvinnaAIError } from '../types.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AvinnaAIError(
      'Google Gemini is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
      { code: 'PROVIDER_NOT_CONFIGURED', providerId: 'gemini', httpStatus: 503 },
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function handleGeminiError(error: unknown): never {
  if (error instanceof AvinnaAIError) throw error;
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    quotaManager.markQuotaExhausted('gemini', 900, 'Gemini free-tier quota reached');
    throw new AvinnaAIError(
      'Gemini free-tier quota reached. AVINNA will not switch to paid tiers automatically. Please wait for the quota window to reset.',
      { code: 'QUOTA_EXHAUSTED', providerId: 'gemini', httpStatus: 429, retryAfterSeconds: 900 },
    );
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('401') || lower.includes('403')) {
    throw new AvinnaAIError(
      'Gemini API key was rejected. Verify GEMINI_API_KEY in Settings > Secrets.',
      { code: 'INVALID_CREDENTIALS', providerId: 'gemini', httpStatus: 401 },
    );
  }
  throw new AvinnaAIError(`Gemini request failed: ${message}`, {
    code: 'UPSTREAM_ERROR',
    providerId: 'gemini',
    httpStatus: 502,
  });
}

export async function enhanceCreativePrompt(params: {
  prompt: string;
  styleDirection?: string;
  aspectRatio?: string;
  modelIdentifier?: string;
}): Promise<{
  enhancedPrompt: string;
  negativePromptSuggestion: string;
  creativeNotes: string;
  modelUsed: string;
}> {
  if (!quotaManager.isQuotaAvailable('gemini')) {
    throw new AvinnaAIError(
      'Gemini free-tier quota is currently exhausted. Please wait for reset before enhancing prompts.',
      { code: 'QUOTA_EXHAUSTED', providerId: 'gemini', httpStatus: 429 },
    );
  }

  const ai = getGeminiClient();
  const model = params.modelIdentifier || 'gemini-helium';
  quotaManager.recordRequest('gemini');

  try {
    const interaction = await ai.interactions.create({
      model,
      system_instruction:
        'You are AVINNA Prompt Architect, an expert cinematographer and art director. ' +
        'Transform concise creative prompts into richly detailed, production-ready diffusion prompts ' +
        'specifying lighting, composition, lens optics, materials, and atmosphere while strictly preserving the user’s core intent. ' +
        'Keep the enhanced prompt clear and under 120 words. Provide a concise negative prompt to avoid artifacts.',
      input:
        `Original prompt: "${params.prompt}"\n` +
        (params.styleDirection ? `Style direction: "${params.styleDirection}"\n` : '') +
        (params.aspectRatio ? `Target aspect ratio: ${params.aspectRatio}\n` : ''),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            enhancedPrompt: { type: 'string', description: 'Refined production-ready prompt.' },
            negativePromptSuggestion: { type: 'string', description: 'Comma-separated negative prompt exclusions.' },
            creativeNotes: { type: 'string', description: 'Brief 1-sentence rationale of lighting/composition choices.' },
          },
          required: ['enhancedPrompt', 'negativePromptSuggestion', 'creativeNotes'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      enhancedPrompt?: string;
      negativePromptSuggestion?: string;
      creativeNotes?: string;
    };

    return {
      enhancedPrompt: parsed.enhancedPrompt?.trim() || params.prompt,
      negativePromptSuggestion:
        parsed.negativePromptSuggestion?.trim() || 'blurry, low resolution, deformed anatomy, watermark, text overlay',
      creativeNotes: parsed.creativeNotes?.trim() || 'Refined lighting, framing, and surface detail.',
      modelUsed: model,
    };
  } catch (error) {
    handleGeminiError(error);
  }
}

export async function describeReferenceImage(params: {
  base64Data: string;
  mimeType: string;
  goal?: string;
}): Promise<{ description: string; visualTraits: string; modelUsed: string }> {
  if (!quotaManager.isQuotaAvailable('gemini')) {
    throw new AvinnaAIError(
      'Gemini free-tier quota is currently exhausted. Please wait for reset before analyzing images.',
      { code: 'QUOTA_EXHAUSTED', providerId: 'gemini', httpStatus: 429 },
    );
  }
  const ai = getGeminiClient();
  const model = 'gemini-helium';
  quotaManager.recordRequest('gemini');

  try {
    const interaction = await ai.interactions.create({
      model,
      system_instruction:
        'Analyze this reference image for creative direction. Summarize its subject, lighting, palette, composition, and tactile details cleanly.',
      input: [
        {
          type: 'image',
          mime_type: params.mimeType,
          data: params.base64Data,
        },
        {
          type: 'text',
          text: params.goal || 'Describe this reference image and extract concise visual traits for prompt reuse.',
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            description: { type: 'string' },
            visualTraits: { type: 'string' },
          },
          required: ['description', 'visualTraits'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      description?: string;
      visualTraits?: string;
    };

    return {
      description: parsed.description?.trim() || '',
      visualTraits: parsed.visualTraits?.trim() || '',
      modelUsed: model,
    };
  } catch (error) {
    handleGeminiError(error);
  }
}

export async function generateCharacterConcept(params: {
  concept: string;
  archetype?: string;
}): Promise<{ name: string; archetype: string; description: string; visualTraits: string; modelUsed: string }> {
  if (!quotaManager.isQuotaAvailable('gemini')) {
    throw new AvinnaAIError(
      'Gemini free-tier quota is currently exhausted. Please wait for reset before drafting character concepts.',
      { code: 'QUOTA_EXHAUSTED', providerId: 'gemini', httpStatus: 429 },
    );
  }
  const ai = getGeminiClient();
  const model = 'gemini-helium';
  quotaManager.recordRequest('gemini');

  try {
    const interaction = await ai.interactions.create({
      model,
      system_instruction:
        'You are AVINNA Character Architect. Create grounded, production-usable character profiles with distinct silhouettes, wardrobe materials, and visual traits suitable for visual production.',
      input: `Concept: ${params.concept}\n${params.archetype ? `Archetype hint: ${params.archetype}` : ''}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            archetype: { type: 'string' },
            description: { type: 'string' },
            visualTraits: { type: 'string' },
          },
          required: ['name', 'archetype', 'description', 'visualTraits'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      name?: string;
      archetype?: string;
      description?: string;
      visualTraits?: string;
    };

    return {
      name: parsed.name?.trim() || 'Untitled Character',
      archetype: parsed.archetype?.trim() || params.archetype || 'Original',
      description: parsed.description?.trim() || '',
      visualTraits: parsed.visualTraits?.trim() || '',
      modelUsed: model,
    };
  } catch (error) {
    handleGeminiError(error);
  }
}

export async function generateCreativeBrief(params: {
  mode: 'video_script' | 'ad_campaign' | 'short_film_storyboard';
  brief: string;
  format?: string;
}): Promise<{ title: string; summary: string; sections: Array<{ heading: string; content: string }>; modelUsed: string }> {
  if (!quotaManager.isQuotaAvailable('gemini')) {
    throw new AvinnaAIError(
      'Gemini free-tier quota is currently exhausted. Please wait for reset before generating creative briefs.',
      { code: 'QUOTA_EXHAUSTED', providerId: 'gemini', httpStatus: 429 },
    );
  }
  const ai = getGeminiClient();
  const model = 'gemini-helium';
  quotaManager.recordRequest('gemini');

  const roleMap: Record<typeof params.mode, string> = {
    video_script: 'Write a concise production shotlist and visual script with camera movement and pacing notes.',
    ad_campaign: 'Write an advertising creative brief including hook, visual frames, product framing, and voiceover copy.',
    short_film_storyboard: 'Break this story idea into a structured 4-scene short film treatment with visual beats and audio notes.',
  };

  try {
    const interaction = await ai.interactions.create({
      model,
      system_instruction: `You are AVINNA Creative Director. ${roleMap[params.mode]}`,
      input: `Brief: ${params.brief}\n${params.format ? `Format: ${params.format}` : ''}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            sections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  heading: { type: 'string' },
                  content: { type: 'string' },
                },
                required: ['heading', 'content'],
              },
            },
          },
          required: ['title', 'summary', 'sections'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      title?: string;
      summary?: string;
      sections?: Array<{ heading: string; content: string }>;
    };

    return {
      title: parsed.title?.trim() || 'Creative Treatment',
      summary: parsed.summary?.trim() || '',
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      modelUsed: model,
    };
  } catch (error) {
    handleGeminiError(error);
  }
}
