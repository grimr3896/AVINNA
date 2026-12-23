import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Heart,
  ImageIcon,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  InlineBanner,
  Input,
  Select,
  Skeleton,
  Surface,
  Textarea,
} from '../../components/ui/primitives.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { ApiError, avinnaApi } from '../../lib/api-client.ts';
import { formatDurationMs, readFileAsDataUrl } from '../../lib/utils.ts';
import type { GenerationRecord } from '../../shared/types.ts';

export interface ImageStudioSeedPrompt {
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  modelId?: string;
  projectId?: string | null;
}

export function ImageStudioView({
  seedRequest,
}: {
  seedRequest?: ImageStudioSeedPrompt | null;
}) {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [prompt, setPrompt] = useState(seedRequest?.prompt ?? '');
  const [enhancedPrompt, setEnhancedPrompt] = useState('');
  const [creativeNotes, setCreativeNotes] = useState('');
  const [negativePrompt, setNegativePrompt] = useState(seedRequest?.negativePrompt ?? '');
  const [selectedModelId, setSelectedModelId] = useState<string>(seedRequest?.modelId ?? 'auto');
  const [aspectRatio, setAspectRatio] = useState<string>(
    seedRequest?.aspectRatio ?? user.preferences.defaultAspectRatio ?? '1:1',
  );
  const [resolution, setResolution] = useState<string>(
    user.preferences.defaultResolution ?? '1024x1024',
  );
  const [projectId, setProjectId] = useState<string>(seedRequest?.projectId ?? '');
  const [seedInput, setSeedInput] = useState<string>('');
  const [referenceDataUrl, setReferenceDataUrl] = useState<string | null>(null);
  const [referenceAnalysis, setReferenceAnalysis] = useState<string | null>(null);
  const [activeGeneration, setActiveGeneration] = useState<GenerationRecord | null>(null);
  const [pendingDelete, setPendingDelete] = useState<GenerationRecord | null>(null);
  const [feedbackError, setFeedbackError] = useState<{
    title: string;
    message: string;
    tone: 'error' | 'warning' | 'info';
  } | null>(null);

  useEffect(() => {
    if (seedRequest) {
      setPrompt(seedRequest.prompt);
      if (seedRequest.negativePrompt !== undefined) setNegativePrompt(seedRequest.negativePrompt);
      if (seedRequest.aspectRatio) setAspectRatio(seedRequest.aspectRatio);
      if (seedRequest.modelId) setSelectedModelId(seedRequest.modelId);
      if (seedRequest.projectId) setProjectId(seedRequest.projectId);
    } else {
      setAspectRatio(user.preferences.defaultAspectRatio || '1:1');
      setResolution(user.preferences.defaultResolution || '1024x1024');
    }
  }, [seedRequest, user.preferences.defaultAspectRatio, user.preferences.defaultResolution]);

  const modelsQuery = useQuery({
    queryKey: ['ai', 'models'],
    queryFn: avinnaApi.listModels,
  });

  const providersQuery = useQuery({
    queryKey: ['ai', 'providers'],
    queryFn: avinnaApi.listProviders,
  });

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: avinnaApi.listProjects,
  });

  const historyQuery = useQuery({
    queryKey: ['generations', 'image'],
    queryFn: () => avinnaApi.listGenerations(),
  });

  const imageModels = useMemo(
    () => (modelsQuery.data?.models ?? []).filter((m) => m.modality === 'image' && m.isActive),
    [modelsQuery.data],
  );

  const selectedModel = useMemo(() => {
    if (selectedModelId === 'auto') return imageModels[0] ?? null;
    return imageModels.find((m) => m.id === selectedModelId) ?? imageModels[0] ?? null;
  }, [imageModels, selectedModelId]);

  const availableAspectRatios = selectedModel?.supportedAspectRatios.length
    ? selectedModel.supportedAspectRatios
    : ['1:1', '16:9', '9:16', '4:3', '3:4'];

  const availableResolutions = selectedModel?.supportedResolutions.length
    ? selectedModel.supportedResolutions
    : ['1024x1024', '1280x720', '720x1280'];

  useEffect(() => {
    if (!availableAspectRatios.includes(aspectRatio)) {
      setAspectRatio(availableAspectRatios[0] ?? '1:1');
    }
    if (!availableResolutions.includes(resolution)) {
      setResolution(availableResolutions[0] ?? '1024x1024');
    }
  }, [selectedModelId, availableAspectRatios, availableResolutions, aspectRatio, resolution]);

  const enhanceMutation = useMutation({
    mutationFn: () =>
      avinnaApi.enhancePrompt({
        prompt,
        aspectRatio,
      }),
    onSuccess: (res) => {
      setEnhancedPrompt(res.enhancedPrompt);
      if (!negativePrompt.trim()) {
        setNegativePrompt(res.negativePromptSuggestion);
      }
      setCreativeNotes(res.creativeNotes);
      setFeedbackError(null);
    },
    onError: (err) => {
      const apiErr = err instanceof ApiError ? err : null;
      setFeedbackError({
        title:
          apiErr?.code === 'QUOTA_EXHAUSTED'
            ? 'Gemini Free Quota Exhausted'
            : 'Prompt Enhancement Unavailable',
        message: err instanceof Error ? err.message : 'Unable to enhance prompt.',
        tone: apiErr?.code === 'QUOTA_EXHAUSTED' ? 'warning' : 'error',
      });
    },
  });

  const analyzeRefMutation = useMutation({
    mutationFn: (dataUrl: string) =>
      avinnaApi.describeImage({
        imageDataUrl: dataUrl,
        goal: 'Extract lighting, composition, and material traits to guide image generation.',
      }),
    onSuccess: (res) => {
      setReferenceAnalysis(`${res.description} (${res.visualTraits})`);
      if (!prompt.trim()) {
        setPrompt(res.description);
      }
      setFeedbackError(null);
    },
    onError: (err) => {
      setFeedbackError({
        title: 'Reference Analysis Error',
        message: err instanceof Error ? err.message : 'Unable to analyze reference image.',
        tone: 'error',
      });
    },
  });

  const generateMutation = useMutation({
    mutationFn: (override?: {
      prompt?: string;
      negativePrompt?: string;
      aspectRatio?: string;
      resolution?: string;
    }) =>
      avinnaApi.generateImage({
        prompt: (override?.prompt ?? prompt).trim(),
        enhancedPrompt: override ? null : enhancedPrompt.trim() || null,
        negativePrompt: (override?.negativePrompt ?? negativePrompt).trim() || null,
        modelId: selectedModelId,
        aspectRatio: override?.aspectRatio ?? aspectRatio,
        resolution: override?.resolution ?? resolution,
        projectId: projectId || null,
        seed: seedInput.trim() ? Number(seedInput.trim()) : undefined,
        referenceImageDataUrl: referenceDataUrl,
      }),
    onSuccess: async (res) => {
      setActiveGeneration(res.generation);
      setFeedbackError(null);
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: async (err) => {
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
      await queryClient.invalidateQueries({ queryKey: ['ai', 'providers'] });
      const apiErr = err instanceof ApiError ? err : null;
      setFeedbackError({
        title:
          apiErr?.code === 'QUOTA_EXHAUSTED'
            ? 'Free-Tier Quota Exhausted'
            : apiErr?.code === 'PROVIDER_NOT_CONFIGURED'
              ? 'Image Provider Credentials Required'
              : 'Generation Failed',
        message: err instanceof Error ? err.message : 'Image generation failed.',
        tone: apiErr?.code === 'PROVIDER_NOT_CONFIGURED' ? 'warning' : 'error',
      });
    },
  });

  const favoriteMutation = useMutation({
    mutationFn: avinnaApi.toggleFavorite,
    onSuccess: async (res, id) => {
      setFeedbackError(null);
      if (activeGeneration?.id === id) {
        setActiveGeneration({ ...activeGeneration, isFavorite: res.isFavorite });
      }
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
    },
    onError: (err) => {
      setFeedbackError({
        title: 'Favorite Update Failed',
        message: err instanceof Error ? err.message : 'Unable to update favorite state.',
        tone: 'error',
      });
    },
  });

  const assignProjectMutation = useMutation({
    mutationFn: ({ id, targetProjectId }: { id: string; targetProjectId: string | null }) =>
      avinnaApi.assignGenerationProject(id, targetProjectId),
    onSuccess: async (res) => {
      setFeedbackError(null);
      setActiveGeneration(res.generation);
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setFeedbackError({
        title: 'Project Assignment Failed',
        message: err instanceof Error ? err.message : 'Unable to assign asset to project.',
        tone: 'error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: avinnaApi.deleteGeneration,
    onSuccess: async (_res, id) => {
      setPendingDelete(null);
      setFeedbackError(null);
      if (activeGeneration?.id === id) setActiveGeneration(null);
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setPendingDelete(null);
      setFeedbackError({
        title: 'Delete Failed',
        message: err instanceof Error ? err.message : 'Unable to delete generation.',
        tone: 'error',
      });
    },
  });

  const handleReferenceUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setReferenceDataUrl(dataUrl);
      setReferenceAnalysis(null);
      setFeedbackError(null);
    } catch (err) {
      setFeedbackError({
        title: 'Invalid Reference Upload',
        message: err instanceof Error ? err.message : 'Failed to load image.',
        tone: 'error',
      });
    }
  };

  const imageProviders = (providersQuery.data?.providers ?? []).filter((p) => p.category === 'image');
  const anyImageProviderReady = imageProviders.some((p) => p.status === 'ready');
  const history = (historyQuery.data?.generations ?? []).filter((g) => g.type === 'image');
  const displayedGeneration = activeGeneration ?? history[0] ?? null;
  const displayedAsset = displayedGeneration?.assets[0] ?? null;

  return (
    <div className="space-y-6">
      {!providersQuery.isLoading && !providersQuery.isError && !anyImageProviderReady ? (
        <InlineBanner
          tone="warning"
          title="Image Provider Secrets Not Configured"
          message="Cloudflare Workers AI (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN) or Hugging Face (HUGGINGFACE_API_TOKEN) must be configured in server Secrets to render images. Gemini Prompt Enhancement is ready to use now."
        />
      ) : null}

      {modelsQuery.isError || providersQuery.isError ? (
        <InlineBanner
          tone="error"
          title="AI Registry Connection Issue"
          message="Could not load registered image models or provider readiness."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void modelsQuery.refetch();
                void providersQuery.refetch();
              }}
            >
              Retry
            </Button>
          }
        />
      ) : null}

      {feedbackError ? (
        <InlineBanner
          tone={feedbackError.tone}
          title={feedbackError.title}
          message={feedbackError.message}
        />
      ) : null}

      <div className="grid xl:grid-cols-12 gap-6 items-start">
        {/* Left Control Console */}
        <Surface className="xl:col-span-5 p-4 sm:p-6 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="studio-creative-prompt" className="text-xs font-medium text-[#C4C4D4]">
                Creative Prompt
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={prompt.trim().length < 2 || enhanceMutation.isPending}
                onClick={() => enhanceMutation.mutate()}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#C4B5FD]" />
                {enhanceMutation.isPending ? 'Enhancing...' : 'Enhance with Gemini'}
              </Button>
            </div>
            <Textarea
              id="studio-creative-prompt"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Brutalist concrete pavilion overlooking twilight fjord, warm architectural tungsten interior glow, Leica 35mm..."
            />
          </div>

          {enhancedPrompt ? (
            <div className="space-y-2 pt-1 border-t border-white/[0.07]">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="studio-enhanced-prompt" className="text-xs font-medium text-[#C4B5FD]">
                  Gemini Enhanced Prompt
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setEnhancedPrompt('');
                    setCreativeNotes('');
                  }}
                  className="text-xs text-[#84849A] hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <Textarea
                id="studio-enhanced-prompt"
                rows={3}
                value={enhancedPrompt}
                onChange={(e) => setEnhancedPrompt(e.target.value)}
              />
              {creativeNotes ? (
                <p className="text-xs text-[#8E8EA4] leading-relaxed">{creativeNotes}</p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="studio-negative-prompt" className="text-xs font-medium text-[#C4C4D4]">
                Negative Prompt
              </label>
              {selectedModel && !selectedModel.supportsNegativePrompt ? (
                <span className="text-[11px] text-[#7A7A90]">Ignored by selected model</span>
              ) : null}
            </div>
            <Input
              id="studio-negative-prompt"
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder="blurry, distorted proportions, watermark, text overlay"
            />
          </div>

          {/* Reference Image Upload */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#C4C4D4]">
                Reference Image (Optional)
              </span>
              {referenceDataUrl ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => analyzeRefMutation.mutate(referenceDataUrl)}
                    disabled={analyzeRefMutation.isPending}
                    className="text-xs text-[#C4B5FD] hover:text-white cursor-pointer disabled:opacity-45"
                  >
                    {analyzeRefMutation.isPending ? 'Analyzing...' : 'Describe with Gemini'}
                  </button>
                  <button
                    type="button"
                    aria-label="Remove reference image"
                    onClick={() => {
                      setReferenceDataUrl(null);
                      setReferenceAnalysis(null);
                    }}
                    className="p-1 text-[#84849A] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : null}
            </div>

            {referenceDataUrl ? (
              <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#101016] border border-white/10">
                <img
                  src={referenceDataUrl}
                  alt="Uploaded reference preview"
                  className="w-14 h-14 rounded object-cover shrink-0"
                />
                <div className="min-w-0 text-xs text-[#9E9EB2]">
                  <div className="text-white font-medium">Reference image attached</div>
                  <p className="truncate">
                    {referenceAnalysis || 'Sent for supported image-to-image adapters.'}
                  </p>
                </div>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 min-h-[64px] px-3 py-2 rounded-lg border border-dashed border-white/15 bg-[#101016] hover:border-[#A78BFA]/50 transition-colors cursor-pointer text-xs text-[#9898AC] text-center">
                <Upload className="w-4 h-4 text-[#A78BFA] shrink-0" />
                <span>Upload PNG, JPEG, or WEBP reference (max 8MB)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleReferenceUpload}
                  className="hidden"
                />
              </label>
            )}
          </div>

          {/* Model & Routing Parameters */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="studio-model-select" className="block text-xs font-medium text-[#C4C4D4]">
                Model Selection
              </label>
              <Select
                id="studio-model-select"
                value={selectedModelId}
                onChange={(e) => setSelectedModelId(e.target.value)}
              >
                <option value="auto">Auto Route (Available Free Provider)</option>
                {imageModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.displayName} {model.isAvailable ? '— Ready' : '— Unconfigured'}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="studio-aspect-select" className="block text-xs font-medium text-[#C4C4D4]">
                Aspect Ratio
              </label>
              <Select
                id="studio-aspect-select"
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value)}
              >
                {availableAspectRatios.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="studio-res-select" className="block text-xs font-medium text-[#C4C4D4]">
                Resolution
              </label>
              <Select
                id="studio-res-select"
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
              >
                {availableResolutions.map((resOpt) => (
                  <option key={resOpt} value={resOpt}>
                    {resOpt}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="studio-project-select" className="block text-xs font-medium text-[#C4C4D4]">
                Project
              </label>
              <Select
                id="studio-project-select"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {(projectsQuery.data?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="studio-seed-input" className="block text-xs font-medium text-[#C4C4D4]">
                Seed (Optional)
              </label>
              <Input
                id="studio-seed-input"
                type="number"
                min={0}
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                placeholder="Random"
              />
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            className="w-full"
            disabled={prompt.trim().length < 2 || generateMutation.isPending}
            onClick={() => generateMutation.mutate(undefined)}
          >
            <ImageIcon className="w-4 h-4" />
            {generateMutation.isPending ? 'Generating Image...' : 'Generate Image'}
          </Button>
        </Surface>

        {/* Right Canvas Preview + History */}
        <div className="xl:col-span-7 space-y-6">
          <Surface className="overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#9E9EB2] tabular-nums">
                {generateMutation.isPending
                  ? 'Routing request through Avinna AI Engine...'
                  : displayedGeneration
                    ? `${displayedGeneration.modelId ?? 'Pending'} · ${displayedGeneration.resolution} · ${formatDurationMs(
                        displayedGeneration.durationMs,
                      )}`
                    : 'Production Canvas'}
              </div>

              {displayedGeneration ? (
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={favoriteMutation.isPending}
                    onClick={() => favoriteMutation.mutate(displayedGeneration.id)}
                    title="Toggle Favorite"
                    aria-label="Toggle Favorite"
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        displayedGeneration.isFavorite
                          ? 'fill-[#A78BFA] text-[#A78BFA]'
                          : 'text-[#9E9EB2]'
                      }`}
                    />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={generateMutation.isPending}
                    onClick={() => {
                      setPrompt(displayedGeneration.prompt);
                      setNegativePrompt(displayedGeneration.negativePrompt ?? '');
                      setAspectRatio(displayedGeneration.aspectRatio);
                      setResolution(displayedGeneration.resolution);
                      generateMutation.mutate({
                        prompt: displayedGeneration.prompt,
                        negativePrompt: displayedGeneration.negativePrompt ?? '',
                        aspectRatio: displayedGeneration.aspectRatio,
                        resolution: displayedGeneration.resolution,
                      });
                    }}
                    title="Regenerate"
                    aria-label="Regenerate prompt"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </Button>
                  {displayedAsset ? (
                    <a
                      href={displayedAsset.publicUrl}
                      download={`avinna_${displayedGeneration.id}.png`}
                      className="inline-flex items-center justify-center min-h-[38px] sm:min-h-[36px] h-9 px-3.5 rounded-lg text-xs font-medium bg-[#1B1B24] text-[#F4F4F8] hover:bg-[#242430] border border-white/10 gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </a>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={deleteMutation.isPending}
                    onClick={() => setPendingDelete(displayedGeneration)}
                    title="Delete generation"
                    aria-label="Delete generation"
                  >
                    <Trash2 className="w-4 h-4 text-[#FCA5A5]" />
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="min-h-[300px] sm:min-h-[380px] bg-[#0E0E14] flex items-center justify-center p-4">
              {generateMutation.isPending ? (
                <div className="w-full max-w-md space-y-3 text-center">
                  <Skeleton className="h-64 sm:h-72 w-full" />
                  <p className="text-xs text-[#9898AC]">
                    Submitting request and storing output asset...
                  </p>
                </div>
              ) : displayedAsset ? (
                <img
                  src={displayedAsset.publicUrl}
                  alt={displayedGeneration?.prompt || 'Generated image'}
                  referrerPolicy="no-referrer"
                  className="max-h-[480px] sm:max-h-[540px] w-auto rounded-lg object-contain"
                />
              ) : displayedGeneration?.status === 'failed' ? (
                <div className="max-w-md text-center space-y-2 p-4 sm:p-6">
                  <div className="text-sm font-medium text-[#FCA5A5]">
                    {displayedGeneration.errorCode || 'Generation Failed'}
                  </div>
                  <p className="text-xs text-[#9E9EB2] leading-relaxed">
                    {displayedGeneration.errorMessage}
                  </p>
                </div>
              ) : (
                <div className="max-w-sm text-center space-y-2 p-6 sm:p-8">
                  <ImageIcon className="w-8 h-8 text-[#6E6E82] mx-auto" />
                  <div className="text-sm font-medium text-white">Ready to Generate</div>
                  <p className="text-xs text-[#84849A] leading-relaxed">
                    Enter a prompt, optionally enhance it with Gemini, and select an image model to
                    begin.
                  </p>
                </div>
              )}
            </div>

            {displayedGeneration ? (
              <div className="px-4 sm:px-5 py-4 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                <p className="text-xs text-[#B4B4C6] line-clamp-2 max-w-xl">
                  {displayedGeneration.enhancedPrompt || displayedGeneration.prompt}
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <label htmlFor="canvas-assign-project" className="text-xs text-[#7A7A90]">
                    Project:
                  </label>
                  <Select
                    id="canvas-assign-project"
                    className="h-9 sm:w-44 text-xs"
                    disabled={assignProjectMutation.isPending}
                    value={displayedGeneration.projectId ?? ''}
                    onChange={(e) =>
                      assignProjectMutation.mutate({
                        id: displayedGeneration.id,
                        targetProjectId: e.target.value || null,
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
            ) : null}
          </Surface>

          {/* Generation History Strip */}
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-white">
              Recent Studio History
            </h3>
            {historyQuery.isLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Skeleton className="aspect-square" />
                <Skeleton className="aspect-square" />
                <Skeleton className="aspect-square" />
                <Skeleton className="aspect-square" />
              </div>
            ) : historyQuery.isError ? (
              <InlineBanner
                tone="error"
                title="Unable to load generation history"
                message="Could not retrieve recent studio history."
                action={
                  <Button variant="secondary" size="sm" onClick={() => void historyQuery.refetch()}>
                    Retry
                  </Button>
                }
              />
            ) : history.length === 0 ? (
              <EmptyState
                icon={<ImageIcon className="w-5 h-5" />}
                title="Generation history is empty"
                description="Completed and failed image requests will appear here with full metadata."
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {history.slice(0, 8).map((item) => {
                  const thumb = item.assets[0];
                  const isSelected = displayedGeneration?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveGeneration(item)}
                      className={`group text-left rounded-lg overflow-hidden border transition-colors cursor-pointer bg-[#14141C] ${
                        isSelected
                          ? 'border-[#A78BFA]'
                          : 'border-white/[0.08] hover:border-white/25'
                      }`}
                    >
                      <div className="aspect-square bg-[#0E0E14] overflow-hidden">
                        {thumb ? (
                          <img
                            src={thumb.publicUrl}
                            alt={item.prompt}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center p-2 text-[11px] text-[#7A7A90] text-center">
                            {item.status}
                          </div>
                        )}
                      </div>
                      <div className="p-2 text-[11px] text-[#9898AC] truncate">
                        {item.prompt}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete Generation"
        description="Delete this generation and any stored output image? This action cannot be undone."
        confirmLabel="Delete Asset"
        isPending={deleteMutation.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete && !deleteMutation.isPending) {
            deleteMutation.mutate(pendingDelete.id);
          }
        }}
      />
    </div>
  );
}

