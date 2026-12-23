import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Heart, Images, RefreshCw, Search, Trash2, X } from 'lucide-react';
import {
  Button,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Surface,
} from '../../components/ui/primitives.tsx';
import { avinnaApi } from '../../lib/api-client.ts';
import { formatDurationMs, formatShortDate } from '../../lib/utils.ts';
import type { GenerationRecord } from '../../shared/types.ts';
import type { ImageStudioSeedPrompt } from '../image-studio/ImageStudioView.tsx';

export function GenerationLibraryView({
  favoritesOnly = false,
  initialProjectId = '',
  onRegenerateInStudio,
}: {
  favoritesOnly?: boolean;
  initialProjectId?: string;
  onRegenerateInStudio: (seed: ImageStudioSeedPrompt) => void;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState(initialProjectId);
  const [previewItem, setPreviewItem] = useState<GenerationRecord | null>(null);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: avinnaApi.listProjects,
  });

  const generationsQuery = useQuery({
    queryKey: ['generations', favoritesOnly ? 'favorites' : 'all', projectFilter, search],
    queryFn: () =>
      avinnaApi.listGenerations({
        favoritesOnly,
        projectId: projectFilter || undefined,
        search: search.trim() || undefined,
      }),
  });

  const favoriteMutation = useMutation({
    mutationFn: avinnaApi.toggleFavorite,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
    },
  });

  const assignMutation = useMutation({
    mutationFn: ({ id, projectId }: { id: string; projectId: string | null }) =>
      avinnaApi.assignGenerationProject(id, projectId),
    onSuccess: async (res) => {
      if (previewItem?.id === res.generation.id) setPreviewItem(res.generation);
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: avinnaApi.deleteGeneration,
    onSuccess: async (_res, id) => {
      if (previewItem?.id === id) setPreviewItem(null);
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
  });

  const items = generationsQuery.data?.generations ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm min-w-[200px]">
            <Search className="w-4 h-4 text-[#7A7A90] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search prompts or models..."
              className="pl-9"
            />
          </div>

          <Select
            className="w-52"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          >
            <option value="">All Projects</option>
            {(projectsQuery.data?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="text-xs text-[#8E8EA4] tabular-nums">
          {items.length} {items.length === 1 ? 'item' : 'items'}
        </div>
      </div>

      {generationsQuery.isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={favoritesOnly ? <Heart className="w-5 h-5" /> : <Images className="w-5 h-5" />}
          title={favoritesOnly ? 'No favorite generations yet' : 'No matching generations'}
          description={
            favoritesOnly
              ? 'Star images in Image Studio or Generation Library to collect your top studio outputs here.'
              : 'Generate media in Image Studio or adjust your project and search filters.'
          }
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {items.map((item) => {
            const primaryAsset = item.assets[0];
            return (
              <Surface key={item.id} className="overflow-hidden flex flex-col">
                <button
                  type="button"
                  onClick={() => setPreviewItem(item)}
                  className="aspect-square bg-[#0E0E14] border-b border-white/[0.06] overflow-hidden cursor-pointer block w-full"
                >
                  {primaryAsset ? (
                    <img
                      src={primaryAsset.publicUrl}
                      alt={item.prompt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-4 text-xs text-[#7A7A90]">
                      {item.errorMessage || item.status}
                    </div>
                  )}
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <p className="text-sm text-white line-clamp-2 leading-snug">{item.prompt}</p>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#84849A] tabular-nums">
                      <span>{item.resolution}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDurationMs(item.durationMs)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatShortDate(item.createdAt)}</span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => favoriteMutation.mutate(item.id)}
                        title="Favorite"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${
                            item.isFavorite ? 'fill-[#A78BFA] text-[#A78BFA]' : 'text-[#8E8EA4]'
                          }`}
                        />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          onRegenerateInStudio({
                            prompt: item.prompt,
                            negativePrompt: item.negativePrompt ?? undefined,
                            aspectRatio: item.aspectRatio,
                            modelId: item.modelId ?? undefined,
                            projectId: item.projectId,
                          })
                        }
                        title="Load in Image Studio"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="flex items-center gap-1">
                      {primaryAsset ? (
                        <a
                          href={primaryAsset.publicUrl}
                          download={`avinna_${item.id}.png`}
                          className="inline-flex items-center justify-center h-9 px-2.5 rounded-lg text-xs text-[#B4B4C6] hover:text-white hover:bg-white/[0.06]"
                          title="Download"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => deleteMutation.mutate(item.id)}
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                      </Button>
                    </div>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal */}
      {previewItem ? (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="w-full max-w-4xl rounded-xl bg-[#14141C] border border-white/10 overflow-hidden grid md:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="md:col-span-7 bg-[#0B0B0F] flex items-center justify-center p-4 min-h-[300px]">
              {previewItem.assets[0] ? (
                <img
                  src={previewItem.assets[0].publicUrl}
                  alt={previewItem.prompt}
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] w-auto object-contain rounded"
                />
              ) : (
                <div className="text-sm text-[#84849A]">No rendered asset available</div>
              )}
            </div>

            <div className="md:col-span-5 p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-semibold text-white">
                    Asset Details
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPreviewItem(null)}
                    className="p-1.5 rounded-lg text-[#9898AC] hover:text-white hover:bg-white/[0.06]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="text-xs text-[#7A7A90]">Prompt</div>
                  <p className="text-sm text-[#E4E4EE] leading-relaxed">{previewItem.prompt}</p>
                </div>

                {previewItem.enhancedPrompt ? (
                  <div className="space-y-1">
                    <div className="text-xs text-[#C4B5FD]">Enhanced Prompt</div>
                    <p className="text-xs text-[#B4B4C6] leading-relaxed">
                      {previewItem.enhancedPrompt}
                    </p>
                  </div>
                ) : null}

                <div className="text-xs text-[#8E8EA4] space-y-1 tabular-nums">
                  <div>Model: {previewItem.modelId ?? '—'}</div>
                  <div>
                    Dimensions: {previewItem.resolution} · {previewItem.aspectRatio}
                  </div>
                  <div>Latency: {formatDurationMs(previewItem.durationMs)}</div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs text-[#8E8EA4]">Assigned Project</label>
                  <Select
                    value={previewItem.projectId ?? ''}
                    onChange={(e) =>
                      assignMutation.mutate({
                        id: previewItem.id,
                        projectId: e.target.value || null,
                      })
                    }
                  >
                    <option value="">Unassigned</option>
                    {(projectsQuery.data?.projects ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-4 border-t border-white/[0.08]">
                <Button
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  onClick={() => {
                    onRegenerateInStudio({
                      prompt: previewItem.prompt,
                      negativePrompt: previewItem.negativePrompt ?? undefined,
                      aspectRatio: previewItem.aspectRatio,
                      modelId: previewItem.modelId ?? undefined,
                      projectId: previewItem.projectId,
                    });
                    setPreviewItem(null);
                  }}
                >
                  Open in Studio
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => deleteMutation.mutate(previewItem.id)}
                >
                  Delete
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
