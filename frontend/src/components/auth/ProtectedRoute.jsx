import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';

export function ProtectedRoute({
  allowedRoles,
  requiredPermissions,
  anyPermissions,
  children,
}) {
  const location = useLocation();
  const {
    isAuthenticated,
    isInitializing,
    activeMembership,
    needsWorkspaceSelection,
    hasAllPermissions,
    hasAnyPermission,
  } = useAuth();

  if (isInitializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 p-6">
        <p className="text-sm font-medium" role="status">
          Restoring session...
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirectState =
      location.pathname === '/login' || location.pathname === '/unauthorized'
        ? undefined
        : { from: location };
    return <Navigate to="/login" replace state={redirectState} />;
  }

  if (needsWorkspaceSelection) {
    return <Navigate to="/select-workspace" replace state={{ from: location }} />;
  }

  if (!activeMembership) {
    return <Navigate to="/unauthorized" replace />;
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    if (!allowedRoles.includes(activeMembership.role)) {
      return <Navigate to="/unauthorized" replace />;
    }
  }

  if (Array.isArray(requiredPermissions) && requiredPermissions.length > 0) {
    if (!hasAllPermissions(requiredPermissions)) {
      return <Navigate to="/unauthorized" replace />;
    }
  }

  if (Array.isArray(anyPermissions) && anyPermissions.length > 0) {
    if (!hasAnyPermission(anyPermissions)) {
      return <Navigate to="/unauthorized" replace />;
    }
  }

  return children || <Outlet />;
}
