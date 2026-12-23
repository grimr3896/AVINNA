import type { NextFunction, Request, Response } from 'express';
import type { MCPConnectionRecord, UserProfile } from '../../shared/types.ts';
import { getStore } from '../db/index.ts';
import { hashToken } from '../security/crypto.ts';

export interface AuthenticatedRequest extends Request {
  authUser?: UserProfile;
  mcpConnection?: MCPConnectionRecord;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  const store = getStore();

  try {
    if (header !== undefined) {
      const normalized = header.trim();
      if (normalized === '' || normalized.toLowerCase() === 'bearer') {
        res.status(401).json({ error: 'Authentication token is empty.', code: 'UNAUTHORIZED' });
        return;
      }

      if (!normalized.startsWith('Bearer ')) {
        res.status(401).json({
          error: 'Authorization header must use Bearer token scheme.',
          code: 'UNSUPPORTED_AUTH_SCHEME',
        });
        return;
      }

      const token = normalized.slice('Bearer '.length).trim();
      if (!token) {
        res.status(401).json({ error: 'Authentication token is empty.', code: 'UNAUTHORIZED' });
        return;
      }

      if (token.startsWith('avinna_mcp_')) {
        const verified = await store.verifyMcpTokenHash(hashToken(token));
        if (!verified) {
          res.status(401).json({ error: 'Invalid or revoked MCP token.', code: 'INVALID_MCP_TOKEN' });
          return;
        }
        req.authUser = verified.user;
        req.mcpConnection = verified.connection;
        next();
        return;
      }

      const user = await store.verifyAccessToken(token);
      if (!user) {
        res.status(401).json({
          error: 'Invalid or expired access token.',
          code: 'INVALID_ACCESS_TOKEN',
        });
        return;
      }
      req.authUser = user;
      next();
      return;
    }

    // Direct studio workspace access without sign-in/signup gate when no Authorization header is sent
    req.authUser = await store.getOrCreateDefaultUser();
    next();
  } catch (error) {
    console.error('Workspace context resolution failed:', error);
    res.status(500).json({
      error: 'Unable to resolve workspace profile.',
      code: 'AUTH_CONTEXT_ERROR',
    });
  }
}

export function requireInteractiveUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (req.mcpConnection) {
    res.status(403).json({
      error: 'MCP connection management endpoints are restricted to interactive studio sessions.',
      code: 'MCP_FORBIDDEN',
    });
    return;
  }
  next();
}

export function requireMcpScope(scope: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.mcpConnection) {
      next();
      return;
    }
    if (!req.mcpConnection.scopes.includes(scope)) {
      res.status(403).json({
        error: `MCP token lacks required scope: ${scope}`,
        code: 'INSUFFICIENT_MCP_SCOPE',
      });
      return;
    }
    next();
  };
}

