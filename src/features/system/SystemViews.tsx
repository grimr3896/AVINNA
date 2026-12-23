import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Cpu, KeyRound, Network, Plug, RefreshCw, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  InlineBanner,
  Input,
  Select,
  Skeleton,
  Surface,
} from '../../components/ui/primitives.tsx';
import { avinnaApi } from '../../lib/api-client.ts';
import { formatShortDate } from '../../lib/utils.ts';
import type { MCPClientType, MCPConnectionRecord } from '../../shared/types.ts';

const ALL_MCP_SCOPES = [
  { id: 'projects:read', label: 'projects:read' },
  { id: 'projects:write', label: 'projects:write' },
  { id: 'generations:read', label: 'generations:read' },
  { id: 'generations:write', label: 'generations:write' },
  { id: 'models:read', label: 'models:read' },
  { id: 'characters:read', label: 'characters:read' },
] as const;

const RESOLUTION_OPTIONS = [
  '1024x1024',
  '1344x768',
  '768x1344',
  '1152x896',
  '896x1152',
] as const;

export function AIModelsView() {
  const [modalityFilter, setModalityFilter] = useState<'all' | 'image' | 'text' | 'video'>('all');
  const modelsQuery = useQuery({
    queryKey: ['ai', 'models'],
    queryFn: avinnaApi.listModels,
  });

  const models = (modelsQuery.data?.models ?? []).filter((m) =>
    modalityFilter === 'all' ? true : m.modality === modalityFilter,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'image', 'text', 'video'] as const).map((mod) => (
            <button
              key={mod}
              type="button"
              onClick={() => setModalityFilter(mod)}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                modalityFilter === mod
                  ? 'bg-[#8B5CF6] text-white'
                  : 'bg-[#14141C] border border-white/[0.08] text-[#9E9EB2] hover:text-white'
              }`}
            >
              {mod === 'all' ? 'All Models' : mod}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-[#8E8EA4] tabular-nums">{models.length} registered</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={modelsQuery.isFetching}
            onClick={() => modelsQuery.refetch()}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${modelsQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {modelsQuery.isError ? (
        <InlineBanner
          tone="error"
          title="Unable to Load Model Registry"
          message={
            modelsQuery.error instanceof Error
              ? modelsQuery.error.message
              : 'Failed to retrieve AI model definitions.'
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => modelsQuery.refetch()}>
              Retry
            </Button>
          }
        />
      ) : null}

      {modelsQuery.isLoading ? (
        <Skeleton className="h-64" />
      ) : models.length === 0 ? (
        <EmptyState
          icon={<Cpu className="w-5 h-5" />}
          title="No models match this modality"
          description="Try switching the modality filter above or refresh the AI registry."
          action={
            modalityFilter !== 'all' ? (
              <Button variant="secondary" size="sm" onClick={() => setModalityFilter('all')}>
                Show All Models
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {models.map((m) => (
              <Surface key={m.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-sm text-white">{m.displayName}</div>
                    <div className="font-mono text-[11px] text-[#7A7A90] break-all">
                      {m.modelIdentifier}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium ${
                      !m.isActive
                        ? 'text-[#84849A]'
                        : m.isAvailable
                          ? 'text-[#86EFAC]'
                          : 'text-[#FCD34D]'
                    }`}
                  >
                    {!m.isActive ? 'Planned' : m.isAvailable ? 'Ready' : 'Awaiting Secrets'}
                  </span>
                </div>
                <div className="text-xs text-[#9E9EB2] capitalize">
                  {m.providerId} · {m.modality} · {m.isFreeTier ? 'Free Tier' : 'Standard'}
                </div>
                <p className="text-xs text-[#7A7A90] leading-relaxed">{m.description}</p>
              </Surface>
            ))}
          </div>

          <Surface className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs text-[#84849A]">
                  <th className="py-3 px-4 font-medium">Model</th>
                  <th className="py-3 px-4 font-medium">Provider</th>
                  <th className="py-3 px-4 font-medium">Modality</th>
                  <th className="py-3 px-4 font-medium">Capabilities</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {models.map((m) => (
                  <tr key={m.id} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-white">{m.displayName}</div>
                      <div className="font-mono text-xs text-[#7A7A90]">{m.modelIdentifier}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#B4B4C6] capitalize">{m.providerId}</td>
                    <td className="py-3.5 px-4 text-xs text-[#B4B4C6] capitalize">{m.modality}</td>
                    <td className="py-3.5 px-4 text-xs text-[#8E8EA4]">
                      {[
                        m.isFreeTier ? 'Free Tier' : 'Standard',
                        m.supportsNegativePrompt ? 'Negative Prompt' : null,
                        m.supportsImageReference ? 'Reference Image' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </td>
                    <td className="py-3.5 px-4 text-right text-xs font-medium">
                      {!m.isActive ? (
                        <span className="text-[#84849A]">Planned</span>
                      ) : m.isAvailable ? (
                        <span className="text-[#86EFAC]">Ready</span>
                      ) : (
                        <span className="text-[#FCD34D]">Awaiting Secrets</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Surface>
        </>
      )}
    </div>
  );
}

export function IntegrationsView() {
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: avinnaApi.getHealth,
  });

  const usageQuery = useQuery({
    queryKey: ['ai', 'usage'],
    queryFn: avinnaApi.listUsage,
  });

  const health = healthQuery.data;
  const logs = usageQuery.data?.logs ?? [];
  const isRefreshing = healthQuery.isFetching || usageQuery.isFetching;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-[#8E8EA4]">
          Live status of modular server-side AI providers, storage layers, and router telemetry.
        </p>
        <Button
          variant="secondary"
          size="sm"
          disabled={isRefreshing}
          onClick={() => {
            void healthQuery.refetch();
            void usageQuery.refetch();
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          {isRefreshing ? 'Refreshing...' : 'Refresh Status'}
        </Button>
      </div>

      <InlineBanner
        tone="info"
        title="Server-Side Secrets Policy"
        message="All AI provider keys and database credentials are managed strictly on the server via environment variables and AI Studio Secrets. Browser clients never read or submit secret keys."
      />

      {health?.configurationWarnings?.length ? (
        <div className="space-y-2">
          {health.configurationWarnings.map((warning, idx) => (
            <InlineBanner
              key={idx}
              tone="warning"
              title="Configuration Notice"
              message={warning}
            />
          ))}
        </div>
      ) : null}

      {healthQuery.isError ? (
        <InlineBanner
          tone="error"
          title="Unable to Load Provider Diagnostics"
          message={
            healthQuery.error instanceof Error
              ? healthQuery.error.message
              : 'Health endpoint did not respond.'
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => healthQuery.refetch()}>
              Retry
            </Button>
          }
        />
      ) : null}

      {healthQuery.isLoading ? (
        <div className="grid md:grid-cols-2 gap-4">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : health ? (
        <div className="grid md:grid-cols-2 gap-4">
          {health.providers.map((p) => (
            <Surface key={p.id} className="p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Plug className="w-4 h-4 text-[#A78BFA] shrink-0" />
                  <h3 className="font-display text-base font-semibold text-white truncate">
                    {p.name}
                  </h3>
                </div>
                <span
                  className={`shrink-0 text-xs font-medium ${
                    p.status === 'ready'
                      ? 'text-[#86EFAC]'
                      : p.status === 'quota_exhausted'
                        ? 'text-[#FCA5A5]'
                        : p.status === 'planned'
                          ? 'text-[#84849A]'
                          : 'text-[#FCD34D]'
                  }`}
                >
                  {p.status === 'ready'
                    ? 'Connected'
                    : p.status === 'unconfigured'
                      ? 'Awaiting Credentials'
                      : p.status === 'quota_exhausted'
                        ? 'Quota Exhausted'
                        : 'Planned'}
                </span>
              </div>
              <p className="text-xs text-[#9E9EB2] leading-relaxed">{p.statusNote}</p>
              <div className="text-xs text-[#7A7A90] tabular-nums">
                Category: {p.category} · Free Tier: {p.isFreeTier ? 'Yes' : 'No'} · Models:{' '}
                {p.modelsCount}
              </div>
            </Surface>
          ))}

          <Surface className="p-5 space-y-2.5 md:col-span-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#A78BFA]" />
              <h3 className="font-display text-base font-semibold text-white">
                Infrastructure & Storage Backends
              </h3>
            </div>
            <div className="grid sm:grid-cols-3 gap-4 text-xs text-[#9E9EB2] pt-1">
              <div>
                <div className="text-[#7A7A90]">Database Layer</div>
                <div className="text-white font-mono mt-0.5 break-all">
                  {health.persistenceBackend}
                </div>
              </div>
              <div>
                <div className="text-[#7A7A90]">Media Asset Storage</div>
                <div className="text-white font-mono mt-0.5 break-all">{health.storageBackend}</div>
              </div>
              <div>
                <div className="text-[#7A7A90]">FFmpeg Media Binary</div>
                <div className="text-white font-mono mt-0.5">
                  {health.ffmpegAvailable ? 'Available' : 'Not detected in runtime'}
                </div>
              </div>
            </div>
          </Surface>
        </div>
      ) : null}

      <div className="space-y-3">
        <h3 className="font-display text-base font-semibold text-white">Recent AI Router Logs</h3>

        {usageQuery.isError ? (
          <InlineBanner
            tone="error"
            title="Unable to Load AI Usage Logs"
            message={
              usageQuery.error instanceof Error
                ? usageQuery.error.message
                : 'Failed to retrieve recent AI invocation logs.'
            }
            action={
              <Button variant="secondary" size="sm" onClick={() => usageQuery.refetch()}>
                Retry
              </Button>
            }
          />
        ) : usageQuery.isLoading ? (
          <Skeleton className="h-32" />
        ) : logs.length === 0 ? (
          <Surface className="p-6 text-xs text-[#84849A]">
            No AI router invocations recorded yet for this workspace.
          </Surface>
        ) : (
          <>
            <div className="space-y-2.5 md:hidden">
              {logs.slice(0, 15).map((log) => (
                <Surface key={log.id} className="p-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-white">{log.operation}</span>
                    <span
                      className={
                        log.status === 'success'
                          ? 'text-[#86EFAC]'
                          : log.status === 'quota_exhausted'
                            ? 'text-[#FCD34D]'
                            : 'text-[#FCA5A5]'
                      }
                    >
                      {log.status}
                    </span>
                  </div>
                  <div className="text-[#9E9EB2] tabular-nums">
                    {log.providerId} · <span className="font-mono">{log.modelId}</span> ·{' '}
                    {log.latencyMs}ms
                  </div>
                  <div className="text-[11px] text-[#7A7A90] tabular-nums">
                    {formatShortDate(log.createdAt)}
                    {log.errorCode ? ` · ${log.errorCode}` : ''}
                  </div>
                </Surface>
              ))}
            </div>

            <Surface className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#84849A]">
                    <th className="py-2.5 px-4 font-medium">Operation</th>
                    <th className="py-2.5 px-4 font-medium">Provider</th>
                    <th className="py-2.5 px-4 font-medium">Model</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium">Recorded</th>
                    <th className="py-2.5 px-4 font-medium text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] tabular-nums">
                  {logs.slice(0, 15).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-4 font-mono text-white">{log.operation}</td>
                      <td className="py-2.5 px-4 text-[#B4B4C6]">{log.providerId}</td>
                      <td className="py-2.5 px-4 font-mono text-[#8E8EA4]">{log.modelId}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={
                            log.status === 'success'
                              ? 'text-[#86EFAC]'
                              : log.status === 'quota_exhausted'
                                ? 'text-[#FCD34D]'
                                : 'text-[#FCA5A5]'
                          }
                        >
                          {log.status}
                          {log.errorCode ? ` (${log.errorCode})` : ''}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-[#8E8EA4]">
                        {formatShortDate(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-[#9E9EB2]">{log.latencyMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Surface>
          </>
        )}
      </div>
    </div>
  );
}

export function MCPConnectionsView() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [clientType, setClientType] = useState<MCPClientType>('claude');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(
    ALL_MCP_SCOPES.map((s) => s.id),
  );
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<MCPConnectionRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: avinnaApi.getHealth,
  });

  const connectionsQuery = useQuery({
    queryKey: ['mcp', 'connections'],
    queryFn: avinnaApi.listMcpConnections,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      avinnaApi.createMcpConnection({
        name: name.trim(),
        clientType,
        scopes: selectedScopes,
      }),
    onSuccess: async (res) => {
      setNewToken(res.accessToken);
      setName('');
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['mcp', 'connections'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Unable to create MCP token.');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: avinnaApi.revokeMcpConnection,
    onSuccess: async () => {
      setPendingRevoke(null);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['mcp', 'connections'] });
    },
    onError: (err) => {
      setPendingRevoke(null);
      setActionError(err instanceof Error ? err.message : 'Unable to revoke MCP token.');
    },
  });

  const connections = connectionsQuery.data?.connections ?? [];
  const mcpUrl = healthQuery.data?.mcpEndpointUrl || 'http://localhost:3100/mcp';

  const toggleScope = (scopeId: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((item) => item !== scopeId) : [...prev, scopeId],
    );
  };

  const copyToken = async () => {
    if (!newToken) return;
    try {
      await navigator.clipboard.writeText(newToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setActionError('Clipboard write blocked by browser. Copy the token manually above.');
    }
  };

  return (
    <div className="space-y-6">
      <Surface className="p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-white">
            Independent AVINNA MCP Service
          </h2>
          <p className="text-sm text-[#9E9EB2] leading-relaxed max-w-2xl">
            Connect Claude or ChatGPT to AVINNA over Streamable HTTP. MCP tokens enforce selected
            workspace scopes and block administrative token management endpoints.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-4 pt-1">
          <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-4 space-y-1.5">
            <div className="text-xs font-medium text-[#C4B5FD]">Streamable HTTP Endpoint</div>
            <div className="font-mono text-xs text-white break-all">{mcpUrl}</div>
            <div className="text-xs text-[#7A7A90]">
              Run locally with <span className="font-mono text-[#B4B4C6]">npm run mcp:dev</span> or
              deploy <span className="font-mono text-[#B4B4C6]">mcp-server/</span> to Railway.
            </div>
          </div>

          <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-4 space-y-1.5">
            <div className="text-xs font-medium text-[#C4B5FD]">Registered MCP Tools (10)</div>
            <p className="font-mono text-[11px] text-[#9E9EB2] leading-relaxed">
              avinna_status · list_projects · create_project · list_generations · generate_image ·
              get_generation_status · get_available_models · get_provider_status · enhance_prompt ·
              list_characters
            </p>
          </div>
        </div>
      </Surface>

      {actionError ? (
        <InlineBanner tone="error" title="MCP Connection Error" message={actionError} />
      ) : null}

      {newToken ? (
        <Surface className="p-5 border-[#8B5CF6]/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-[#C4B5FD]">
              Copy Your MCP Access Token Now (Shown Once)
            </div>
            <Button variant="secondary" size="sm" onClick={copyToken}>
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Token'}
            </Button>
          </div>
          <div className="font-mono text-xs bg-[#0B0B0F] border border-white/10 rounded-lg p-3 text-white break-all">
            {newToken}
          </div>
          <div className="text-xs text-[#9E9EB2]">
            Configure your MCP client with header:{' '}
            <span className="font-mono text-[#C4C4D4]">
              Authorization: Bearer {newToken.slice(0, 16)}...
            </span>
          </div>
        </Surface>
      ) : null}

      <Surface className="p-5 sm:p-6 space-y-4">
        <div className="text-sm font-semibold text-white">Create Scoped MCP Token</div>
        <div className="grid sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5 space-y-1.5">
            <label htmlFor="mcp-conn-name" className="block text-xs text-[#C4C4D4]">
              Connection Name
            </label>
            <Input
              id="mcp-conn-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Claude Desktop / ChatGPT Studio Connector"
            />
          </div>
          <div className="sm:col-span-4 space-y-1.5">
            <label htmlFor="mcp-client-type" className="block text-xs text-[#C4C4D4]">
              Client Type
            </label>
            <Select
              id="mcp-client-type"
              value={clientType}
              onChange={(e) => setClientType(e.target.value as MCPClientType)}
            >
              <option value="claude">Claude (Anthropic)</option>
              <option value="chatgpt">ChatGPT (OpenAI)</option>
              <option value="custom_http">Custom Streamable HTTP Client</option>
            </Select>
          </div>
          <div className="sm:col-span-3">
            <Button
              variant="primary"
              className="w-full"
              disabled={!name.trim() || selectedScopes.length === 0 || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              <KeyRound className="w-4 h-4" />
              {createMutation.isPending ? 'Generating...' : 'Generate Token'}
            </Button>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="text-xs text-[#C4C4D4]">Allowed Token Scopes</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ALL_MCP_SCOPES.map((scope) => {
              const checked = selectedScopes.includes(scope.id);
              return (
                <label
                  key={scope.id}
                  className="flex items-center gap-2 rounded-lg bg-[#101016] border border-white/[0.08] px-3 py-2 text-xs text-[#D4D4E0] cursor-pointer hover:border-white/20"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleScope(scope.id)}
                    className="accent-[#8B5CF6] w-3.5 h-3.5"
                  />
                  <span className="font-mono">{scope.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      </Surface>

      {connectionsQuery.isError ? (
        <InlineBanner
          tone="error"
          title="Unable to Load MCP Connections"
          message={
            connectionsQuery.error instanceof Error
              ? connectionsQuery.error.message
              : 'Failed to retrieve MCP connections.'
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => connectionsQuery.refetch()}>
              Retry
            </Button>
          }
        />
      ) : connectionsQuery.isLoading ? (
        <Skeleton className="h-40" />
      ) : connections.length === 0 ? (
        <EmptyState
          icon={<Network className="w-5 h-5" />}
          title="No MCP connections yet"
          description="Generate a scoped Bearer token to authenticate Claude or ChatGPT against AVINNA."
        />
      ) : (
        <Surface className="divide-y divide-white/[0.07]">
          {connections.map((conn) => (
            <div key={conn.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-white">{conn.name}</span>
                  <span
                    className={`text-xs font-medium ${
                      conn.isActive ? 'text-[#86EFAC]' : 'text-[#8E8EA4]'
                    }`}
                  >
                    {conn.isActive ? 'Active' : 'Revoked'}
                  </span>
                </div>
                <div className="font-mono text-xs text-[#7A7A90] tabular-nums break-all">
                  {conn.tokenPrefix} · {conn.clientType} · Created {formatShortDate(conn.createdAt)}
                  {conn.lastUsedAt ? ` · Last used ${formatShortDate(conn.lastUsedAt)}` : ''}
                </div>
                <div className="font-mono text-[11px] text-[#8E8EA4] break-all">
                  Scopes: {conn.scopes.join(', ')}
                </div>
              </div>
              {conn.isActive ? (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={revokeMutation.isPending}
                  onClick={() => setPendingRevoke(conn)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Revoke
                </Button>
              ) : null}
            </div>
          ))}
        </Surface>
      )}

      <ConfirmDialog
        open={Boolean(pendingRevoke)}
        title="Revoke MCP Access Token"
        description={
          pendingRevoke
            ? `Revoke "${pendingRevoke.name}" (${pendingRevoke.tokenPrefix})? Any external MCP client using this Bearer token will immediately lose access.`
            : ''
        }
        confirmLabel="Revoke Token"
        isPending={revokeMutation.isPending}
        onCancel={() => setPendingRevoke(null)}
        onConfirm={() => {
          if (pendingRevoke) {
            revokeMutation.mutate(pendingRevoke.id);
          }
        }}
      />
    </div>
  );
}

export function SettingsView() {
  const { user, setUser } = useAuth();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [defaultAspectRatio, setDefaultAspectRatio] = useState(
    user.preferences.defaultAspectRatio ?? '1:1',
  );
  const [defaultResolution, setDefaultResolution] = useState(
    user.preferences.defaultResolution ?? '1024x1024',
  );
  const [autoEnhancePrompts, setAutoEnhancePrompts] = useState(
    Boolean(user.preferences.autoEnhancePrompts),
  );
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDisplayName(user.displayName);
    setDefaultAspectRatio(user.preferences.defaultAspectRatio ?? '1:1');
    setDefaultResolution(user.preferences.defaultResolution ?? '1024x1024');
    setAutoEnhancePrompts(Boolean(user.preferences.autoEnhancePrompts));
  }, [
    user.displayName,
    user.preferences.defaultAspectRatio,
    user.preferences.defaultResolution,
    user.preferences.autoEnhancePrompts,
  ]);

  const updateMutation = useMutation({
    mutationFn: () =>
      avinnaApi.updateProfile({
        displayName: displayName.trim(),
        preferences: {
          defaultAspectRatio,
          defaultResolution,
          autoEnhancePrompts,
        },
      }),
    onSuccess: (res) => {
      setUser(res.user);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    },
  });

  return (
    <div className="max-w-2xl space-y-6">
      <Surface className="p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-white">Studio Profile</h2>
          <p className="text-xs text-[#8E8EA4]">
            Manage your workspace identity and default creative parameters.
          </p>
        </div>

        {savedNotice ? (
          <InlineBanner
            tone="success"
            title="Preferences Saved"
            message="Your AVINNA studio preferences have been updated."
          />
        ) : null}

        {updateMutation.isError ? (
          <InlineBanner
            tone="error"
            title="Unable to Save Settings"
            message={
              updateMutation.error instanceof Error
                ? updateMutation.error.message
                : 'Profile update failed.'
            }
          />
        ) : null}

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="settings-workspace-name" className="block text-xs font-medium text-[#C4C4D4]">
              Workspace Name
            </label>
            <Input
              id="settings-workspace-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-aspect-ratio"
                className="block text-xs font-medium text-[#C4C4D4]"
              >
                Default Aspect Ratio
              </label>
              <Select
                id="settings-aspect-ratio"
                value={defaultAspectRatio}
                onChange={(e) => setDefaultAspectRatio(e.target.value)}
              >
                {['1:1', '16:9', '9:16', '4:3', '3:4'].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-resolution"
                className="block text-xs font-medium text-[#C4C4D4]"
              >
                Default Output Resolution
              </label>
              <Select
                id="settings-resolution"
                value={defaultResolution}
                onChange={(e) => setDefaultResolution(e.target.value)}
              >
                {RESOLUTION_OPTIONS.map((res) => (
                  <option key={res} value={res}>
                    {res}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-lg bg-[#101016] border border-white/[0.08] p-3.5 cursor-pointer hover:border-white/20">
            <input
              type="checkbox"
              checked={autoEnhancePrompts}
              onChange={(e) => setAutoEnhancePrompts(e.target.checked)}
              className="accent-[#8B5CF6] mt-0.5 w-4 h-4 shrink-0"
            />
            <span className="space-y-0.5">
              <span className="block text-xs font-medium text-white">
                Prefer Enhanced Prompts in Image Studio
              </span>
              <span className="block text-xs text-[#8E8EA4]">
                Store preference for prompt-enhancement workflows when drafting new visuals.
              </span>
            </span>
          </label>
        </div>

        <div className="flex items-center justify-start pt-2 border-t border-white/[0.08]">
          <Button
            variant="primary"
            disabled={!displayName.trim() || updateMutation.isPending}
            onClick={() => updateMutation.mutate()}
          >
            {updateMutation.isPending ? 'Saving...' : 'Save Settings'}
          </Button>
        </div>
      </Surface>
    </div>
  );
}

