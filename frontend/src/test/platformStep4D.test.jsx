import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { apiClient, setStoredToken } from '../services/apiClient.js';
import * as authService from '../services/authService.js';
import * as platformService from '../services/platformService.js';

vi.mock('../services/authService.js', () => ({
  loginRequest: vi.fn(),
  registerCitizenRequest: vi.fn(),
  acceptInvitationRequest: vi.fn(),
  fetchCurrentUserRequest: vi.fn(),
}));

const ORG_1_ID = 'org-alpha-uuid';
const ORG_2_ID = 'org-beta-uuid';
const ORG_INACTIVE_ID = 'org-gamma-inactive';
const CAT_GLOBAL_ROADS_ID = 'cat-global-roads';
const CAT_GLOBAL_TRANSIT_ID = 'cat-global-transit';
const CAT_GLOBAL_OTHER_ID = 'cat-global-other';
const INVITE_PENDING_ID = 'inv-org-admin-pending';
const INVITE_ACCEPTED_ID = 'inv-org-admin-accepted';

const FULL_PLATFORM_PERMS = [
  'org:create',
  'org:manage',
  'category:manage_global',
  'invite:create_org_admin',
];

function makePlatformProfile(permissions = FULL_PLATFORM_PERMS) {
  return {
    id: 'user-platform-super-admin',
    name: 'Platform Super Admin',
    email: 'super@civicpulse.org',
    phone_number: '9876543200',
    is_active: true,
    created_at: '2026-11-30T08:00:00Z',
    memberships: [
      {
        id: 'mem-platform-sa',
        role: 'platform_super_admin',
        scope: 'platform',
        organization_id: null,
        organization_name: null,
        department_id: null,
        department_name: null,
        is_active: true,
        permissions,
      },
    ],
  };
}

function makeNonPlatformProfile(role, permissions, { orgId = ORG_1_ID, deptId = null } = {}) {
  return {
    id: `user-${role}`,
    name: `${role} User`,
    email: `${role}@example.com`,
    phone_number: '9876543210',
    is_active: true,
    created_at: '2026-11-30T08:00:00Z',
    memberships: [
      {
        id: `mem-${role}`,
        role,
        scope: role === 'citizen' ? 'platform' : deptId ? 'department' : 'organization',
        organization_id: role === 'citizen' ? null : orgId,
        organization_name: role === 'citizen' ? null : 'Alpha University',
        department_id: deptId,
        department_name: deptId ? 'Water Works' : null,
        is_active: true,
        permissions,
      },
    ],
  };
}

const SAMPLE_ORGANIZATIONS = [
  {
    id: ORG_1_ID,
    name: 'Alpha University',
    slug: 'alpha-university',
    type: 'university',
    center_lat: 28.6139,
    center_lng: 77.209,
    is_active: true,
    created_at: '2026-11-10T08:00:00Z',
  },
  {
    id: ORG_2_ID,
    name: 'Metro Municipality',
    slug: 'metro-municipality',
    type: 'municipality',
    center_lat: 19.076,
    center_lng: 72.8777,
    is_active: true,
    created_at: '2026-11-12T08:00:00Z',
  },
  {
    id: ORG_INACTIVE_ID,
    name: 'Archived College',
    slug: 'archived-college',
    type: 'college',
    center_lat: 12.9716,
    center_lng: 77.5946,
    is_active: false,
    created_at: '2026-11-01T08:00:00Z',
  },
];

