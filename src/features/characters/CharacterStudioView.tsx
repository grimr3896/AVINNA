import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Sparkles, Trash2, Upload, Users } from 'lucide-react';
import {
  Button,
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

export function CharacterStudioView() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [archetype, setArchetype] = useState('');
  const [description, setDescription] = useState('');
  const [visualTraits, setVisualTraits] = useState('');
  const [projectId, setProjectId] = useState('');
  const [conceptSeed, setConceptSeed] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const charactersQuery = useQuery({
    queryKey: ['characters'],
    queryFn: avinnaApi.listCharacters,
  });

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: avinnaApi.listProjects,
  });

  const conceptMutation = useMutation({
    mutationFn: () => avinnaApi.generateCharacterConcept({ concept: conceptSeed, archetype }),
    onSuccess: (res) => {
      setName(res.name);
      setArchetype(res.archetype);
      setDescription(res.description);
      setVisualTraits(res.visualTraits);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Character concept generation failed.');
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      avinnaApi.createCharacter({
        name,
        archetype,
        description,
        visualTraits,
        projectId: projectId || null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
      setName('');
      setArchetype('');
      setDescription('');
      setVisualTraits('');
      setConceptSeed('');
      setShowForm(false);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save character.');
    },
  });

  const uploadRefMutation = useMutation({
    mutationFn: ({ id, imageDataUrl }: { id: string; imageDataUrl: string }) =>
      avinnaApi.uploadCharacterReference(id, { imageDataUrl, caption: 'Character Reference' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['characters'] }),
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Reference upload failed.'),
  });

  const deleteMutation = useMutation({
    mutationFn: avinnaApi.deleteCharacter,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['characters'] }),
  });

  const handleUploadForChar = async (charId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imageDataUrl = await readFileAsDataUrl(file);
      uploadRefMutation.mutate({ id: charId, imageDataUrl });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid image.');
    }
  };

  const characters = charactersQuery.data?.characters ?? [];

  return (
    <div className="space-y-6">
      <Surface className="overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 p-6 space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#A78BFA]">
              Character Foundation · Phase 1
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">
              Build persistent character libraries and reference sheets.
            </h2>
            <p className="text-sm text-[#9E9EB2] leading-relaxed max-w-2xl">
              Create character profiles with Gemini concept drafting, store visual trait blocks, and
              upload reference photography. Multi-pose consistent identity generation will be
              enabled once the dedicated reference-conditioning model workflow is integrated and
              verified.
            </p>
          </div>
          <div>
            <Button variant="primary" size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="w-4 h-4" />
              New Character Profile
            </Button>
          </div>
        </div>
        <div className="lg:col-span-4 min-h-[180px] bg-[#101016] border-t lg:border-t-0 lg:border-l border-white/[0.08]">
          <img
            src="/src/assets/images/avinna_character_study_1797969873683.jpg"
            alt="AVINNA character sculpture study"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </Surface>

      {errorMsg ? (
        <InlineBanner tone="error" title="Character Studio Notice" message={errorMsg} />
      ) : null}

      {showForm ? (
        <Surface className="p-6 space-y-5">
          <div className="space-y-2 pb-4 border-b border-white/[0.08]">
            <label className="block text-xs font-medium text-[#C4B5FD]">
              Draft Character with Gemini (Optional)
            </label>
            <div className="flex flex-wrap gap-3">
              <Input
                className="flex-1 min-w-[240px]"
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

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#C4C4D4]">Character Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Soren Lind" />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#C4C4D4]">Archetype</label>
              <Input
                value={archetype}
                onChange={(e) => setArchetype(e.target.value)}
                placeholder="Field Archivist"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#C4C4D4]">Project</label>
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Unassigned</option>
                {(projectsQuery.data?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#C4C4D4]">Character Bio</label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Background, personality, and role..."
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#C4C4D4]">
                Visual Traits & Wardrobe
              </label>
              <Textarea
                rows={3}
                value={visualTraits}
                onChange={(e) => setVisualTraits(e.target.value)}
                placeholder="Silhouette, facial structure, fabrics, color palette..."
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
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
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
        </div>
      ) : characters.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="No characters saved"
          description="Create reusable character sheets and attach reference images for your studio projects."
          action={
            <Button variant="primary" size="sm" onClick={() => setShowForm(true)}>
              Create Character
            </Button>
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {characters.map((char) => (
            <Surface key={char.id} className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">{char.name}</h3>
                  <div className="text-xs text-[#84849A] tabular-nums">
                    {char.archetype || 'Original'} · {char.references.length} refs ·{' '}
                    {formatShortDate(char.createdAt)}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => deleteMutation.mutate(char.id)}
                  title="Delete character"
                >
                  <Trash2 className="w-4 h-4 text-[#FCA5A5]" />
                </Button>
              </div>

              <p className="text-sm text-[#B4B4C6] leading-relaxed">
                {char.description || 'No biography written yet.'}
              </p>

              {char.visualTraits ? (
                <div className="text-xs text-[#9898AC] bg-[#101016] border border-white/[0.06] rounded-lg p-3 leading-relaxed">
                  {char.visualTraits}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.07]">
                {char.references.map((ref) => (
                  <img
                    key={ref.id}
                    src={ref.publicUrl}
                    alt={ref.caption || char.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg object-cover border border-white/10"
                  />
                ))}
                <label className="h-12 px-3 rounded-lg border border-dashed border-white/15 hover:border-[#A78BFA]/50 flex items-center gap-1.5 text-xs text-[#A2A2B6] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#A78BFA]" />
                  <span>Add Reference</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleUploadForChar(char.id, e)}
                    className="hidden"
                  />
                </label>
              </div>
            </Surface>
          ))}
        </div>
      )}
    </div>
  );
}
