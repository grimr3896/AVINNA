import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FolderKanban, ImageIcon, Network, Users } from 'lucide-react';
import type { AvinnaRoute } from '../../components/layout/StudioShell.tsx';
import { Button, EmptyState, Skeleton, Surface } from '../../components/ui/primitives.tsx';
import { avinnaApi } from '../../lib/api-client.ts';
import { formatDurationMs, formatShortDate } from '../../lib/utils.ts';

export function CreativeStudioView({ onNavigate }: { onNavigate: (route: AvinnaRoute) => void }) {
  const [stageError, setStageError] = useState(false);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: avinnaApi.listProjects,
  });

  const generationsQuery = useQuery({
    queryKey: ['generations', 'overview'],
    queryFn: () => avinnaApi.listGenerations(),
  });

  const charactersQuery = useQuery({
    queryKey: ['characters'],
    queryFn: avinnaApi.listCharacters,
  });

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: avinnaApi.getHealth,
  });

  const projects = projectsQuery.data?.projects ?? [];
  const generations = generationsQuery.data?.generations ?? [];
  const characters = charactersQuery.data?.characters ?? [];
  const favoritesCount = generations.filter((g) => g.isFavorite).length;
  const readyProviders = (healthQuery.data?.providers ?? []).filter((p) => p.status === 'ready');

  return (
    <div className="space-y-8">
      {/* Studio Overview Banner */}
      <Surface className="overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <div className="text-xs font-medium text-[#A78BFA]">Creative Studio</div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white leading-tight max-w-xl">
              Orchestrate images, characters, projects, and MCP workflows in one workspace.
            </h2>
            <p className="text-sm text-[#9E9EB2] leading-relaxed max-w-xl">
              AVINNA routes generation requests across configured free-tier AI providers, pairs
              them with Gemini prompt intelligence, and keeps every asset organized under your
              projects.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => onNavigate('/tools/image')}>
              <ImageIcon className="w-4 h-4" />
              Open Image Studio
            </Button>
            <Button variant="secondary" onClick={() => onNavigate('/projects')}>
              <FolderKanban className="w-4 h-4" />
              Manage Projects
            </Button>
            <Button variant="ghost" onClick={() => onNavigate('/system/integrations')}>
              Provider Readiness
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-[#101016] border-t lg:border-t-0 lg:border-l border-white/[0.08]">
          {!stageError ? (
            <img
              src="/src/assets/images/avinna_studio_stage_1797969875060.jpg"
              alt="AVINNA creative studio production stage"
              referrerPolicy="no-referrer"
              onError={() => setStageError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-6 text-xs text-[#7A7A90]">
              AVINNA Production Stage
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0F]/80 via-transparent to-transparent" />
        </div>
      </Surface>

      {/* Workspace Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Active Projects',
            value: projects.filter((p) => p.status === 'active').length,
            detail: `${projects.length} total`,
            route: '/projects' as AvinnaRoute,
          },
          {
            label: 'Generations',
            value: generations.length,
            detail: `${generations.filter((g) => g.status === 'completed').length} completed`,
            route: '/library' as AvinnaRoute,
          },
          {
            label: 'Favorites',
            value: favoritesCount,
            detail: 'Saved picks',
            route: '/favorites' as AvinnaRoute,
          },
          {
            label: 'Ready Providers',
            value: readyProviders.length,
            detail: `${characters.length} characters`,
            route: '/system/integrations' as AvinnaRoute,
          },
        ].map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={() => onNavigate(stat.route)}
            className="text-left rounded-xl bg-[#14141C] border border-white/[0.08] p-5 hover:border-[#A78BFA]/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
          >
            <div className="text-xs text-[#8E8EA4]">{stat.label}</div>
            <div className="mt-2 font-display text-2xl font-semibold text-white tabular-nums">
              {stat.value}
            </div>
            <div className="mt-1 text-xs text-[#6E6E82] tabular-nums">{stat.detail}</div>
          </button>
        ))}
      </div>

      {/* Recent Generations + Projects Split */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="font-display text-lg font-semibold text-white">Recent Generations</h3>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/library')}>
              View Library
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>

          {generationsQuery.isLoading ? (
            <div className="grid sm:grid-cols-2 gap-4">
              <Skeleton className="h-56" />
              <Skeleton className="h-56" />
            </div>
          ) : generations.length === 0 ? (
            <EmptyState
              icon={<ImageIcon className="w-5 h-5" />}
              title="No generations yet"
              description="Open Image Studio to enhance a prompt with Gemini and generate your first visual asset."
              action={
                <Button variant="primary" size="sm" onClick={() => onNavigate('/tools/image')}>
                  Launch Image Studio
                </Button>
              }
            />
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {generations.slice(0, 4).map((gen) => {
                const primaryAsset = gen.assets[0];
                return (
                  <Surface key={gen.id} className="overflow-hidden flex flex-col">
                    <div className="aspect-[4/3] bg-[#0F0F15] border-b border-white/[0.06] overflow-hidden">
                      {primaryAsset ? (
                        <img
                          src={primaryAsset.publicUrl}
                          alt={gen.prompt}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center p-4 text-xs text-[#7A7A90]">
                          {gen.status === 'failed'
                            ? gen.errorMessage || 'Generation failed'
                            : `Status: ${gen.status}`}
                        </div>
                      )}
                    </div>
                    <div className="p-4 space-y-1.5">
                      <p className="text-sm text-white line-clamp-2">{gen.prompt}</p>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#84849A] tabular-nums">
                        <span>{gen.resolution}</span>
                        <span aria-hidden="true">·</span>
                        <span>{gen.aspectRatio}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDurationMs(gen.durationMs)}</span>
                      </div>
                    </div>
                  </Surface>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="font-display text-lg font-semibold text-white">Studio Modules</h3>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/system/mcp')}>
              MCP Setup
            </Button>
          </div>

          <Surface className="divide-y divide-white/[0.07]">
            {[
              {
                name: 'Image Studio',
                status: 'Active',
                note: 'Cloudflare Workers AI · Hugging Face · Gemini',
                route: '/tools/image' as AvinnaRoute,
                icon: ImageIcon,
              },
              {
                name: 'Projects & Library',
                status: 'Active',
                note: 'Persistent organization & asset storage',
                route: '/projects' as AvinnaRoute,
                icon: FolderKanban,
              },
              {
                name: 'Character Studio',
                status: 'Foundation',
                note: 'Profiles, Gemini concepts & reference uploads',
                route: '/tools/characters' as AvinnaRoute,
                icon: Users,
              },
              {
                name: 'AVINNA MCP Server',
                status: 'Active',
                note: 'Streamable HTTP for Claude & ChatGPT',
                route: '/system/mcp' as AvinnaRoute,
                icon: Network,
              },
            ].map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.name}
                  type="button"
                  onClick={() => onNavigate(mod.route)}
                  className="w-full text-left p-4 hover:bg-white/[0.03] transition-colors flex items-start gap-3 cursor-pointer"
                >
                  <Icon className="w-4 h-4 text-[#A78BFA] mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white truncate">{mod.name}</span>
                      <span className="text-xs text-[#C4B5FD] shrink-0">{mod.status}</span>
                    </div>
                    <p className="text-xs text-[#84849A] leading-relaxed">{mod.note}</p>
                  </div>
                </button>
              );
            })}
          </Surface>

          {projects.length > 0 ? (
            <Surface className="p-4 space-y-3">
              <div className="text-xs font-medium text-[#8E8EA4]">Latest Projects</div>
              <div className="space-y-2.5">
                {projects.slice(0, 3).map((project) => (
                  <div
                    key={project.id}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="text-white truncate">{project.name}</span>
                    <span className="text-xs text-[#7A7A90] tabular-nums shrink-0">
                      {formatShortDate(project.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </Surface>
          ) : null}
        </div>
      </div>
    </div>
  );
}
