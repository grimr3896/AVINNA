import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Film,
  ImageIcon,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Users,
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
import type {
  CharacterDNA,
  CharacterRecord,
  CharacterReferenceCategory,
} from '../../shared/types.ts';

function emptyDna(name = ''): CharacterDNA {
  return {
    identity: {
      fullName: name,
      alias: '',
      ageRange: '',
      gender: '',
      ethnicity: '',
      nationality: '',
      role: '',
    },
    facial: {
      faceShape: '',
      eyeColor: '',
      eyebrows: '',
      nose: '',
      lips: '',
      skinTone: '',
      expressionBaseline: '',
    },
    hair: { color: '', length: '', style: '', texture: '' },
    body: { height: '', build: '', posture: '', proportions: '' },
    distinguishingFeatures: '',
    clothingPreferences: '',
    personality: '',
    voice: { tone: '', pitch: '', cadence: '', accent: '', speakingStyle: '' },
    consistencyInstructions: '',
    defaultOutfitId: null,
    defaultPoseId: null,
    defaultLocationId: null,
  };
}

const REF_CATEGORIES: Array<{ value: CharacterReferenceCategory; label: string }> = [
  { value: 'portrait', label: 'Portrait' },
  { value: 'full_body', label: 'Full Body' },
  { value: 'expression', label: 'Expression' },
  { value: 'outfit', label: 'Outfit' },
  { value: 'detail', label: 'Detail' },
  { value: 'other', label: 'Other' },
];

