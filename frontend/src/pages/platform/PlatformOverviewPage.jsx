import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { formatMembershipScope, getRoleDescription, getRoleLabel } from '../../utils/rbac.js';

export function PlatformOverviewPage() {
  const { user, activeMembership, hasPermission } = useAuth();

  const canAccessOrganizations = hasPermission('org:manage') || hasPermission('org:create');
  const canManageGlobalCategories = hasPermission('category:manage_global');
  const canInviteOrgAdmin = hasPermission('invite:create_org_admin');

  const quickActions = [
    {
      title: 'Organizations',
      description: 'View onboarded tenant organizations and register new campuses or municipalities.',
      to: '/platform/organizations',
      cta: 'Manage Organizations',
      visible: canAccessOrganizations,
    },
    {
      title: 'Global Categories',
      description:
        'Manage platform-wide issue categories while keeping the reserved Other category protected.',
      to: '/platform/categories',
      cta: 'Manage Global Categories',
      visible: canManageGlobalCategories,
    },
    {
      title: 'Organization Admin Invitations',
      description:
        'Issue single-use onboarding invitations for Organization Admins and revoke pending invites.',
      to: '/platform/invites',
      cta: 'Manage Org Admin Invites',
      visible: canInviteOrgAdmin,
    },
  ].filter((card) => card.visible);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm sm:p-7">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
          Platform Control Plane
        </span>
        <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
          Platform Super Admin Workspace
        </h2>
        <p className="mt-1.5 text-sm text-emerald-50/90">
          {activeMembership ? getRoleDescription(activeMembership.role) : ''}
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-[#FACC15]">
              Authenticated Account
            </p>
            <p className="mt-1 text-sm font-bold text-white">{user?.name}</p>
            <p className="text-xs text-emerald-100/90">{user?.email}</p>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-[#FACC15]">
              Active Scoped Role
            </p>
            <p className="mt-1 text-sm font-bold text-white">
              {activeMembership ? getRoleLabel(activeMembership.role) : 'None'}
            </p>
            <p className="text-xs text-emerald-100/90">{formatMembershipScope(activeMembership)}</p>
          </div>
        </div>
      </section>

      <section aria-label="Platform capabilities" className="grid gap-4 sm:grid-cols-3">
        {quickActions.map((card) => (
          <div
            key={card.to}
            className="flex flex-col justify-between rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs transition-shadow hover:shadow-sm"
          >
            <div>
              <h3 className="text-base font-bold text-[#172B24]">{card.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{card.description}</p>
            </div>
            <div className="mt-5">
              <Link
                to={card.to}
                className="inline-flex items-center rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#172B24] shadow-xs transition-colors hover:bg-yellow-300"
              >
                {card.cta}
              </Link>
            </div>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
          Authorized Platform Permissions
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {(activeMembership?.permissions || []).map((perm) => (
            <span
              key={perm}
              className="inline-flex items-center rounded-lg border border-emerald-900/15 bg-[#F5F8F6] px-2.5 py-1 font-mono text-xs font-medium text-[#075B3D]"
            >
              {perm}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
