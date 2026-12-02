import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { setStoredToken } from '../services/apiClient.js';
import * as authService from '../services/authService.js';
import * as citizenService from '../services/citizenService.js';

vi.mock('../services/authService.js', () => ({
  loginRequest: vi.fn(),
  registerCitizenRequest: vi.fn(),
  acceptInvitationRequest: vi.fn(),
  fetchCurrentUserRequest: vi.fn(),
}));

vi.mock('../services/citizenService.js', () => ({
  listMyIssues: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 20 })),
  getMyIssue: vi.fn(),
}));

vi.mock('../services/publicService.js', () => ({
  PUBLIC_ISSUE_STATUS_OPTIONS: [],
  PUBLIC_ORG_TYPE_OPTIONS: [],
  listPublicOrganizations: vi.fn(async () => []),
  listPublicOrgCategories: vi.fn(async () => []),
}));

vi.mock('../services/adminIssueService.js', () => ({
  ALLOWED_STATUS_TRANSITIONS: {},
  canTransitionStatus: vi.fn(() => false),
  listAdminIssues: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 20 })),
  listScopedOrgDepartments: vi.fn(async () => []),
  listScopedOrgCategories: vi.fn(async () => []),
  getScopedDepartment: vi.fn(async () => ({ id: 'dept-1', name: 'Water Works' })),
}));

function renderAt(initialEntries) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <App />
    </MemoryRouter>,
  );
}

const CITIZEN_PROFILE = {
  id: 'u-cit-1',
  name: 'Aarav Citizen',
  email: 'aarav@example.com',
  phone_number: '9876543210',
  is_active: true,
  created_at: '2026-11-30T10:00:00Z',
  memberships: [
    {
      id: 'mem-cit-1',
      role: 'citizen',
      scope: 'platform',
      organization_id: null,
      organization_name: null,
      department_id: null,
      department_name: null,
      is_active: true,
      permissions: ['issue:create', 'issue:view_own', 'issue:feedback', 'issue:request_reopen'],
    },
  ],
};

const MULTI_ROLE_PROFILE = {
  id: 'u-multi-1',
  name: 'Maya Multi',
  email: 'maya@example.com',
  phone_number: '9876543211',
  is_active: true,
  created_at: '2026-11-30T10:00:00Z',
  memberships: [
    {
      id: 'mem-cit-2',
      role: 'citizen',
      scope: 'platform',
      organization_id: null,
      organization_name: null,
      department_id: null,
      department_name: null,
      is_active: true,
      permissions: ['issue:create', 'issue:view_own'],
    },
    {
      id: 'mem-mod-2',
      role: 'moderator',
      scope: 'organization',
      organization_id: 'org-1',
      organization_name: 'Alpha University',
      department_id: null,
      department_name: null,
      is_active: true,
      permissions: ['issue:view_org', 'issue:triage', 'issue:assign_dept', 'issue:review_reopen'],
    },
  ],
};

