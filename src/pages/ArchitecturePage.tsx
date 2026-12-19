import { useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2, Folder } from 'lucide-react';
import type { DirectoryNode, ScopeBoundaryItem } from '@/src/types/health';

const REPO_TREE: DirectoryNode[] = [
  {
    name: 'frontend/',
    path: 'frontend',
    kind: 'folder',
    description: 'Standalone React + TypeScript + Vite client application.',
    children: [
      { name: 'src/components/', path: 'frontend/src/components', kind: 'folder', description: 'Layout, StatusIndicator, ResponseViewer, LocationInput, RouteCard, RouteMap, CheckpointDetailsPanel.' },
      { name: 'src/pages/', path: 'frontend/src/pages', kind: 'folder', description: 'Route Planner, System Health, Architecture, and Environment views.' },
      { name: 'src/services/', path: 'frontend/src/services', kind: 'folder', description: 'Axios client, health, routes, and checkpoints API service layers.' },
      { name: 'src/hooks/', path: 'frontend/src/hooks', kind: 'folder', description: 'Hooks for health check polling and Places API (New) autocomplete.' },
      { name: 'src/types/', path: 'frontend/src/types', kind: 'folder', description: 'Shared TypeScript interfaces for health, routes, and checkpoints.' },
      { name: 'src/utils/', path: 'frontend/src/utils', kind: 'folder', description: 'Formatting helpers for timestamps and endpoint URLs.' },
      { name: '.env.example', path: 'frontend/.env.example', kind: 'file', description: 'Frontend placeholder variables (VITE_API_BASE_URL, VITE_GOOGLE_MAPS_API_KEY).' },
    ],
  },
  {
    name: 'backend/',
    path: 'backend',
    kind: 'folder',
    description: 'Modular Django 5.2 + Django REST Framework API server.',
    children: [
      { name: 'config/settings/', path: 'backend/config/settings', kind: 'folder', description: 'Split base, development, and production environment settings.' },
      { name: 'config/urls.py', path: 'backend/config/urls.py', kind: 'file', description: 'Root router exposing admin/, api/health/, api/routes/, and api/checkpoints/generate/.' },
      { name: 'apps/routes/', path: 'backend/apps/routes', kind: 'folder', description: 'Server-side Google Routes API integration (POST /api/routes/).' },
      { name: 'apps/checkpoints/services/checkpoint_generator.py', path: 'backend/apps/checkpoints/services/checkpoint_generator.py', kind: 'file', description: 'Pure-Python polyline decoder, Haversine spacing, interpolation, and ETA estimation.' },
      { name: 'apps/checkpoints/serializers.py', path: 'backend/apps/checkpoints/serializers.py', kind: 'file', description: 'DRF validation for routes, interval_miles (10/25/50), and optional departure_datetime.' },
      { name: 'apps/checkpoints/views.py', path: 'backend/apps/checkpoints/views.py', kind: 'file', description: 'Thin DRF GenerateCheckpointsView mounted at POST /api/checkpoints/generate/.' },
      { name: 'apps/checkpoints/tests/test_checkpoints.py', path: 'backend/apps/checkpoints/tests/test_checkpoints.py', kind: 'file', description: 'Automated tests covering decoding, Haversine, intervals, ETAs, and validation.' },
      { name: 'core/services/health_service.py', path: 'backend/core/services/health_service.py', kind: 'file', description: 'Executes SELECT 1 against SQLite and formats 200/503 payload.' },
      { name: 'core/views.py', path: 'backend/core/views.py', kind: 'file', description: 'Thin DRF HealthCheckView mounted at GET /api/health/.' },
      { name: 'core/tests.py', path: 'backend/core/tests.py', kind: 'file', description: 'Automated tests verifying HTTP 200, SQL execution, and HTTP 503 failure.' },
      { name: 'requirements.txt', path: 'backend/requirements.txt', kind: 'file', description: 'Django 5.2, DRF, cors-headers, python-dotenv.' },
      { name: '.env.example', path: 'backend/.env.example', kind: 'file', description: 'Server-only environment placeholder template.' },
    ],
  },
  {
    name: '.gitignore',
    path: '.gitignore',
    kind: 'file',
    description: 'Excludes all .env files, SQLite database, Python bytecode, virtualenvs, and build artifacts.',
  },
  {
    name: 'README.md',
    path: 'README.md',
    kind: 'file',
    description: 'Developer setup guide with Windows PowerShell commands, API contracts, and troubleshooting.',
  },
];

