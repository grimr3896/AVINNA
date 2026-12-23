/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { getRouteMeta, StudioShell, type AvinnaRoute } from './components/layout/StudioShell.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { Button, EmptyState } from './components/ui/primitives.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { CharacterStudioView } from './features/characters/CharacterStudioView.tsx';
import {
  ImageStudioView,
  type ImageStudioSeedPrompt,
} from './features/image-studio/ImageStudioView.tsx';
import { GenerationLibraryView } from './features/library/GenerationLibraryView.tsx';
import {
  AdvertisingStudioView,
  AIClipperView,
  ShortFilmStudioView,
  VideoStudioView,
} from './features/planned-studios/PlannedStudioViews.tsx';
import { ProjectsView } from './features/projects/ProjectsView.tsx';
import { CreativeStudioView } from './features/studio/CreativeStudioView.tsx';
import {
  AIModelsView,
  IntegrationsView,
  MCPConnectionsView,
  SettingsView,
} from './features/system/SystemViews.tsx';

const VALID_ROUTES = new Set<AvinnaRoute>([
  '/studio',
  '/projects',
  '/library',
  '/favorites',
  '/tools/image',
  '/tools/video',
  '/tools/characters',
  '/tools/clipper',
  '/tools/advertising',
  '/tools/short-film',
  '/system/models',
  '/system/integrations',
  '/system/mcp',
  '/system/settings',
]);

function readLocationState(): {
  route: AvinnaRoute;
  projectId: string;
  isUnknownRoute: boolean;
  unknownPath: string;
} {
  if (typeof window === 'undefined') {
    return { route: '/studio', projectId: '', isUnknownRoute: false, unknownPath: '' };
  }
  const rawPathname = window.location.pathname;
  const trimmed = rawPathname.replace(/\/+$/, '');
  const normalized = trimmed === '' || trimmed === '/' ? '/studio' : trimmed;
  const isKnown = VALID_ROUTES.has(normalized as AvinnaRoute);
  const route = isKnown ? (normalized as AvinnaRoute) : '/studio';
  const params = new URLSearchParams(window.location.search);
  const projectId =
    route === '/library' || route === '/favorites' ? (params.get('project') ?? '') : '';

  return {
    route,
    projectId,
    isUnknownRoute: !isKnown,
    unknownPath: isKnown ? '' : rawPathname,
  };
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
    },
  },
});

function AvinnaWorkspace() {
  const { user } = useAuth();
  const initial = readLocationState();
  const [route, setRoute] = useState<AvinnaRoute>(initial.route);
  const [libraryProjectId, setLibraryProjectId] = useState<string>(initial.projectId);
  const [unknownPath, setUnknownPath] = useState<string>(initial.unknownPath);
  const [imageSeed, setImageSeed] = useState<ImageStudioSeedPrompt | null>(null);

  const navigate = useCallback((nextRoute: AvinnaRoute, opts?: { projectId?: string }) => {
    const keepsProject = nextRoute === '/library' || nextRoute === '/favorites';
    const targetProject = keepsProject ? (opts?.projectId ?? '') : '';
    setRoute(nextRoute);
    setLibraryProjectId(targetProject);
    setUnknownPath('');

    if (typeof window !== 'undefined') {
      const targetUrl =
        keepsProject && targetProject
          ? `${nextRoute}?project=${encodeURIComponent(targetProject)}`
          : nextRoute;
      if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
        window.history.pushState({ route: nextRoute, projectId: targetProject }, '', targetUrl);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const syncProjectQuery = useCallback(
    (projectId: string) => {
      setLibraryProjectId(projectId);
      if (typeof window !== 'undefined' && (route === '/library' || route === '/favorites')) {
        const targetUrl = projectId
          ? `${route}?project=${encodeURIComponent(projectId)}`
          : route;
        if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
          window.history.replaceState({ route, projectId }, '', targetUrl);
        }
      }
    },
    [route],
  );

  useEffect(() => {
    const handlePopState = () => {
      const next = readLocationState();
      setRoute(next.route);
      setLibraryProjectId(next.projectId);
      setUnknownPath(next.unknownPath);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (unknownPath) {
      document.title = 'Page Not Found — AVINNA';
      return;
    }
    const meta = getRouteMeta(route);
    document.title = `${meta.label} — AVINNA`;
  }, [route, unknownPath]);

  const handleOpenProjectLibrary = useCallback(
    (projectId: string) => {
      navigate('/library', { projectId });
    },
    [navigate],
  );

  const handleRegenerateInStudio = useCallback(
    (seed: ImageStudioSeedPrompt) => {
      setImageSeed(seed);
      navigate('/tools/image');
    },
    [navigate],
  );

  const renderRoute = () => {
    if (unknownPath) {
      return (
        <EmptyState
          icon={<Compass className="w-5 h-5" />}
          title="Route Not Found"
          description={`The workspace path "${unknownPath}" does not match a registered AVINNA studio view.`}
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button variant="primary" onClick={() => navigate('/studio')}>
                Return to Creative Studio
              </Button>
              <Button variant="secondary" onClick={() => navigate('/projects')}>
                Open Projects
              </Button>
            </div>
          }
        />
      );
    }

    switch (route) {
      case '/studio':
        return (
          <CreativeStudioView
            onNavigate={(next) => navigate(next)}
            onOpenProjectLibrary={handleOpenProjectLibrary}
          />
        );
      case '/projects':
        return <ProjectsView onOpenProjectLibrary={handleOpenProjectLibrary} />;
      case '/library':
        return (
          <GenerationLibraryView
            key="library"
            initialProjectId={libraryProjectId}
            onProjectFilterChange={syncProjectQuery}
            onRegenerateInStudio={handleRegenerateInStudio}
          />
        );
      case '/favorites':
        return (
          <GenerationLibraryView
            key="favorites"
            favoritesOnly
            initialProjectId={libraryProjectId}
            onProjectFilterChange={syncProjectQuery}
            onRegenerateInStudio={handleRegenerateInStudio}
          />
        );
      case '/tools/image':
        return <ImageStudioView seedRequest={imageSeed} />;
      case '/tools/video':
        return <VideoStudioView />;
      case '/tools/characters':
        return <CharacterStudioView />;
      case '/tools/clipper':
        return <AIClipperView />;
      case '/tools/advertising':
        return <AdvertisingStudioView />;
      case '/tools/short-film':
        return <ShortFilmStudioView />;
      case '/system/models':
        return <AIModelsView />;
      case '/system/integrations':
        return <IntegrationsView />;
      case '/system/mcp':
        return <MCPConnectionsView />;
      case '/system/settings':
        return <SettingsView />;
      default:
        return (
          <CreativeStudioView
            onNavigate={(next) => navigate(next)}
            onOpenProjectLibrary={handleOpenProjectLibrary}
          />
        );
    }
  };

  return (
    <StudioShell
      activeRoute={route}
      onNavigate={(nextRoute) => navigate(nextRoute)}
      userEmail={user.email}
      userName={user.displayName}
    >
      <ErrorBoundary
        key={`${route}:${unknownPath}`}
        onReset={() => navigate('/studio')}
      >
        {renderRoute()}
      </ErrorBoundary>
    </StudioShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AvinnaWorkspace />
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

