import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import {
  formatMembershipScope,
  getRoleDescription,
  getRoleHomePath,
  getRoleLabel,
} from '../../utils/rbac.js';

export function SelectWorkspacePage() {
  const navigate = useNavigate();
  const {
    isAuthenticated,
    isInitializing,
    user,
    activeMemberships,
    activeMembership,
    selectWorkspace,
    logout,
  } = useAuth();

  if (isInitializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F8F6] text-slate-600 p-6">
        <div className="rounded-2xl border border-emerald-900/10 bg-white px-6 py-4 shadow-xs">
          <p className="text-sm font-semibold text-[#172B24]" role="status">
            Loading memberships...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (activeMemberships.length === 0) {
    return <Navigate to="/unauthorized" replace />;
  }

  if (activeMemberships.length === 1) {
    return <Navigate to={getRoleHomePath(activeMemberships[0].role)} replace />;
  }

  const handleSelect = (membershipId) => {
    const selected = selectWorkspace(membershipId);
    if (selected) {
      navigate(getRoleHomePath(selected.role), { replace: true });
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F8F6] px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-3xl overflow-hidden rounded-3xl border border-emerald-900/10 bg-white shadow-lg">
        <div className="bg-gradient-to-r from-[#087A50] to-[#075B3D] px-6 py-6 text-white sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
                Multi-Role Access
              </span>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight">Select Workspace</h1>
              <p className="mt-1 text-sm text-emerald-50/90">
                Signed in as <span className="font-bold text-white">{user?.name}</span>. Your
                account has {activeMemberships.length} active role memberships. Choose one workspace
                to continue.
              </p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl border border-white/40 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
            >
              Sign Out
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-8">
          <div className="grid gap-4 sm:grid-cols-2">
            {activeMemberships.map((membership) => {
              const isCurrent = activeMembership?.id === membership.id;
              return (
                <button
                  key={membership.id}
                  type="button"
                  onClick={() => handleSelect(membership.id)}
                  className={`group text-left rounded-2xl border p-5 transition-all ${
                    isCurrent
                      ? 'border-[#087A50] bg-emerald-50/60 ring-2 ring-[#087A50]/20'
                      : 'border-emerald-900/15 bg-white hover:border-[#087A50] hover:bg-[#F5F8F6] hover:shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded-full bg-[#087A50] px-3 py-1 text-xs font-bold text-white">
                      {getRoleLabel(membership.role)}
                    </span>
                    {isCurrent && (
                      <span className="rounded-full bg-[#FACC15] px-2.5 py-0.5 text-[11px] font-bold text-[#172B24]">
                        Current
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-sm font-bold text-[#172B24]">
                    {formatMembershipScope(membership)}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {getRoleDescription(membership.role)}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
