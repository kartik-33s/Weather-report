import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Map as MapIcon,
  Menu,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import DoodleCrewFooter, {
  type CrewMember,
  type DoodleKind,
  type FooterAction,
  type FooterColumn,
} from '@/src/components/ui/doodle-crew-footer';

interface LayoutProps {
  children: ReactNode;
  isRefreshing: boolean;
  onRefresh: () => void;
}

const NAV_ITEMS = [
  { to: '/routes', label: 'Route Planner', Icon: MapIcon, end: false },
];

const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: 'Planning',
    links: [
      { label: 'Route Planner', href: '/routes' },
      { label: 'Checkpoints', href: '/routes' },
      { label: 'Forecast Timeline', href: '/routes' },
    ],
  },
  {
    title: 'Analysis',
    links: [
      { label: 'Weather Risk', href: '/routes' },
      { label: 'Load-Weight Rules', href: '/routes' },
      { label: 'Recommendations', href: '/routes' },
    ],
  },
  {
    title: 'Data Sources',
    links: [
      { label: 'Google Maps', href: 'https://maps.google.com' },
      { label: 'Routes API', href: 'https://developers.google.com/maps/documentation/routes' },
      { label: 'WeatherAPI', href: 'https://www.weatherapi.com' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Maps Terms', href: 'https://cloud.google.com/maps-platform/terms' },
      { label: 'Privacy', href: 'https://policies.google.com/privacy' },
    ],
  },
];

const FOOTER_CREW: CrewMember[] = [
  { kind: 'yeti', letter: 0, seat: 'front', offset: -0.32, name: 'Bruno', says: 'Watch those crosswinds!' },
  { kind: 'bird', letter: 1, seat: 'top', offset: 0.02, name: 'Pip', says: 'Checking forecasts ahead.' },
  { kind: 'mushroom', letter: 2, seat: 'front', offset: 0.12, scale: 0.95, name: 'Morel', says: 'Road looks clear here.' },
  { kind: 'kid', letter: 3, seat: 'top', offset: -0.05, name: 'Juno', says: 'Great view of the corridor.' },
  { kind: 'ghost', letter: 5, seat: 'behind', offset: 0, name: 'Boo', says: 'Fog ahead — slow down.' },
  { kind: 'cat', letter: 6, seat: 'front', offset: 0.42, flip: true, name: 'Patch', says: 'Safe haul, driver.' },
];

const FOOTER_DOODLES: DoodleKind[] = ['sparkle', 'star', 'bolt', 'plane', 'spiral'];

const FOOTER_ACTIONS: FooterAction[] = [
  { label: 'Plan a route', href: '/routes', icon: 'bolt', variant: 'solid' },
  {
    label: 'Back to top',
    icon: 'sparkle',
    variant: 'outline',
    onClick: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
  },
];

function getPageTitle(pathname: string): string {
  switch (pathname) {
    case '/routes':
      return 'Route Planner';
    case '/architecture':
      return 'Architecture';
    case '/environment':
      return 'Environment';
    default:
      return 'System Health';
  }
}

export function Layout({ children, isRefreshing, onRefresh }: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const pageTitle = getPageTitle(location.pathname);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
      isActive
        ? 'bg-slate-900 text-white'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-md bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Truck className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="font-semibold text-sm tracking-tight text-slate-900 truncate">
              Truck Routing
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md focus-visible:outline-2 focus-visible:outline-blue-700"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Primary" className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileMenuOpen(false)}
              className={navLinkClass}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="px-5 py-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <p className="font-medium text-slate-700">Phase 4 Weather API</p>
          <p>React · Django 5.2 · SQLite</p>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md focus-visible:outline-2 focus-visible:outline-blue-700"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 whitespace-nowrap shrink-0">
                Weather-Aware Truck Routing
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-900 truncate">{pageTitle}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Checking…' : 'Refresh Status'}</span>
          </button>
        </header>

        <main
          className={`flex-1 w-full mx-auto px-4 sm:px-8 py-8 ${
            location.pathname === '/routes' ? 'max-w-7xl' : 'max-w-5xl'
          }`}
        >
          {children}
        </main>

        <div className="w-full border-t border-slate-200">
          <DoodleCrewFooter
            wordmark="ROUTING"
            brand="Truck Routing"
            blurb="Weather-aware route planning for commercial corridors with checkpoint forecasts, load-weight wind risk scoring, and timeline visualization."
            tagline="Clearer roads, smarter departures, safer hauls."
            columns={FOOTER_COLUMNS}
            actions={FOOTER_ACTIONS}
            copyright="© 2026 Weather-Aware Truck Routing."
            legal={[
              { label: 'Maps Terms', href: 'https://cloud.google.com/maps-platform/terms' },
              { label: 'Privacy', href: 'https://policies.google.com/privacy' },
            ]}
            socials={[]}
            crew={FOOTER_CREW}
            doodles={FOOTER_DOODLES}
            preset="paper"
            palette={{ background: '#f8fafc', ink: '#0f172a', accent: '#1d4ed8' }}
            height="560px"
          />
        </div>
      </div>
    </div>
  );
}
