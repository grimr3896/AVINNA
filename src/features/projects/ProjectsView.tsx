import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, FolderKanban, Plus, Trash2 } from 'lucide-react';
import { z } from 'zod';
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
import { formatShortDate } from '../../lib/utils.ts';
import type { Project, ProjectCategory } from '../../shared/types.ts';

const projectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required.').max(140),
  description: z.string().trim().max(1000),
  category: z.enum(['general', 'image', 'character', 'video', 'advertising', 'short_film']),
});

type ProjectFormValues = z.infer<typeof projectSchema>;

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
  const [filterCategory, setFilterCategory] = useState<string>('all');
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

  const toggleArchiveMutation = useMutation({
    mutationFn: (project: Project) =>
      avinnaApi.updateProject(project.id, {
        status: project.status === 'active' ? 'archived' : 'active',
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: avinnaApi.deleteProject,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['generations'] });
    },
  });

  const projects = (projectsQuery.data?.projects ?? []).filter((p) =>
    filterCategory === 'all' ? true : p.category === filterCategory,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'image', 'character', 'advertising', 'short_film', 'general'] as const).map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterCategory === cat
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#14141C] border border-white/[0.08] text-[#9E9EB2] hover:text-white'
                }`}
              >
                {cat === 'all' ? 'All Projects' : CATEGORY_LABELS[cat]}
              </button>
            ),
          )}
        </div>

        <Button variant="primary" onClick={() => setShowCreate((v) => !v)}>
          <Plus className="w-4 h-4" />
          New Project
        </Button>
      </div>

      {errorMsg ? (
        <InlineBanner tone="error" title="Project Error" message={errorMsg} />
      ) : null}

      {showCreate ? (
        <Surface className="p-6">
          <form
            onSubmit={handleSubmit((vals) =>
              createMutation.mutate({
                name: vals.name,
                description: vals.description,
                category: vals.category,
              }),
            )}
            className="space-y-4 max-w-2xl"
          >
            <div className="text-base font-semibold text-white">Create Creative Project</div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#C4C4D4]">Project Name</label>
                <Input placeholder="Obsidian Lookbook 2027" {...register('name')} />
                {errors.name ? (
                  <p className="text-xs text-[#FCA5A5]">{errors.name.message}</p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#C4C4D4]">Category</label>
                <Select {...register('category')}>
                  {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#C4C4D4]">Description</label>
              <Textarea
                rows={3}
                placeholder="Creative direction, lighting references, and production notes..."
                {...register('description')}
              />
            </div>
            <div className="flex items-center gap-3">
              <Button type="submit" variant="primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create Project'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>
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
          title="No projects in this workspace"
          description="Create a project to organize generated images, character sheets, and creative direction."
          action={
            <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
              Create First Project
            </Button>
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => (
            <Surface key={project.id} className="p-5 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-display text-lg font-semibold text-white leading-snug">
                    {project.name}
                  </h3>
                  <span className="text-xs text-[#9898AC] shrink-0">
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

              <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenProjectLibrary(project.id)}
                >
                  Open Assets
                </Button>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    title={project.status === 'active' ? 'Archive project' : 'Restore project'}
                    onClick={() => toggleArchiveMutation.mutate(project)}
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Delete project"
                    onClick={() => deleteMutation.mutate(project.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                  </Button>
                </div>
              </div>
            </Surface>
          ))}
        </div>
      )}
    </div>
  );
}
