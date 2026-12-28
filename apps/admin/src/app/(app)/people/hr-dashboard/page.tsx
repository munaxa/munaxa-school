import { redirect } from 'next/navigation';

/**
 * The HR dashboard was removed (owner, 28 Dec 2026: "i dont see any work for it"). What needed
 * someone to act on it (leave waiting for approval, papers about to expire) now sits at the top
 * of HR > Staff, so old links land there.
 */
export default function HrDashboardPage() {
  redirect('/people/employees');
}
