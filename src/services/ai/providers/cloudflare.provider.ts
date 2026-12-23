import { quotaManager } from '../quota-manager.ts';
import { AvinnaAIError, type ImageProviderAdapter, type NormalizedImageRequest, type NormalizedImageResult } from '../types.ts';

export class CloudflareWorkersAIProvider implements ImageProviderAdapter {
  readonly id = 'cloudflare' as const;

  private getCredentials(): { accountId: string; apiToken: string } | null {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
    if (!accountId || !apiToken) return null;
    return { accountId, apiToken };
  }

  isConfigured(): boolean {
    return this.getCredentials() !== null;
  }

  async generateImage(request: NormalizedImageRequest): Promise<NormalizedImageResult> {
    const creds = this.getCredentials();
    if (!creds) {
      throw new AvinnaAIError(
        'Cloudflare Workers AI credentials are not configured. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in server Secrets.',
        { code: 'PROVIDER_NOT_CONFIGURED', providerId: 'cloudflare', httpStatus: 503 },
      );
    }

    if (!quotaManager.isQuotaAvailable('cloudflare')) {
      throw new AvinnaAIError(
        'Cloudflare Workers AI free-tier quota is currently exhausted. AVINNA will not switch to paid APIs automatically.',
        {
          code: 'QUOTA_EXHAUSTED',
          providerId: 'cloudflare',
          httpStatus: 429,
          retryAfterSeconds: 3600,
        },
      );
    }

    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
      creds.accountId,
    )}/ai/run/${request.model.modelIdentifier}`;

    const isFlux = request.model.modelIdentifier.includes('flux-1-schnell');
    const bodyPayload: Record<string, unknown> = {
      prompt: request.prompt,
      width: request.width,
      height: request.height,
    };

    if (isFlux) {
      bodyPayload.steps = 4;
      if (request.seed !== undefined) bodyPayload.seed = request.seed;
    } else {
      bodyPayload.num_steps = 20;
      if (request.negativePrompt) bodyPayload.negative_prompt = request.negativePrompt;
      if (request.seed !== undefined) bodyPayload.seed = request.seed;
      if (request.referenceImageBuffer && request.model.supportsImageReference) {
        bodyPayload.image = Array.from(request.referenceImageBuffer.values());
        bodyPayload.strength = 0.65;
      }
    }

    quotaManager.recordRequest('cloudflare');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45_000);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after') || '3600') || 3600;
        quotaManager.markQuotaExhausted('cloudflare', retryAfter, 'Cloudflare Workers AI daily free Neurons limit reached');
        throw new AvinnaAIError(
          'Cloudflare Workers AI free-tier daily quota reached. Returning quota-exhausted response instead of switching to paid usage.',
          { code: 'QUOTA_EXHAUSTED', providerId: 'cloudflare', httpStatus: 429, retryAfterSeconds: retryAfter },
        );
      }

      if (response.status === 401 || response.status === 403) {
        throw new AvinnaAIError(
          'Cloudflare Workers AI rejected the configured credentials. Verify CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.',
          { code: 'INVALID_CREDENTIALS', providerId: 'cloudflare', httpStatus: 401 },
        );
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new AvinnaAIError(
          `Cloudflare Workers AI returned HTTP ${response.status}: ${errText.slice(0, 240)}`,
          { code: 'UPSTREAM_ERROR', providerId: 'cloudflare', httpStatus: 502 },
        );
      }

      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('application/json')) {
        const json = (await response.json()) as {
          success?: boolean;
          errors?: Array<{ message?: string }>;
          result?: { image?: string };
        };
        if (json.success === false || !json.result?.image) {
          const msg = json.errors?.[0]?.message || 'Cloudflare returned JSON without an image payload.';
          throw new AvinnaAIError(msg, { code: 'UPSTREAM_ERROR', providerId: 'cloudflare', httpStatus: 502 });
        }
        const buffer = Buffer.from(json.result.image, 'base64');
        return {
          buffer,
          mimeType: 'image/jpeg',
          width: request.width,
          height: request.height,
          seed: request.seed ?? null,
          providerId: 'cloudflare',
          modelId: request.model.id,
        };
      }

      const arrayBuf = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.byteLength === 0) {
        throw new AvinnaAIError('Cloudflare Workers AI returned an empty image stream.', {
          code: 'UPSTREAM_ERROR',
          providerId: 'cloudflare',
          httpStatus: 502,
        });
      }

      return {
        buffer,
        mimeType: contentType.startsWith('image/') ? contentType.split(';')[0] : 'image/png',
        width: request.width,
        height: request.height,
        seed: request.seed ?? null,
        providerId: 'cloudflare',
        modelId: request.model.id,
      };
    } catch (error) {
      if (error instanceof AvinnaAIError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AvinnaAIError('Cloudflare Workers AI request timed out after 45 seconds.', {
          code: 'PROVIDER_TIMEOUT',
          providerId: 'cloudflare',
          httpStatus: 504,
        });
      }
      throw new AvinnaAIError(
        `Cloudflare Workers AI network failure: ${error instanceof Error ? error.message : String(error)}`,
        { code: 'UPSTREAM_ERROR', providerId: 'cloudflare', httpStatus: 502 },
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
