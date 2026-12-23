import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, FolderKanban, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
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
import { formatShortDate } from '../../lib/utils.ts';
import type { Project, ProjectCategory } from '../../shared/types.ts';

const projectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required.').max(140),
  description: z.string().trim().max(1000),
  category: z.enum(['general', 'image', 'character', 'video', 'advertising', 'short_film']),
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

export function ProjectsView({
  onOpenProjectLibrary,
}: {
  onOpenProjectLibrary: (projectId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: avinnaApi.listProjects,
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
    },
  });

  const editForm = useForm<EditProjectFormValues>({
    resolver: zodResolver(editProjectSchema),
    defaultValues: {
      name: '',
      description: '',
      category: 'image',
      status: 'active',
    },
  });

  useEffect(() => {
    if (editingProject) {
      editForm.reset({
        name: editingProject.name,
        description: editingProject.description,
        category: editingProject.category,
        status: editingProject.status,
      });
    }
  }, [editingProject, editForm]);

  useEffect(() => {
    if (!editingProject) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !updateMutation.isPending) {
        setEditingProject(null);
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
      avinnaApi.updateProject(id, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      setEditingProject(null);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update project.');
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

  const allProjects = projectsQuery.data?.projects ?? [];
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const projects = allProjects.filter((p) => {
    if (filterCategory !== 'all' && p.category !== filterCategory) return false;
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (normalizedSearch) {
      const hay = `${p.name} ${p.description} ${CATEGORY_LABELS[p.category]}`.toLowerCase();
      if (!hay.includes(normalizedSearch)) return false;
    }
    return true;
  });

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
              placeholder="Search projects..."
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
              <label htmlFor="create-proj-desc" className="block text-xs font-medium text-[#C4C4D4]">
                Description
              </label>
              <Textarea
                id="create-proj-desc"
                rows={3}
                placeholder="Creative direction, lighting references, and production notes..."
                {...register('description')}
              />
              {errors.description ? (
                <p className="text-xs text-[#FCA5A5]">{errors.description.message}</p>
              ) : null}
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
              ? 'Create a project to organize generated images, character sheets, and creative direction.'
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
              <Surface key={project.id} className="p-5 flex flex-col justify-between gap-5">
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
                  <p className="text-sm text-[#A6A6BA] line-clamp-2 leading-relaxed">
                    {project.description || 'No project notes added.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onOpenProjectLibrary(project.id)}
                  >
                    Open Assets
                  </Button>
                  <div className="flex items-center gap-1">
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
              </Surface>
            );
          })}
        </div>
      )}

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
                <label htmlFor="edit-proj-desc" className="block text-xs font-medium text-[#C4C4D4]">
                  Description
                </label>
                <Textarea id="edit-proj-desc" rows={3} {...editForm.register('description')} />
                {editForm.formState.errors.description ? (
                  <p className="text-xs text-[#FCA5A5]">
                    {editForm.formState.errors.description.message}
                  </p>
                ) : null}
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

