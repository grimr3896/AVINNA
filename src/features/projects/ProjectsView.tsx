import { useEffect, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Copy,
  Eye,
  FolderKanban,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { z } from 'zod';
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
import type { Project, ProjectCategory } from '../../shared/types.ts';

const projectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required.').max(140),
  description: z.string().trim().max(1000),
  category: z.enum(['general', 'image', 'character', 'video', 'advertising', 'short_film']),
  tagsText: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(4000).optional(),
});

const editProjectSchema = projectSchema.extend({
  status: z.enum(['active', 'archived']),
});

type ProjectFormValues = z.infer<typeof projectSchema>;
type EditProjectFormValues = z.infer<typeof editProjectSchema>;

const CATEGORY_LABELS: Record<ProjectCategory, string> = {
  general: 'General Studio',
  image: 'Image Production',
  character: 'Character Design',
  video: 'Video Pipeline',
  advertising: 'Advertising Campaign',
  short_film: 'Short Film',
};

function parseTags(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12);
}

export function ProjectsView({
  onOpenProjectLibrary,
}: {
  onOpenProjectLibrary: (projectId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [detailProjectId, setDetailProjectId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: avinnaApi.listProjects,
  });

  const projectDetailsQuery = useQuery({
    queryKey: ['project', 'details', detailProjectId],
    queryFn: () => avinnaApi.getProjectDetails(detailProjectId!),
    enabled: Boolean(detailProjectId),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ProjectFormValues>({
    resolver: zodResolver(projectSchema),
    defaultValues: {
      name: '',
      description: '',
      category: 'image',
      tagsText: '',
      notes: '',
    },
  });

  const editForm = useForm<EditProjectFormValues>({
    resolver: zodResolver(editProjectSchema),
    defaultValues: {
      name: '',
      description: '',
      category: 'image',
      status: 'active',
      tagsText: '',
      notes: '',
    },
  });

  useEffect(() => {
    if (editingProject) {
      editForm.reset({
        name: editingProject.name,
        description: editingProject.description,
        category: editingProject.category,
        status: editingProject.status,
        tagsText: (editingProject.tags ?? []).join(', '),
        notes: editingProject.notes ?? '',
      });
    }
  }, [editingProject, editForm]);

  useEffect(() => {
    if (!editingProject && !detailProjectId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !updateMutation.isPending) {
        setEditingProject(null);
        setDetailProjectId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const createMutation = useMutation({
    mutationFn: avinnaApi.createProject,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      reset();
      setShowCreate(false);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create project.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: EditProjectFormValues }) =>
      avinnaApi.updateProject(id, {
        name: values.name,
        description: values.description,
        category: values.category,
        status: values.status,
        tags: parseTags(values.tagsText),
        notes: values.notes ?? '',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      setEditingProject(null);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update project.');
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: avinnaApi.duplicateProject,
    onSuccess: async () => {
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to duplicate project.');
    },
  });

  const uploadThumbnailMutation = useMutation({
    mutationFn: ({ id, imageDataUrl }: { id: string; imageDataUrl: string }) =>
      avinnaApi.uploadProjectThumbnail(id, imageDataUrl),
    onSuccess: async (res) => {
      setErrorMsg(null);
      setEditingProject(res.project);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload cover thumbnail.');
    },
  });

  const toggleArchiveMutation = useMutation({
    mutationFn: (project: Project) =>
      avinnaApi.updateProject(project.id, {
        status: project.status === 'active' ? 'archived' : 'active',
      }),
    onSuccess: async () => {
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update project status.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: avinnaApi.deleteProject,
    onSuccess: async () => {
      setPendingDelete(null);
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['generations'] });
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
    },
    onError: (err) => {
      setPendingDelete(null);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete project.');
    },
  });

  const handleCoverUpload = async (projectId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      uploadThumbnailMutation.mutate({ id: projectId, imageDataUrl: dataUrl });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read image file.');
    }
  };

  const allProjects = projectsQuery.data?.projects ?? [];
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const projects = allProjects.filter((p) => {
    if (filterCategory !== 'all' && p.category !== filterCategory) return false;
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (normalizedSearch) {
      const hay = `${p.name} ${p.description} ${(p.tags ?? []).join(' ')} ${CATEGORY_LABELS[p.category]}`.toLowerCase();
      if (!hay.includes(normalizedSearch)) return false;
    }
    return true;
  });

  const details = projectDetailsQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'image', 'character', 'video', 'advertising', 'short_film', 'general'] as const).map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`min-h-[38px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterCategory === cat
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#14141C] border border-white/[0.08] text-[#9E9EB2] hover:text-white'
                }`}
              >
                {cat === 'all' ? 'All Categories' : CATEGORY_LABELS[cat]}
              </button>
            ),
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-52 min-w-[180px]">
            <Search className="w-4 h-4 text-[#7A7A90] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects or tags..."
              className="pl-9"
              aria-label="Search projects"
            />
          </div>

          <Select
            className="w-32"
            aria-label="Filter by project status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'archived')}
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Select>

          <Button
            variant="primary"
            onClick={() => {
              setEditingProject(null);
              setShowCreate((v) => !v);
            }}
          >
            <Plus className="w-4 h-4" />
            New Project
          </Button>
        </div>
      </div>

      {projectsQuery.isError ? (
        <InlineBanner
          tone="error"
          title="Unable to load projects"
          message={
            projectsQuery.error instanceof Error
              ? projectsQuery.error.message
              : 'Failed to retrieve projects from server.'
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => void projectsQuery.refetch()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </Button>
          }
        />
      ) : null}

      {errorMsg ? (
        <InlineBanner tone="error" title="Project Action Failed" message={errorMsg} />
      ) : null}

      {showCreate ? (
        <Surface className="p-5 sm:p-6">
          <form
            onSubmit={handleSubmit((vals) => {
              if (createMutation.isPending) return;
              createMutation.mutate({
                name: vals.name,
                description: vals.description,
                category: vals.category,
                tags: parseTags(vals.tagsText),
                notes: vals.notes ?? '',
              });
            })}
            className="space-y-4 max-w-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-base font-semibold text-white">Create Creative Project</div>
              <button
                type="button"
                aria-label="Close form"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-[#9898AC] hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="create-proj-name" className="block text-xs font-medium text-[#C4C4D4]">
                  Project Name
                </label>
                <Input
                  id="create-proj-name"
                  placeholder="Obsidian Lookbook 2027"
                  {...register('name')}
                />
                {errors.name ? (
                  <p className="text-xs text-[#FCA5A5]">{errors.name.message}</p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <label htmlFor="create-proj-category" className="block text-xs font-medium text-[#C4C4D4]">
                  Category
                </label>
                <Select id="create-proj-category" {...register('category')}>
                  {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="create-proj-tags" className="block text-xs font-medium text-[#C4C4D4]">
                Tags (comma-separated)
              </label>
              <Input
                id="create-proj-tags"
                placeholder="editorial, noir, lookbook"
                {...register('tagsText')}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="create-proj-desc" className="block text-xs font-medium text-[#C4C4D4]">
                Description
              </label>
              <Textarea
                id="create-proj-desc"
                rows={2}
                placeholder="Creative direction, lighting references, and production summary..."
                {...register('description')}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="create-proj-notes" className="block text-xs font-medium text-[#C4C4D4]">
                Production Notes
              </label>
              <Textarea
                id="create-proj-notes"
                rows={3}
                placeholder="Detailed shot guidelines, character continuity notes, deliverable specs..."
                {...register('notes')}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create Project'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={createMutation.isPending}
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Surface>
      ) : null}

      {projectsQuery.isLoading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-5 h-5" />}
          title={allProjects.length === 0 ? 'No projects in this workspace' : 'No matching projects'}
          description={
            allProjects.length === 0
              ? 'Create a project to organize generated images, character sheets, videos, and campaigns.'
              : 'Adjust your category, status, or search filter to view matching projects.'
          }
          action={
            allProjects.length === 0 ? (
              <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
                Create First Project
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFilterCategory('all');
                  setStatusFilter('all');
                  setSearchQuery('');
                }}
              >
                Reset Filters
              </Button>
            )
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => {
            const isToggling =
              toggleArchiveMutation.isPending && toggleArchiveMutation.variables?.id === project.id;
            return (
              <Surface key={project.id} className="overflow-hidden flex flex-col justify-between">
                {project.coverImageUrl ? (
                  <div className="aspect-[16/7] bg-[#0E0E14] border-b border-white/[0.06] overflow-hidden">
                    <img
                      src={project.coverImageUrl}
                      alt={`${project.name} cover`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : null}

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-display text-lg font-semibold text-white leading-snug break-words">
                        {project.name}
                      </h3>
                      <span
                        className={`text-xs shrink-0 ${
                          project.status === 'archived' ? 'text-[#84849A]' : 'text-[#C4B5FD]'
                        }`}
                      >
                        {project.status === 'archived' ? 'Archived' : 'Active'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#84849A] tabular-nums">
                      <span>{CATEGORY_LABELS[project.category]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{project.generationCount ?? 0} assets</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatShortDate(project.createdAt)}</span>
                    </div>
                    {project.tags?.length ? (
                      <div className="text-[11px] font-mono text-[#9E9EB2]">
                        {project.tags.join(' · ')}
                      </div>
                    ) : null}
                    <p className="text-sm text-[#A6A6BA] line-clamp-2 leading-relaxed">
                      {project.description || 'No project description added.'}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setDetailProjectId(project.id)}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Details
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onOpenProjectLibrary(project.id)}
                      >
                        Assets
                      </Button>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={duplicateMutation.isPending}
                        title="Duplicate project"
                        aria-label={`Duplicate ${project.name}`}
                        onClick={() => duplicateMutation.mutate(project.id)}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Edit project"
                        aria-label={`Edit ${project.name}`}
                        onClick={() => {
                          setShowCreate(false);
                          setEditingProject(project);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isToggling}
                        title={project.status === 'active' ? 'Archive project' : 'Restore project'}
                        aria-label={
                          project.status === 'active'
                            ? `Archive ${project.name}`
                            : `Restore ${project.name}`
                        }
                        onClick={() => toggleArchiveMutation.mutate(project)}
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={deleteMutation.isPending}
                        title="Delete project"
                        aria-label={`Delete ${project.name}`}
                        onClick={() => setPendingDelete(project)}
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

      {/* Project Details Modal */}
      {detailProjectId ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-project-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDetailProjectId(null)}
        >
          <div className="w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <Surface className="w-full p-5 sm:p-6 max-h-[90dvh] overflow-y-auto space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="detail-project-title" className="font-display text-lg font-semibold text-white">
                  {details?.project.name ?? 'Project Workspace Summary'}
                </h3>
                {details?.project ? (
                  <p className="text-xs text-[#8E8EA4] mt-0.5">
                    {CATEGORY_LABELS[details.project.category]} · Created {formatShortDate(details.project.createdAt)}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Close project details"
                onClick={() => setDetailProjectId(null)}
                className="p-2 -mr-1 rounded-lg text-[#9898AC] hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {projectDetailsQuery.isLoading ? (
              <Skeleton className="h-44" />
            ) : details ? (
              <div className="space-y-5">
                {details.project.coverImageUrl ? (
                  <img
                    src={details.project.coverImageUrl}
                    alt={details.project.name}
                    className="w-full max-h-48 object-cover rounded-lg border border-white/[0.08]"
                  />
                ) : null}

                {details.project.description ? (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-[#8E8EA4]">Description</div>
                    <p className="text-sm text-[#E4E4EE] leading-relaxed">{details.project.description}</p>
                  </div>
                ) : null}

                {details.project.notes ? (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-[#8E8EA4]">Production Notes</div>
                    <p className="text-xs text-[#B4B4C6] leading-relaxed whitespace-pre-wrap">
                      {details.project.notes}
                    </p>
                  </div>
                ) : null}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-3">
                    <div className="text-[#84849A]">Generations</div>
                    <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
                      {details.generations.length}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-3">
                    <div className="text-[#84849A]">Characters</div>
                    <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
                      {details.characters.length}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-3">
                    <div className="text-[#84849A]">Video Projects</div>
                    <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
                      {details.videoProjects.length}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-3">
                    <div className="text-[#84849A]">Ad Campaigns</div>
                    <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
                      {details.adCampaigns.length}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-3">
                    <div className="text-[#84849A]">Short Films</div>
                    <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
                      {details.filmProjects.length}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#101016] border border-white/[0.07] p-3">
                    <div className="text-[#84849A]">Clipper Jobs</div>
                    <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
                      {details.clipperJobs.length}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-white/[0.08]">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const p = details.project;
                      setDetailProjectId(null);
                      setEditingProject(p);
                    }}
                  >
                    Edit Settings & Cover
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const id = details.project.id;
                      setDetailProjectId(null);
                      onOpenProjectLibrary(id);
                    }}
                  >
                    Open Project Library
                  </Button>
                </div>
              </div>
            ) : null}
            </Surface>
          </div>
        </div>
      ) : null}

      {/* Edit Project Modal */}
      {editingProject ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-project-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!updateMutation.isPending) setEditingProject(null);
          }}
        >
          <Surface className="w-full max-w-lg p-5 sm:p-6 max-h-[92dvh] overflow-y-auto shadow-2xl">
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={editForm.handleSubmit((vals) => {
                if (updateMutation.isPending) return;
                updateMutation.mutate({ id: editingProject.id, values: vals });
              })}
              className="space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 id="edit-project-title" className="font-display text-lg font-semibold text-white">
                  Edit Project
                </h3>
                <button
                  type="button"
                  aria-label="Close edit dialog"
                  disabled={updateMutation.isPending}
                  onClick={() => setEditingProject(null)}
                  className="p-2 -mr-1 rounded-lg text-[#9898AC] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 rounded-lg bg-[#101016] border border-white/[0.07] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#C4C4D4]">Cover Thumbnail</span>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#181822] border border-white/10 text-xs text-white cursor-pointer hover:border-[#A78BFA]/50">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadThumbnailMutation.isPending ? 'Uploading...' : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={uploadThumbnailMutation.isPending}
                      onChange={(e) => void handleCoverUpload(editingProject.id, e)}
                    />
                  </label>
                </div>
                {editingProject.coverImageUrl ? (
                  <img
                    src={editingProject.coverImageUrl}
                    alt={`${editingProject.name} cover`}
                    className="w-full h-28 object-cover rounded border border-white/[0.07]"
                  />
                ) : (
                  <p className="text-[11px] text-[#7A7A90]">No cover thumbnail uploaded.</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-proj-name" className="block text-xs font-medium text-[#C4C4D4]">
                  Project Name
                </label>
                <Input id="edit-proj-name" {...editForm.register('name')} />
                {editForm.formState.errors.name ? (
                  <p className="text-xs text-[#FCA5A5]">{editForm.formState.errors.name.message}</p>
                ) : null}
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="edit-proj-category" className="block text-xs font-medium text-[#C4C4D4]">
                    Category
                  </label>
                  <Select id="edit-proj-category" {...editForm.register('category')}>
                    {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="edit-proj-status" className="block text-xs font-medium text-[#C4C4D4]">
                    Status
                  </label>
                  <Select id="edit-proj-status" {...editForm.register('status')}>
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-proj-tags" className="block text-xs font-medium text-[#C4C4D4]">
                  Tags (comma-separated)
                </label>
                <Input id="edit-proj-tags" {...editForm.register('tagsText')} />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-proj-desc" className="block text-xs font-medium text-[#C4C4D4]">
                  Description
                </label>
                <Textarea id="edit-proj-desc" rows={2} {...editForm.register('description')} />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-proj-notes" className="block text-xs font-medium text-[#C4C4D4]">
                  Production Notes
                </label>
                <Textarea id="edit-proj-notes" rows={3} {...editForm.register('notes')} />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-white/[0.08]">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={updateMutation.isPending}
                  onClick={() => setEditingProject(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={updateMutation.isPending}>
                  {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </Surface>
        </div>
      ) : null}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete Project"
        description={
          pendingDelete
            ? `Delete "${pendingDelete.name}"? Any generated assets or character profiles linked to this project will be preserved as unassigned.`
            : ''
        }
        confirmLabel="Delete Project"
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
