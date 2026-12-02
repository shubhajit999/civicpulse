import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { getRoleHomePath, getRoleLabel } from '../utils/rbac.js';

export function UnauthorizedPage() {
  const { isAuthenticated, activeMembership, activeMemberships, needsWorkspaceSelection } =
    useAuth();

  const homePath = needsWorkspaceSelection
    ? '/select-workspace'
    : activeMembership
      ? getRoleHomePath(activeMembership.role)
      : '/';

  return (
    <div className="mx-auto max-w-lg px-4 py-14 sm:px-6">
      <div className="overflow-hidden rounded-3xl border border-rose-200 bg-white shadow-md">
        <div className="bg-gradient-to-r from-rose-700 to-rose-600 px-6 py-5 text-center text-white">
          <p className="text-xs font-bold uppercase tracking-widest text-rose-100">
            403 Forbidden
          </p>
          <h1 className="mt-1 text-2xl font-extrabold">Access Restricted</h1>
        </div>

        <div className="p-6 text-center sm:p-8">
          <p className="text-sm leading-relaxed text-slate-600">
            Your active workspace
            {activeMembership ? ` (${getRoleLabel(activeMembership.role)})` : ''} does not have the
            required role or permissions to view this page.
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {isAuthenticated && activeMemberships.length > 1 && (
              <Link
                to="/select-workspace"
                className="rounded-xl bg-[#FACC15] px-4 py-2.5 text-sm font-bold text-[#172B24] shadow-xs hover:bg-yellow-300"
              >
                Switch Workspace
              </Link>
            )}
            {isAuthenticated && activeMembership && (
              <Link
                to={homePath}
                className="rounded-xl bg-[#087A50] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#075B3D]"
              >
                Go to My Workspace
              </Link>
            )}
            <Link
              to="/"
              className="rounded-xl border border-emerald-900/15 bg-white px-4 py-2.5 text-sm font-semibold text-[#172B24] hover:bg-emerald-50"
            >
              Public Home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