const SAMPLE_GLOBAL_CATEGORIES = [
  {
    id: CAT_GLOBAL_ROADS_ID,
    organization_id: null,
    name: 'Roads & Infrastructure',
    description: 'Potholes, sidewalks, and signage.',
    is_other: false,
    is_active: true,
    created_at: '2026-11-01T08:00:00Z',
  },
  {
    id: CAT_GLOBAL_TRANSIT_ID,
    organization_id: null,
    name: 'Public Transit',
    description: 'Bus stops and campus shuttles.',
    is_other: false,
    is_active: true,
    created_at: '2026-11-05T08:00:00Z',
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

const SAMPLE_ORG_ADMIN_INVITES = [
  {
    id: INVITE_PENDING_ID,
    email: 'lead.alpha@example.com',
    role: 'organization_admin',
    organization_id: ORG_1_ID,
    organization_name: 'Alpha University',
    department_id: null,
    department_name: null,
    invited_by_id: 'user-platform-super-admin',
    expires_at: FUTURE_EXPIRY,
    accepted_at: null,
    revoked_at: null,
    created_at: '2026-11-30T08:00:00Z',
  },
  {
    id: INVITE_ACCEPTED_ID,
    email: 'mayor.metro@example.com',
    role: 'organization_admin',
    organization_id: ORG_2_ID,
    organization_name: 'Metro Municipality',
    department_id: null,
    department_name: null,
    invited_by_id: 'user-platform-super-admin',
    expires_at: FUTURE_EXPIRY,
    accepted_at: '2026-11-30T09:00:00Z',
    revoked_at: null,
    created_at: '2026-11-29T08:00:00Z',
  },
];

describe('Phase 5 Step 4D Platform Super Admin Portal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('platformService calls exact verified backend endpoints and payload schemas', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: {} });
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: {} });

    await platformService.listPlatformOrganizations();
    expect(getSpy).toHaveBeenCalledWith('/platform/organizations');

    await platformService.createPlatformOrganization({
      name: '  North Campus  ',
      slug: '  North-Campus ',
      type: 'college',
      center_lat: '28.545',
      center_lng: '77.192',
    });
    expect(postSpy).toHaveBeenCalledWith('/platform/organizations', {
      name: 'North Campus',
      slug: 'north-campus',
      type: 'college',
      center_lat: 28.545,
      center_lng: 77.192,
    });

    await platformService.listGlobalCategories({ include_inactive: false });
    expect(getSpy).toHaveBeenCalledWith('/platform/categories', {
      params: { include_inactive: false },
    });

    await platformService.createGlobalCategory({
      name: '  Parks & Trees ',
      description: '  ',
    });
    expect(postSpy).toHaveBeenCalledWith('/platform/categories', {
      name: 'Parks & Trees',
      description: null,
    });

    await platformService.updateGlobalCategory(CAT_GLOBAL_TRANSIT_ID, {
      name: '  Shuttle & Transit ',
      description: ' Updated transit ',
      is_active: false,
    });
    expect(patchSpy).toHaveBeenCalledWith(`/platform/categories/${CAT_GLOBAL_TRANSIT_ID}`, {
      name: 'Shuttle & Transit',
      description: 'Updated transit',
      is_active: false,
    });

    await platformService.deleteGlobalCategory(CAT_GLOBAL_TRANSIT_ID);
    expect(deleteSpy).toHaveBeenCalledWith(`/platform/categories/${CAT_GLOBAL_TRANSIT_ID}`);

    await platformService.listOrgAdminInvitations();
    expect(getSpy).toHaveBeenCalledWith('/admin/invites', { params: {} });

    await platformService.listOrgAdminInvitations(ORG_1_ID);
    expect(getSpy).toHaveBeenCalledWith('/admin/invites', {
      params: { organization_id: ORG_1_ID },
    });

    await platformService.createOrgAdminInvitation({
      email: ' Admin@Alpha.Edu ',
      organization_id: ORG_1_ID,
      expires_in_hours: 72,
    });
    expect(postSpy).toHaveBeenCalledWith('/admin/invites', {
      email: 'admin@alpha.edu',
      role: 'organization_admin',
      organization_id: ORG_1_ID,
      department_id: null,
      expires_in_hours: 72,
    });

    await platformService.revokeOrgAdminInvitation(INVITE_PENDING_ID);
    expect(deleteSpy).toHaveBeenCalledWith(`/admin/invites/${INVITE_PENDING_ID}`);
  });

  it('denies Org Admin, Moderator, Dept Admin, and Citizen from /platform/* routes and blocks Platform Super Admin from org/staff routes', async () => {
    setStoredToken('non-platform-jwt');

    const nonPlatformCases = [
      [
        'organization_admin',
        ['issue:view_org', 'dept:manage', 'category:manage_org', 'invite:create_org_staff'],
        null,
      ],
      ['moderator', ['issue:view_org', 'issue:triage', 'issue:review_reopen'], null],
      ['department_admin', ['issue:view_dept', 'issue:update_status'], 'dept-1'],
      ['citizen', ['issue:create', 'issue:view_own'], null],
    ];

    for (const [role, perms, deptId] of nonPlatformCases) {
      for (const path of [
        '/platform',
        '/platform/organizations',
        '/platform/categories',
        '/platform/invites',
      ]) {
        authService.fetchCurrentUserRequest.mockResolvedValue(
          makeNonPlatformProfile(role, perms, { deptId }),
        );
        const { unmount } = render(
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>,
        );

        await waitFor(() => {
          expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
          expect(screen.getByText(/access restricted/i)).toBeInTheDocument();
        });
        unmount();
      }
    }

    // Platform Super Admin missing specific permissions cannot enter sub-routes
    setStoredToken('platform-partial-jwt');
    for (const [perms, restrictedPath] of [
      [['org:manage'], '/platform/categories'],
      [['org:manage'], '/platform/invites'],
      [['category:manage_global'], '/platform/organizations'],
    ]) {
      authService.fetchCurrentUserRequest.mockResolvedValue(makePlatformProfile(perms));
      const { unmount } = render(
        <MemoryRouter initialEntries={[restrictedPath]}>
          <App />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
      });
      unmount();
    }

    // Platform Super Admin must NEVER access org staff queues, departments, org categories, or citizen routes
    setStoredToken('platform-full-jwt');
    for (const staffPath of [
      '/admin/org',
      '/admin/org/departments',
      '/admin/org/categories',
      '/admin/org/invites',
      '/admin/moderator',
      '/admin/department',
      '/admin/reopen-requests',
      '/citizen',
    ]) {
      authService.fetchCurrentUserRequest.mockResolvedValue(makePlatformProfile(FULL_PLATFORM_PERMS));
      const { unmount } = render(
        <MemoryRouter initialEntries={[staffPath]}>
          <App />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
      });
      unmount();
    }

    // Platform Super Admin sidebar displays platform links and omits org staff links
    authService.fetchCurrentUserRequest.mockResolvedValue(makePlatformProfile(FULL_PLATFORM_PERMS));
    render(
      <MemoryRouter initialEntries={['/platform']}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /platform super admin workspace/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /^organizations$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^global categories$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /org admin invitations/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /organization issues/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^departments$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^categories$/i })).not.toBeInTheDocument();
  });

  it('lists and creates organizations with validation, 409 conflict handling, error retry, and read-only permission gating', async () => {
    setStoredToken('platform-org-manage-only');
    authService.fetchCurrentUserRequest.mockResolvedValue(makePlatformProfile(['org:manage']));

    const listSpy = vi
      .spyOn(platformService, 'listPlatformOrganizations')
      .mockRejectedValueOnce({ userMessage: 'Failed to load organizations.' })
      .mockResolvedValueOnce([...SAMPLE_ORGANIZATIONS]);

    const firstView = render(
      <MemoryRouter initialEntries={['/platform/organizations']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/failed to load organizations/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /create organization/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText('Alpha University')).toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledTimes(2);
    // No edit/deactivate/delete buttons exist for organizations
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
    firstView.unmount();

    // Full Platform Super Admin tests validation, 409 conflict, and creation
    setStoredToken('platform-full-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(makePlatformProfile(FULL_PLATFORM_PERMS));

    let orgRows = [...SAMPLE_ORGANIZATIONS];
    vi.spyOn(platformService, 'listPlatformOrganizations').mockImplementation(async () => [
      ...orgRows,
    ]);
    const createOrgSpy = vi
      .spyOn(platformService, 'createPlatformOrganization')
      .mockRejectedValueOnce({
        userMessage: 'An organization with this slug already exists.',
        response: { status: 409 },
      })
      .mockImplementationOnce(async ({ name, slug, type, center_lat, center_lng }) => {
        const created = {
          id: 'org-delta-uuid',
          name,
          slug,
          type,
          center_lat: Number(center_lat),
          center_lng: Number(center_lng),
          is_active: true,
          created_at: '2026-11-30T14:00:00Z',
        };
        orgRows = [...orgRows, created];
        return created;
      });

    render(
      <MemoryRouter initialEntries={['/platform/organizations']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Alpha University')).toBeInTheDocument();
    });

    // Invalid slug blocked client-side
    fireEvent.change(screen.getByLabelText(/organization name/i), {
      target: { value: 'Delta Institute' },
    });
    fireEvent.change(screen.getByLabelText(/organization slug/i), {
      target: { value: 'Invalid Slug!' },
    });
    fireEvent.change(screen.getByLabelText(/center latitude/i), { target: { value: '28.5' } });
    fireEvent.change(screen.getByLabelText(/center longitude/i), { target: { value: '77.2' } });
    fireEvent.click(screen.getByRole('button', { name: /create organization/i }));
    expect(
      await screen.findByText(
        /slug must be 2–120 characters using lowercase letters, numbers, and single hyphens/i,
      ),
    ).toBeInTheDocument();
    expect(createOrgSpy).not.toHaveBeenCalled();

    // Invalid coordinates blocked client-side
    fireEvent.change(screen.getByLabelText(/organization slug/i), {
      target: { value: 'delta-institute' },
    });
    fireEvent.change(screen.getByLabelText(/center latitude/i), { target: { value: '95' } });
    fireEvent.click(screen.getByRole('button', { name: /create organization/i }));
    expect(
      await screen.findByText(/center latitude must be a valid number between -90 and 90/i),
    ).toBeInTheDocument();
    expect(createOrgSpy).not.toHaveBeenCalled();

    // 409 duplicate slug surfaced cleanly
    fireEvent.change(screen.getByLabelText(/organization slug/i), {
      target: { value: 'alpha-university' },
    });
    fireEvent.change(screen.getByLabelText(/center latitude/i), { target: { value: '28.54' } });
    fireEvent.change(screen.getByLabelText(/center longitude/i), { target: { value: '77.19' } });
    fireEvent.click(screen.getByRole('button', { name: /create organization/i }));
    expect(
      await screen.findByText(/an organization with this slug already exists/i),
    ).toBeInTheDocument();

    // Valid creation refreshes list
    fireEvent.change(screen.getByLabelText(/organization slug/i), {
      target: { value: 'delta-institute' },
    });
    fireEvent.change(screen.getByLabelText(/organization type/i), {
      target: { value: 'college' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create organization/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/organization "delta institute" \(delta-institute\) created/i),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Delta Institute')).toBeInTheDocument();
  });

  it('manages global categories CRUD while protecting reserved Other and handling 409 deletion conflict', async () => {
    setStoredToken('platform-full-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(makePlatformProfile(FULL_PLATFORM_PERMS));

    let categoryRows = [...SAMPLE_GLOBAL_CATEGORIES];
    vi.spyOn(platformService, 'listGlobalCategories').mockImplementation(async () => [
      ...categoryRows,
    ]);

    const createCatSpy = vi
      .spyOn(platformService, 'createGlobalCategory')
      .mockRejectedValueOnce({
        userMessage: 'A global category with this name already exists.',
        response: { status: 409 },
      })
      .mockImplementationOnce(async ({ name, description }) => {
        const created = {
          id: 'cat-global-parks',
          organization_id: null,
          name,
          description,
          is_other: false,
          is_active: true,
          created_at: '2026-11-30T13:00:00Z',
        };
        categoryRows = [...categoryRows, created];
        return created;
      });

    const updateCatSpy = vi
      .spyOn(platformService, 'updateGlobalCategory')
      .mockImplementation(async (catId, patch) => {
        categoryRows = categoryRows.map((c) => (c.id === catId ? { ...c, ...patch } : c));
        return categoryRows.find((c) => c.id === catId);
      });

    const deleteCatSpy = vi
      .spyOn(platformService, 'deleteGlobalCategory')
      .mockRejectedValueOnce({
        userMessage: 'Cannot delete a category referenced by existing issues; deactivate it instead.',
        response: { status: 409 },
      })
      .mockImplementationOnce(async (catId) => {
        const deleted = categoryRows.find((c) => c.id === catId);
        categoryRows = categoryRows.filter((c) => c.id !== catId);
        return deleted;
      });

    render(
      <MemoryRouter initialEntries={['/platform/categories']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Roads & Infrastructure')).toBeInTheDocument();
    });

    // Reserved 'Other' category has NO Edit / Deactivate / Delete buttons
    const otherRow = screen.getByText('Other').closest('li');
    expect(within(otherRow).getByText(/reserved system/i)).toBeInTheDocument();
    expect(
      within(otherRow).getByText(/protected \(cannot rename, deactivate, or delete\)/i),
    ).toBeInTheDocument();
    expect(within(otherRow).queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(within(otherRow).queryByRole('button', { name: /deactivate/i })).not.toBeInTheDocument();
    expect(within(otherRow).queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();

    // Creating a category named 'Other' is blocked client-side
    fireEvent.change(screen.getByLabelText(/category name/i), { target: { value: 'Other' } });
    fireEvent.click(screen.getByRole('button', { name: /create global category/i }));
    expect(
      await screen.findByText(/the 'other' category is reserved as a global system category/i),
    ).toBeInTheDocument();
    expect(createCatSpy).not.toHaveBeenCalled();

    // Duplicate 409 on create
    fireEvent.change(screen.getByLabelText(/category name/i), {
      target: { value: 'Roads & Infrastructure' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create global category/i }));
    expect(
      await screen.findByText(/a global category with this name already exists/i),
    ).toBeInTheDocument();

    // Successful creation
    fireEvent.change(screen.getByLabelText(/category name/i), {
      target: { value: 'Parks & Open Spaces' },
    });
    fireEvent.change(screen.getByLabelText(/description \(optional\)/i), {
      target: { value: 'Public parks and greenery.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create global category/i }));
    await waitFor(() => {
      expect(screen.getByText('Parks & Open Spaces')).toBeInTheDocument();
    });

    // Update category (cannot rename to 'other')
    const transitRow = screen.getByText('Public Transit').closest('li');
    fireEvent.click(within(transitRow).getByRole('button', { name: /^edit$/i }));
    fireEvent.change(screen.getByLabelText(/edit name/i), { target: { value: 'other' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(
      await screen.findByText(/the 'other' category is reserved as a global system category/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/edit name/i), {
      target: { value: 'Campus & City Transit' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => {
      expect(updateCatSpy).toHaveBeenCalledWith(CAT_GLOBAL_TRANSIT_ID, {
        name: 'Campus & City Transit',
        description: 'Bus stops and campus shuttles.',
        is_active: true,
      });
    });

    // Referenced category returns 409 on delete -> deactivate instead
    const roadsRow = screen.getByText('Roads & Infrastructure').closest('li');
    fireEvent.click(within(roadsRow).getByRole('button', { name: /^delete$/i }));
    fireEvent.click(within(roadsRow).getByRole('button', { name: /confirm delete/i }));
    expect(
      await screen.findByText(/cannot delete a category referenced by existing issues/i),
    ).toBeInTheDocument();

    fireEvent.click(within(roadsRow).getByRole('button', { name: /deactivate/i }));
    await waitFor(() => {
      expect(updateCatSpy).toHaveBeenCalledWith(CAT_GLOBAL_ROADS_ID, { is_active: false });
    });

    // Unused category deletes cleanly
    const parksRow = screen.getByText('Parks & Open Spaces').closest('li');
    fireEvent.click(within(parksRow).getByRole('button', { name: /^delete$/i }));
    fireEvent.click(within(parksRow).getByRole('button', { name: /confirm delete/i }));
    await waitFor(() => {
      expect(deleteCatSpy).toHaveBeenCalledWith('cat-global-parks');
    });
    expect(screen.getByText(/global category "parks & open spaces" was deleted/i)).toBeInTheDocument();
  });

  it('creates organization_admin invitations from real orgs with department null, shows one-time token safely, and revokes pending invites', async () => {
    setStoredToken('platform-full-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(makePlatformProfile(FULL_PLATFORM_PERMS));

    let inviteRows = [...SAMPLE_ORG_ADMIN_INVITES];
    vi.spyOn(platformService, 'listPlatformOrganizations').mockResolvedValue(SAMPLE_ORGANIZATIONS);
    vi.spyOn(platformService, 'listOrgAdminInvitations').mockImplementation(async (orgFilter) =>
      orgFilter ? inviteRows.filter((i) => i.organization_id === orgFilter) : [...inviteRows],
    );

    const createInviteSpy = vi
      .spyOn(platformService, 'createOrgAdminInvitation')
      .mockRejectedValueOnce({
        userMessage: 'An account with this email already exists.',
        response: { status: 409 },
      })
      .mockImplementationOnce(async ({ email, organization_id, expires_in_hours }) => {
        const org = SAMPLE_ORGANIZATIONS.find((o) => o.id === organization_id);
        const created = {
          id: 'inv-new-org-admin',
          email,
          role: 'organization_admin',
          organization_id,
          organization_name: org?.name || null,
          department_id: null,
          department_name: null,
          invited_by_id: 'user-platform-super-admin',
          expires_at: new Date(Date.now() + expires_in_hours * 3600 * 1000).toISOString(),
          accepted_at: null,
          revoked_at: null,
          created_at: '2026-11-30T14:30:00Z',
        };
        inviteRows = [created, ...inviteRows];
        return {
          ...created,
          invite_token: 'platform-one-time-org-admin-token-xyz',
        };
      });

    const revokeInviteSpy = vi
      .spyOn(platformService, 'revokeOrgAdminInvitation')
      .mockRejectedValueOnce({
        userMessage: 'Invitation is already revoked.',
        response: { status: 400 },
      })
      .mockImplementationOnce(async (inviteId) => {
        inviteRows = inviteRows.map((inv) =>
          inv.id === inviteId ? { ...inv, revoked_at: '2026-11-30T15:00:00Z' } : inv,
        );
        return inviteRows.find((inv) => inv.id === inviteId);
      });

    render(
      <MemoryRouter initialEntries={['/platform/invites']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('lead.alpha@example.com')).toBeInTheDocument();
    });

    // Accepted invite has NO Revoke button
    const acceptedRow = screen.getByText('mayor.metro@example.com').closest('tr');
    expect(within(acceptedRow).queryByRole('button', { name: /revoke/i })).not.toBeInTheDocument();

    // Target organization dropdown uses active organizations from API and excludes inactive ones
    const orgSelect = screen.getByLabelText(/target organization/i);
    expect(within(orgSelect).getByRole('option', { name: 'Alpha University' })).toBeInTheDocument();
    expect(
      within(orgSelect).getByRole('option', { name: 'Metro Municipality' }),
    ).toBeInTheDocument();
    expect(
      within(orgSelect).queryByRole('option', { name: 'Archived College' }),
    ).not.toBeInTheDocument();

    // Missing organization validation
    fireEvent.change(screen.getByLabelText(/admin email address/i), {
      target: { value: 'director.metro@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send organization admin invitation/i }));
    expect(await screen.findByText(/please select a target organization/i)).toBeInTheDocument();
    expect(createInviteSpy).not.toHaveBeenCalled();

    // Invalid expiry validation (0, 200, decimal)
    fireEvent.change(orgSelect, { target: { value: ORG_2_ID } });
    for (const invalidHours of ['0', '200', '4.5']) {
      fireEvent.change(screen.getByLabelText(/expiry \(1–168 hours\)/i), {
        target: { value: invalidHours },
      });
      fireEvent.click(screen.getByRole('button', { name: /send organization admin invitation/i }));
      expect(
        await screen.findByText(/invitation expiry must be a whole number between 1 and 168 hours/i),
      ).toBeInTheDocument();
      expect(createInviteSpy).not.toHaveBeenCalled();
    }

    // 409 API error handling
    fireEvent.change(screen.getByLabelText(/expiry \(1–168 hours\)/i), {
      target: { value: '72' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send organization admin invitation/i }));
    expect(
      await screen.findByText(/an account with this email already exists/i),
    ).toBeInTheDocument();

    // Valid creation displays one-time token in memory only and does not expose it in table or storage
    fireEvent.click(screen.getByRole('button', { name: /send organization admin invitation/i }));
    await waitFor(() => {
      expect(createInviteSpy).toHaveBeenLastCalledWith({
        email: 'director.metro@example.com',
        organization_id: ORG_2_ID,
        expires_in_hours: 72,
      });
    });

    expect(screen.getByTestId('one-time-invite-token')).toHaveTextContent(
      'platform-one-time-org-admin-token-xyz',
    );
    const inviteTable = screen.getByRole('table');
    expect(
      within(inviteTable).queryByText(/platform-one-time-org-admin-token-xyz/i),
    ).not.toBeInTheDocument();
    expect(JSON.stringify(window.sessionStorage)).not.toContain(
      'platform-one-time-org-admin-token-xyz',
    );
    expect(JSON.stringify(window.localStorage)).not.toContain(
      'platform-one-time-org-admin-token-xyz',
    );

    // Dismissing hides the one-time token banner
    fireEvent.click(screen.getByRole('button', { name: /dismiss token/i }));
    expect(screen.queryByTestId('one-time-invite-token')).not.toBeInTheDocument();

    // Revoke pending invitation (first shows API error, then succeeds)
    const pendingRow = screen.getByText('lead.alpha@example.com').closest('tr');
    fireEvent.click(within(pendingRow).getByRole('button', { name: /^revoke$/i }));
    fireEvent.click(within(pendingRow).getByRole('button', { name: /confirm revoke/i }));
    expect(await screen.findByText(/invitation is already revoked/i)).toBeInTheDocument();

    fireEvent.click(within(pendingRow).getByRole('button', { name: /^revoke$/i }));
    fireEvent.click(within(pendingRow).getByRole('button', { name: /confirm revoke/i }));
    await waitFor(() => {
      expect(revokeInviteSpy).toHaveBeenCalledWith(INVITE_PENDING_ID);
    });
    expect(
      screen.getByText(/invitation for lead\.alpha@example\.com has been revoked/i),
    ).toBeInTheDocument();
  });
});
