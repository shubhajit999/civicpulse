import { startTransition, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import {
  ROLES,
  formatMembershipScope,
  getRoleHomePath,
  getRoleLabel,
} from '../utils/rbac.js';

function buildRoleNavItems(activeMembership, hasPermission) {
  if (!activeMembership) return [];

  switch (activeMembership.role) {
    case ROLES.CITIZEN:
      return [
        {
          label: 'My Issues',
          to: '/citizen',
          end: true,
          visible: hasPermission('issue:view_own'),
        },
        {
          label: 'Report Issue',
          to: '/citizen/issues/new',
          end: true,
          visible: hasPermission('issue:create'),
        },
      ].filter((item) => item.visible);

    case ROLES.ORGANIZATION_ADMIN:
      return [
        {
          label: 'Organization Issues',
          to: '/admin/org',
          end: true,
          visible: hasPermission('issue:view_org'),
        },
        {
          label: 'Departments',
          to: '/admin/org/departments',
          end: true,
          visible: hasPermission('dept:manage') || hasPermission('issue:view_org'),
        },
        {
          label: 'Categories',
          to: '/admin/org/categories',
          end: true,
          visible: hasPermission('category:manage_org'),
        },
        {
          label: 'Staff Invitations',
          to: '/admin/org/invites',
          end: true,
          visible: hasPermission('invite:create_org_staff'),
        },
        {
          label: 'Reopen Requests',
          to: '/admin/reopen-requests',
          end: true,
          visible: hasPermission('issue:review_reopen'),
        },
      ].filter((item) => item.visible);

    case ROLES.MODERATOR:
      return [
        {
          label: 'Moderation Queue',
          to: '/admin/moderator',
          end: true,
          visible: hasPermission('issue:view_org') && hasPermission('issue:triage'),
        },
        {
          label: 'Reopen Requests',
          to: '/admin/reopen-requests',
          end: true,
          visible: hasPermission('issue:review_reopen'),
        },
      ].filter((item) => item.visible);

    case ROLES.DEPARTMENT_ADMIN:
      return [
        {
          label: 'Department Queue',
          to: '/admin/department',
          end: true,
          visible: hasPermission('issue:view_dept'),
        },
      ].filter((item) => item.visible);

    case ROLES.PLATFORM_SUPER_ADMIN:
      return [
        {
          label: 'Platform Overview',
          to: '/platform',
          end: true,
          visible:
            hasPermission('org:create') ||
            hasPermission('org:manage') ||
            hasPermission('category:manage_global') ||
            hasPermission('invite:create_org_admin'),
        },
        {
          label: 'Organizations',
          to: '/platform/organizations',
          end: true,
          visible: hasPermission('org:manage') || hasPermission('org:create'),
        },
        {
          label: 'Global Categories',
          to: '/platform/categories',
          end: true,
          visible: hasPermission('category:manage_global'),
        },
        {
          label: 'Org Admin Invitations',
          to: '/platform/invites',
          end: true,
          visible: hasPermission('invite:create_org_admin'),
        },
      ].filter((item) => item.visible);

    default:
      return [];
  }
}

export function DashboardLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();
  const {
    user,
    activeMembership,
    activeMemberships,
    hasPermission,
    selectWorkspace,
    logout,
  } = useAuth();

  const appName = import.meta.env.VITE_APP_NAME || 'CivicPulse';

  const navItems = useMemo(
    () => buildRoleNavItems(activeMembership, hasPermission),
    [activeMembership, hasPermission],
  );

  const handleWorkspaceSwitch = (membershipId) => {
    const target = activeMemberships.find((m) => m.id === membershipId);
    if (!target) return;
    setDrawerOpen(false);
    // Keep route navigation and workspace state in the same React transition so
    // the outgoing ProtectedRoute never flashes /unauthorized mid-switch.
    startTransition(() => {
      navigate(getRoleHomePath(target.role), { replace: true });
      selectWorkspace(target.id);
    });
  };

  const handleSignOut = () => {
    setDrawerOpen(false);
    // Navigate to /login without redirect state in the same transition as logout()
    // so ProtectedRoute never writes the departing user's path into location.state.from.
    startTransition(() => {
      navigate('/login', { replace: true, state: null });
      logout();
    });
  };

  const renderSidebarBody = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-1">
          <Link to="/" className="flex items-center gap-2.5 text-base font-extrabold text-white">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#FACC15] text-xs font-extrabold text-[#172B24] shadow-xs">
              CP
            </span>
            <span>{appName}</span>
          </Link>
        </div>

        {activeMembership && (
          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 text-white backdrop-blur-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#FACC15]">
              Active Workspace
            </p>
            <p className="mt-1 text-sm font-bold text-white">
              {getRoleLabel(activeMembership.role)}
            </p>
            <p className="text-xs text-emerald-100/90">{formatMembershipScope(activeMembership)}</p>

            {activeMemberships.length > 1 && (
              <div className="mt-3">
                <label
                  htmlFor="workspace-switcher"
                  className="mb-1 block text-xs font-medium text-emerald-100"
                >
                  Switch Workspace
                </label>
                <select
                  id="workspace-switcher"
                  aria-label="Switch active workspace"
                  value={activeMembership.id}
                  onChange={(e) => handleWorkspaceSwitch(e.target.value)}
                  className="w-full rounded-lg border border-white/25 bg-[#064A31] px-2.5 py-1.5 text-xs text-white focus:border-[#FACC15] focus:outline-none"
                >
                  {activeMemberships.map((m) => (
                    <option key={m.id} value={m.id}>
                      {getRoleLabel(m.role)} — {formatMembershipScope(m)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <nav aria-label="Workspace navigation" className="space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={Boolean(item.end)}
              onClick={() => setDrawerOpen(false)}
              className={({ isActive }) =>
                `block rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#FACC15] text-[#172B24] shadow-xs'
                    : 'text-emerald-50 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <div className="pt-2 mt-2 border-t border-white/15 space-y-1">
            <Link
              to="/map"
              onClick={() => setDrawerOpen(false)}
              className="block rounded-xl px-3.5 py-2 text-sm font-medium text-emerald-100/90 hover:bg-white/10 hover:text-white"
            >
              Public Map
            </Link>
            <Link
              to="/"
              onClick={() => setDrawerOpen(false)}
              className="block rounded-xl px-3.5 py-2 text-sm font-medium text-emerald-100/90 hover:bg-white/10 hover:text-white"
            >
              Public Overview
            </Link>
          </div>
        </nav>
      </div>

      <div className="border-t border-white/15 pt-4 space-y-3">
        <div className="px-1">
          <p className="text-sm font-semibold text-white truncate">{user?.name}</p>
          <p className="text-xs text-emerald-100/80 truncate">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/20"
        >
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F8F6] text-[#172B24]">
      <aside className="hidden lg:flex lg:w-68 lg:shrink-0 lg:flex-col lg:bg-gradient-to-b lg:from-[#075B3D] lg:to-[#05452E] lg:shadow-lg">
        {renderSidebarBody()}
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#172B24]/60 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-50 flex w-72 max-w-full flex-col bg-gradient-to-b from-[#075B3D] to-[#05452E] shadow-2xl">
            <div className="flex justify-end border-b border-white/15 p-2.5">
              <button
                type="button"
                aria-label="Close navigation drawer"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg px-3 py-1.5 text-sm font-semibold text-emerald-50 hover:bg-white/10"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderSidebarBody()}</div>
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-emerald-900/10 bg-white/95 px-4 py-3 backdrop-blur-sm lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation drawer"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden rounded-lg border border-emerald-900/15 bg-white px-3 py-1.5 text-sm font-semibold text-[#172B24] hover:bg-emerald-50"
            >
              Menu
            </button>
            <h1 className="truncate text-sm font-bold text-[#172B24] sm:text-base">
              {activeMembership ? `${getRoleLabel(activeMembership.role)} Workspace` : 'Workspace'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeMembership && (
              <span className="hidden sm:inline-flex items-center rounded-full border border-[#087A50]/20 bg-[#087A50]/10 px-3 py-1 text-xs font-semibold text-[#075B3D]">
                {formatMembershipScope(activeMembership)}
              </span>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-emerald-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B24] transition-colors hover:bg-emerald-50 sm:text-sm"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
