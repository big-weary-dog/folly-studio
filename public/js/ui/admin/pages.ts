// The Admin pages (spec/http "Admin"), in tab order: router.ts routes them, admin.tsx shows them as tabs (a phone's
// picker leaves out the laptop's), each tab in its colour.
import type { ComponentType } from 'preact';

import type { ViewProps } from '../session.ts';

export type AdminPage = { id: string; title: string; tint: string; laptop?: boolean;
  load: () => Promise<ComponentType<ViewProps>> };

export const ADMIN: AdminPage[] = [
  { id: 'light', title: 'Light', tint: 'var(--amber)', laptop: true,
    load: () => import('./light.tsx').then((m) => m.LightPage) },
  { id: 'people', title: 'People', tint: 'var(--violet)',
    load: () => import('./people.tsx').then((m) => m.PeoplePage) },
  { id: 'reports', title: 'Reports', tint: 'var(--ruby)', laptop: true,
    load: () => import('./reports.tsx').then((m) => m.ReportsPage) },
  { id: 'stats', title: 'Stats', tint: 'var(--sand)', load: () => import('./stats.tsx').then((m) => m.StatsPage) },
];