describe('Phase 5 Step 1 Authentication, RBAC & Routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('logs in a citizen, stores token in sessionStorage, renders workspace, and logs out', async () => {
    authService.loginRequest.mockResolvedValue({
      access_token: 'fake-jwt-token',
      token_type: 'bearer',
      expires_in: 3600,
    });
    authService.fetchCurrentUserRequest.mockResolvedValue(CITIZEN_PROFILE);

    renderAt(['/login']);

    expect(screen.queryByRole('link', { name: /forgot password/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'aarav@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'CitizenStrong#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /citizen workspace/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: /my reported issues/i }),
      ).toBeInTheDocument();
    });
    expect(window.sessionStorage.getItem('civicpulse.access_token')).toBe('fake-jwt-token');

    fireEvent.click(screen.getAllByRole('button', { name: /sign out/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    expect(window.sessionStorage.getItem('civicpulse.access_token')).toBeNull();
  });

  it('restores session from sessionStorage and handles invalid tokens safely', async () => {
    setStoredToken('persisted-valid-token');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(CITIZEN_PROFILE);

    renderAt(['/citizen']);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /citizen workspace/i }),
      ).toBeInTheDocument();
    });
    expect(authService.fetchCurrentUserRequest).toHaveBeenCalledTimes(1);

    // Invalid token triggers /auth/me failure -> clears storage and redirects to /login
    window.sessionStorage.clear();
    setStoredToken('corrupt-or-expired-token');
    authService.fetchCurrentUserRequest.mockRejectedValueOnce({
      userMessage: 'Invalid or expired authentication token.',
      response: { status: 401 },
    });

    renderAt(['/citizen']);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    expect(window.sessionStorage.getItem('civicpulse.access_token')).toBeNull();
  });

  it('blocks unauthenticated access and cross-role/missing-permission access via /unauthorized', async () => {
    renderAt(['/admin/org']);
    expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();

    // Citizen trying to access /admin/org -> 403 Unauthorized
    setStoredToken('citizen-token');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(CITIZEN_PROFILE);
    renderAt(['/admin/org']);
    await waitFor(() => {
      expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
    });

    // Org admin missing server-returned permissions -> blocked cleanly (no hardcoded allow)
    window.sessionStorage.clear();
    setStoredToken('stripped-org-admin-token');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce({
      ...CITIZEN_PROFILE,
      memberships: [
        {
          id: 'mem-oa-stripped',
          role: 'organization_admin',
          scope: 'organization',
          organization_id: 'org-1',
          organization_name: 'Alpha University',
          department_id: null,
          department_name: null,
          is_active: true,
          permissions: [],
        },
      ],
    });
    renderAt(['/admin/org']);
    await waitFor(() => {
      expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
    });

    // Platform Super Admin with valid permissions can access /platform
    window.sessionStorage.clear();
    setStoredToken('super-admin-token');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce({
      ...CITIZEN_PROFILE,
      memberships: [
        {
          id: 'mem-sa-1',
          role: 'platform_super_admin',
          scope: 'platform',
          organization_id: null,
          organization_name: null,
          department_id: null,
          department_name: null,
          is_active: true,
          permissions: ['org:create', 'org:manage', 'category:manage_global', 'invite:create_org_admin'],
        },
      ],
    });
    renderAt(['/platform']);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /platform super admin workspace/i }),
      ).toBeInTheDocument();
    });
  });

  it('requires explicit workspace selection for multi-membership accounts and supports switching', async () => {
    authService.loginRequest.mockResolvedValue({
      access_token: 'multi-role-jwt',
      token_type: 'bearer',
      expires_in: 3600,
    });
    authService.fetchCurrentUserRequest.mockResolvedValue(MULTI_ROLE_PROFILE);

    renderAt(['/login']);
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'maya@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'MultiRolePass#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /select workspace/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /moderator.*alpha university/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /moderator workspace/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: /moderator issue queue/i }),
      ).toBeInTheDocument();
    });

    const switcher = screen.getAllByLabelText(/switch active workspace/i)[0];
    fireEvent.change(switcher, { target: { value: 'mem-cit-2' } });
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /citizen workspace/i }),
      ).toBeInTheDocument();
    });
  });

  it('supports citizen registration and invitation activation forms cleanly', async () => {
    authService.registerCitizenRequest.mockResolvedValue(CITIZEN_PROFILE);
    authService.loginRequest.mockResolvedValue({
      access_token: 'new-citizen-jwt',
      token_type: 'bearer',
      expires_in: 3600,
    });
    authService.fetchCurrentUserRequest.mockResolvedValue(CITIZEN_PROFILE);

    renderAt(['/register']);
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Aarav Citizen' } });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'aarav@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'CitizenStrong#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create citizen account/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /citizen workspace/i }),
      ).toBeInTheDocument();
    });
    expect(authService.registerCitizenRequest).toHaveBeenCalledTimes(1);

    // Accept Invitation form
    window.sessionStorage.clear();
    authService.acceptInvitationRequest.mockResolvedValue({
      ...CITIZEN_PROFILE,
      email: 'invited.dept@example.com',
      memberships: [
        {
          id: 'mem-da-1',
          role: 'department_admin',
          scope: 'department',
          organization_id: 'org-1',
          organization_name: 'Alpha University',
          department_id: 'dept-1',
          department_name: 'Water Works',
          is_active: true,
          permissions: ['issue:view_dept', 'issue:update_status', 'issue:resolve'],
        },
      ],
    });
    authService.fetchCurrentUserRequest.mockResolvedValue({
      ...CITIZEN_PROFILE,
      email: 'invited.dept@example.com',
      memberships: [
        {
          id: 'mem-da-1',
          role: 'department_admin',
          scope: 'department',
          organization_id: 'org-1',
          organization_name: 'Alpha University',
          department_id: 'dept-1',
          department_name: 'Water Works',
          is_active: true,
          permissions: ['issue:view_dept', 'issue:update_status', 'issue:resolve'],
        },
      ],
    });

    renderAt(['/accept-invite']);
    fireEvent.change(screen.getByLabelText(/invitation token/i), {
      target: { value: 'valid-one-time-invite-token-xyz' },
    });
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Water Lead' } });
    fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: '9876543219' } });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'StrongStaffPass#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /activate account/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /department admin workspace/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: /department assigned queue/i }),
      ).toBeInTheDocument();
    });
    expect(authService.acceptInvitationRequest).toHaveBeenCalledWith({
      token: 'valid-one-time-invite-token-xyz',
      name: 'Water Lead',
      phone_number: '9876543219',
      password: 'StrongStaffPass#2026',
    });
  });

  it('supports password visibility toggle on Sign In without breaking form submission', () => {
    renderAt(['/login']);
    const passwordInput = screen.getByLabelText(/^password/i);
    expect(passwordInput).toHaveAttribute('type', 'password');

    const toggleBtn = screen.getByRole('button', { name: /show value/i });
    fireEvent.click(toggleBtn);
    expect(passwordInput).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: /hide value/i }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('keeps Invitation Token input non-overlapping and legible with Show/Hide toggle on /accept-invite', () => {
    renderAt(['/accept-invite']);
    const tokenInput = screen.getByLabelText(/invitation token/i);
    expect(tokenInput).toHaveAttribute('placeholder', 'Paste your one-time invitation token');
    expect(tokenInput).toHaveClass('min-w-0', 'flex-1', 'placeholder:font-sans', 'placeholder:text-xs');

    const toggleButtons = screen.getAllByRole('button', { name: /show value/i });
    expect(toggleButtons).toHaveLength(2);
    expect(toggleButtons[0]).toHaveClass('shrink-0');

    fireEvent.click(toggleButtons[0]);
    expect(tokenInput).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: /hide value/i }));
    expect(tokenInput).toHaveAttribute('type', 'password');
  });

  it('prevents stale cross-role redirect after sign-out across Citizen, Dept Admin, Moderator, Org Admin, and Platform Super Admin', async () => {
    vi.spyOn(citizenService, 'getMyIssue').mockResolvedValue({
      id: 'issue-1',
      tracking_code: 'CP-2026-TEST1',
      organization_id: 'org-1',
      organization_name: 'Alpha University',
      category_name: 'Roads',
      title: 'Test issue',
      description: 'Test description.',
      status: 'submitted',
      latitude: 28.6139,
      longitude: 77.209,
      has_photo: false,
      has_resolution_proof: false,
      status_history: [],
      reopen_requests: [],
      created_at: '2026-11-30T10:00:00Z',
      updated_at: '2026-11-30T10:00:00Z',
    });

    const DEPT_ADMIN_PROFILE = {
      ...CITIZEN_PROFILE,
      id: 'u-da-1',
      name: 'Dept Lead',
      email: 'dept@example.com',
      memberships: [
        {
          id: 'mem-da-1',
          role: 'department_admin',
          scope: 'department',
          organization_id: 'org-1',
          organization_name: 'Alpha University',
          department_id: 'dept-1',
          department_name: 'Water Works',
          is_active: true,
          permissions: ['issue:view_dept', 'issue:update_status', 'issue:resolve'],
        },
      ],
    };

    const MODERATOR_PROFILE = {
      ...CITIZEN_PROFILE,
      id: 'u-mod-1',
      name: 'Mod User',
      email: 'mod@example.com',
      memberships: [
        {
          id: 'mem-mod-1',
          role: 'moderator',
          scope: 'organization',
          organization_id: 'org-1',
          organization_name: 'Alpha University',
          department_id: null,
          department_name: null,
          is_active: true,
          permissions: ['issue:view_org', 'issue:triage', 'issue:assign_dept'],
        },
      ],
    };

    const ORG_ADMIN_PROFILE = {
      ...CITIZEN_PROFILE,
      id: 'u-oa-1',
      name: 'Org Admin User',
      email: 'orgadmin@example.com',
      memberships: [
        {
          id: 'mem-oa-1',
          role: 'organization_admin',
          scope: 'organization',
          organization_id: 'org-1',
          organization_name: 'Alpha University',
          department_id: null,
          department_name: null,
          is_active: true,
          permissions: ['issue:view_org', 'dept:manage', 'category:manage_org', 'invite:create_org_staff'],
        },
      ],
    };

    const SUPER_ADMIN_PROFILE = {
      ...CITIZEN_PROFILE,
      id: 'u-sa-1',
      name: 'Super Admin',
      email: 'super@example.com',
      memberships: [
        {
          id: 'mem-sa-1',
          role: 'platform_super_admin',
          scope: 'platform',
          organization_id: null,
          organization_name: null,
          department_id: null,
          department_name: null,
          is_active: true,
          permissions: ['org:create', 'org:manage', 'category:manage_global', 'invite:create_org_admin'],
        },
      ],
    };

    function LocationReadout() {
      const loc = useLocation();
      return (
        <div data-testid="loc-readout">
          {loc.pathname}
          {loc.search}
        </div>
      );
    }

    const signInViaForm = (email) => {
      fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: email } });
      fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'ValidPass#2026' } });
      fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    };

    // Start as Citizen on /citizen/issues/issue-1
    setStoredToken('cit-token');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(CITIZEN_PROFILE);
    authService.loginRequest.mockResolvedValue({
      access_token: 'next-jwt',
      token_type: 'bearer',
      expires_in: 3600,
    });

    render(
      <MemoryRouter initialEntries={['/citizen/issues/issue-1']}>
        <LocationReadout />
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/citizen/issues/issue-1');
    });

    // 1. Citizen -> Sign Out -> Department Admin Login -> /admin/department
    fireEvent.click(screen.getAllByRole('button', { name: /sign out/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(DEPT_ADMIN_PROFILE);
    signInViaForm('dept@example.com');
    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/admin/department');
      expect(
        screen.getByRole('heading', { level: 1, name: /department admin workspace/i }),
      ).toBeInTheDocument();
    });

    // Sign out Dept Admin -> Moderator Login -> /admin/moderator
    fireEvent.click(screen.getAllByRole('button', { name: /sign out/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(MODERATOR_PROFILE);
    signInViaForm('mod@example.com');
    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/admin/moderator');
    });

    // 2. Moderator -> Sign Out -> Organization Admin Login -> /admin/org
    fireEvent.click(screen.getAllByRole('button', { name: /sign out/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(ORG_ADMIN_PROFILE);
    signInViaForm('orgadmin@example.com');
    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/admin/org');
    });

    // 3. Organization Admin -> Sign Out -> Platform Super Admin Login -> /platform
    fireEvent.click(screen.getAllByRole('button', { name: /sign out/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(SUPER_ADMIN_PROFILE);
    signInViaForm('super@example.com');
    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/platform');
    });

    // 4. Platform Super Admin -> Sign Out -> Moderator Login -> /admin/moderator
    fireEvent.click(screen.getAllByRole('button', { name: /sign out/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(MODERATOR_PROFILE);
    signInViaForm('mod@example.com');
    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/admin/moderator');
    });
  });

  it('preserves valid same-role intended redirect with query params and ignores unauthorized redirect targets', async () => {
    function LocationReadout() {
      const loc = useLocation();
      return (
        <div data-testid="loc-readout">
          {loc.pathname}
          {loc.search}
        </div>
      );
    }

    authService.loginRequest.mockResolvedValue({
      access_token: 'cit-jwt',
      token_type: 'bearer',
      expires_in: 3600,
    });

    // Case A: Unauthenticated user opens /citizen/issues/new?draft=1 -> Citizen login -> /citizen/issues/new?draft=1
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(CITIZEN_PROFILE);
    const firstRender = render(
      <MemoryRouter initialEntries={['/citizen/issues/new?draft=1']}>
        <LocationReadout />
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'aarav@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'CitizenStrong#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/citizen/issues/new?draft=1');
    });
    firstRender.unmount();

    // Case B: Unauthenticated user lands on /login with stale state.from=/admin/org?tab=1 -> Citizen login -> /citizen (not /unauthorized)
    window.sessionStorage.clear();
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(CITIZEN_PROFILE);
    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/login', state: { from: { pathname: '/admin/org', search: '?tab=1' } } }]}
      >
        <LocationReadout />
        <App />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'aarav@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'CitizenStrong#2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByTestId('loc-readout')).toHaveTextContent('/citizen');
      expect(
        screen.getByRole('heading', { level: 1, name: /citizen workspace/i }),
      ).toBeInTheDocument();
    });
  });
});
