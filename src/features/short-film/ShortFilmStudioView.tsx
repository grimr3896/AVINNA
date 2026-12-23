import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Clapperboard,
  Download,
  Plus,
  Sparkles,
  Trash2,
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
import { avinnaApi } from '../../lib/api-client.ts';
import { formatShortDate } from '../../lib/utils.ts';
import type { FilmProjectRecord, FilmSceneItem, FilmShotItem } from '../../shared/types.ts';

export function ShortFilmStudioView() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [logline, setLogline] = useState('');
  const [genre, setGenre] = useState('Sci-Fi');
  const [aspectRatio, setAspectRatio] = useState('2.39:1');
  const [projectId, setProjectId] = useState('');

  const [selectedFilm, setSelectedFilm] = useState<FilmProjectRecord | null>(null);
  const [filmTab, setFilmTab] = useState<'script' | 'scenes' | 'timeline'>('script');
  const [pendingDelete, setPendingDelete] = useState<FilmProjectRecord | null>(null);
  const [banner, setBanner] = useState<{ tone: 'error' | 'warning' | 'success'; title: string; message: string } | null>(null);

  // Scene & shot builders
  const [sceneTitle, setSceneTitle] = useState('');
  const [sceneSummary, setSceneSummary] = useState('');
  const [sceneLocationId, setSceneLocationId] = useState('');
  const [shotTitle, setShotTitle] = useState('');
  const [shotFraming, setShotFraming] = useState('Wide 24mm');
  const [shotMovement, setShotMovement] = useState('Slow Dolly');
  const [shotDuration, setShotDuration] = useState(4);

  const filmsQuery = useQuery({ queryKey: ['film-projects'], queryFn: avinnaApi.listFilmProjects });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: avinnaApi.listProjects });
  const charactersQuery = useQuery({ queryKey: ['characters'], queryFn: avinnaApi.listCharacters });
  const locationsQuery = useQuery({ queryKey: ['locations'], queryFn: avinnaApi.listLocations });
  const outfitsQuery = useQuery({ queryKey: ['outfits'], queryFn: avinnaApi.listOutfits });

  const createFilmMutation = useMutation({
    mutationFn: () =>
      avinnaApi.createFilmProject({
        projectId: projectId || null,
        title: title.trim(),
        logline: logline.trim(),
        genre: genre.trim(),
        aspectRatio,
        scriptText: '',
        characterIds: [],
        locationIds: [],
        outfitIds: [],
        scenes: [],
        assemblyStatus: 'requires_video_provider',
      }),
    onSuccess: async (res) => {
      setTitle('');
      setLogline('');
      setSelectedFilm(res.film);
      await queryClient.invalidateQueries({ queryKey: ['film-projects'] });
    },
    onError: (err) => setBanner({ tone: 'error', title: 'Film Error', message: err instanceof Error ? err.message : 'Failed.' }),
  });

  const updateFilmMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<FilmProjectRecord> }) =>
      avinnaApi.updateFilmProject(id, patch),
    onSuccess: async (res) => {
      setSelectedFilm(res.film);
      await queryClient.invalidateQueries({ queryKey: ['film-projects'] });
    },
  });

  const deleteFilmMutation = useMutation({
    mutationFn: avinnaApi.deleteFilmProject,
    onSuccess: async (_res, id) => {
      setPendingDelete(null);
      if (selectedFilm?.id === id) setSelectedFilm(null);
      await queryClient.invalidateQueries({ queryKey: ['film-projects'] });
    },
  });

  const draftStoryboardMutation = useMutation({
    mutationFn: () =>
      avinnaApi.generateCreativeBrief({
        mode: 'short_film_storyboard',
        brief: `${selectedFilm?.title}: ${selectedFilm?.logline || 'Short narrative film'}`,
        format: selectedFilm?.aspectRatio,
      }),
    onSuccess: (res) => {
      if (!selectedFilm) return;
      const appended = res.sections.map((s) => `## ${s.heading}\n${s.content}`).join('\n\n');
      updateFilmMutation.mutate({
        id: selectedFilm.id,
        patch: {
          scriptText: [selectedFilm.scriptText, appended].filter(Boolean).join('\n\n'),
        },
      });
    },
    onError: (err) => setBanner({ tone: 'error', title: 'Gemini Storyboard Error', message: err instanceof Error ? err.message : 'Unavailable.' }),
  });

  const addScene = () => {
    if (!selectedFilm || !sceneTitle.trim()) return;
    const nextScene: FilmSceneItem = {
      id: crypto.randomUUID(),
      orderIndex: selectedFilm.scenes.length,
      title: sceneTitle.trim(),
      summary: sceneSummary.trim(),
      scriptExcerpt: '',
      locationId: sceneLocationId || null,
      characterIds: [],
      outfitIds: [],
      storyboardPrompt: '',
      referenceImageUrl: null,
      shots: [],
      status: 'planned',
    };
    updateFilmMutation.mutate({
      id: selectedFilm.id,
      patch: { scenes: [...selectedFilm.scenes, nextScene] },
    });
    setSceneTitle('');
    setSceneSummary('');
  };

  const addShotToScene = (sceneId: string) => {
    if (!selectedFilm || !shotTitle.trim()) return;
    const updatedScenes = selectedFilm.scenes.map((sc) => {
      if (sc.id !== sceneId) return sc;
      const nextShot: FilmShotItem = {
        id: crypto.randomUUID(),
        orderIndex: sc.shots.length,
        shotNumber: `${sc.orderIndex + 1}.${sc.shots.length + 1}`,
        framing: shotFraming,
        cameraMovement: shotMovement,
        description: shotTitle.trim(),
        dialogue: '',
        durationSeconds: shotDuration,
        referenceUrl: null,
        status: 'planned',
      };
      return { ...sc, shots: [...sc.shots, nextShot] };
    });
    setShotTitle('');
    updateFilmMutation.mutate({ id: selectedFilm.id, patch: { scenes: updatedScenes } });
  };

  const toggleCastMember = (charId: string) => {
    if (!selectedFilm) return;
    const exists = selectedFilm.characterIds.includes(charId);
    const next = exists
      ? selectedFilm.characterIds.filter((id) => id !== charId)
      : [...selectedFilm.characterIds, charId];
    updateFilmMutation.mutate({ id: selectedFilm.id, patch: { characterIds: next } });
  };

  const handleExportPackage = async (film: FilmProjectRecord) => {
    const pkg = await avinnaApi.exportFilmProject(film.id);
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${film.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-production-package.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const films = filmsQuery.data?.films ?? [];
  const totalRuntimeSeconds = selectedFilm
    ? selectedFilm.scenes.reduce(
        (sum, sc) => sum + sc.shots.reduce((s, sh) => s + (sh.durationSeconds || 0), 0),
        0,
      )
    : 0;

  return (
    <div className="space-y-6">
      <Surface className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#A78BFA]">Short Film Studio</div>
          <h2 className="font-display text-xl font-semibold text-white">
            Narrative Screenwriting, Cast DNA, Scene Storyboards & Production Timeline
          </h2>
          <p className="text-sm text-[#9E9EB2]">
            Plan complete short films with script authoring, ordered scenes & camera shots, cast/location
            assignments, runtime calculation, and production package export.
          </p>
        </div>
      </Surface>

      {banner ? <InlineBanner tone={banner.tone} title={banner.title} message={banner.message} /> : null}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <Surface className="lg:col-span-4 p-5 space-y-3.5">
          <h3 className="font-display text-base font-semibold text-white">New Short Film</h3>
          <Input placeholder="Film Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="grid grid-cols-2 gap-2.5">
            <Input placeholder="Genre" value={genre} onChange={(e) => setGenre(e.target.value)} />
            <Select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
              <option value="2.39:1">2.39:1 Anamorphic</option>
              <option value="16:9">16:9 Widescreen</option>
              <option value="4:3">4:3 Academy</option>
              <option value="9:16">9:16 Vertical</option>
            </Select>
          </div>
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Workspace Project</option>
            {(projectsQuery.data?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
          <Textarea rows={2} placeholder="Logline..." value={logline} onChange={(e) => setLogline(e.target.value)} />
          <Button
            variant="primary"
            className="w-full"
            disabled={!title.trim() || createFilmMutation.isPending}
            onClick={() => createFilmMutation.mutate()}
          >
            <Plus className="w-4 h-4" />
            Create Short Film
          </Button>

          <div className="space-y-2 pt-3 border-t border-white/[0.08]">
            {filmsQuery.isLoading ? (
              <Skeleton className="h-24" />
            ) : (
              films.map((film) => (
                <div
                  key={film.id}
                  onClick={() => setSelectedFilm(film)}
                  className={`p-3 rounded-lg border cursor-pointer flex items-center justify-between gap-2 ${
                    selectedFilm?.id === film.id
                      ? 'border-[#A78BFA] bg-[#8B5CF6]/10'
                      : 'border-white/10 bg-[#101016] hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{film.title}</div>
                    <div className="text-xs text-[#84849A]">
                      {film.genre} · {film.scenes.length} scenes · {formatShortDate(film.updatedAt)}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPendingDelete(film);
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </Surface>

        <Surface className="lg:col-span-8 p-5 space-y-5">
          {selectedFilm ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">{selectedFilm.title}</h3>
                  <div className="text-xs text-[#9E9EB2]">
                    {selectedFilm.genre} · {selectedFilm.aspectRatio} · {selectedFilm.scenes.length} scenes ·{' '}
                    {totalRuntimeSeconds}s estimated runtime
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={draftStoryboardMutation.isPending}
                    onClick={() => draftStoryboardMutation.mutate()}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#C4B5FD]" />
                    {draftStoryboardMutation.isPending ? 'Drafting...' : 'Draft Script Outline'}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => void handleExportPackage(selectedFilm)}>
                    <Download className="w-3.5 h-3.5" />
                    Export Package
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'script', label: 'Script & Cast' },
                  { id: 'scenes', label: `Scenes & Shots (${selectedFilm.scenes.length})` },
                  { id: 'timeline', label: 'Timeline & Assembly' },
                ].map((t) => (
                  <Button
                    key={t.id}
                    variant={filmTab === t.id ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setFilmTab(t.id as typeof filmTab)}
                  >
                    {t.label}
                  </Button>
                ))}
              </div>

              {filmTab === 'script' ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[#C4B5FD]">Cast Selection (Character DNA)</div>
                    <div className="flex flex-wrap gap-2">
                      {(charactersQuery.data?.characters ?? []).map((c) => {
                        const active = selectedFilm.characterIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleCastMember(c.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                              active
                                ? 'bg-[#8B5CF6]/20 border-[#A78BFA] text-white'
                                : 'bg-[#101016] border-white/10 text-[#9E9EB2]'
                            }`}
                          >
                            {c.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <Textarea
                    rows={12}
                    placeholder="Write screenplay scenes, dialogue, and camera cues..."
                    value={selectedFilm.scriptText}
                    onChange={(e) => setSelectedFilm({ ...selectedFilm, scriptText: e.target.value })}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      updateFilmMutation.mutate({
                        id: selectedFilm.id,
                        patch: { scriptText: selectedFilm.scriptText },
                      })
                    }
                  >
                    Save Script
                  </Button>
                </div>
              ) : null}

              {filmTab === 'scenes' ? (
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-3 gap-2.5 bg-[#101016] p-3 rounded-lg border border-white/[0.08]">
                    <Input placeholder="Scene Title (e.g. INT. OBSERVATORY - NIGHT)" value={sceneTitle} onChange={(e) => setSceneTitle(e.target.value)} />
                    <Select value={sceneLocationId} onChange={(e) => setSceneLocationId(e.target.value)}>
                      <option value="">Location</option>
                      {(locationsQuery.data?.locations ?? []).map((l) => (
                        <option key={l.id} value={l.id}>{l.name}</option>
                      ))}
                    </Select>
                    <Button variant="primary" size="sm" disabled={!sceneTitle.trim()} onClick={addScene}>
                      <Plus className="w-4 h-4" />
                      Add Scene
                    </Button>
                  </div>

                  {selectedFilm.scenes.map((sc, idx) => (
                    <div key={sc.id} className="p-4 rounded-lg bg-[#101016] border border-white/10 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-white">
                          Scene {idx + 1}: {sc.title}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            updateFilmMutation.mutate({
                              id: selectedFilm.id,
                              patch: { scenes: selectedFilm.scenes.filter((x) => x.id !== sc.id) },
                            })
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                        </Button>
                      </div>

                      <div className="grid sm:grid-cols-4 gap-2">
                        <Input placeholder="Shot description..." value={shotTitle} onChange={(e) => setShotTitle(e.target.value)} />
                        <Input placeholder="Framing" value={shotFraming} onChange={(e) => setShotFraming(e.target.value)} />
                        <Input placeholder="Camera Movement" value={shotMovement} onChange={(e) => setShotMovement(e.target.value)} />
                        <div className="flex gap-1.5">
                          <Input
                            type="number"
                            min={1}
                            max={60}
                            value={shotDuration}
                            onChange={(e) => setShotDuration(Number(e.target.value) || 4)}
                            className="w-20"
                          />
                          <Button variant="secondary" size="sm" disabled={!shotTitle.trim()} onClick={() => addShotToScene(sc.id)}>
                            Add Shot
                          </Button>
                        </div>
                      </div>

                      {sc.shots.length > 0 ? (
                        <div className="space-y-1.5 pt-1">
                          {sc.shots.map((sh) => (
                            <div
                              key={sh.id}
                              className="text-xs bg-[#14141C] border border-white/[0.06] rounded px-3 py-2 flex items-center justify-between gap-2"
                            >
                              <div className="text-[#C4C4D4]">
                                <span className="text-white font-medium">Shot {sh.shotNumber}</span> · {sh.framing} ·{' '}
                                {sh.cameraMovement} · {sh.durationSeconds}s — {sh.description}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {filmTab === 'timeline' ? (
                <div className="space-y-4">
                  <InlineBanner
                    tone="warning"
                    title="Assembly Readiness — External Video Renderer Required"
                    message="Your script, cast DNA, ordered scenes, and shot timings are complete and exportable. Final multi-clip rendered film assembly requires connecting an external video generation provider."
                  />
                  <div className="space-y-2">
                    {selectedFilm.scenes.map((sc, idx) => {
                      const sec = sc.shots.reduce((s, sh) => s + sh.durationSeconds, 0);
                      return (
                        <div
                          key={sc.id}
                          className="p-3 rounded-lg bg-[#101016] border border-white/10 flex items-center justify-between text-xs"
                        >
                          <div className="text-white font-medium">
                            {idx + 1}. {sc.title} ({sc.shots.length} shots)
                          </div>
                          <div className="text-[#A78BFA] tabular-nums">{sec}s</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-xs text-[#9E9EB2]">
                    Total Planned Runtime: {totalRuntimeSeconds} seconds · Linked Outfits:{' '}
                    {(outfitsQuery.data?.outfits ?? []).length} available
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState
              icon={<Clapperboard className="w-5 h-5" />}
              title="Select or create a Short Film"
              description="Write scripts, assign Cast Character DNA, build ordered scene shotlists, and export production packages."
            />
          )}
        </Surface>
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete Short Film"
        description={`Delete "${pendingDelete?.title}" and its entire script and storyboard timeline?`}
        confirmLabel="Delete Film"
        isPending={deleteFilmMutation.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => pendingDelete && deleteFilmMutation.mutate(pendingDelete.id)}
      />
    </div>
  );
}
