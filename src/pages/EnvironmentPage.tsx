import { useState } from 'react';
import type { EnvironmentVariableItem } from '@/src/types/health';

type ScopeFilter = 'all' | 'backend' | 'frontend';

const ENV_VARIABLES: EnvironmentVariableItem[] = [
  {
    name: 'SECRET_KEY',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'Django cryptographic signing key.',
    exampleValue: 'replace-with-a-secure-random-django-secret-key',
  },
  {
    name: 'DEBUG',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'Enables debug mode in local development only.',
    exampleValue: 'True',
  },
  {
    name: 'ALLOWED_HOSTS',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'Comma-separated hostnames permitted by Django.',
    exampleValue: 'localhost,127.0.0.1',
  },
  {
    name: 'DB_NAME',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'PostgreSQL 17 database name.',
    exampleValue: 'truck_routing',
  },
  {
    name: 'DB_USER',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'PostgreSQL database username.',
    exampleValue: 'truck_admin',
  },
  {
    name: 'DB_PASSWORD',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'Password for the local PostgreSQL user (set in backend/.env only).',
    exampleValue: 'your_secure_password',
  },
  {
    name: 'DB_HOST',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'Local PostgreSQL host address.',
    exampleValue: '127.0.0.1',
  },
  {
    name: 'DB_PORT',
    scope: 'backend',
    required: true,
    visibility: 'Server only',
    purpose: 'PostgreSQL TCP port.',
    exampleValue: '5432',
  },
  {
    name: 'GOOGLE_MAPS_API_KEY',
    scope: 'backend',
    required: false,
    visibility: 'Server only',
    purpose: 'Server-side Geocoding and Routes API placeholder for Phase 2.',
    exampleValue: 'your-google-maps-api-key',
  },
  {
    name: 'WEATHERAPI_KEY',
    scope: 'backend',
    required: false,
    visibility: 'Server only',
    purpose: 'Server-side WeatherAPI key. Never expose to frontend bundles.',
    exampleValue: 'your-weatherapi-key',
  },
  {
    name: 'VITE_API_BASE_URL',
    scope: 'frontend',
    required: true,
    visibility: 'Browser safe',
    purpose: 'Base URL for Axios API requests (e.g. http://localhost:8000).',
    exampleValue: 'http://localhost:8000',
  },
  {
    name: 'VITE_GOOGLE_MAPS_API_KEY',
    scope: 'frontend',
    required: false,
    visibility: 'Browser safe',
    purpose: 'HTTP-referrer-restricted key for @vis.gl/react-google-maps.',
    exampleValue: 'your-browser-restricted-google-maps-api-key',
  },
];

const EXTERNAL_APIS = [
  {
    name: 'Google Maps Platform',
    usage: 'Interactive map rendering via @vis.gl/react-google-maps',
    keyLocation: 'VITE_GOOGLE_MAPS_API_KEY (restricted by HTTP referrer)',
    status: 'Configured in .env.example only',
  },
  {
    name: 'Google Geocoding API',
    usage: 'Address-to-coordinate resolution in later phase',
    keyLocation: 'GOOGLE_MAPS_API_KEY (backend only)',
    status: 'Configured in .env.example only',
  },
  {
    name: 'Google Routes API',
    usage: 'Commercial truck route calculation in later phase',
    keyLocation: 'GOOGLE_MAPS_API_KEY (backend only)',
    status: 'Configured in .env.example only',
  },
  {
    name: 'WeatherAPI',
    usage: 'Forecast retrieval along route checkpoints in later phase',
    keyLocation: 'WEATHERAPI_KEY (backend only)',
    status: 'Configured in .env.example only',
  },
];

export function EnvironmentPage() {
  const [filter, setFilter] = useState<ScopeFilter>('all');

  const visibleVariables = ENV_VARIABLES.filter(
    (variable) => filter === 'all' || variable.scope === filter,
  );

  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Environment
        </h1>
        <p className="text-sm text-slate-600">
          Variable templates and secret boundaries. Configure actual values in local .env files excluded from Git.
        </p>
      </div>

      {/* Variables Table */}
      <section aria-labelledby="env-vars-heading" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="env-vars-heading" className="text-base font-semibold text-slate-900">
              Configuration variables
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {visibleVariables.length} variables shown · Placeholder documentation only
            </p>
          </div>

          <div
            role="group"
            aria-label="Filter environment variables by scope"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(['all', 'backend', 'frontend'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setFilter(option)}
                aria-pressed={filter === option}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors capitalize whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-700 ${
                  filter === option
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {option === 'all' ? 'All' : option}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-6">Variable</th>
                <th className="py-3 px-4">Scope</th>
                <th className="py-3 px-4">Visibility</th>
                <th className="py-3 px-6">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {visibleVariables.map((variable) => (
                <tr key={variable.name} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3.5 px-6 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                    {variable.name}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 capitalize whitespace-nowrap">
                    {variable.scope}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap">
                    <span
                      className={
                        variable.visibility === 'Server only' ? 'text-slate-800' : 'text-blue-700'
                      }
                    >
                      {variable.visibility}
                    </span>
                  </td>
                  <td className="py-3.5 px-6 text-xs text-slate-600 min-w-[240px]">
                    {variable.purpose}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* External APIs Configuration Only */}
      <section aria-labelledby="external-apis-heading" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 id="external-apis-heading" className="text-base font-semibold text-slate-900">
            External APIs (configuration only)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            No outbound calls are made to these providers in Phase 1.
          </p>
        </div>

        <ul className="divide-y divide-slate-100">
          {EXTERNAL_APIS.map((api) => (
            <li
              key={api.name}
              className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
            >
              <div className="space-y-0.5 min-w-0">
                <p className="text-sm font-medium text-slate-900">{api.name}</p>
                <p className="text-xs text-slate-600">
                  {api.usage} · <span className="font-mono">{api.keyLocation}</span>
                </p>
              </div>
              <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                {api.status}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
