import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

dotenv.config();

const MCP_PORT = Number(process.env.MCP_PORT || 3100);
const RAW_AVINNA_URL = (process.env.AVINNA_API_URL || 'http://localhost:3000').replace(/\/$/, '');
try {
  const parsedApiUrl = new URL(RAW_AVINNA_URL);
  if (parsedApiUrl.protocol !== 'http:' && parsedApiUrl.protocol !== 'https:') {
    throw new Error('AVINNA_API_URL must use http:// or https://');
  }
} catch (error) {
  console.error('[avinna-mcp] Invalid AVINNA_API_URL:', error instanceof Error ? error.message : String(error));
  process.exit(1);
}
const AVINNA_API_URL = RAW_AVINNA_URL;

const ALLOWED_ORIGINS = (process.env.MCP_ALLOWED_ORIGINS || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

interface RateBucket {
  count: number;
  resetAt: number;
}
const mcpRateBuckets = new Map<string, RateBucket>();

function checkMcpRateLimit(clientKey: string, maxPerMinute = 60): boolean {
  const now = Date.now();
  const existing = mcpRateBuckets.get(clientKey);
  if (!existing || now >= existing.resetAt) {
    mcpRateBuckets.set(clientKey, { count: 1, resetAt: now + 60_000 });
    if (mcpRateBuckets.size > 5000) {
      for (const [k, v] of mcpRateBuckets.entries()) {
        if (now >= v.resetAt) mcpRateBuckets.delete(k);
      }
    }
    return true;
  }
  if (existing.count >= maxPerMinute) return false;
  existing.count += 1;
  return true;
}

async function callAvinnaApi<T>(
  token: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);

  try {
    const response = await fetch(`${AVINNA_API_URL}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as T & { error?: string; code?: string };
    if (!response.ok) {
      throw new Error(data.error || `Avinna API HTTP ${response.status}`);
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function createAvinnaMcpServer(bearerToken: string): McpServer {
  const server = new McpServer({
    name: 'avinna-mcp',
    version: '1.1.0',
  });

  server.registerTool(
    'avinna_status',
    {
      title: 'AVINNA Platform Status',
      description: 'Verify authenticated connectivity to AVINNA and inspect storage, auth, FFmpeg, and provider readiness.',
      inputSchema: {},
    },
    async () => {
      try {
        const [health, me] = await Promise.all([
          callAvinnaApi<Record<string, unknown>>(bearerToken, '/api/health'),
          callAvinnaApi<{ user: { id: string; email: string; displayName: string } }>(
            bearerToken,
            '/api/auth/me',
          ),
        ]);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ connected: true, user: me.user, platform: health }, null, 2),
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Status check failed.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List Projects',
      description: 'List all AVINNA creative projects owned by the authenticated user.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi<{ projects: unknown[] }>(bearerToken, '/api/projects');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list projects.' }],
        };
      }
    },
  );

  server.registerTool(
    'create_project',
    {
      title: 'Create Project',
      description: 'Create a new creative project workspace in AVINNA.',
      inputSchema: {
        name: z.string().min(1).max(140).describe('Project name'),
        description: z.string().max(1000).optional().describe('Optional project description'),
        category: z
          .enum(['general', 'image', 'character', 'video', 'advertising', 'short_film'])
          .optional()
          .describe('Project category'),
      },
    },
    async ({ name, description, category }) => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/projects', {
          method: 'POST',
          body: { name, description: description ?? '', category: category ?? 'general' },
        });
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to create project.' }],
        };
      }
    },
  );

  server.registerTool(
    'update_project',
    {
      title: 'Update Project',
      description: 'Update an existing creative project metadata, tags, notes, or archive status.',
      inputSchema: {
        projectId: z.string().uuid().describe('Project UUID'),
        name: z.string().min(1).max(140).optional().describe('Updated project name'),
        description: z.string().max(1000).optional().describe('Updated project description'),
        status: z.enum(['active', 'archived']).optional().describe('Project status'),
        notes: z.string().max(4000).optional().describe('Project production notes'),
      },
    },
    async ({ projectId, ...patch }) => {
      try {
        const data = await callAvinnaApi(bearerToken, `/api/projects/${encodeURIComponent(projectId)}`, {
          method: 'PATCH',
          body: patch,
        });
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to update project.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_generations',
    {
      title: 'List Generations',
      description: 'List recent AI media generations owned by the authenticated user.',
      inputSchema: {
        projectId: z.string().uuid().optional().describe('Filter by project UUID'),
        favoritesOnly: z.boolean().optional().describe('Return only favorited generations'),
        search: z.string().max(200).optional().describe('Filter by prompt substring'),
      },
    },
    async ({ projectId, favoritesOnly, search }) => {
      try {
        const params = new URLSearchParams();
        if (projectId) params.set('projectId', projectId);
        if (favoritesOnly) params.set('favoritesOnly', 'true');
        if (search) params.set('search', search);
        const query = params.toString();
        const data = await callAvinnaApi(bearerToken, `/api/generations${query ? `?${query}` : ''}`);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list generations.' }],
        };
      }
    },
  );

  server.registerTool(
    'get_asset_details',
    {
      title: 'Get Asset Details',
      description: 'Retrieve full metadata, prompt, Character Lock snapshot, and asset references for a generation.',
      inputSchema: {
        generationId: z.string().uuid().describe('Generation UUID'),
      },
    },
    async ({ generationId }) => {
      try {
        const data = await callAvinnaApi(bearerToken, `/api/generations/${encodeURIComponent(generationId)}`);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to get asset details.' }],
        };
      }
    },
  );

  server.registerTool(
    'generate_image',
    {
      title: 'Generate Image',
      description: 'Submit an image generation request through the Avinna AI Router with optional Character Lock & libraries.',
      inputSchema: {
        prompt: z.string().min(2).max(3500).describe('Visual generation prompt'),
        negativePrompt: z.string().max(1500).optional().describe('Optional negative prompt exclusions'),
        aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional().describe('Output aspect ratio'),
        resolution: z.string().max(24).optional().describe('Resolution such as 1024x1024 or 1280x720'),
        modelId: z.string().max(120).optional().describe('Optional registered model ID from get_available_models'),
        projectId: z.string().uuid().optional().describe('Optional project UUID'),
        characterId: z.string().uuid().optional().describe('Optional Character ID for Character DNA Lock'),
        characterLock: z.boolean().optional().describe('Apply immutable Character DNA Lock'),
      },
    },
    async (args) => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/ai/generate/image', {
          method: 'POST',
          body: args,
        });
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Image generation failed.' }],
        };
      }
    },
  );

  server.registerTool(
    'get_generation_status',
    {
      title: 'Get Generation Status',
      description: 'Inspect job execution status and persisted asset metadata for a generation ID.',
      inputSchema: {
        generationId: z.string().uuid().describe('Generation UUID'),
      },
    },
    async ({ generationId }) => {
      try {
        const data = await callAvinnaApi(bearerToken, `/api/ai/jobs/${encodeURIComponent(generationId)}`);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to fetch status.' }],
        };
      }
    },
  );

  server.registerTool(
    'get_available_models',
    {
      title: 'Get Available Models',
      description: 'Retrieve registered AI models and their live availability across AVINNA providers.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/ai/models');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to load models.' }],
        };
      }
    },
  );

  server.registerTool(
    'get_provider_status',
    {
      title: 'Get Provider Status',
      description: 'Inspect live free-tier readiness and quota availability for AVINNA AI providers.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/ai/providers');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to load providers.' }],
        };
      }
    },
  );

  server.registerTool(
    'enhance_prompt',
    {
      title: 'Enhance Prompt',
      description: 'Refine a creative prompt using Google Gemini free-tier intelligence.',
      inputSchema: {
        prompt: z.string().min(2).max(2000).describe('Base prompt to refine'),
        styleDirection: z.string().max(300).optional().describe('Optional art direction note'),
        aspectRatio: z.string().max(20).optional().describe('Target aspect ratio'),
      },
    },
    async (args) => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/ai/enhance-prompt', {
          method: 'POST',
          body: args,
        });
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Prompt enhancement failed.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_characters',
    {
      title: 'List Characters',
      description: 'List character foundations, DNA profiles, and reference assets owned by the authenticated user.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/characters');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list characters.' }],
        };
      }
    },
  );

  server.registerTool(
    'get_character_details',
    {
      title: 'Get Character Details',
      description: 'Retrieve structured Character DNA, history, and categorized reference images for a character UUID.',
      inputSchema: {
        characterId: z.string().uuid().describe('Character UUID'),
      },
    },
    async ({ characterId }) => {
      try {
        const data = await callAvinnaApi(bearerToken, `/api/characters/${encodeURIComponent(characterId)}`);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to get character.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_outfits',
    {
      title: 'List Outfits',
      description: 'List wardrobe items from the AVINNA Outfit Library.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/outfits');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list outfits.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_locations',
    {
      title: 'List Locations',
      description: 'List environments and lighting sets from the AVINNA Location Library.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/locations');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list locations.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_poses',
    {
      title: 'List Poses',
      description: 'List poses and camera framing presets from the AVINNA Pose Library.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/poses');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list poses.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_video_jobs',
    {
      title: 'List Video Jobs',
      description: 'List Video Studio generation jobs and readiness state.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/video/jobs');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list video jobs.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_ad_campaigns',
    {
      title: 'List Ad Campaigns',
      description: 'List Advertising Studio campaigns and brief plans.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/advertising/campaigns');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list campaigns.' }],
        };
      }
    },
  );

  server.registerTool(
    'list_film_projects',
    {
      title: 'List Short Film Projects',
      description: 'List Short Film Studio scripts, scenes, shots, and assembly states.',
      inputSchema: {},
    },
    async () => {
      try {
        const data = await callAvinnaApi(bearerToken, '/api/films');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Failed to list films.' }],
        };
      }
    },
  );

  return server;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

app.get('/health', (_req, res) => {
  res.json({
    service: 'avinna-mcp-server',
    transport: 'streamable-http',
    status: 'ok',
  });
});

app.all('/mcp', async (req: Request, res: Response) => {
  const originHeader = req.headers.origin;
  if (originHeader && ALLOWED_ORIGINS.length > 0) {
    if (!ALLOWED_ORIGINS.includes(originHeader)) {
      res.status(403).json({
        jsonrpc: '2.0',
        error: { code: -32003, message: 'Forbidden: Origin not in MCP_ALLOWED_ORIGINS.' },
        id: null,
      });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', originHeader);
    res.setHeader('Vary', 'Origin');
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Bearer token required.' },
      id: null,
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Empty Bearer token.' },
      id: null,
    });
    return;
  }

  const rateKey = `${req.ip || 'unknown'}:${token.slice(0, 16)}`;
  if (!checkMcpRateLimit(rateKey)) {
    res.status(429).json({
      jsonrpc: '2.0',
      error: { code: -32002, message: 'Rate limit exceeded for MCP endpoint.' },
      id: null,
    });
    return;
  }

  console.log(`[avinna-mcp] ${req.method} /mcp`);

  const server = createAvinnaMcpServer(token);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error('[avinna-mcp] Request error:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP transport error.' },
        id: null,
      });
    }
  }
});

app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      jsonrpc: '2.0',
      error: { code: -32700, message: 'Parse error: invalid JSON payload.' },
      id: null,
    });
    return;
  }
  res.status(500).json({
    jsonrpc: '2.0',
    error: { code: -32603, message: 'Internal MCP server error.' },
    id: null,
  });
});

app.listen(MCP_PORT, '0.0.0.0', () => {
  console.log(`AVINNA MCP server listening on http://0.0.0.0:${MCP_PORT}/mcp -> ${AVINNA_API_URL}`);
});
