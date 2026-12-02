import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { apiClient, setStoredToken } from '../services/apiClient.js';
import * as authService from '../services/authService.js';
import * as orgService from '../services/orgManagementService.js';

vi.mock('../services/authService.js', () => ({
  loginRequest: vi.fn(),
  registerCitizenRequest: vi.fn(),
  acceptInvitationRequest: vi.fn(),
  fetchCurrentUserRequest: vi.fn(),
}));

const ORG_ID = 'org-alpha-uuid';
const DEPT_ACTIVE_ID = 'dept-water-uuid';
const DEPT_INACTIVE_ID = 'dept-old-uuid';
const CAT_GLOBAL_OTHER_ID = 'cat-global-other';
const CAT_GLOBAL_ROADS_ID = 'cat-global-roads';
const CAT_CUSTOM_1_ID = 'cat-org-plumbing';
const INVITE_PENDING_ID = 'inv-pending-1';
const INVITE_ACCEPTED_ID = 'inv-accepted-2';

const FULL_ORG_ADMIN_PERMS = [
  'category:manage_org',
  'dept:manage',
  'invite:create_org_staff',
  'issue:view_org',
  'issue:triage',
  'issue:assign_dept',
  'issue:mark_duplicate',
  'issue:update_status',
  'issue:resolve',
  'issue:review_reopen',
];

const MODERATOR_PERMS = [
  'issue:view_org',
  'issue:triage',
  'issue:assign_dept',
  'issue:mark_duplicate',
  'issue:review_reopen',
];

const DEPT_ADMIN_PERMS = ['issue:view_dept', 'issue:update_status', 'issue:resolve'];

function makeProfile(role, permissions, deptId = null) {
  return {
    id: `user-${role}`,
    name: `${role} User`,
    email: `${role}@example.com`,
    phone_number: '9876543210',
    is_active: true,
    created_at: '2026-11-30T10:00:00Z',
    memberships: [
      {
        id: `mem-${role}`,
        role,
        scope: deptId ? 'department' : 'organization',
        organization_id: ORG_ID,
        organization_name: 'Alpha University',
        department_id: deptId,
        department_name: deptId ? 'Water Works' : null,
        is_active: true,
        permissions,
      },
    ],
  };
}

const SAMPLE_DEPARTMENTS = [
  {
    id: DEPT_ACTIVE_ID,
    organization_id: ORG_ID,
    name: 'Water Works',
    is_active: true,
    created_at: '2026-11-28T09:00:00Z',
  },
  {
    id: DEPT_INACTIVE_ID,
    organization_id: ORG_ID,
    name: 'Legacy Maintenance',
    is_active: false,
    created_at: '2026-11-20T09:00:00Z',
  },
];

const SAMPLE_CATEGORIES = [
  {
    id: CAT_GLOBAL_ROADS_ID,
    organization_id: null,
    name: 'Roads & Infrastructure',
    description: 'Global public roads category.',
    is_other: false,
    is_active: true,
    created_at: '2026-11-01T08:00:00Z',
  },
  {
    id: CAT_CUSTOM_1_ID,
    organization_id: ORG_ID,
    name: 'Hostel Plumbing',
    description: 'Pipe and washroom maintenance.',
    is_other: false,
    is_active: true,
    created_at: '2026-11-15T10:00:00Z',
  },
  {
    id: CAT_GLOBAL_OTHER_ID,
    organization_id: null,
    name: 'Other',
    description: 'General issues not covered by existing categories.',
    is_other: true,
    is_active: true,
    created_at: '2026-11-01T08:00:00Z',
  },
];

const FUTURE_EXPIRY = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

