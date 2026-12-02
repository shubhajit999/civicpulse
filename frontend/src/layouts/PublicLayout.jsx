import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { getRoleHomePath } from '../utils/rbac.js';

export function PublicLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { isAuthenticated, activeMembership, needsWorkspaceSelection, logout } = useAuth();
  const appName = import.meta.env.VITE_APP_NAME || 'CivicPulse';
  const isLanding = location.pathname === '/';

  const workspacePath = needsWorkspaceSelection
    ? '/select-workspace'
    : activeMembership
      ? getRoleHomePath(activeMembership.role)
      : '/unauthorized';

  const navLinkClass = ({ isActive }) =>
    `rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
      isActive
        ? 'bg-[#087A50] text-white shadow-xs'
        : 'text-[#172B24] hover:bg-emerald-50 hover:text-[#075B3D]'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F8F6] text-[#172B24]">
      <header className="sticky top-0 z-30 border-b border-emerald-900/10 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-[#172B24]">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#087A50] to-[#075B3D] text-xs font-extrabold text-[#FACC15] shadow-xs">
              CP
            </span>
            <span>{appName}</span>
          </Link>

          <nav aria-label="Public navigation" className="hidden md:flex items-center gap-1.5">
            <NavLink to="/" end className={navLinkClass}>
              Home
            </NavLink>
            <NavLink to="/map" className={navLinkClass}>
              Public Map
            </NavLink>
            {!isAuthenticated ? (
              <>
                <NavLink to="/login" className={navLinkClass}>
                  Sign In
                </NavLink>
                <NavLink to="/register" className={navLinkClass}>
                  Citizen Register
                </NavLink>
                <NavLink to="/accept-invite" className={navLinkClass}>
                  Accept Invite
                </NavLink>
              </>
            ) : (
              <>
                <Link
                  to={workspacePath}
                  className="rounded-lg bg-[#FACC15] px-3.5 py-2 text-sm font-bold text-[#172B24] shadow-xs transition-colors hover:bg-yellow-300"
                >
                  Open Workspace
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-lg border border-emerald-900/15 bg-white px-3 py-2 text-sm font-semibold text-[#172B24] transition-colors hover:bg-emerald-50"
                >
                  Sign Out
                </button>
              </>
            )}
          </nav>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center rounded-lg border border-emerald-900/15 bg-white px-3.5 py-2 text-sm font-semibold text-[#172B24] hover:bg-emerald-50"
          >
            {mobileOpen ? 'Close' : 'Menu'}
          </button>
        </div>

        {mobileOpen && (
          <nav
            aria-label="Mobile public navigation"
            className="border-t border-emerald-900/10 bg-white px-4 py-3 flex flex-col gap-2 md:hidden"
          >
            <NavLink to="/" end onClick={() => setMobileOpen(false)} className={navLinkClass}>
              Home
            </NavLink>
            <NavLink to="/map" onClick={() => setMobileOpen(false)} className={navLinkClass}>
              Public Map
            </NavLink>
            {!isAuthenticated ? (
              <>
                <NavLink to="/login" onClick={() => setMobileOpen(false)} className={navLinkClass}>
                  Sign In
                </NavLink>
                <NavLink to="/register" onClick={() => setMobileOpen(false)} className={navLinkClass}>
                  Citizen Register
                </NavLink>
                <NavLink
                  to="/accept-invite"
                  onClick={() => setMobileOpen(false)}
                  className={navLinkClass}
                >
                  Accept Invite
                </NavLink>
              </>
            ) : (
              <>
                <Link
                  to={workspacePath}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg bg-[#FACC15] px-3 py-2 text-sm font-bold text-[#172B24] text-center hover:bg-yellow-300"
                >
                  Open Workspace
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    logout();
                  }}
                  className="rounded-lg border border-emerald-900/15 px-3 py-2 text-sm font-semibold text-[#172B24] hover:bg-emerald-50"
                >
                  Sign Out
                </button>
              </>
            )}
          </nav>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      {!isLanding && (
        <footer className="border-t border-emerald-900/10 bg-[#172B24] py-5 text-center text-xs text-emerald-100/85">
          {appName} — Local Community &amp; Campus Issue Resolution Platform
        </footer>
      )}
    </div>
  );
}
