import { useAuth } from '../../hooks/useAuth.js';
import {
  formatMembershipScope,
  getRoleDescription,
  getRoleLabel,
} from '../../utils/rbac.js';

export function RoleWorkspacePlaceholder({ title, phaseHint }) {
  const { user, activeMembership } = useAuth();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          Step 1 Workspace Placeholder
        </span>
        <h2 className="mt-3 text-2xl font-bold text-slate-900">{title}</h2>
        <p className="mt-2 text-sm text-slate-600">
          {activeMembership ? getRoleDescription(activeMembership.role) : ''}{' '}
          {phaseHint}
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Authenticated Account
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{user?.name}</p>
            <p className="text-xs text-slate-600">{user?.email}</p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Active Scoped Role
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {activeMembership ? getRoleLabel(activeMembership.role) : 'None'}
            </p>
            <p className="text-xs text-slate-600">{formatMembershipScope(activeMembership)}</p>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
          Server-Authorized Permissions (/auth/me)
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {(activeMembership?.permissions || []).map((perm) => (
            <span
              key={perm}
              className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-700"
            >
              {perm}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
