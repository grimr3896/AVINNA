/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StudioShell, type AvinnaRoute } from './components/layout/StudioShell.tsx';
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
  const [route, setRoute] = useState<AvinnaRoute>('/studio');
  const [libraryProjectId, setLibraryProjectId] = useState<string>('');
  const [imageSeed, setImageSeed] = useState<ImageStudioSeedPrompt | null>(null);

  const handleOpenProjectLibrary = (projectId: string) => {
    setLibraryProjectId(projectId);
    setRoute('/library');
  };

  const handleRegenerateInStudio = (seed: ImageStudioSeedPrompt) => {
    setImageSeed(seed);
    setRoute('/tools/image');
  };

  const renderRoute = () => {
    switch (route) {
      case '/studio':
        return <CreativeStudioView onNavigate={setRoute} />;
      case '/projects':
        return <ProjectsView onOpenProjectLibrary={handleOpenProjectLibrary} />;
      case '/library':
        return (
          <GenerationLibraryView
            key={`lib-${libraryProjectId}`}
            initialProjectId={libraryProjectId}
            onRegenerateInStudio={handleRegenerateInStudio}
          />
        );
      case '/favorites':
        return (
          <GenerationLibraryView
            key="favorites"
            favoritesOnly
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
        return <CreativeStudioView onNavigate={setRoute} />;
    }
  };

  return (
    <StudioShell
      activeRoute={route}
      onNavigate={(nextRoute) => {
        if (nextRoute === '/library') setLibraryProjectId('');
        setRoute(nextRoute);
      }}
      userEmail={user.email}
      userName={user.displayName}
    >
      {renderRoute()}
    </StudioShell>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AvinnaWorkspace />
      </AuthProvider>
    </QueryClientProvider>
  );
}
