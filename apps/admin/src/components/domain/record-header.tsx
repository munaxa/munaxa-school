import type { ReactNode } from 'react';

/**
 * Record Workspace header (Munaxa DS): identity block (initials/avatar + title + optional
 * secondary/Arabic name), a status chip, extra badges, and a trailing actions slot.
 * Shared across record workspaces (Student/Teacher/Parent/Employee) so headers stay consistent.
 * A dark teal card (owner OK, 28 Dec 2026), like the student's page.
 */
export function RecordHeader({
  initials,
  title,
  subtitle,
  status,
  badges,
  actions,
}: {
  initials: string;
  title: ReactNode;
  /** Secondary line (e.g. Arabic name); caller sets dir if needed. */
  subtitle?: ReactNode;
  status?: { label: ReactNode; tone?: 'default' | 'success' | 'warning' | 'danger' | 'muted' };
  badges?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="school-hero">
      <div className="flex items-center gap-4">
        <div className="school-hero-initials">{initials}</div>
        <div>
          <div className="flex flex-wrap items-center gap-x-3">
            <h1 className="font-display text-2xl font-semibold">{title}</h1>
            {subtitle ? <span className="school-hero-sub">{subtitle}</span> : null}
          </div>
          {status || badges ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {status ? (
                <span className="school-hero-fact" data-tone={status.tone ?? 'default'}>
                  <b>{status.label}</b>
                </span>
              ) : null}
              {badges}
            </div>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
