export interface AvinnaConfigReport {
  port: number;
  isProduction: boolean;
  appUrl: string;
  mcpPort: number;
  mcpEndpointUrl: string;
  defaultImageProvider: string | null;
  defaultTextProvider: string | null;
  providerTimeoutMs: number;
  supabaseConfigured: boolean;
  configurationWarnings: string[];
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getServerConfigReport(): AvinnaConfigReport {
  const warnings: string[] = [];

  const rawPort = process.env.PORT?.trim();
  const parsedPort = rawPort ? Number(rawPort) : 3000;
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000;
  if (rawPort && port !== parsedPort) {
    warnings.push('PORT is invalid; falling back to default port 3000.');
  }

  const rawMcpPort = process.env.MCP_PORT?.trim();
  const parsedMcpPort = rawMcpPort ? Number(rawMcpPort) : 3100;
  const mcpPort =
    Number.isInteger(parsedMcpPort) && parsedMcpPort > 0 && parsedMcpPort <= 65535
      ? parsedMcpPort
      : 3100;
  if (rawMcpPort && mcpPort !== parsedMcpPort) {
    warnings.push('MCP_PORT is invalid; falling back to default port 3100.');
  }

  const isProduction = process.env.NODE_ENV === 'production';

  const rawAppUrl = process.env.APP_URL?.trim();
  const appUrl = (rawAppUrl && isValidHttpUrl(rawAppUrl) ? rawAppUrl : `http://localhost:${port}`).replace(/\/$/, '');
  if (rawAppUrl && rawAppUrl !== 'MY_APP_URL' && !isValidHttpUrl(rawAppUrl)) {
    warnings.push('APP_URL is not a valid http(s) URL; falling back to localhost URL.');
  }

  const rawMcpPublicUrl = process.env.MCP_PUBLIC_URL?.trim();
  let mcpEndpointUrl = `${appUrl.replace(/:\d+$/, '')}:${mcpPort}/mcp`;
  if (rawMcpPublicUrl) {
    if (isValidHttpUrl(rawMcpPublicUrl)) {
      mcpEndpointUrl = rawMcpPublicUrl;
    } else {
      warnings.push('MCP_PUBLIC_URL is not a valid http(s) URL; using derived MCP endpoint.');
    }
  }

  const rawTimeout = process.env.AI_PROVIDER_TIMEOUT_MS?.trim();
  const parsedTimeout = rawTimeout ? Number(rawTimeout) : 45_000;
  const providerTimeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout >= 5_000 && parsedTimeout <= 120_000
      ? Math.round(parsedTimeout)
      : 45_000;

  const supabaseUrl = process.env.SUPABASE_URL?.trim() || '';
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const supabaseParts = [supabaseUrl, supabaseAnonKey, supabaseServiceKey].filter(Boolean).length;

  let supabaseConfigured = false;
  if (supabaseParts > 0 && supabaseParts < 3) {
    warnings.push(
      'Partial Supabase configuration detected (SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY must all be set). Using local fallback store.',
    );
  } else if (supabaseParts === 3) {
    if (!isValidHttpUrl(supabaseUrl)) {
      warnings.push('SUPABASE_URL is not a valid http(s) URL. Using local fallback store.');
    } else {
      supabaseConfigured = true;
    }
  }

  if (isProduction && !supabaseConfigured) {
    warnings.push(
      'Running in production without persistent Supabase storage; local filesystem storage is temporary across container restarts.',
    );
  }

  const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
  const cfToken = process.env.CLOUDFLARE_API_TOKEN?.trim() || '';
  if ((cfAccount && !cfToken) || (!cfAccount && cfToken)) {
    warnings.push(
      'Partial Cloudflare adapter credentials detected; both CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required.',
    );
  }

  const customBase = process.env.AI_PROVIDER_CUSTOM_BASE_URL?.trim() || '';
  if (customBase && !isValidHttpUrl(customBase)) {
    warnings.push('AI_PROVIDER_CUSTOM_BASE_URL is not a valid http(s) URL.');
  }

  return {
    port,
    isProduction,
    appUrl,
    mcpPort,
    mcpEndpointUrl,
    defaultImageProvider: process.env.AI_DEFAULT_IMAGE_PROVIDER?.trim() || null,
    defaultTextProvider: process.env.AI_DEFAULT_TEXT_PROVIDER?.trim() || null,
    providerTimeoutMs,
    supabaseConfigured,
    configurationWarnings: warnings,
  };
}
