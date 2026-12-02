import { Navigate, Route, Routes } from 'react-router-dom';
import { StaffIssueQueue } from './components/admin/StaffIssueQueue.jsx';
import { ProtectedRoute } from './components/auth/ProtectedRoute.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { DashboardLayout } from './layouts/DashboardLayout.jsx';
import { PublicLayout } from './layouts/PublicLayout.jsx';
import { UnauthorizedPage } from './pages/UnauthorizedPage.jsx';
import { AcceptInvitePage } from './pages/auth/AcceptInvitePage.jsx';
import { LoginPage } from './pages/auth/LoginPage.jsx';
import { RegisterPage } from './pages/auth/RegisterPage.jsx';
import { SelectWorkspacePage } from './pages/auth/SelectWorkspacePage.jsx';
import { OrgCategoriesPage } from './pages/admin/OrgCategoriesPage.jsx';
import { OrgDepartmentsPage } from './pages/admin/OrgDepartmentsPage.jsx';
import { OrgInvitesPage } from './pages/admin/OrgInvitesPage.jsx';
import { ReopenRequestsPage } from './pages/admin/ReopenRequestsPage.jsx';
import { StaffIssueDetailPage } from './pages/admin/StaffIssueDetailPage.jsx';
import { CitizenDashboardPage } from './pages/citizen/CitizenDashboardPage.jsx';
import { CitizenIssueDetailPage } from './pages/citizen/CitizenIssueDetailPage.jsx';
import { ReportIssuePage } from './pages/citizen/ReportIssuePage.jsx';
import { LandingPage } from './pages/public/LandingPage.jsx';
import { PublicMapPage } from './pages/public/PublicMapPage.jsx';
import { PlatformCategoriesPage } from './pages/platform/PlatformCategoriesPage.jsx';
import { PlatformInvitesPage } from './pages/platform/PlatformInvitesPage.jsx';
import { PlatformOrganizationsPage } from './pages/platform/PlatformOrganizationsPage.jsx';
import { PlatformOverviewPage } from './pages/platform/PlatformOverviewPage.jsx';
import { ROLES } from './utils/rbac.js';

export function AppRoutes() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/map" element={<PublicMapPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
      </Route>

      {/* Multi-membership explicit workspace selector */}
      <Route path="/select-workspace" element={<SelectWorkspacePage />} />

      {/* Citizen Route Group */}
      <Route
        path="/citizen"
        element={
          <ProtectedRoute
            allowedRoles={[ROLES.CITIZEN]}
            requiredPermissions={['issue:view_own']}
          >
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<CitizenDashboardPage />} />
        <Route
          path="issues/new"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.CITIZEN]}
              requiredPermissions={['issue:create']}
            >
              <ReportIssuePage />
            </ProtectedRoute>
          }
        />
        <Route path="issues/:issueId" element={<CitizenIssueDetailPage />} />
      </Route>

      {/* Organization Admin Route Group */}
      <Route
        path="/admin/org"
        element={
          <ProtectedRoute
            allowedRoles={[ROLES.ORGANIZATION_ADMIN]}
            anyPermissions={[
              'issue:view_org',
              'dept:manage',
              'category:manage_org',
              'invite:create_org_staff',
            ]}
          >
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.ORGANIZATION_ADMIN]}
              requiredPermissions={['issue:view_org']}
            >
              <StaffIssueQueue
                title="Organization Issue Queue"
                subtitle="Full organization-wide queue for triage, assignment, status progression, resolution, and duplicate linking."
              />
            </ProtectedRoute>
          }
        />
        <Route
          path="issues/:issueId"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.ORGANIZATION_ADMIN]}
              requiredPermissions={['issue:view_org']}
            >
              <StaffIssueDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="departments"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.ORGANIZATION_ADMIN]}
              anyPermissions={['dept:manage', 'issue:view_org']}
            >
              <OrgDepartmentsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="categories"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.ORGANIZATION_ADMIN]}
              requiredPermissions={['category:manage_org']}
            >
              <OrgCategoriesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="invites"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.ORGANIZATION_ADMIN]}
              requiredPermissions={['invite:create_org_staff']}
            >
              <OrgInvitesPage />
            </ProtectedRoute>
          }
        />
      </Route>

      {/* Moderator Route Group */}
      <Route
        path="/admin/moderator"
        element={
          <ProtectedRoute
            allowedRoles={[ROLES.MODERATOR]}
            requiredPermissions={['issue:view_org', 'issue:triage']}
          >
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={
            <StaffIssueQueue
              title="Moderator Issue Queue"
              subtitle="Triage incoming reports, assign active departments, and link duplicate issues within your organization."
            />
          }
        />
        <Route path="issues/:issueId" element={<StaffIssueDetailPage />} />
      </Route>

      {/* Department Admin Route Group */}
      <Route
        path="/admin/department"
        element={
          <ProtectedRoute
            allowedRoles={[ROLES.DEPARTMENT_ADMIN]}
            requiredPermissions={['issue:view_dept']}
          >
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={
            <StaffIssueQueue
              title="Department Assigned Queue"
              subtitle="Manage issues assigned specifically to your department and submit resolution proof."
            />
          }
        />
        <Route path="issues/:issueId" element={<StaffIssueDetailPage />} />
      </Route>

      {/* Shared Reopen Moderation Route (Org Admin & Moderator with issue:review_reopen) */}
      <Route
        path="/admin/reopen-requests"
        element={
          <ProtectedRoute
            allowedRoles={[ROLES.ORGANIZATION_ADMIN, ROLES.MODERATOR]}
            requiredPermissions={['issue:review_reopen']}
          >
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<ReopenRequestsPage />} />
      </Route>

      {/* Platform Super Admin Route Group */}
      <Route
        path="/platform"
        element={
          <ProtectedRoute
            allowedRoles={[ROLES.PLATFORM_SUPER_ADMIN]}
            anyPermissions={[
              'org:create',
              'org:manage',
              'category:manage_global',
              'invite:create_org_admin',
            ]}
          >
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<PlatformOverviewPage />} />
        <Route
          path="organizations"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.PLATFORM_SUPER_ADMIN]}
              anyPermissions={['org:manage', 'org:create']}
            >
              <PlatformOrganizationsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="categories"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.PLATFORM_SUPER_ADMIN]}
              requiredPermissions={['category:manage_global']}
            >
              <PlatformCategoriesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="invites"
          element={
            <ProtectedRoute
              allowedRoles={[ROLES.PLATFORM_SUPER_ADMIN]}
              requiredPermissions={['invite:create_org_admin']}
            >
              <PlatformInvitesPage />
            </ProtectedRoute>
          }
        />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}

export default App;
