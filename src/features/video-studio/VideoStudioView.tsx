import { useEffect, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Film,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
  Upload,
  Video,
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
import { ApiError, avinnaApi } from '../../lib/api-client.ts';
import { formatDurationMs, formatShortDate, readFileAsDataUrl } from '../../lib/utils.ts';
import type { VideoJobRecord, VideoProjectRecord, VideoSceneItem } from '../../shared/types.ts';

export interface VideoStudioSeed {
  characterId?: string;
  outfitId?: string;
  locationId?: string;
  poseId?: string;
}

export function VideoStudioView({ seedRequest }: { seedRequest?: VideoStudioSeed | null }) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'console' | 'projects'>('console');
  const [mode, setMode] = useState<'text_to_video' | 'image_to_video'>('text_to_video');
  const [projectId, setProjectId] = useState('');
  const [videoProjectId, setVideoProjectId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [sceneDescription, setSceneDescription] = useState('');
  const [shotDescription, setShotDescription] = useState('');
  const [cameraMovement, setCameraMovement] = useState('slow_push_in');
  const [durationSeconds, setDurationSeconds] = useState(5);
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [characterId, setCharacterId] = useState(seedRequest?.characterId ?? '');
  const [characterLock, setCharacterLock] = useState(true);
  const [outfitId, setOutfitId] = useState(seedRequest?.outfitId ?? '');
  const [locationId, setLocationId] = useState(seedRequest?.locationId ?? '');
  const [poseId, setPoseId] = useState(seedRequest?.poseId ?? '');
  const [referenceDataUrl, setReferenceDataUrl] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: 'error' | 'warning' | 'info' | 'success'; title: string; message: string } | null>(null);

  // Video Project creation/editing state
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [selectedVideoProj, setSelectedVideoProj] = useState<VideoProjectRecord | null>(null);
  const [sceneTitle, setSceneTitle] = useState('');
  const [scenePrompt, setScenePrompt] = useState('');
  const [pendingDeleteJob, setPendingDeleteJob] = useState<VideoJobRecord | null>(null);

  useEffect(() => {
    if (seedRequest) {
      if (seedRequest.characterId) {
        setCharacterId(seedRequest.characterId);
        setCharacterLock(true);
      }
      if (seedRequest.outfitId) setOutfitId(seedRequest.outfitId);
      if (seedRequest.locationId) setLocationId(seedRequest.locationId);
      if (seedRequest.poseId) setPoseId(seedRequest.poseId);
    }
  }, [seedRequest]);

  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: avinnaApi.listProjects });
  const videoProjectsQuery = useQuery({ queryKey: ['video-projects'], queryFn: avinnaApi.listVideoProjects });
  const videoJobsQuery = useQuery({ queryKey: ['video-jobs'], queryFn: avinnaApi.listVideoJobs });
  const charactersQuery = useQuery({ queryKey: ['characters'], queryFn: avinnaApi.listCharacters });
  const outfitsQuery = useQuery({ queryKey: ['outfits'], queryFn: avinnaApi.listOutfits });
  const locationsQuery = useQuery({ queryKey: ['locations'], queryFn: avinnaApi.listLocations });
  const posesQuery = useQuery({ queryKey: ['poses'], queryFn: avinnaApi.listPoses });

  const createJobMutation = useMutation({
    mutationFn: () =>
      avinnaApi.createVideoJob({
        projectId: projectId || null,
        videoProjectId: videoProjectId || null,
        mode,
        prompt: prompt.trim(),
        negativePrompt: negativePrompt.trim() || null,
        sceneDescription: sceneDescription.trim(),
        shotDescription: shotDescription.trim(),
        cameraMovement,
        durationSeconds,
        aspectRatio,
        characterId: characterId || null,
        characterLock,
        outfitId: outfitId || null,
        locationId: locationId || null,
        poseId: poseId || null,
        referenceImageDataUrl: referenceDataUrl,
      }),
    onSuccess: async () => {
      setBanner({
        tone: 'success',
        title: 'Video Generation Dispatched',
        message: 'Video asset rendered and stored.',
      });
      await queryClient.invalidateQueries({ queryKey: ['video-jobs'] });
    },
    onError: async (err) => {
      await queryClient.invalidateQueries({ queryKey: ['video-jobs'] });
      const apiErr = err instanceof ApiError ? err : null;
      setBanner({
        tone: apiErr?.code === 'PROVIDER_NOT_CONFIGURED' ? 'warning' : 'error',
        title:
          apiErr?.code === 'PROVIDER_NOT_CONFIGURED'
            ? 'Video Job Saved — External Video Provider Unconfigured'
            : 'Video Job Failed',
        message: err instanceof Error ? err.message : 'Unable to execute video generation.',
      });
    },
  });

  const retryJobMutation = useMutation({
    mutationFn: avinnaApi.regenerateVideoJob,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['video-jobs'] });
    },
    onError: async (err) => {
      await queryClient.invalidateQueries({ queryKey: ['video-jobs'] });
      setBanner({
        tone: 'warning',
        title: 'Regenerate Status',
        message: err instanceof Error ? err.message : 'Video provider is unconfigured.',
      });
    },
  });

  const deleteJobMutation = useMutation({
    mutationFn: avinnaApi.deleteVideoJob,
    onSuccess: async () => {
      setPendingDeleteJob(null);
      await queryClient.invalidateQueries({ queryKey: ['video-jobs'] });
    },
  });

  const createVideoProjMutation = useMutation({
    mutationFn: () =>
      avinnaApi.createVideoProject({
        projectId: projectId || null,
        title: newProjTitle.trim(),
        description: newProjDesc.trim(),
        aspectRatio,
        defaultDurationSeconds: durationSeconds,
        scenes: [],
      }),
    onSuccess: async (res) => {
      setNewProjTitle('');
      setNewProjDesc('');
      setSelectedVideoProj(res.videoProject);
      setVideoProjectId(res.videoProject.id);
      await queryClient.invalidateQueries({ queryKey: ['video-projects'] });
    },
  });

  const updateVideoProjMutation = useMutation({
    mutationFn: ({ id, scenes }: { id: string; scenes: VideoSceneItem[] }) =>
      avinnaApi.updateVideoProject(id, { scenes }),
    onSuccess: async (res) => {
      setSelectedVideoProj(res.videoProject);
      await queryClient.invalidateQueries({ queryKey: ['video-projects'] });
    },
  });

  const deleteVideoProjMutation = useMutation({
    mutationFn: avinnaApi.deleteVideoProject,
    onSuccess: async (_res, id) => {
      if (selectedVideoProj?.id === id) setSelectedVideoProj(null);
      await queryClient.invalidateQueries({ queryKey: ['video-projects'] });
    },
  });

  const handleUploadRef = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setReferenceDataUrl(dataUrl);
    } catch (err) {
      setBanner({
        tone: 'error',
        title: 'Invalid Reference Image',
        message: err instanceof Error ? err.message : 'Unable to read file.',
      });
    }
  };

  const addSceneToSelectedProject = () => {
    if (!selectedVideoProj || !sceneTitle.trim()) return;
    const nextScene: VideoSceneItem = {
      id: crypto.randomUUID(),
      orderIndex: selectedVideoProj.scenes.length,
      title: sceneTitle.trim(),
      sceneDescription: scenePrompt.trim() || prompt.trim(),
      shotDescription,
      cameraMovement,
      durationSeconds,
      aspectRatio,
      characterId: characterId || null,
      characterLock,
      outfitId: outfitId || null,
      locationId: locationId || null,
      poseId: poseId || null,
      referenceImageUrl: null,
    };
    const nextScenes = [...selectedVideoProj.scenes, nextScene].map((s, idx) => ({ ...s, orderIndex: idx }));
    setSceneTitle('');
    setScenePrompt('');
    updateVideoProjMutation.mutate({ id: selectedVideoProj.id, scenes: nextScenes });
  };

  const moveScene = (index: number, delta: -1 | 1) => {
    if (!selectedVideoProj) return;
    const target = index + delta;
    if (target < 0 || target >= selectedVideoProj.scenes.length) return;
    const copy = [...selectedVideoProj.scenes];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    updateVideoProjMutation.mutate({
      id: selectedVideoProj.id,
      scenes: copy.map((s, idx) => ({ ...s, orderIndex: idx })),
    });
  };

  const removeScene = (sceneId: string) => {
    if (!selectedVideoProj) return;
    const nextScenes = selectedVideoProj.scenes
      .filter((s) => s.id !== sceneId)
      .map((s, idx) => ({ ...s, orderIndex: idx }));
    updateVideoProjMutation.mutate({ id: selectedVideoProj.id, scenes: nextScenes });
  };

  const videoJobs = videoJobsQuery.data?.jobs ?? [];
  const videoProjects = videoProjectsQuery.data?.videoProjects ?? [];

  return (
    <div className="space-y-6">
      <InlineBanner
        tone="warning"
        title="Video Provider Adapter Unconfigured"
        message="Video Studio scenes, Character Lock, camera direction, and job history are active. Video generation jobs record cleanly as unconfigured until a real external video provider adapter is connected."
      />

      <div className="flex flex-wrap gap-2">
        <Button
          variant={activeTab === 'console' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('console')}
        >
          <Video className="w-4 h-4" />
          Generation Console & Queue
        </Button>
        <Button
          variant={activeTab === 'projects' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setActiveTab('projects')}
        >
          <Film className="w-4 h-4" />
          Video Projects & Scene Sequence ({videoProjects.length})
        </Button>
      </div>

      {banner ? <InlineBanner tone={banner.tone} title={banner.title} message={banner.message} /> : null}

      {activeTab === 'console' ? (
        <div className="grid xl:grid-cols-12 gap-6 items-start">
          <Surface className="xl:col-span-5 p-5 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant={mode === 'text_to_video' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setMode('text_to_video')}
              >
                Text-to-Video
              </Button>
              <Button
                variant={mode === 'image_to_video' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setMode('image_to_video')}
              >
                Image-to-Video
              </Button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Workspace Project</option>
                {(projectsQuery.data?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select value={videoProjectId} onChange={(e) => setVideoProjectId(e.target.value)}>
                <option value="">No Video Project</option>
                {videoProjects.map((vp) => (
                  <option key={vp.id} value={vp.id}>
                    {vp.title}
                  </option>
                ))}
              </Select>
            </div>

            <Textarea
              rows={3}
              placeholder="Primary video motion prompt..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <Input
              placeholder="Scene description (setting, lighting, action)"
              value={sceneDescription}
              onChange={(e) => setSceneDescription(e.target.value)}
            />
            <Input
              placeholder="Shot description (lens, framing, beat)"
              value={shotDescription}
              onChange={(e) => setShotDescription(e.target.value)}
            />

            <div className="grid grid-cols-3 gap-2.5">
              <Select value={cameraMovement} onChange={(e) => setCameraMovement(e.target.value)}>
                <option value="static">Static</option>
                <option value="slow_push_in">Slow Push In</option>
                <option value="pull_back">Pull Back</option>
                <option value="orbit_left">Orbit Left</option>
                <option value="pan_right">Pan Right</option>
                <option value="handheld_follow">Handheld</option>
              </Select>
              <Select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
                <option value="1:1">1:1</option>
                <option value="4:5">4:5</option>
              </Select>
              <Input
                type="number"
                min={2}
                max={30}
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(Number(e.target.value) || 5)}
                title="Duration seconds"
              />
            </div>

            <div className="p-3 rounded-lg bg-[#101016] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#C4B5FD]">Character Lock & Context</span>
                {characterId ? (
                  <button
                    type="button"
                    onClick={() => setCharacterLock((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs text-[#DDD6FE] cursor-pointer"
                  >
                    {characterLock ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    {characterLock ? 'Locked' : 'Unlocked'}
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                  <option value="">No Character</option>
                  {(charactersQuery.data?.characters ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <Select value={outfitId} onChange={(e) => setOutfitId(e.target.value)}>
                  <option value="">No Outfit</option>
                  {(outfitsQuery.data?.outfits ?? []).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
                <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">No Location</option>
                  {(locationsQuery.data?.locations ?? []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
                <Select value={poseId} onChange={(e) => setPoseId(e.target.value)}>
                  <option value="">No Pose</option>
                  {(posesQuery.data?.poses ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              {referenceDataUrl ? (
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#101016] border border-white/10">
                  <div className="flex items-center gap-2.5">
                    <img src={referenceDataUrl} alt="Video ref" className="w-12 h-12 rounded object-cover" />
                    <span className="text-xs text-[#C4C4D4]">Keyframe reference attached</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReferenceDataUrl(null)}
                    className="p-1 text-[#9898AC] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 py-3 px-3 rounded-lg border border-dashed border-white/15 bg-[#101016] hover:border-[#A78BFA]/50 text-xs text-[#9898AC] cursor-pointer">
                  <Upload className="w-4 h-4 text-[#A78BFA]" />
                  <span>
                    {mode === 'image_to_video'
                      ? 'Upload Start Keyframe Image (PNG/JPEG/WEBP)'
                      : 'Optional Conditioning Frame'}
                  </span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadRef} className="hidden" />
                </label>
              )}
            </div>

            <Input
              placeholder="Negative prompt (optional)"
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
            />

            <Button
              variant="primary"
              className="w-full"
              disabled={prompt.trim().length < 2 || createJobMutation.isPending}
              onClick={() => createJobMutation.mutate()}
            >
              <Film className="w-4 h-4" />
              {createJobMutation.isPending ? 'Dispatching...' : 'Create Video Generation Job'}
            </Button>
          </Surface>

          <div className="xl:col-span-7 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">
              Video Job Queue & History ({videoJobs.length})
            </h3>
            {videoJobsQuery.isLoading ? (
              <Skeleton className="h-48" />
            ) : videoJobs.length === 0 ? (
              <EmptyState
                icon={<Film className="w-5 h-5" />}
                title="No video jobs yet"
                description="Submit a Text-to-Video or Image-to-Video job to queue and track scene renders."
              />
            ) : (
              <div className="space-y-3">
                {videoJobs.map((job) => (
                  <Surface key={job.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-medium text-white line-clamp-2">{job.prompt}</div>
                        <div className="text-xs text-[#84849A] tabular-nums">
                          {job.mode === 'image_to_video' ? 'Image-to-Video' : 'Text-to-Video'} · {job.aspectRatio} ·{' '}
                          {job.durationSeconds}s · {job.cameraMovement} · {job.status} · {formatDurationMs(job.durationMs)} ·{' '}
                          {formatShortDate(job.createdAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => retryJobMutation.mutate(job.id)}
                          title="Regenerate / Retry"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </Button>
                        {job.outputPublicUrl ? (
                          <a
                            href={job.outputPublicUrl}
                            download={`avinna_video_${job.id}.mp4`}
                            className="p-2 rounded-lg text-[#B4B4C6] hover:text-white hover:bg-white/[0.06]"
                            title="Download Video"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setPendingDeleteJob(job)}
                          title="Delete Job"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                        </Button>
                      </div>
                    </div>

                    {job.outputPublicUrl ? (
                      <video controls src={job.outputPublicUrl} className="w-full rounded-lg bg-black max-h-72" />
                    ) : job.errorMessage ? (
                      <div className="text-xs text-[#FCD34D] bg-[#211A10] border border-[#D97706]/30 rounded-lg px-3 py-2">
                        {job.errorCode}: {job.errorMessage}
                      </div>
                    ) : null}
                  </Surface>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <Surface className="lg:col-span-4 p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-white">Create Video Project</h3>
            <Input
              placeholder="Video Project Title"
              value={newProjTitle}
              onChange={(e) => setNewProjTitle(e.target.value)}
            />
            <Textarea
              rows={3}
              placeholder="Description / creative direction..."
              value={newProjDesc}
              onChange={(e) => setNewProjDesc(e.target.value)}
            />
            <Button
              variant="primary"
              className="w-full"
              disabled={!newProjTitle.trim() || createVideoProjMutation.isPending}
              onClick={() => createVideoProjMutation.mutate()}
            >
              <Plus className="w-4 h-4" />
              Create Video Project
            </Button>

            <div className="space-y-2 pt-3 border-t border-white/[0.08]">
              {videoProjects.map((vp) => (
                <div
                  key={vp.id}
                  onClick={() => {
                    setSelectedVideoProj(vp);
                    setVideoProjectId(vp.id);
                  }}
                  className={`p-3 rounded-lg border cursor-pointer flex items-center justify-between gap-2 ${
                    selectedVideoProj?.id === vp.id
                      ? 'border-[#A78BFA] bg-[#8B5CF6]/10'
                      : 'border-white/10 bg-[#101016] hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{vp.title}</div>
                    <div className="text-xs text-[#84849A]">
                      {vp.scenes.length} scenes · {vp.aspectRatio}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteVideoProjMutation.mutate(vp.id);
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                  </Button>
                </div>
              ))}
            </div>
          </Surface>

          <Surface className="lg:col-span-8 p-5 space-y-4">
            {selectedVideoProj ? (
              <>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">{selectedVideoProj.title}</h3>
                    <p className="text-xs text-[#9E9EB2]">{selectedVideoProj.description || 'Ordered scene sequence'}</p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-2.5 bg-[#101016] p-3 rounded-lg border border-white/[0.08]">
                  <Input
                    placeholder="Scene Title"
                    value={sceneTitle}
                    onChange={(e) => setSceneTitle(e.target.value)}
                  />
                  <Input
                    placeholder="Scene action prompt"
                    value={scenePrompt}
                    onChange={(e) => setScenePrompt(e.target.value)}
                  />
                  <Button variant="primary" size="sm" disabled={!sceneTitle.trim()} onClick={addSceneToSelectedProject}>
                    <Plus className="w-4 h-4" />
                    Add Ordered Scene
                  </Button>
                </div>

                {selectedVideoProj.scenes.length === 0 ? (
                  <div className="text-xs text-[#84849A] py-8 text-center">
                    No scenes added yet. Add ordered scenes to plan and dispatch video sequences.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {selectedVideoProj.scenes.map((scene, idx) => (
                      <div
                        key={scene.id}
                        className="p-3.5 rounded-lg bg-[#101016] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-medium text-white">
                            #{idx + 1} · {scene.title}
                          </div>
                          <div className="text-xs text-[#9E9EB2]">
                            {scene.sceneDescription || 'No scene prompt'} · {scene.cameraMovement} · {scene.durationSeconds}s
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button variant="ghost" size="sm" disabled={idx === 0} onClick={() => moveScene(idx, -1)}>
                            <ArrowUp className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={idx === selectedVideoProj.scenes.length - 1}
                            onClick={() => moveScene(idx, 1)}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setPrompt(scene.sceneDescription || scene.title);
                              setSceneDescription(scene.sceneDescription);
                              setCameraMovement(scene.cameraMovement);
                              setDurationSeconds(scene.durationSeconds);
                              setAspectRatio(scene.aspectRatio);
                              setVideoProjectId(selectedVideoProj.id);
                              if (scene.characterId) setCharacterId(scene.characterId);
                              setActiveTab('console');
                            }}
                          >
                            Load in Console
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => removeScene(scene.id)}>
                            <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <EmptyState
                icon={<Film className="w-5 h-5" />}
                title="Select or create a Video Project"
                description="Organize multi-scene video sequences, camera movements, and character locks."
              />
            )}
          </Surface>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteJob !== null}
        title="Delete Video Job"
        description="Delete this video generation job and any attached reference assets?"
        confirmLabel="Delete Job"
        isPending={deleteJobMutation.isPending}
        onCancel={() => setPendingDeleteJob(null)}
        onConfirm={() => {
          if (pendingDeleteJob) deleteJobMutation.mutate(pendingDeleteJob.id);
        }}
      />
    </div>
  );
}