const SCOPE_ITEMS: ScopeBoundaryItem[] = [
  { capability: 'React + TypeScript + Vite + Tailwind + Router', status: 'Implemented', phase: 'Phase 1', notes: 'Working layout, Axios client, health dashboard, loading and error states.' },
  { capability: 'Django 5.2 + DRF + SQLite foundation', status: 'Implemented', phase: 'Phase 1', notes: 'Modular settings, CORS for localhost:5173, GET /api/health/ with SELECT 1 check.' },
  { capability: 'Zero-server local SQLite database', status: 'Implemented', phase: 'Phase 1', notes: 'Stores database at backend/db.sqlite3 via BASE_DIR (gitignored, no Docker or DB server required).' },
  { capability: 'Google Routes API backend (POST /api/routes/)', status: 'Implemented', phase: 'Phase 2', notes: 'Computes up to 3 DRIVE-mode route alternatives with minimal field mask and safe error mapping. Does not enforce commercial truck size/weight/axle restrictions.' },
  { capability: 'Interactive Google Map & Places autocomplete', status: 'Implemented', phase: 'Phase 2', notes: 'Uses @vis.gl/react-google-maps, AdvancedMarker pins, distinct route polylines, bounds fitting, and optional Places API (New) autocomplete.' },
  { capability: 'Route checkpoint generation (POST /api/checkpoints/generate/)', status: 'Implemented', phase: 'Phase 3', notes: 'Polyline decoding, Haversine cumulative distance, 10/25/50 mi intervals, coordinate interpolation, START/DESTINATION markers, proportional ETAs.' },
  { capability: 'WeatherAPI configuration & forecasts', status: 'Configuration only', phase: 'Phase 4+', notes: 'Env variable placeholder only; no weather API calls yet.' },
  { capability: 'Risk scoring, load-based rules, recommendations & heatmaps', status: 'Deferred', phase: 'Phase 4+', notes: 'Strictly excluded from Phase 3.' },
];

export function ArchitecturePage() {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    frontend: true,
    backend: true,
  });

  const toggleFolder = (path: string) => {
    setExpanded((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Architecture
        </h1>
        <p className="text-sm text-slate-600">
          Modular repository structure and Phase 1–3 scope boundaries.
        </p>
      </div>

      {/* Repository Explorer */}
      <section aria-labelledby="repo-structure-heading" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 id="repo-structure-heading" className="text-base font-semibold text-slate-900">
            Repository layout
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Select a folder to expand or collapse its modules.
          </p>
        </div>

        <ul className="divide-y divide-slate-100">
          {REPO_TREE.map((node) => {
            const isOpen = Boolean(expanded[node.path]);
            return (
              <li key={node.path}>
                {node.kind === 'folder' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => toggleFolder(node.path)}
                      aria-expanded={isOpen}
                      className="w-full px-6 py-3.5 flex items-start justify-between gap-4 text-left hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-700"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                        )}
                        <Folder className="h-4 w-4 text-slate-600 mt-0.5 shrink-0" aria-hidden="true" />
                        <span className="font-mono text-sm font-medium text-slate-900 whitespace-nowrap">
                          {node.name}
                        </span>
                      </div>
                      <span className="hidden sm:inline text-xs text-slate-500 text-right">
                        {node.description}
                      </span>
                    </button>

                    {isOpen && node.children && (
                      <ul className="bg-slate-50/50 border-t border-slate-100 divide-y divide-slate-100">
                        {node.children.map((child) => (
                          <li
                            key={child.path}
                            className="pl-12 sm:pl-14 pr-6 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {child.kind === 'folder' ? (
                                <Folder className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                              ) : (
                                <FileCode2 className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                              )}
                              <span className="font-mono text-xs font-medium text-slate-800 truncate">
                                {child.name}
                              </span>
                            </div>
                            <span className="text-xs text-slate-500 sm:text-right">
                              {child.description}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <div className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4">
                    <div className="flex items-center gap-2.5 pl-6 min-w-0">
                      <FileCode2 className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="font-mono text-sm font-medium text-slate-900 whitespace-nowrap">
                        {node.name}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 pl-6 sm:pl-0 sm:text-right">
                      {node.description}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Scope Matrix */}
      <section aria-labelledby="scope-matrix-heading" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 id="scope-matrix-heading" className="text-base font-semibold text-slate-900">
            Phase 1 scope boundaries
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Routing logic, weather calls, and risk scoring remain intentionally deferred.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-6">Capability</th>
                <th className="py-3 px-4">Phase</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-6">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {SCOPE_ITEMS.map((item) => (
                <tr key={item.capability} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3.5 px-6 font-medium text-slate-900">{item.capability}</td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {item.phase}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap">
                    <span
                      className={
                        item.status === 'Implemented'
                          ? 'text-emerald-700'
                          : item.status === 'Configuration only'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="py-3.5 px-6 text-xs text-slate-600">{item.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
