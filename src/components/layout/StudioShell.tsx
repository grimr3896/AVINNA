import { useEffect, useState, type ReactNode } from 'react';
import {
  Camera,
  Clapperboard,
  Cpu,
  Film,
  FolderKanban,
  Heart,
  ImageIcon,
  Images,
  LayoutDashboard,
  MapPin,
  Megaphone,
  Menu,
  Network,
  Plug,
  Scissors,
  Settings,
  Shirt,
  Users,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils.ts';
import { Button } from '../ui/primitives.tsx';

export type AvinnaRoute =
  | '/studio'
  | '/projects'
  | '/library'
  | '/favorites'
  | '/tools/image'
  | '/tools/video'
  | '/tools/characters'
  | '/tools/clipper'
  | '/tools/advertising'
  | '/tools/short-film'
  | '/libraries/outfits'
  | '/libraries/locations'
  | '/libraries/poses'
  | '/system/models'
  | '/system/integrations'
  | '/system/mcp'
  | '/system/settings';

export interface NavItem {
  route: AvinnaRoute;
  label: string;
  icon: typeof LayoutDashboard;
}

export const NAV_SECTIONS: Array<{ heading: string; items: NavItem[] }> = [
  {
    heading: 'Workspace',
    items: [
      { route: '/studio', label: 'Creative Studio', icon: LayoutDashboard },
      { route: '/projects', label: 'Projects', icon: FolderKanban },
      { route: '/library', label: 'Generation Library', icon: Images },
      { route: '/favorites', label: 'Favorites', icon: Heart },
    ],
  },
  {
    heading: 'AI Tools',
    items: [
      { route: '/tools/image', label: 'Image Studio', icon: ImageIcon },
      { route: '/tools/video', label: 'Video Studio', icon: Film },
      { route: '/tools/characters', label: 'Character Studio', icon: Users },
      { route: '/tools/clipper', label: 'AI Clipper', icon: Scissors },
      { route: '/tools/advertising', label: 'Advertising Studio', icon: Megaphone },
      { route: '/tools/short-film', label: 'Short Film Studio', icon: Clapperboard },
    ],
  },
  {
    heading: 'Creative Libraries',
    items: [
      { route: '/libraries/outfits', label: 'Outfit Library', icon: Shirt },
      { route: '/libraries/locations', label: 'Location Library', icon: MapPin },
      { route: '/libraries/poses', label: 'Pose Library', icon: Camera },
    ],
  },
  {
    heading: 'System',
    items: [
      { route: '/system/models', label: 'AI Models', icon: Cpu },
      { route: '/system/integrations', label: 'Integrations', icon: Plug },
      { route: '/system/mcp', label: 'MCP Connections', icon: Network },
      { route: '/system/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export function getRouteMeta(route: AvinnaRoute): { section: string; label: string } {
  for (const section of NAV_SECTIONS) {
    const found = section.items.find((i) => i.route === route);
    if (found) return { section: section.heading, label: found.label };
  }
  return { section: 'Workspace', label: 'Creative Studio' };
}

export function StudioShell({
  activeRoute,
  onNavigate,
  userEmail: _userEmail,
  userName,
  theme = 'obsidian',
  compactDensity = false,
  children,
}: {
  activeRoute: AvinnaRoute;
  onNavigate: (route: AvinnaRoute) => void;
  userEmail: string;
  userName: string;
  theme?: 'obsidian' | 'slate' | 'midnight';
  compactDensity?: boolean;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const meta = getRouteMeta(activeRoute);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const handleSelect = (route: AvinnaRoute) => {
    onNavigate(route);
    setMobileOpen(false);
  };

  const themeBg =
    theme === 'midnight'
      ? 'bg-[#080A14]'
      : theme === 'slate'
        ? 'bg-[#101218]'
        : 'bg-[#0B0B0F]';

  const sidebarBg =
    theme === 'midnight'
      ? 'bg-[#0C0F1C]'
      : theme === 'slate'
        ? 'bg-[#141720]'
        : 'bg-[#0F0F15]';

  const sidebarContent = (
    <div className={cn('flex flex-col h-full border-r border-white/[0.08]', sidebarBg)}>
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('/studio')}
          className="text-left min-h-[40px] flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] rounded cursor-pointer"
        >
          <span className="font-display text-lg font-semibold tracking-tight text-white">
            AVINNA
          </span>
        </button>
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-[#9898AC] hover:text-white rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6" aria-label="Main navigation">
        {NAV_SECTIONS.map((section) => (
          <div key={section.heading} className="space-y-1">
            <div className="px-3 pb-1 text-xs font-medium text-[#7A7A90]">
              {section.heading}
            </div>
            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelect(item.route)}
                  className={cn(
                    'w-full flex items-center justify-between px-3 min-h-[42px] lg:min-h-0 py-2 rounded-lg text-sm transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]',
                    isActive
                      ? 'bg-[#8B5CF6]/15 text-white font-medium'
                      : 'text-[#A2A2B6] hover:text-white hover:bg-white/[0.04]',
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={cn(
                        'w-4 h-4 shrink-0',
                        isActive ? 'text-[#C4B5FD]' : 'text-[#7A7A90]',
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('/system/settings')}
          className="w-full text-left px-2 py-2 rounded-lg hover:bg-white/[0.04] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
        >
          <div className="text-sm font-medium text-white truncate">{userName}</div>
          <div className="text-xs text-[#84849A] truncate">Creative Workspace</div>
        </button>
      </div>
    </div>
  );

  return (
    <div className={cn('min-h-screen text-[#F4F4F8] flex', themeBg)}>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile & Tablet Drawer */}
      {mobileOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">{sidebarContent}</aside>
        </div>
      ) : null}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className={cn(
            'h-16 px-4 sm:px-8 border-b border-white/[0.08] backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-4 sm:gap-6',
            theme === 'midnight'
              ? 'bg-[#080A14]/95'
              : theme === 'slate'
                ? 'bg-[#101218]/95'
                : 'bg-[#0B0B0F]/95',
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center -ml-2 rounded-lg text-[#B4B4C6] hover:text-white hover:bg-white/[0.05] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#7A7A90] hidden sm:inline whitespace-nowrap">
                {meta.section}
              </span>
              <span className="text-[#56566A] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display text-base sm:text-lg font-semibold text-white truncate">
                {meta.label}
              </h1>
            </div>
          </div>

          <div className="shrink-0">
            <Button
              variant="primary"
              size="sm"
              onClick={() => handleSelect('/tools/image')}
            >
              New Image
            </Button>
          </div>
        </header>

        <main
          className={cn(
            'flex-1 max-w-[1440px] w-full mx-auto',
            compactDensity ? 'px-3 sm:px-5 py-4 sm:py-5' : 'px-4 sm:px-6 lg:px-8 py-5 sm:py-8',
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