export function CharacterStudioView({
  onUseInStudio,
}: {
  onUseInStudio?: (target: 'image' | 'video', characterId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [archetype, setArchetype] = useState('');
  const [collection, setCollection] = useState('Main Cast');
  const [tagsText, setTagsText] = useState('');
  const [description, setDescription] = useState('');
  const [visualTraits, setVisualTraits] = useState('');
  const [projectId, setProjectId] = useState('');
  const [conceptSeed, setConceptSeed] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [search, setSearch] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [editingChar, setEditingChar] = useState<CharacterRecord | null>(null);
  const [dnaTab, setDnaTab] = useState<'identity' | 'appearance' | 'voice' | 'references' | 'history'>('identity');
  const [editName, setEditName] = useState('');
  const [editArchetype, setEditArchetype] = useState('');
  const [editCollection, setEditCollection] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisualTraits, setEditVisualTraits] = useState('');
  const [editProjectId, setEditProjectId] = useState('');
  const [editStatus, setEditStatus] = useState<CharacterRecord['consistencyStatus']>('draft_foundation');
  const [editDna, setEditDna] = useState<CharacterDNA>(emptyDna());

  const [refCategory, setRefCategory] = useState<CharacterReferenceCategory>('portrait');
  const [refCaption, setRefCaption] = useState('Reference Frame');
  const [pendingDelete, setPendingDelete] = useState<CharacterRecord | null>(null);
  const [uploadingCharId, setUploadingCharId] = useState<string | null>(null);

  useEffect(() => {
    if (editingChar) {
      setEditName(editingChar.name);
      setEditArchetype(editingChar.archetype);
      setEditCollection(editingChar.collection || 'General');
      setEditTagsText((editingChar.tags ?? []).join(', '));
      setEditDescription(editingChar.description);
      setEditVisualTraits(editingChar.visualTraits);
      setEditProjectId(editingChar.projectId ?? '');
      setEditStatus(editingChar.consistencyStatus);
      setEditDna(editingChar.dna ?? emptyDna(editingChar.name));
    }
  }, [editingChar]);

  const charactersQuery = useQuery({ queryKey: ['characters'], queryFn: avinnaApi.listCharacters });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: avinnaApi.listProjects });
  const outfitsQuery = useQuery({ queryKey: ['outfits'], queryFn: avinnaApi.listOutfits });
  const locationsQuery = useQuery({ queryKey: ['locations'], queryFn: avinnaApi.listLocations });
  const posesQuery = useQuery({ queryKey: ['poses'], queryFn: avinnaApi.listPoses });
  const generationsQuery = useQuery({ queryKey: ['generations', {}], queryFn: () => avinnaApi.listGenerations() });

  const refreshCharacters = async () => {
    await queryClient.invalidateQueries({ queryKey: ['characters'] });
  };

  const conceptMutation = useMutation({
    mutationFn: () => avinnaApi.generateCharacterConcept({ concept: conceptSeed, archetype }),
    onSuccess: (res) => {
      setName(res.name);
      setArchetype(res.archetype);
      setDescription(res.description);
      setVisualTraits(res.visualTraits);
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Character concept generation failed.'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      avinnaApi.createCharacter({
        name: name.trim(),
        archetype: archetype.trim(),
        collection: collection.trim() || 'General',
        tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
        description: description.trim(),
        visualTraits: visualTraits.trim(),
        projectId: projectId || null,
      }),
    onSuccess: async () => {
      await refreshCharacters();
      setName('');
      setArchetype('');
      setTagsText('');
      setDescription('');
      setVisualTraits('');
      setConceptSeed('');
      setProjectId('');
      setShowForm(false);
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save character.'),
  });

  const updateMutation = useMutation({
    mutationFn: (id: string) =>
      avinnaApi.updateCharacter(id, {
        name: editName.trim(),
        archetype: editArchetype.trim(),
        collection: editCollection.trim() || 'General',
        tags: editTagsText.split(',').map((t) => t.trim()).filter(Boolean),
        description: editDescription.trim(),
        visualTraits: editVisualTraits.trim(),
        projectId: editProjectId || null,
        consistencyStatus: editStatus,
        dna: editDna,
      }),
    onSuccess: async (res) => {
      setEditingChar(res.character);
      setErrorMsg(null);
      await refreshCharacters();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update character.'),
  });

  const duplicateMutation = useMutation({
    mutationFn: avinnaApi.duplicateCharacter,
    onSuccess: async () => {
      setErrorMsg(null);
      await refreshCharacters();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to duplicate character.'),
  });

  const uploadRefMutation = useMutation({
    mutationFn: ({
      id,
      imageDataUrl,
      category,
      caption,
    }: {
      id: string;
      imageDataUrl: string;
      category?: CharacterReferenceCategory;
      caption?: string;
    }) => {
      setUploadingCharId(id);
      return avinnaApi.uploadCharacterReference(id, {
        imageDataUrl,
        caption: caption || 'Character Reference',
        category: category || 'portrait',
      });
    },
    onSuccess: async () => {
      setUploadingCharId(null);
      setErrorMsg(null);
      const refreshed = await avinnaApi.listCharacters();
      queryClient.setQueryData(['characters'], refreshed);
      if (editingChar) {
        const updated = refreshed.characters.find((c) => c.id === editingChar.id);
        if (updated) setEditingChar(updated);
      }
    },
    onError: (err) => {
      setUploadingCharId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Reference upload failed.');
    },
  });

  const portraitMutation = useMutation({
    mutationFn: ({ charId, refId }: { charId: string; refId: string }) =>
      avinnaApi.setCharacterPortrait(charId, refId),
    onSuccess: async (res) => {
      setEditingChar(res.character);
      await refreshCharacters();
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to set portrait.'),
  });

  const deleteRefMutation = useMutation({
    mutationFn: ({ charId, refId }: { charId: string; refId: string }) =>
      avinnaApi.deleteCharacterReference(charId, refId),
    onSuccess: async () => {
      const refreshed = await avinnaApi.listCharacters();
      queryClient.setQueryData(['characters'], refreshed);
      if (editingChar) {
        const updated = refreshed.characters.find((c) => c.id === editingChar.id);
        if (updated) setEditingChar(updated);
      }
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to delete reference.'),
  });

  const deleteMutation = useMutation({
    mutationFn: avinnaApi.deleteCharacter,
    onSuccess: async () => {
      setPendingDelete(null);
      setEditingChar(null);
      setErrorMsg(null);
      await refreshCharacters();
    },
    onError: (err) => {
      setPendingDelete(null);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete character.');
    },
  });

  const handleUploadForChar = async (
    charId: string,
    e: ChangeEvent<HTMLInputElement>,
    category?: CharacterReferenceCategory,
    caption?: string,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadRefMutation.isPending) return;
    try {
      const imageDataUrl = await readFileAsDataUrl(file);
      uploadRefMutation.mutate({ id: charId, imageDataUrl, category, caption });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid image.');
    }
  };

  const characters = charactersQuery.data?.characters ?? [];
  const collections = useMemo(() => {
    const set = new Set<string>();
    for (const c of characters) set.add(c.collection || 'General');
    return Array.from(set).sort();
  }, [characters]);

  const filteredCharacters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters.filter((c) => {
      if (collectionFilter !== 'all' && (c.collection || 'General') !== collectionFilter) return false;
      if (statusFilter !== 'all' && c.consistencyStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.archetype.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.visualTraits.toLowerCase().includes(q) ||
        (c.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [characters, search, collectionFilter, statusFilter]);

  const charLinkedAssets = useMemo(() => {
    if (!editingChar) return [];
    const gens = generationsQuery.data?.generations ?? [];
    return gens.filter((g) => {
      const lock = (g.metadata?.characterLock as { characterId?: string } | undefined)?.characterId;
      return lock === editingChar.id;
    });
  }, [editingChar, generationsQuery.data]);

  return (
    <div className="space-y-6">
      <Surface className="overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 p-5 sm:p-6 space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#A78BFA]">
              Character Studio · Persistent Character DNA & Identity Lock
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">
              Structured character DNA, categorized reference sheets, and studio identity lock.
            </h2>
            <p className="text-sm text-[#9E9EB2] leading-relaxed max-w-2xl">
              Author reusable character identities with full facial, hair, body, wardrobe, voice,
              and consistency instructions. Lock any character directly into Image Studio, Video
              Studio, Advertising, or Short Film scenes without mutating the source DNA.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="w-4 h-4" />
              New Character Profile
            </Button>
          </div>
        </div>
        <div className="lg:col-span-4 min-h-[170px] bg-[#101016] border-t lg:border-t-0 lg:border-l border-white/[0.08]">
          <img
            src="/src/assets/images/avinna_character_study_1797969873683.jpg"
            alt="AVINNA character sculpture study"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </Surface>

      {/* Search & Filter Toolbar */}
      <Surface className="p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#7A7A90] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search characters by name, archetype, traits, or tags..."
            className="pl-9"
          />
        </div>
        <div className="grid grid-cols-2 sm:flex gap-2.5">
          <Select
            aria-label="Filter by collection"
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value)}
            className="sm:w-44"
          >
            <option value="all">All Collections</option>
            {collections.map((col) => (
              <option key={col} value={col}>
                {col}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by readiness"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="sm:w-44"
          >
            <option value="all">All Statuses</option>
            <option value="draft_foundation">Draft DNA</option>
            <option value="reference_ready">Reference Ready</option>
            <option value="workflow_planned">Workflow Planned</option>
          </Select>
        </div>
      </Surface>

      {charactersQuery.isError ? (
        <InlineBanner
          tone="error"
          title="Unable to load characters"
          message={charactersQuery.error instanceof Error ? charactersQuery.error.message : 'Failed to load characters.'}
          action={
            <Button variant="secondary" size="sm" onClick={() => void charactersQuery.refetch()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </Button>
          }
        />
      ) : null}

      {errorMsg ? <InlineBanner tone="error" title="Character Studio Notice" message={errorMsg} /> : null}

      {showForm ? (
        <Surface className="p-5 sm:p-6 space-y-5">
          <div className="space-y-2 pb-4 border-b border-white/[0.08]">
            <label htmlFor="char-concept-seed" className="block text-xs font-medium text-[#C4B5FD]">
              Draft Character with Gemini (Optional)
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <Input
                id="char-concept-seed"
                className="flex-1"
                value={conceptSeed}
                onChange={(e) => setConceptSeed(e.target.value)}
                placeholder="e.g., Acoustic archivist wearing weathered waxed canvas coat in northern observatory"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={conceptSeed.trim().length < 3 || conceptMutation.isPending}
                onClick={() => conceptMutation.mutate()}
              >
                <Sparkles className="w-4 h-4 text-[#C4B5FD]" />
                {conceptMutation.isPending ? 'Drafting...' : 'Draft with Gemini'}
              </Button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="char-name" className="block text-xs font-medium text-[#C4C4D4]">
                Character Name
              </label>
              <Input id="char-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Soren Lind" />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="char-archetype" className="block text-xs font-medium text-[#C4C4D4]">
                Archetype
              </label>
              <Input
                id="char-archetype"
                value={archetype}
                onChange={(e) => setArchetype(e.target.value)}
                placeholder="Field Archivist"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="char-collection" className="block text-xs font-medium text-[#C4C4D4]">
                Collection
              </label>
              <Input
                id="char-collection"
                value={collection}
                onChange={(e) => setCollection(e.target.value)}
                placeholder="Main Cast"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="char-project" className="block text-xs font-medium text-[#C4C4D4]">
                Project
              </label>
              <Select id="char-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Unassigned</option>
                {(projectsQuery.data?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="char-tags" className="block text-xs font-medium text-[#C4C4D4]">
              Tags (comma separated)
            </label>
            <Input
              id="char-tags"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="protagonist, sci-fi, northern-arc"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="char-bio" className="block text-xs font-medium text-[#C4C4D4]">
                Character Bio
              </label>
              <Textarea
                id="char-bio"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Background, personality, and role..."
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="char-traits" className="block text-xs font-medium text-[#C4C4D4]">
                Visual Traits & Wardrobe Summary
              </label>
              <Textarea
                id="char-traits"
                rows={3}
                value={visualTraits}
                onChange={(e) => setVisualTraits(e.target.value)}
                placeholder="Silhouette, facial structure, fabrics, color palette..."
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              disabled={!name.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Saving...' : 'Save Character'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
          </div>
        </Surface>
      ) : null}

      {charactersQuery.isLoading ? (
        <div className="grid md:grid-cols-2 gap-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : filteredCharacters.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title={characters.length === 0 ? 'No characters saved' : 'No matching characters'}
          description={
            characters.length === 0
              ? 'Create reusable Character DNA profiles and attach reference photography for cross-studio identity lock.'
              : 'Try adjusting your search query or collection filter.'
          }
          action={
            characters.length === 0 ? (
              <Button variant="primary" size="sm" onClick={() => setShowForm(true)}>
                Create Character
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {filteredCharacters.map((char) => {
            const isUploading = uploadingCharId === char.id && uploadRefMutation.isPending;
            const portrait = char.references.find((r) => r.isPortrait) ?? char.references[0];
            return (
              <Surface key={char.id} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {portrait ? (
                      <img
                        src={portrait.publicUrl}
                        alt={char.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-[#1A1A26] border border-white/10 flex items-center justify-center text-[#A78BFA] shrink-0">
                        <Users className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-semibold text-white truncate">{char.name}</h3>
                      <div className="text-xs text-[#84849A] tabular-nums truncate">
                        {char.archetype || 'Original'} · {char.collection || 'General'} · {char.references.length} refs ·{' '}
                        {formatShortDate(char.updatedAt)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={duplicateMutation.isPending}
                      onClick={() => duplicateMutation.mutate(char.id)}
                      title="Duplicate character"
                      aria-label={`Duplicate ${char.name}`}
                    >
                      <Copy className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDnaTab('identity');
                        setEditingChar(char);
                      }}
                      title="Edit Character DNA"
                      aria-label={`Edit ${char.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={() => setPendingDelete(char)}
                      title="Delete character"
                      aria-label={`Delete ${char.name}`}
                    >
                      <Trash2 className="w-4 h-4 text-[#FCA5A5]" />
                    </Button>
                  </div>
                </div>

                <p className="text-sm text-[#B4B4C6] leading-relaxed line-clamp-2">
                  {char.description || 'No biography written yet.'}
                </p>

                {char.visualTraits ? (
                  <div className="text-xs text-[#9898AC] bg-[#101016] border border-white/[0.06] rounded-lg p-3 leading-relaxed line-clamp-2">
                    {char.visualTraits}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                  <div className="flex flex-wrap items-center gap-2">
                    {char.references.slice(0, 4).map((ref) => (
                      <img
                        key={ref.id}
                        src={ref.publicUrl}
                        alt={ref.caption || char.name}
                        referrerPolicy="no-referrer"
                        className={`w-10 h-10 rounded-lg object-cover border ${
                          ref.isPortrait ? 'border-[#A78BFA]' : 'border-white/10'
                        }`}
                      />
                    ))}
                    <label
                      className={`h-10 px-2.5 rounded-lg border border-dashed border-white/15 hover:border-[#A78BFA]/50 flex items-center gap-1.5 text-xs text-[#A2A2B6] ${
                        isUploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5 text-[#A78BFA]" />
                      <span>{isUploading ? 'Uploading...' : 'Add Ref'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={uploadRefMutation.isPending}
                        onChange={(e) => handleUploadForChar(char.id, e)}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {onUseInStudio ? (
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onUseInStudio('image', char.id)}
                        title="Lock character DNA into Image Studio"
                      >
                        <Lock className="w-3.5 h-3.5 text-[#C4B5FD]" />
                        <ImageIcon className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onUseInStudio('video', char.id)}
                        title="Lock character DNA into Video Studio"
                      >
                        <Lock className="w-3.5 h-3.5 text-[#C4B5FD]" />
                        <Film className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Full Character DNA & Reference Studio Modal */}
      {editingChar ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-char-title"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!updateMutation.isPending) setEditingChar(null);
          }}
        >
          <Surface className="w-full max-w-4xl p-5 sm:p-6 max-h-[92dvh] overflow-y-auto shadow-2xl">
            <div className="space-y-5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                <div>
                  <h3 id="edit-char-title" className="font-display text-lg font-semibold text-white">
                    Character DNA Studio — {editingChar.name}
                  </h3>
                  <div className="text-xs text-[#84849A]">
                    Reusable identity specification for Image, Video, Advertising, and Short Film studios
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close Character DNA dialog"
                  onClick={() => setEditingChar(null)}
                  className="p-2 -mr-1 rounded-lg text-[#9898AC] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-2 border-b border-white/[0.08] pb-3">
                {[
                  { id: 'identity', label: 'Identity & Overview' },
                  { id: 'appearance', label: 'Facial, Hair & Body' },
                  { id: 'voice', label: 'Personality, Voice & Defaults' },
                  { id: 'references', label: `References (${editingChar.references.length})` },
                  { id: 'history', label: `History & Assets (${editingChar.history.length})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDnaTab(tab.id as typeof dnaTab)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      dnaTab === tab.id
                        ? 'bg-[#8B5CF6] text-white'
                        : 'bg-[#101016] text-[#9E9EB2] hover:text-white border border-white/10'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {dnaTab === 'identity' ? (
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#C4C4D4]">Name</label>
                      <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#C4C4D4]">Archetype</label>
                      <Input value={editArchetype} onChange={(e) => setEditArchetype(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#C4C4D4]">Collection</label>
                      <Input value={editCollection} onChange={(e) => setEditCollection(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#C4C4D4]">Project</label>
                      <Select value={editProjectId} onChange={(e) => setEditProjectId(e.target.value)}>
                        <option value="">Unassigned</option>
                        {(projectsQuery.data?.projects ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#C4C4D4]">Consistency Status</label>
                      <Select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as CharacterRecord['consistencyStatus'])}
                      >
                        <option value="draft_foundation">Draft Foundation</option>
                        <option value="reference_ready">Reference Ready</option>
                        <option value="workflow_planned">Workflow Planned</option>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#C4C4D4]">Tags</label>
                      <Input value={editTagsText} onChange={(e) => setEditTagsText(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-4">
                    <Input
                      placeholder="Full legal/canonical name"
                      value={editDna.identity.fullName}
                      onChange={(e) =>
                        setEditDna({ ...editDna, identity: { ...editDna.identity, fullName: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Alias / Callsign"
                      value={editDna.identity.alias}
                      onChange={(e) =>
                        setEditDna({ ...editDna, identity: { ...editDna.identity, alias: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Age Range (e.g. Late 20s)"
                      value={editDna.identity.ageRange}
                      onChange={(e) =>
                        setEditDna({ ...editDna, identity: { ...editDna.identity, ageRange: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Gender"
                      value={editDna.identity.gender}
                      onChange={(e) =>
                        setEditDna({ ...editDna, identity: { ...editDna.identity, gender: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Ethnicity / Heritage"
                      value={editDna.identity.ethnicity}
                      onChange={(e) =>
                        setEditDna({ ...editDna, identity: { ...editDna.identity, ethnicity: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Story Role"
                      value={editDna.identity.role}
                      onChange={(e) =>
                        setEditDna({ ...editDna, identity: { ...editDna.identity, role: e.target.value } })
                      }
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <Textarea
                      rows={3}
                      placeholder="Character biography..."
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                    />
                    <Textarea
                      rows={3}
                      placeholder="Core visual traits prompt block..."
                      value={editVisualTraits}
                      onChange={(e) => setEditVisualTraits(e.target.value)}
                    />
                  </div>
                </div>
              ) : null}

              {dnaTab === 'appearance' ? (
                <div className="space-y-4">
                  <div className="text-xs font-medium text-[#C4B5FD]">Facial Characteristics</div>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <Input
                      placeholder="Face Shape"
                      value={editDna.facial.faceShape}
                      onChange={(e) =>
                        setEditDna({ ...editDna, facial: { ...editDna.facial, faceShape: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Eye Color"
                      value={editDna.facial.eyeColor}
                      onChange={(e) =>
                        setEditDna({ ...editDna, facial: { ...editDna.facial, eyeColor: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Eyebrows"
                      value={editDna.facial.eyebrows}
                      onChange={(e) =>
                        setEditDna({ ...editDna, facial: { ...editDna.facial, eyebrows: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Nose"
                      value={editDna.facial.nose}
                      onChange={(e) =>
                        setEditDna({ ...editDna, facial: { ...editDna.facial, nose: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Lips"
                      value={editDna.facial.lips}
                      onChange={(e) =>
                        setEditDna({ ...editDna, facial: { ...editDna.facial, lips: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Skin Tone"
                      value={editDna.facial.skinTone}
                      onChange={(e) =>
                        setEditDna({ ...editDna, facial: { ...editDna.facial, skinTone: e.target.value } })
                      }
                    />
                  </div>

                  <div className="text-xs font-medium text-[#C4B5FD] pt-2">Hair & Body</div>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <Input
                      placeholder="Hair Color"
                      value={editDna.hair.color}
                      onChange={(e) =>
                        setEditDna({ ...editDna, hair: { ...editDna.hair, color: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Hair Length"
                      value={editDna.hair.length}
                      onChange={(e) =>
                        setEditDna({ ...editDna, hair: { ...editDna.hair, length: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Hair Style"
                      value={editDna.hair.style}
                      onChange={(e) =>
                        setEditDna({ ...editDna, hair: { ...editDna.hair, style: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Hair Texture"
                      value={editDna.hair.texture}
                      onChange={(e) =>
                        setEditDna({ ...editDna, hair: { ...editDna.hair, texture: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Height"
                      value={editDna.body.height}
                      onChange={(e) =>
                        setEditDna({ ...editDna, body: { ...editDna.body, height: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Build"
                      value={editDna.body.build}
                      onChange={(e) =>
                        setEditDna({ ...editDna, body: { ...editDna.body, build: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Posture"
                      value={editDna.body.posture}
                      onChange={(e) =>
                        setEditDna({ ...editDna, body: { ...editDna.body, posture: e.target.value } })
                      }
                    />
                    <Input
                      placeholder="Proportions"
                      value={editDna.body.proportions}
                      onChange={(e) =>
                        setEditDna({ ...editDna, body: { ...editDna.body, proportions: e.target.value } })
                      }
                    />
                  </div>
                  <Textarea
                    rows={2}
                    placeholder="Distinguishing features (scars, freckles, eyewear, tattoos, cybernetics)..."
                    value={editDna.distinguishingFeatures}
                    onChange={(e) => setEditDna({ ...editDna, distinguishingFeatures: e.target.value })}
                  />
                </div>
              ) : null}

              {dnaTab === 'voice' ? (
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <Textarea
                      rows={3}
                      placeholder="Personality notes & emotional baseline..."
                      value={editDna.personality}
                      onChange={(e) => setEditDna({ ...editDna, personality: e.target.value })}
                    />
                    <Textarea
                      rows={3}
                      placeholder="Clothing & wardrobe signature preferences..."
                      value={editDna.clothingPreferences}
                      onChange={(e) => setEditDna({ ...editDna, clothingPreferences: e.target.value })}
                    />
                  </div>
                  <div className="grid sm:grid-cols-4 gap-3">
                    <Input
                      placeholder="Voice Tone"
                      value={editDna.voice.tone}
                      onChange={(e) => setEditDna({ ...editDna, voice: { ...editDna.voice, tone: e.target.value } })}
                    />
                    <Input
                      placeholder="Pitch"
                      value={editDna.voice.pitch}
                      onChange={(e) => setEditDna({ ...editDna, voice: { ...editDna.voice, pitch: e.target.value } })}
                    />
                    <Input
                      placeholder="Cadence"
                      value={editDna.voice.cadence}
                      onChange={(e) => setEditDna({ ...editDna, voice: { ...editDna.voice, cadence: e.target.value } })}
                    />
                    <Input
                      placeholder="Accent"
                      value={editDna.voice.accent}
                      onChange={(e) => setEditDna({ ...editDna, voice: { ...editDna.voice, accent: e.target.value } })}
                    />
                  </div>
                  <Textarea
                    rows={2}
                    placeholder="Strict consistency instructions appended when Character Lock is active..."
                    value={editDna.consistencyInstructions}
                    onChange={(e) => setEditDna({ ...editDna, consistencyInstructions: e.target.value })}
                  />
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">Default Outfit</label>
                      <Select
                        value={editDna.defaultOutfitId ?? ''}
                        onChange={(e) => setEditDna({ ...editDna, defaultOutfitId: e.target.value || null })}
                      >
                        <option value="">None</option>
                        {(outfitsQuery.data?.outfits ?? []).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">Default Location</label>
                      <Select
                        value={editDna.defaultLocationId ?? ''}
                        onChange={(e) => setEditDna({ ...editDna, defaultLocationId: e.target.value || null })}
                      >
                        <option value="">None</option>
                        {(locationsQuery.data?.locations ?? []).map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">Default Pose</label>
                      <Select
                        value={editDna.defaultPoseId ?? ''}
                        onChange={(e) => setEditDna({ ...editDna, defaultPoseId: e.target.value || null })}
                      >
                        <option value="">None</option>
                        {(posesQuery.data?.poses ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                </div>
              ) : null}

              {dnaTab === 'references' ? (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end bg-[#101016] p-3 rounded-lg border border-white/[0.08]">
                    <div className="space-y-1 sm:w-40">
                      <label className="block text-xs text-[#9E9EB2]">Category</label>
                      <Select
                        value={refCategory}
                        onChange={(e) => setRefCategory(e.target.value as CharacterReferenceCategory)}
                      >
                        {REF_CATEGORIES.map((cat) => (
                          <option key={cat.value} value={cat.value}>
                            {cat.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1 flex-1">
                      <label className="block text-xs text-[#9E9EB2]">Reference Caption</label>
                      <Input value={refCaption} onChange={(e) => setRefCaption(e.target.value)} />
                    </div>
                    <label className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Image</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={uploadRefMutation.isPending}
                        onChange={(e) => handleUploadForChar(editingChar.id, e, refCategory, refCaption)}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {editingChar.references.length === 0 ? (
                    <div className="text-xs text-[#84849A] py-6 text-center">
                      No reference images uploaded yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {editingChar.references.map((ref) => (
                        <div key={ref.id} className="rounded-lg bg-[#101016] border border-white/10 overflow-hidden">
                          <div className="aspect-square bg-[#0B0B0F]">
                            <img
                              src={ref.publicUrl}
                              alt={ref.caption}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="p-2.5 space-y-2">
                            <div className="text-xs text-white truncate">{ref.caption}</div>
                            <div className="text-[11px] text-[#84849A]">
                              {ref.category} · {ref.isPortrait ? 'Primary Portrait' : 'Reference'}
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <Button
                                type="button"
                                variant={ref.isPortrait ? 'primary' : 'ghost'}
                                size="sm"
                                onClick={() => portraitMutation.mutate({ charId: editingChar.id, refId: ref.id })}
                                title="Set as Primary Portrait"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => deleteRefMutation.mutate({ charId: editingChar.id, refId: ref.id })}
                                title="Delete reference"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {dnaTab === 'history' ? (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[#C4B5FD]">Character Activity Log</div>
                    {editingChar.history.length === 0 ? (
                      <div className="text-xs text-[#84849A]">No activity logged yet.</div>
                    ) : (
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {editingChar.history.map((entry) => (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-3 text-xs bg-[#101016] border border-white/[0.06] rounded-lg px-3 py-2"
                          >
                            <div>
                              <span className="text-white font-medium">{entry.action}</span> ·{' '}
                              <span className="text-[#9E9EB2]">{entry.detail}</span>
                            </div>
                            <span className="text-[#7A7A90] tabular-nums shrink-0">
                              {formatShortDate(entry.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                    <div className="text-xs font-medium text-[#C4B5FD]">
                      Linked Assets Generated with Character Lock ({charLinkedAssets.length})
                    </div>
                    {charLinkedAssets.length === 0 ? (
                      <div className="text-xs text-[#84849A]">
                        No assets generated with this Character Lock yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {charLinkedAssets.map((g) => (
                          <div key={g.id} className="rounded-lg bg-[#101016] border border-white/10 p-2 space-y-1.5">
                            {g.assets[0] ? (
                              <img
                                src={g.assets[0].publicUrl}
                                alt={g.prompt}
                                referrerPolicy="no-referrer"
                                className="w-full aspect-square object-cover rounded"
                              />
                            ) : (
                              <div className="w-full aspect-square bg-[#151520] rounded flex items-center justify-center text-[11px] text-[#84849A]">
                                {g.status}
                              </div>
                            )}
                            <div className="text-[11px] text-[#B4B4C6] truncate">{g.prompt}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-white/[0.08]">
                <div className="flex items-center gap-2">
                  {onUseInStudio ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          onUseInStudio('image', editingChar.id);
                          setEditingChar(null);
                        }}
                      >
                        <Lock className="w-3.5 h-3.5 text-[#C4B5FD]" />
                        Use in Image Studio
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          onUseInStudio('video', editingChar.id);
                          setEditingChar(null);
                        }}
                      >
                        <Lock className="w-3.5 h-3.5 text-[#C4B5FD]" />
                        Use in Video Studio
                      </Button>
                    </>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" onClick={() => setEditingChar(null)}>
                    Close
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={!editName.trim() || updateMutation.isPending}
                    onClick={() => updateMutation.mutate(editingChar.id)}
                  >
                    {updateMutation.isPending ? 'Saving...' : 'Save Character DNA'}
                  </Button>
                </div>
              </div>
            </div>
          </Surface>
        </div>
      ) : null}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete Character Profile"
        description={
          pendingDelete
            ? `Delete "${pendingDelete.name}" and remove its uploaded reference images? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Character"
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
