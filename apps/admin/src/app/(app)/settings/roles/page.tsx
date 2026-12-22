import { redirect } from 'next/navigation';

/** Roles now live on the Users and roles page, in its Roles tab (owner, 22 Dec 2026). */
export default function RolesPage() {
  redirect('/settings/users?tab=roles');
}