const SAMPLE_INVITATIONS = [
  {
    id: INVITE_PENDING_ID,
    email: 'mod.pending@example.com',
    role: 'moderator',
    organization_id: ORG_ID,
    organization_name: 'Alpha University',
    department_id: null,
    department_name: null,
    invited_by_id: 'user-organization_admin',
    expires_at: FUTURE_EXPIRY,
    accepted_at: null,
    revoked_at: null,
    created_at: '2026-11-30T08:00:00Z',
  },
  {
    id: INVITE_ACCEPTED_ID,
    email: 'dept.joined@example.com',
    role: 'department_admin',
    organization_id: ORG_ID,
    organization_name: 'Alpha University',
    department_id: DEPT_ACTIVE_ID,
    department_name: 'Water Works',
    invited_by_id: 'user-organization_admin',
    expires_at: FUTURE_EXPIRY,
    accepted_at: '2026-11-30T09:00:00Z',
    revoked_at: null,
    created_at: '2026-11-29T08:00:00Z',
  },
];

describe('Phase 5 Step 4C Organization Management', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('orgManagementService calls exact verified backend endpoints and payload rules', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: {} });
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: {} });

    await orgService.listOrgDepartments(ORG_ID);
    expect(getSpy).toHaveBeenCalledWith(`/admin/organizations/${ORG_ID}/departments`);

    await orgService.createOrgDepartment(ORG_ID, { name: '  Electrical Unit  ' });
    expect(postSpy).toHaveBeenCalledWith(`/admin/organizations/${ORG_ID}/departments`, {
      name: 'Electrical Unit',
    });

    await orgService.listOrgCategories(ORG_ID, {
      include_global: true,
      include_inactive: true,
    });
    expect(getSpy).toHaveBeenCalledWith(`/admin/organizations/${ORG_ID}/categories`, {
      params: { include_global: true, include_inactive: true },
    });

    await orgService.createOrgCategory(ORG_ID, {
      name: '  Solar Lighting ',
      description: '  ',
    });
    expect(postSpy).toHaveBeenCalledWith(`/admin/organizations/${ORG_ID}/categories`, {
      name: 'Solar Lighting',
      description: null,
    });

    await orgService.updateOrgCategory(ORG_ID, CAT_CUSTOM_1_ID, {
      name: 'Updated Plumbing',
      description: 'Updated description',
      is_active: false,
    });
    expect(patchSpy).toHaveBeenCalledWith(
      `/admin/organizations/${ORG_ID}/categories/${CAT_CUSTOM_1_ID}`,
      {
        name: 'Updated Plumbing',
        description: 'Updated description',
        is_active: false,
      },
    );

    await orgService.deleteOrgCategory(ORG_ID, CAT_CUSTOM_1_ID);
    expect(deleteSpy).toHaveBeenCalledWith(
      `/admin/organizations/${ORG_ID}/categories/${CAT_CUSTOM_1_ID}`,
    );

    await orgService.listOrgInvitations(ORG_ID);
    expect(getSpy).toHaveBeenCalledWith('/admin/invites', {
      params: { organization_id: ORG_ID },
    });

    await orgService.createStaffInvitation({
      email: ' Mod@Example.com ',
      role: 'moderator',
      organization_id: ORG_ID,
      department_id: DEPT_ACTIVE_ID,
      expires_in_hours: 72,
    });
    expect(postSpy).toHaveBeenCalledWith('/admin/invites', {
      email: 'mod@example.com',
      role: 'moderator',
      organization_id: ORG_ID,
      department_id: null,
      expires_in_hours: 72,
    });

    await orgService.createStaffInvitation({
      email: 'dept@example.com',
      role: 'department_admin',
      organization_id: ORG_ID,
      department_id: DEPT_ACTIVE_ID,
      expires_in_hours: 24,
    });
    expect(postSpy).toHaveBeenCalledWith('/admin/invites', {
      email: 'dept@example.com',
      role: 'department_admin',
      organization_id: ORG_ID,
      department_id: DEPT_ACTIVE_ID,
      expires_in_hours: 24,
    });

    await orgService.revokeStaffInvitation(INVITE_PENDING_ID);
    expect(deleteSpy).toHaveBeenCalledWith(`/admin/invites/${INVITE_PENDING_ID}`);
  });

  it('denies Moderator and Department Admin access to /admin/org/* management routes and hides sidebar links', async () => {
    setStoredToken('staff-jwt');

    for (const [role, perms, deptId, path] of [
      ['moderator', MODERATOR_PERMS, null, '/admin/org/departments'],
      ['moderator', MODERATOR_PERMS, null, '/admin/org/categories'],
      ['moderator', MODERATOR_PERMS, null, '/admin/org/invites'],
      ['department_admin', DEPT_ADMIN_PERMS, DEPT_ACTIVE_ID, '/admin/org/departments'],
      ['department_admin', DEPT_ADMIN_PERMS, DEPT_ACTIVE_ID, '/admin/org/categories'],
      ['department_admin', DEPT_ADMIN_PERMS, DEPT_ACTIVE_ID, '/admin/org/invites'],
      ['organization_admin', ['issue:view_org'], null, '/admin/org/categories'],
      ['organization_admin', ['issue:view_org'], null, '/admin/org/invites'],
    ]) {
      authService.fetchCurrentUserRequest.mockResolvedValue(makeProfile(role, perms, deptId));
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
        expect(screen.getByText(/access restricted/i)).toBeInTheDocument();
      });
      expect(screen.queryByRole('link', { name: /^departments$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^categories$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /staff invitations/i })).not.toBeInTheDocument();
      unmount();
    }

    // Moderator & Department Admin on their permitted workspace must not see org management links
    for (const [role, perms, deptId, homePath] of [
      ['moderator', MODERATOR_PERMS, null, '/admin/moderator'],
      ['department_admin', DEPT_ADMIN_PERMS, DEPT_ACTIVE_ID, '/admin/department'],
    ]) {
      authService.fetchCurrentUserRequest.mockResolvedValue(makeProfile(role, perms, deptId));
      const { unmount } = render(
        <MemoryRouter initialEntries={[homePath]}>
          <App />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByRole('link', { name: /public overview/i })).toBeInTheDocument();
      });
      expect(screen.queryByRole('link', { name: /^departments$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^categories$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /staff invitations/i })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('allows read-only department viewing with issue:view_org without dept:manage, and handles department API load errors', async () => {
    setStoredToken('org-admin-readonly-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeProfile('organization_admin', ['issue:view_org']),
    );

    const listDeptsSpy = vi
      .spyOn(orgService, 'listOrgDepartments')
      .mockRejectedValueOnce({ userMessage: 'Failed to fetch departments.' })
      .mockResolvedValueOnce(SAMPLE_DEPARTMENTS);

    render(
      <MemoryRouter initialEntries={['/admin/org/departments']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/failed to fetch departments/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /create department/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText('Water Works')).toBeInTheDocument();
    });
    expect(listDeptsSpy).toHaveBeenCalledTimes(2);
  });

  it('Organization Admin lists, validates, creates departments and handles 409 conflicts', async () => {
    setStoredToken('org-admin-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeProfile('organization_admin', FULL_ORG_ADMIN_PERMS),
    );

    const departmentsState = [...SAMPLE_DEPARTMENTS];
    vi.spyOn(orgService, 'listOrgDepartments').mockImplementation(async () => [
      ...departmentsState,
    ]);
    const createDeptSpy = vi
      .spyOn(orgService, 'createOrgDepartment')
      .mockImplementationOnce(async () => {
        const err = new Error('Conflict');
        err.userMessage = 'A department with this name already exists in this organization.';
        throw err;
      })
      .mockImplementationOnce(async (_orgId, { name }) => {
        const created = {
          id: 'dept-electrical',
          organization_id: ORG_ID,
          name,
          is_active: true,
          created_at: '2026-11-30T11:00:00Z',
        };
        departmentsState.push(created);
        return created;
      });

    render(
      <MemoryRouter initialEntries={['/admin/org/departments']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Water Works')).toBeInTheDocument();
    });
    expect(screen.getByText('Legacy Maintenance')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^departments$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^categories$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /staff invitations/i })).toBeInTheDocument();

    // Client validation blocks <2 character names
    fireEvent.change(screen.getByLabelText(/department name/i), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: /create department/i }));
    expect(
      await screen.findByText(/department name must be at least 2 characters long/i),
    ).toBeInTheDocument();
    expect(createDeptSpy).not.toHaveBeenCalled();

    // 409 duplicate handling
    fireEvent.change(screen.getByLabelText(/department name/i), {
      target: { value: 'Water Works' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create department/i }));
    expect(
      await screen.findByText(/a department with this name already exists in this organization/i),
    ).toBeInTheDocument();

    // Valid creation refreshes list
    fireEvent.change(screen.getByLabelText(/department name/i), {
      target: { value: 'Electrical Grid' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create department/i }));

    await waitFor(() => {
      expect(screen.getByText(/department "electrical grid" created/i)).toBeInTheDocument();
    });
    expect(screen.getByText('Electrical Grid')).toBeInTheDocument();
  });

  it('Organization Admin manages custom categories while keeping global/Other categories read-only and handling 409 delete conflict', async () => {
    setStoredToken('org-admin-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeProfile('organization_admin', FULL_ORG_ADMIN_PERMS),
    );

    let categoryRows = [...SAMPLE_CATEGORIES];
    vi.spyOn(orgService, 'listOrgCategories').mockImplementation(async () => [...categoryRows]);
    const createCatSpy = vi
      .spyOn(orgService, 'createOrgCategory')
      .mockImplementation(async (_orgId, { name, description }) => {
        const created = {
          id: 'cat-org-wifi',
          organization_id: ORG_ID,
          name,
          description,
          is_other: false,
          is_active: true,
          created_at: '2026-11-30T11:30:00Z',
        };
        categoryRows = [...categoryRows, created];
        return created;
      });

    const updateCatSpy = vi
      .spyOn(orgService, 'updateOrgCategory')
      .mockImplementation(async (_orgId, catId, patch) => {
        categoryRows = categoryRows.map((c) => (c.id === catId ? { ...c, ...patch } : c));
        return categoryRows.find((c) => c.id === catId);
      });

    const deleteCatSpy = vi
      .spyOn(orgService, 'deleteOrgCategory')
      .mockImplementationOnce(async () => {
        const err = new Error('Conflict');
        err.userMessage =
          'Cannot delete a category referenced by existing issues; deactivate it instead.';
        throw err;
      })
      .mockImplementationOnce(async (_orgId, catId) => {
        const deleted = categoryRows.find((c) => c.id === catId);
        categoryRows = categoryRows.filter((c) => c.id !== catId);
        return deleted;
      });

    render(
      <MemoryRouter initialEntries={['/admin/org/categories']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Hostel Plumbing')).toBeInTheDocument();
    });

    // Global & reserved 'Other' rows must have no Edit / Deactivate / Delete buttons
    const otherRow = screen.getByText('Other').closest('li');
    expect(within(otherRow).getByText(/reserved system/i)).toBeInTheDocument();
    expect(within(otherRow).queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(within(otherRow).queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();

    const roadsRow = screen.getByText('Roads & Infrastructure').closest('li');
    expect(within(roadsRow).getByText(/global · read-only/i)).toBeInTheDocument();
    expect(within(roadsRow).queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();

    // Reserved 'Other' validation blocks submission
    fireEvent.change(screen.getByLabelText(/category name/i), { target: { value: 'other' } });
    fireEvent.click(screen.getByRole('button', { name: /create category/i }));
    expect(
      await screen.findByText(/the 'other' category is reserved as a global system category/i),
    ).toBeInTheDocument();
    expect(createCatSpy).not.toHaveBeenCalled();

    // Create custom category
    fireEvent.change(screen.getByLabelText(/category name/i), {
      target: { value: 'Campus Wi-Fi' },
    });
    fireEvent.change(screen.getByLabelText(/description \(optional\)/i), {
      target: { value: 'Router and LAN drops.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create category/i }));
    await waitFor(() => {
      expect(screen.getByText('Campus Wi-Fi')).toBeInTheDocument();
    });

    // Update custom category
    const plumbingRow = screen.getByText('Hostel Plumbing').closest('li');
    fireEvent.click(within(plumbingRow).getByRole('button', { name: /^edit$/i }));
    fireEvent.change(screen.getByLabelText(/edit name/i), {
      target: { value: 'Hostel Water & Plumbing' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => {
      expect(updateCatSpy).toHaveBeenCalledWith(ORG_ID, CAT_CUSTOM_1_ID, {
        name: 'Hostel Water & Plumbing',
        description: 'Pipe and washroom maintenance.',
        is_active: true,
      });
    });
    expect(screen.getByText('Hostel Water & Plumbing')).toBeInTheDocument();

    // Referenced category returns 409 on delete, so admin deactivates it instead
    const updatedPlumbingRow = screen.getByText('Hostel Water & Plumbing').closest('li');
    fireEvent.click(within(updatedPlumbingRow).getByRole('button', { name: /^delete$/i }));
    fireEvent.click(within(updatedPlumbingRow).getByRole('button', { name: /confirm delete/i }));
    expect(
      await screen.findByText(/cannot delete a category referenced by existing issues/i),
    ).toBeInTheDocument();

    fireEvent.click(within(updatedPlumbingRow).getByRole('button', { name: /deactivate/i }));
    await waitFor(() => {
      expect(updateCatSpy).toHaveBeenCalledWith(ORG_ID, CAT_CUSTOM_1_ID, { is_active: false });
    });

    // Unused custom category deletes cleanly
    const wifiRow = screen.getByText('Campus Wi-Fi').closest('li');
    fireEvent.click(within(wifiRow).getByRole('button', { name: /^delete$/i }));
    fireEvent.click(within(wifiRow).getByRole('button', { name: /confirm delete/i }));
    await waitFor(() => {
      expect(deleteCatSpy).toHaveBeenCalledWith(ORG_ID, 'cat-org-wifi');
    });
    expect(screen.getByText(/category "campus wi-fi" was deleted/i)).toBeInTheDocument();
  });

  it('Organization Admin invites Moderator & Department Admin, validates expiry, shows one-time token safely, and revokes pending invites', async () => {
    setStoredToken('org-admin-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeProfile('organization_admin', FULL_ORG_ADMIN_PERMS),
    );

    let inviteRows = [...SAMPLE_INVITATIONS];
    vi.spyOn(orgService, 'listOrgDepartments').mockResolvedValue(SAMPLE_DEPARTMENTS);
    vi.spyOn(orgService, 'listOrgInvitations').mockImplementation(async () => [...inviteRows]);

    const createInviteSpy = vi
      .spyOn(orgService, 'createStaffInvitation')
      .mockImplementation(async ({ email, role, organization_id, department_id, expires_in_hours }) => {
        const created = {
          id: `inv-${Date.now()}`,
          email,
          role,
          organization_id,
          organization_name: 'Alpha University',
          department_id,
          department_name: department_id ? 'Water Works' : null,
          invited_by_id: 'user-organization_admin',
          expires_at: new Date(Date.now() + expires_in_hours * 3600 * 1000).toISOString(),
          accepted_at: null,
          revoked_at: null,
          created_at: '2026-11-30T12:00:00Z',
        };
        inviteRows = [created, ...inviteRows];
        return {
          ...created,
          invite_token: 'one-time-secret-token-9876543210',
        };
      });

    const revokeInviteSpy = vi
      .spyOn(orgService, 'revokeStaffInvitation')
      .mockImplementation(async (inviteId) => {
        inviteRows = inviteRows.map((inv) =>
          inv.id === inviteId ? { ...inv, revoked_at: '2026-11-30T12:15:00Z' } : inv,
        );
        return inviteRows.find((inv) => inv.id === inviteId);
      });

    render(
      <MemoryRouter initialEntries={['/admin/org/invites']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('mod.pending@example.com')).toBeInTheDocument();
    });

    // Accepted invite row must NOT have a Revoke button; list never displays raw tokens
    const acceptedRow = screen.getByText('dept.joined@example.com').closest('tr');
    expect(within(acceptedRow).queryByRole('button', { name: /revoke/i })).not.toBeInTheDocument();

    // 1. Invalid expiry (>168, <1, or non-integer) is blocked before API call
    fireEvent.change(screen.getByLabelText(/staff email address/i), {
      target: { value: 'mod.new@example.com' },
    });
    for (const invalidHours of ['200', '0', '12.5']) {
      fireEvent.change(screen.getByLabelText(/expiry \(1–168 hours\)/i), {
        target: { value: invalidHours },
      });
      fireEvent.click(screen.getByRole('button', { name: /send staff invitation/i }));
      expect(
        await screen.findByText(/invitation expiry must be a whole number between 1 and 168 hours/i),
      ).toBeInTheDocument();
      expect(createInviteSpy).not.toHaveBeenCalled();
    }

    // 2. Valid Moderator invite succeeds without department_id and displays one-time token in memory only
    fireEvent.change(screen.getByLabelText(/expiry \(1–168 hours\)/i), {
      target: { value: '72' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send staff invitation/i }));

    await waitFor(() => {
      expect(createInviteSpy).toHaveBeenCalledWith({
        email: 'mod.new@example.com',
        role: 'moderator',
        organization_id: ORG_ID,
        department_id: null,
        expires_in_hours: 72,
      });
    });

    expect(screen.getByTestId('one-time-invite-token')).toHaveTextContent(
      'one-time-secret-token-9876543210',
    );
    // Invitation table does not expose raw tokens
    const inviteTable = screen.getByRole('table');
    expect(within(inviteTable).queryByText(/one-time-secret-token/i)).not.toBeInTheDocument();
    // Token must never be persisted to browser storage
    expect(window.sessionStorage.getItem('civicpulse.access_token')).toBe('org-admin-jwt');
    expect(JSON.stringify(window.sessionStorage)).not.toContain('one-time-secret-token');
    expect(JSON.stringify(window.localStorage)).not.toContain('one-time-secret-token');

    // Dismissing hides the one-time token card
    fireEvent.click(screen.getByRole('button', { name: /dismiss token/i }));
    expect(screen.queryByTestId('one-time-invite-token')).not.toBeInTheDocument();

    // 3. API 409 conflict during invitation creation is surfaced cleanly
    createInviteSpy.mockRejectedValueOnce({
      userMessage: 'An active pending invitation already exists for this email and role.',
      response: { status: 409 },
    });
    fireEvent.change(screen.getByLabelText(/staff email address/i), {
      target: { value: 'mod.pending@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send staff invitation/i }));
    expect(
      await screen.findByText(/an active pending invitation already exists for this email and role/i),
    ).toBeInTheDocument();

    // 3. Department Admin requires selecting an active department (inactive excluded)
    fireEvent.change(screen.getByLabelText(/^role$/i), {
      target: { value: 'department_admin' },
    });
    const deptSelect = screen.getByLabelText(/target department \(required\)/i);
    expect(within(deptSelect).queryByRole('option', { name: /legacy maintenance/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/staff email address/i), {
      target: { value: 'water.lead@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send staff invitation/i }));
    expect(
      await screen.findByText(/please select a target department for the department admin invitation/i),
    ).toBeInTheDocument();

    fireEvent.change(deptSelect, { target: { value: DEPT_ACTIVE_ID } });
    fireEvent.click(screen.getByRole('button', { name: /send staff invitation/i }));
    await waitFor(() => {
      expect(createInviteSpy).toHaveBeenCalledWith({
        email: 'water.lead@example.com',
        role: 'department_admin',
        organization_id: ORG_ID,
        department_id: DEPT_ACTIVE_ID,
        expires_in_hours: 48,
      });
    });

    // 4. Revoke pending invitation
    const pendingRow = screen.getByText('mod.pending@example.com').closest('tr');
    fireEvent.click(within(pendingRow).getByRole('button', { name: /^revoke$/i }));
    fireEvent.click(within(pendingRow).getByRole('button', { name: /confirm revoke/i }));

    await waitFor(() => {
      expect(revokeInviteSpy).toHaveBeenCalledWith(INVITE_PENDING_ID);
    });
    expect(
      screen.getByText(/invitation for mod\.pending@example\.com has been revoked/i),
    ).toBeInTheDocument();
  });
});
