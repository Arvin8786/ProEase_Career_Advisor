/** The sidebar structure. Labels match the page titles exactly. */
export type NavId = 'overview' | 'documents' | 'interview' | 'career' | 'profile' | 'admin';
export interface NavEntry { id: NavId; label: string }
export interface NavGroup { label: string; items: NavEntry[] }

export function navGroups(isAdmin: boolean): NavGroup[] {
  return [
    { label: 'Workspace', items: [
      { id: 'overview', label: 'Overview' },
      { id: 'documents', label: 'Documents' },
      { id: 'interview', label: 'Interview practice' },
    ] },
    { label: 'Your career', items: [
      { id: 'career', label: 'Career vault' },
      { id: 'profile', label: 'Profile' },
    ] },
    ...(isAdmin ? [{ label: 'Administration', items: [{ id: 'admin' as const, label: 'Admin' }] }] : []),
  ];
}
