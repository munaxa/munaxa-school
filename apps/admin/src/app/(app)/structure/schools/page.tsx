import { redirect } from 'next/navigation';

/** This now lives in School setup, in its own tab (owner, 22 Dec 2026). */
export default function Page() {
  redirect('/structure?tab=schools');
}
