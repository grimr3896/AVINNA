import { useMemo, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  Copy,
  Film,
  ImageIcon,
  MapPin,
  Pencil,
  Plus,
  Search,
  Shirt,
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
import { avinnaApi } from '../../lib/api-client.ts';
import { formatShortDate, readFileAsDataUrl } from '../../lib/utils.ts';
import type { LocationRecord, OutfitRecord, PoseRecord } from '../../shared/types.ts';

export type CreativeLibraryKind = 'outfits' | 'locations' | 'poses';

export function CreativeLibrariesView({
  kind,
  onUseInStudio,
}: {
  kind: CreativeLibraryKind;
  onUseInStudio?: (
    target: 'image' | 'video',
    selection: { outfitId?: string; locationId?: string; poseId?: string },
  ) => void;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Shared form fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState(
    kind === 'outfits' ? 'editorial' : kind === 'locations' ? 'interior' : 'portrait',
  );
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [characterId, setCharacterId] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);

  // Kind-specific fields
  const [styleTagsText, setStyleTagsText] = useState('');
  const [colorsFabrics, setColorsFabrics] = useState('');
  const [lighting, setLighting] = useState('');
  const [atmosphere, setAtmosphere] = useState('');
  const [timeOfDay, setTimeOfDay] = useState('');
  const [cameraAngle, setCameraAngle] = useState('');
  const [framing, setFraming] = useState('');

  const outfitsQuery = useQuery({ queryKey: ['outfits'], queryFn: avinnaApi.listOutfits, enabled: kind === 'outfits' });
  const locationsQuery = useQuery({
    queryKey: ['locations'],
    queryFn: avinnaApi.listLocations,
    enabled: kind === 'locations',
  });
  const posesQuery = useQuery({ queryKey: ['poses'], queryFn: avinnaApi.listPoses, enabled: kind === 'poses' });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: avinnaApi.listProjects });
  const charactersQuery = useQuery({ queryKey: ['characters'], queryFn: avinnaApi.listCharacters });

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setCategory(kind === 'outfits' ? 'editorial' : kind === 'locations' ? 'interior' : 'portrait');
    setDescription('');
    setProjectId('');
    setCharacterId('');
    setImageDataUrl(null);
    setStyleTagsText('');
    setColorsFabrics('');
    setLighting('');
    setAtmosphere('');
    setTimeOfDay('');
    setCameraAngle('');
    setFraming('');
    setShowForm(false);
  };

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: [kind] });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (kind === 'outfits') {
        const styleTags = styleTagsText.split(',').map((t) => t.trim()).filter(Boolean);
        if (editingId) {
          await avinnaApi.updateOutfit(editingId, {
            name: name.trim(),
            category: category.trim(),
            description: description.trim(),
            projectId: projectId || null,
            characterId: characterId || null,
            styleTags,
            colorsFabrics: colorsFabrics.trim(),
          });
          if (imageDataUrl) await avinnaApi.uploadOutfitImage(editingId, imageDataUrl);
        } else {
          await avinnaApi.createOutfit({
            name: name.trim(),
            category: category.trim(),
            description: description.trim(),
            projectId: projectId || null,
            characterId: characterId || null,
            styleTags,
            colorsFabrics: colorsFabrics.trim(),
            imageDataUrl,
          });
        }
      } else if (kind === 'locations') {
        if (editingId) {
          await avinnaApi.updateLocation(editingId, {
            name: name.trim(),
            category: category.trim(),
            description: description.trim(),
            projectId: projectId || null,
            lighting: lighting.trim(),
            atmosphere: atmosphere.trim(),
            timeOfDay: timeOfDay.trim(),
          });
          if (imageDataUrl) await avinnaApi.uploadLocationImage(editingId, imageDataUrl);
        } else {
          await avinnaApi.createLocation({
            name: name.trim(),
            category: category.trim(),
            description: description.trim(),
            projectId: projectId || null,
            lighting: lighting.trim(),
            atmosphere: atmosphere.trim(),
            timeOfDay: timeOfDay.trim(),
            imageDataUrl,
          });
        }
      } else {
        if (editingId) {
          await avinnaApi.updatePose(editingId, {
            name: name.trim(),
            category: category.trim(),
            description: description.trim(),
            projectId: projectId || null,
            characterId: characterId || null,
            cameraAngle: cameraAngle.trim(),
            framing: framing.trim(),
          });
          if (imageDataUrl) await avinnaApi.uploadPoseImage(editingId, imageDataUrl);
        } else {
          await avinnaApi.createPose({
            name: name.trim(),
            category: category.trim(),
            description: description.trim(),
            projectId: projectId || null,
            characterId: characterId || null,
            cameraAngle: cameraAngle.trim(),
            framing: framing.trim(),
            imageDataUrl,
          });
        }
      }
    },
    onSuccess: async () => {
      await invalidate();
      resetForm();
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Save failed.'),
  });

  const duplicateMutation = useMutation({
    mutationFn: async (id: string): Promise<unknown> =>
      kind === 'outfits'
        ? avinnaApi.duplicateOutfit(id)
        : kind === 'locations'
          ? avinnaApi.duplicateLocation(id)
          : avinnaApi.duplicatePose(id),
    onSuccess: invalidate,
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Duplicate failed.'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      kind === 'outfits'
        ? avinnaApi.deleteOutfit(id)
        : kind === 'locations'
          ? avinnaApi.deleteLocation(id)
          : avinnaApi.deletePose(id),
    onSuccess: async () => {
      setPendingDeleteId(null);
      await invalidate();
    },
    onError: (err) => {
      setPendingDeleteId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    },
  });

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setImageDataUrl(dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid image.');
    }
  };

  const items: Array<OutfitRecord | LocationRecord | PoseRecord> =
    kind === 'outfits'
      ? outfitsQuery.data?.outfits ?? []
      : kind === 'locations'
        ? locationsQuery.data?.locations ?? []
        : posesQuery.data?.poses ?? [];

  const isLoading =
    kind === 'outfits' ? outfitsQuery.isLoading : kind === 'locations' ? locationsQuery.isLoading : posesQuery.isLoading;

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) set.add(item.category || 'general');
    return Array.from(set).sort();
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q);
    });
  }, [items, search, categoryFilter]);

  const startEdit = (item: OutfitRecord | LocationRecord | PoseRecord) => {
    setEditingId(item.id);
    setName(item.name);
    setCategory(item.category);
    setDescription(item.description);
    setProjectId(item.projectId ?? '');
    setImageDataUrl(null);
    if (kind === 'outfits') {
      const o = item as OutfitRecord;
      setCharacterId(o.characterId ?? '');
      setStyleTagsText(o.styleTags.join(', '));
      setColorsFabrics(o.colorsFabrics);
    } else if (kind === 'locations') {
      const l = item as LocationRecord;
      setLighting(l.lighting);
      setAtmosphere(l.atmosphere);
      setTimeOfDay(l.timeOfDay);
    } else {
      const p = item as PoseRecord;
      setCharacterId(p.characterId ?? '');
      setCameraAngle(p.cameraAngle);
      setFraming(p.framing);
    }
    setShowForm(true);
  };

  const meta =
    kind === 'outfits'
      ? { title: 'Outfit Library', noun: 'Outfit', Icon: Shirt, subtitle: 'Curate wardrobe presets, fabrics, palettes, and reference garments reusable across studios.' }
      : kind === 'locations'
        ? { title: 'Location Library', noun: 'Location', Icon: MapPin, subtitle: 'Build reusable environments, lighting setups, time-of-day moods, and reference plates.' }
        : { title: 'Pose Library', noun: 'Pose', Icon: Camera, subtitle: 'Save body postures, camera angles, and framing blueprints for consistent direction.' };

  const Icon = meta.Icon;

  return (
    <div className="space-y-6">
      <Surface className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#A78BFA]">Creative Library</div>
          <h2 className="font-display text-xl font-semibold text-white">{meta.title}</h2>
          <p className="text-sm text-[#9E9EB2] max-w-2xl">{meta.subtitle}</p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            if (showForm && !editingId) resetForm();
            else {
              resetForm();
              setShowForm(true);
            }
          }}
        >
          <Plus className="w-4 h-4" />
          New {meta.noun}
        </Button>
      </Surface>

      <Surface className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#7A7A90] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${kind} by name or description...`}
            className="pl-9"
          />
        </div>
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="sm:w-48"
        >
          <option value="all">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </Select>
      </Surface>

      {errorMsg ? <InlineBanner tone="error" title={`${meta.title} Notice`} message={errorMsg} /> : null}

      {showForm ? (
        <Surface className="p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white">
              {editingId ? `Edit ${meta.noun}` : `Create ${meta.noun}`}
            </h3>
            <button type="button" onClick={resetForm} className="text-[#9898AC] hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <Input placeholder={`${meta.noun} Name`} value={name} onChange={(e) => setName(e.target.value)} />
            <Input placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} />
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Unassigned Project</option>
              {(projectsQuery.data?.projects ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          {kind === 'outfits' ? (
            <div className="grid sm:grid-cols-3 gap-4">
              <Input
                placeholder="Colors & Fabrics (e.g. Matte charcoal wool, brass clasps)"
                value={colorsFabrics}
                onChange={(e) => setColorsFabrics(e.target.value)}
              />
              <Input
                placeholder="Style Tags (comma separated)"
                value={styleTagsText}
                onChange={(e) => setStyleTagsText(e.target.value)}
              />
              <Select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                <option value="">Any Character</option>
                {(charactersQuery.data?.characters ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {kind === 'locations' ? (
            <div className="grid sm:grid-cols-3 gap-4">
              <Input placeholder="Lighting (e.g. Soft overcast skylight)" value={lighting} onChange={(e) => setLighting(e.target.value)} />
              <Input placeholder="Atmosphere (e.g. Rain-slicked basalt)" value={atmosphere} onChange={(e) => setAtmosphere(e.target.value)} />
              <Input placeholder="Time of Day (e.g. Blue Hour)" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value)} />
            </div>
          ) : null}

          {kind === 'poses' ? (
            <div className="grid sm:grid-cols-3 gap-4">
              <Input placeholder="Camera Angle (e.g. Low 3/4 eye-level)" value={cameraAngle} onChange={(e) => setCameraAngle(e.target.value)} />
              <Input placeholder="Framing (e.g. Medium close-up 85mm)" value={framing} onChange={(e) => setFraming(e.target.value)} />
              <Select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                <option value="">Any Character</option>
                {(charactersQuery.data?.characters ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          <Textarea
            rows={3}
            placeholder="Detailed visual description for prompt composition..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-white/15 hover:border-[#A78BFA]/50 text-xs text-[#B4B4C6] cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#A78BFA]" />
              <span>{imageDataUrl ? 'Reference Image Selected' : 'Upload Reference Image'}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImagePick} className="hidden" />
            </label>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={resetForm}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!name.trim() || saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? 'Saving...' : editingId ? `Update ${meta.noun}` : `Save ${meta.noun}`}
              </Button>
            </div>
          </div>
        </Surface>
      ) : null}

      {isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Icon className="w-5 h-5" />}
          title={`No ${kind} saved`}
          description={`Create ${kind} entries to inject consistent styling into Image Studio, Video Studio, and Storyboards.`}
          action={
            <Button variant="primary" size="sm" onClick={() => setShowForm(true)}>
              Create {meta.noun}
            </Button>
          }
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item) => {
            const payload =
              kind === 'outfits'
                ? { outfitId: item.id }
                : kind === 'locations'
                  ? { locationId: item.id }
                  : { poseId: item.id };

            return (
              <Surface key={item.id} className="overflow-hidden flex flex-col">
                {item.referenceImageUrl ? (
                  <div className="aspect-[16/9] bg-[#101016] border-b border-white/[0.06]">
                    <img
                      src={item.referenceImageUrl}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : null}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-semibold text-white">{item.name}</h3>
                        <div className="text-xs text-[#84849A]">
                          {item.category} · {formatShortDate(item.updatedAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button variant="ghost" size="sm" onClick={() => duplicateMutation.mutate(item.id)} title="Duplicate">
                          <Copy className="w-3.5 h-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => startEdit(item)} title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setPendingDeleteId(item.id)} title="Delete">
                          <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                        </Button>
                      </div>
                    </div>
                    <p className="text-xs text-[#B4B4C6] leading-relaxed line-clamp-3">
                      {item.description || 'No description provided.'}
                    </p>
                  </div>

                  {onUseInStudio ? (
                    <div className="flex items-center gap-2 pt-2 border-t border-white/[0.07]">
                      <Button variant="secondary" size="sm" className="flex-1" onClick={() => onUseInStudio('image', payload)}>
                        <ImageIcon className="w-3.5 h-3.5" />
                        Image Studio
                      </Button>
                      <Button variant="secondary" size="sm" className="flex-1" onClick={() => onUseInStudio('video', payload)}>
                        <Film className="w-3.5 h-3.5" />
                        Video Studio
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteId !== null}
        title={`Delete ${meta.noun}`}
        description={`Delete this ${meta.noun.toLowerCase()} and any uploaded reference image? This action cannot be undone.`}
        confirmLabel="Delete"
        isPending={deleteMutation.isPending}
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={() => {
          if (pendingDeleteId) deleteMutation.mutate(pendingDeleteId);
        }}
      />
    </div>
  );
}
