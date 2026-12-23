import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  Clapperboard,
  Film,
  FolderKanban,
  ImageIcon,
  MapPin,
  Megaphone,
  Network,
  RefreshCw,
  Scissors,
  Shirt,
  Users,
} from 'lucide-react';
import type { AvinnaRoute } from '../../components/layout/StudioShell.tsx';
import {
  Button,
  EmptyState,
  InlineBanner,
  Skeleton,
  Surface,
} from '../../components/ui/primitives.tsx';
import { avinnaApi } from '../../lib/api-client.ts';
import { formatDurationMs, formatShortDate } from '../../lib/utils.ts';

export function CreativeStudioView({
  onNavigate,
  onOpenProjectLibrary,
}: {
  onNavigate: (route: AvinnaRoute) => void;
  onOpenProjectLibrary: (projectId: string) => void;
}) {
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

  const queryError =
    projectsQuery.error ||
    generationsQuery.error ||
    charactersQuery.error ||
    healthQuery.error;

  const refetchAll = () => {
    void projectsQuery.refetch();
    void generationsQuery.refetch();
    void charactersQuery.refetch();
    void healthQuery.refetch();
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {queryError ? (
        <InlineBanner
          tone="error"
          title="Unable to load workspace summary"
          message={
            queryError instanceof Error
              ? queryError.message
              : 'One or more studio endpoints did not respond.'
          }
          action={
            <Button variant="secondary" size="sm" onClick={refetchAll}>
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </Button>
          }
        />
      ) : null}

      {/* Studio Overview Banner */}
      <Surface className="overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <div className="text-xs font-medium text-[#A78BFA]">Creative Studio</div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white leading-tight max-w-xl">
              Orchestrate images, video, characters, campaigns, and MCP workflows in one workspace.
            </h2>
            <p className="text-sm text-[#9E9EB2] leading-relaxed max-w-xl">
              AVINNA pairs Character DNA consistency locks, Outfit/Location/Pose libraries,
              FFmpeg clip editing, commercial planning, and modular provider routing under unified projects.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => onNavigate('/tools/image')}>
              <ImageIcon className="w-4 h-4" />
              Open Image Studio
            </Button>
            <Button variant="secondary" onClick={() => onNavigate('/tools/characters')}>
              <Users className="w-4 h-4" />
              Character Studio
            </Button>
            <Button variant="ghost" onClick={() => onNavigate('/tools/clipper')}>
              <Scissors className="w-4 h-4" />
              AI Clipper
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[200px] sm:min-h-[220px] bg-[#101016] border-t lg:border-t-0 lg:border-l border-white/[0.08]">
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          {
            label: 'Active Projects',
            value: projectsQuery.isLoading
              ? '—'
              : projects.filter((p) => p.status === 'active').length,
            detail: projectsQuery.isLoading ? 'Loading...' : `${projects.length} total`,
            route: '/projects' as AvinnaRoute,
          },
          {
            label: 'Generations',
            value: generationsQuery.isLoading ? '—' : generations.length,
            detail: generationsQuery.isLoading
              ? 'Loading...'
              : `${generations.filter((g) => g.status === 'completed').length} completed`,
            route: '/library' as AvinnaRoute,
          },
          {
            label: 'Characters',
            value: charactersQuery.isLoading ? '—' : characters.length,
            detail: `${favoritesCount} favorites saved`,
            route: '/tools/characters' as AvinnaRoute,
          },
          {
            label: 'Ready Providers',
            value: healthQuery.isLoading ? '—' : readyProviders.length,
            detail: healthQuery.data?.ffmpegAvailable ? 'FFmpeg ready' : 'Local pipeline active',
            route: '/system/integrations' as AvinnaRoute,
          },
        ].map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={() => onNavigate(stat.route)}
            className="text-left rounded-xl bg-[#14141C] border border-white/[0.08] p-4 sm:p-5 hover:border-[#A78BFA]/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
          >
            <div className="text-xs text-[#8E8EA4]">{stat.label}</div>
            <div className="mt-2 font-display text-2xl font-semibold text-white tabular-nums">
              {stat.value}
            </div>
            <div className="mt-1 text-xs text-[#6E6E82] tabular-nums">{stat.detail}</div>
          </button>
        ))}
      </div>

      {/* Recent Generations + Studio Modules Split */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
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
          ) : generationsQuery.isError ? (
            <EmptyState
              icon={<ImageIcon className="w-5 h-5" />}
              title="Could not load recent generations"
              description="Check server connectivity and try reloading your generation history."
              action={
                <Button variant="secondary" size="sm" onClick={() => void generationsQuery.refetch()}>
                  Retry
                </Button>
              }
            />
          ) : generations.length === 0 ? (
            <EmptyState
              icon={<ImageIcon className="w-5 h-5" />}
              title="No generations yet"
              description="Open Image Studio to create visuals using Character DNA, Outfits, Locations, and Poses."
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
                  <button
                    key={gen.id}
                    type="button"
                    onClick={() =>
                      gen.projectId
                        ? onOpenProjectLibrary(gen.projectId)
                        : onNavigate('/library')
                    }
                    className="text-left rounded-xl bg-[#14141C] border border-white/[0.08] hover:border-[#A78BFA]/40 transition-colors overflow-hidden flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
                  >
                    <div className="aspect-[4/3] w-full bg-[#0F0F15] border-b border-white/[0.06] overflow-hidden">
                      {primaryAsset ? (
                        primaryAsset.mimeType.startsWith('video/') ? (
                          <video
                            src={primaryAsset.publicUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <img
                            src={primaryAsset.publicUrl}
                            alt={gen.prompt}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )
                      ) : (
                        <div className="w-full h-full flex items-center justify-center p-4 text-xs text-[#7A7A90] text-center">
                          {gen.status === 'failed'
                            ? gen.errorMessage || 'Generation failed'
                            : `Status: ${gen.status}`}
                        </div>
                      )}
                    </div>
                    <div className="p-4 space-y-1.5 w-full">
                      <p className="text-sm text-white line-clamp-2">{gen.prompt}</p>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#84849A] tabular-nums">
                        <span>{gen.resolution}</span>
                        <span aria-hidden="true">·</span>
                        <span>{gen.aspectRatio}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDurationMs(gen.durationMs)}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Creative Libraries Shortcut Row */}
          <div className="grid sm:grid-cols-3 gap-3">
            {[
              { label: 'Outfit Library', route: '/libraries/outfits' as AvinnaRoute, icon: Shirt },
              { label: 'Location Library', route: '/libraries/locations' as AvinnaRoute, icon: MapPin },
              { label: 'Pose Library', route: '/libraries/poses' as AvinnaRoute, icon: Camera },
            ].map((lib) => {
              const Icon = lib.icon;
              return (
                <button
                  key={lib.route}
                  type="button"
                  onClick={() => onNavigate(lib.route)}
                  className="rounded-xl bg-[#14141C] border border-white/[0.08] p-4 hover:border-[#A78BFA]/40 transition-colors flex items-center gap-3 text-left cursor-pointer"
                >
                  <Icon className="w-4 h-4 text-[#A78BFA] shrink-0" />
                  <span className="text-xs font-medium text-white truncate">{lib.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="font-display text-lg font-semibold text-white">Production Studios</h3>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/system/mcp')}>
              MCP Setup
            </Button>
          </div>

          <Surface className="divide-y divide-white/[0.07]">
            {[
              {
                name: 'Image Studio',
                status: 'Active',
                note: 'Multi-reference & Character Lock generation console',
                route: '/tools/image' as AvinnaRoute,
                icon: ImageIcon,
              },
              {
                name: 'Video Studio',
                status: 'Active',
                note: 'Text-to-video, image-to-video & scene sequencer',
                route: '/tools/video' as AvinnaRoute,
                icon: Film,
              },
              {
                name: 'Character Studio',
                status: 'Active',
                note: 'Structured DNA profiles, categorized refs & portraits',
                route: '/tools/characters' as AvinnaRoute,
                icon: Users,
              },
              {
                name: 'AI Clipper',
                status: 'FFmpeg Ready',
                note: 'Real video trim, aspect crop & SRT subtitle burn-in',
                route: '/tools/clipper' as AvinnaRoute,
                icon: Scissors,
              },
              {
                name: 'Advertising Studio',
                status: 'Active',
                note: 'Product libraries, commercial campaigns & JSON export',
                route: '/tools/advertising' as AvinnaRoute,
                icon: Megaphone,
              },
              {
                name: 'Short Film Studio',
                status: 'Active',
                note: 'Scripts, ordered scenes, shotlists & film assembly',
                route: '/tools/short-film' as AvinnaRoute,
                icon: Clapperboard,
              },
              {
                name: 'AVINNA MCP Server',
                status: 'Active',
                note: '19 Streamable HTTP tools for Claude & ChatGPT',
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
                  className="w-full text-left p-3.5 hover:bg-white/[0.03] transition-colors flex items-start gap-3 cursor-pointer"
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
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-medium text-[#8E8EA4]">Latest Projects</div>
                <button
                  type="button"
                  onClick={() => onNavigate('/projects')}
                  className="text-xs text-[#C4B5FD] hover:text-white cursor-pointer"
                >
                  All
                </button>
              </div>
              <div className="space-y-1.5">
                {projects.slice(0, 3).map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => onOpenProjectLibrary(project.id)}
                    className="w-full flex items-center justify-between gap-2 text-sm py-1.5 px-2 -mx-2 rounded-lg hover:bg-white/[0.04] transition-colors cursor-pointer text-left"
                  >
                    <span className="text-white truncate">{project.name}</span>
                    <span className="text-xs text-[#7A7A90] tabular-nums shrink-0">
                      {formatShortDate(project.createdAt)}
                    </span>
                  </button>
                ))}
              </div>
            </Surface>
          ) : null}
        </div>
      </div>
    </div>
  );
}
