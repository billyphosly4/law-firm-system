export type NavKey =
  | 'dashboard'
  | 'matters'
  | 'clients'
  | 'time'
  | 'tasks'
  | 'calendar'
  | 'documents'
  | 'billing'
  | 'settings';

export interface NavItem {
  key: NavKey;
  label: string;
}

export const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'matters', label: 'Matters' },
  { key: 'clients', label: 'Clients' },
  { key: 'time', label: 'Time' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'documents', label: 'Documents' },
  { key: 'billing', label: 'Billing' },
  { key: 'settings', label: 'Settings' },
];
