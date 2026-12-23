import { useEffect, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, RefreshCw, Sparkles, Trash2, Upload, Users, X } from 'lucide-react';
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
import type { CharacterRecord } from '../../shared/types.ts';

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

  const [editingChar, setEditingChar] = useState<CharacterRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editArchetype, setEditArchetype] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisualTraits, setEditVisualTraits] = useState('');
  const [editProjectId, setEditProjectId] = useState('');
  const [pendingDelete, setPendingDelete] = useState<CharacterRecord | null>(null);
  const [uploadingCharId, setUploadingCharId] = useState<string | null>(null);

  useEffect(() => {
    if (editingChar) {
      setEditName(editingChar.name);
      setEditArchetype(editingChar.archetype);
      setEditDescription(editingChar.description);
      setEditVisualTraits(editingChar.visualTraits);
      setEditProjectId(editingChar.projectId ?? '');
    }
  }, [editingChar]);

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
        name: name.trim(),
        archetype: archetype.trim(),
        description: description.trim(),
        visualTraits: visualTraits.trim(),
        projectId: projectId || null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
      setName('');
      setArchetype('');
      setDescription('');
      setVisualTraits('');
      setConceptSeed('');
      setProjectId('');
      setShowForm(false);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save character.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: (id: string) =>
      avinnaApi.updateCharacter(id, {
        name: editName.trim(),
        archetype: editArchetype.trim(),
        description: editDescription.trim(),
        visualTraits: editVisualTraits.trim(),
        projectId: editProjectId || null,
      }),
    onSuccess: async () => {
      setEditingChar(null);
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update character.');
    },
  });

  const uploadRefMutation = useMutation({
    mutationFn: ({ id, imageDataUrl }: { id: string; imageDataUrl: string }) => {
      setUploadingCharId(id);
      return avinnaApi.uploadCharacterReference(id, {
        imageDataUrl,
        caption: 'Character Reference',
      });
    },
    onSuccess: async () => {
      setUploadingCharId(null);
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
    },
    onError: (err) => {
      setUploadingCharId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Reference upload failed.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: avinnaApi.deleteCharacter,
    onSuccess: async () => {
      setPendingDelete(null);
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
    },
    onError: (err) => {
      setPendingDelete(null);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete character.');
    },
  });

  const handleUploadForChar = async (charId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadRefMutation.isPending) return;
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
        <div className="lg:col-span-8 p-5 sm:p-6 space-y-3 flex flex-col justify-between">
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

      {charactersQuery.isError ? (
        <InlineBanner
          tone="error"
          title="Unable to load characters"
          message={
            charactersQuery.error instanceof Error
              ? charactersQuery.error.message
              : 'Failed to retrieve character profiles.'
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => void charactersQuery.refetch()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </Button>
          }
        />
      ) : null}

      {errorMsg ? (
        <InlineBanner tone="error" title="Character Studio Notice" message={errorMsg} />
      ) : null}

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

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="char-name" className="block text-xs font-medium text-[#C4C4D4]">
                Character Name
              </label>
              <Input
                id="char-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Soren Lind"
              />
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
              <label htmlFor="char-project" className="block text-xs font-medium text-[#C4C4D4]">
                Project
              </label>
              <Select
                id="char-project"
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
                Visual Traits & Wardrobe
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
            <Button
              type="button"
              variant="ghost"
              disabled={createMutation.isPending}
              onClick={() => setShowForm(false)}
            >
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
          {characters.map((char) => {
            const isUploading = uploadingCharId === char.id && uploadRefMutation.isPending;
            return (
              <Surface key={char.id} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-semibold text-white truncate">
                      {char.name}
                    </h3>
                    <div className="text-xs text-[#84849A] tabular-nums">
                      {char.archetype || 'Original'} · {char.references.length} refs ·{' '}
                      {formatShortDate(char.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditingChar(char)}
                      title="Edit character"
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
                  <label
                    className={`h-12 px-3 rounded-lg border border-dashed border-white/15 hover:border-[#A78BFA]/50 flex items-center gap-1.5 text-xs text-[#A2A2B6] ${
                      isUploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5 text-[#A78BFA]" />
                    <span>{isUploading ? 'Uploading...' : 'Add Reference'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadRefMutation.isPending}
                      onChange={(e) => handleUploadForChar(char.id, e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {/* Edit Character Modal */}
      {editingChar ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-char-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!updateMutation.isPending) setEditingChar(null);
          }}
        >
          <Surface className="w-full max-w-lg p-5 sm:p-6 max-h-[92dvh] overflow-y-auto shadow-2xl">
            <div className="space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-2">
                <h3 id="edit-char-title" className="font-display text-lg font-semibold text-white">
                  Edit Character Profile
                </h3>
                <button
                  type="button"
                  aria-label="Close edit character dialog"
                  disabled={updateMutation.isPending}
                  onClick={() => setEditingChar(null)}
                  className="p-2 -mr-1 rounded-lg text-[#9898AC] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="edit-char-name" className="block text-xs font-medium text-[#C4C4D4]">
                    Character Name
                  </label>
                  <Input
                    id="edit-char-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="edit-char-arch" className="block text-xs font-medium text-[#C4C4D4]">
                    Archetype
                  </label>
                  <Input
                    id="edit-char-arch"
                    value={editArchetype}
                    onChange={(e) => setEditArchetype(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-char-proj" className="block text-xs font-medium text-[#C4C4D4]">
                  Assigned Project
                </label>
                <Select
                  id="edit-char-proj"
                  value={editProjectId}
                  onChange={(e) => setEditProjectId(e.target.value)}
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
                <label htmlFor="edit-char-bio" className="block text-xs font-medium text-[#C4C4D4]">
                  Character Bio
                </label>
                <Textarea
                  id="edit-char-bio"
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-char-traits" className="block text-xs font-medium text-[#C4C4D4]">
                  Visual Traits & Wardrobe
                </label>
                <Textarea
                  id="edit-char-traits"
                  rows={3}
                  value={editVisualTraits}
                  onChange={(e) => setEditVisualTraits(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-white/[0.08]">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={updateMutation.isPending}
                  onClick={() => setEditingChar(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={!editName.trim() || updateMutation.isPending}
                  onClick={() => updateMutation.mutate(editingChar.id)}
                >
                  {updateMutation.isPending ? 'Saving...' : 'Save Character'}
                </Button>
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

