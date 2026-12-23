import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from './auth.ts';

interface IdempotencyEntry {
  status: 'in_flight' | 'completed';
  httpStatus?: number;
  body?: unknown;
  expiresAt: number;
}

const idempotencyCache = new Map<string, IdempotencyEntry>();
const DEFAULT_TTL_MS = 5 * 60_000;

export function clearIdempotencyCacheForTesting(): void {
  idempotencyCache.clear();
}

export function idempotencyGuard() {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const rawKey = req.header('Idempotency-Key')?.trim();
    if (!rawKey) {
      next();
      return;
    }

    if (rawKey.length > 128) {
      res.status(400).json({
        error: 'Idempotency-Key header exceeds 128 characters.',
        code: 'INVALID_IDEMPOTENCY_KEY',
      });
      return;
    }

    const now = Date.now();
    if (idempotencyCache.size > 2000) {
      for (const [k, v] of idempotencyCache.entries()) {
        if (now >= v.expiresAt) idempotencyCache.delete(k);
      }
    }

    const userId = req.authUser?.id || 'anonymous';
    const cacheKey = `${userId}:${req.method}:${req.baseUrl}${req.path}:${rawKey}`;
    const existing = idempotencyCache.get(cacheKey);

    if (existing && now < existing.expiresAt) {
      if (existing.status === 'in_flight') {
        res.status(409).json({
          error: 'An identical request with this Idempotency-Key is already in progress.',
          code: 'DUPLICATE_REQUEST_IN_FLIGHT',
        });
        return;
      }

      res.setHeader('X-Idempotent-Replay', 'true');
      res.status(existing.httpStatus ?? 200).json(existing.body);
      return;
    }

    idempotencyCache.set(cacheKey, {
      status: 'in_flight',
      expiresAt: now + 60_000,
    });

    const originalJson = res.json.bind(res);
    res.json = ((payload: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        idempotencyCache.set(cacheKey, {
          status: 'completed',
          httpStatus: res.statusCode,
          body: payload,
          expiresAt: Date.now() + DEFAULT_TTL_MS,
        });
      } else {
        idempotencyCache.delete(cacheKey);
      }
      return originalJson(payload);
    }) as typeof res.json;

    res.on('close', () => {
      const current = idempotencyCache.get(cacheKey);
      if (current?.status === 'in_flight') {
        idempotencyCache.delete(cacheKey);
      }
    });

    next();
  };
}
