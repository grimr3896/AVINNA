import { quotaManager } from '../quota-manager.ts';
import { AvinnaAIError, type ImageProviderAdapter, type NormalizedImageRequest, type NormalizedImageResult } from '../types.ts';

export class HuggingFaceProvider implements ImageProviderAdapter {
  readonly id = 'huggingface' as const;

  private getToken(): string | null {
    return process.env.HUGGINGFACE_API_TOKEN?.trim() || null;
  }

  isConfigured(): boolean {
    return this.getToken() !== null;
  }

  async generateImage(request: NormalizedImageRequest): Promise<NormalizedImageResult> {
    const token = this.getToken();
    if (!token) {
      throw new AvinnaAIError(
        'Hugging Face Inference token is not configured. Set HUGGINGFACE_API_TOKEN in server Secrets.',
        { code: 'PROVIDER_NOT_CONFIGURED', providerId: 'huggingface', httpStatus: 503 },
      );
    }

    if (!quotaManager.isQuotaAvailable('huggingface')) {
      throw new AvinnaAIError(
        'Hugging Face free-tier inference quota reached. AVINNA will not switch to paid APIs automatically.',
        { code: 'QUOTA_EXHAUSTED', providerId: 'huggingface', httpStatus: 429, retryAfterSeconds: 3600 },
      );
    }

    const endpoint = `https://router.huggingface.co/hf-inference/models/${request.model.modelIdentifier}`;
    quotaManager.recordRequest('huggingface');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 50_000);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inputs: request.prompt,
          parameters: {
            width: request.width,
            height: request.height,
            ...(request.negativePrompt && request.model.supportsNegativePrompt
              ? { negative_prompt: request.negativePrompt }
              : {}),
          },
        }),
        signal: controller.signal,
      });

      if (response.status === 429 || response.status === 402) {
        quotaManager.markQuotaExhausted('huggingface', 3600, 'Hugging Face free-tier monthly quota reached');
        throw new AvinnaAIError(
          'Hugging Face free-tier inference quota exhausted.',
          { code: 'QUOTA_EXHAUSTED', providerId: 'huggingface', httpStatus: 429, retryAfterSeconds: 3600 },
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new AvinnaAIError(
          'Hugging Face rejected HUGGINGFACE_API_TOKEN.',
          { code: 'INVALID_CREDENTIALS', providerId: 'huggingface', httpStatus: 401 },
        );
      }

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new AvinnaAIError(
          `Hugging Face inference failed (${response.status}): ${text.slice(0, 240)}`,
          { code: 'UPSTREAM_ERROR', providerId: 'huggingface', httpStatus: 502 },
        );
      }

      const contentType = response.headers.get('content-type') || 'image/png';
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength === 0) {
        throw new AvinnaAIError('Hugging Face returned an empty image payload.', {
          code: 'UPSTREAM_ERROR',
          providerId: 'huggingface',
          httpStatus: 502,
        });
      }

      return {
        buffer,
        mimeType: contentType.startsWith('image/') ? contentType.split(';')[0] : 'image/png',
        width: request.width,
        height: request.height,
        seed: request.seed ?? null,
        providerId: 'huggingface',
        modelId: request.model.id,
      };
    } catch (error) {
      if (error instanceof AvinnaAIError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AvinnaAIError('Hugging Face inference timed out.', {
          code: 'PROVIDER_TIMEOUT',
          providerId: 'huggingface',
          httpStatus: 504,
        });
      }
      throw new AvinnaAIError(
        `Hugging Face network error: ${error instanceof Error ? error.message : String(error)}`,
        { code: 'UPSTREAM_ERROR', providerId: 'huggingface', httpStatus: 502 },
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
