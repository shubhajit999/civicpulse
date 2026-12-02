import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { apiClient, setStoredToken } from '../services/apiClient.js';
import * as adminIssueService from '../services/adminIssueService.js';
import * as authService from '../services/authService.js';
import * as publicService from '../services/publicService.js';

vi.mock('../services/authService.js', () => ({
  loginRequest: vi.fn(),
  registerCitizenRequest: vi.fn(),
  acceptInvitationRequest: vi.fn(),
  fetchCurrentUserRequest: vi.fn(),
}));

const ORG_ID = 'org-alpha-uuid';
const DEPT_ID = 'dept-water-uuid';
const ISSUE_ID = 'issue-100-uuid';
const ORIG_ID = 'issue-orig-200-uuid';

function makeStaffProfile(role, permissions, deptId = null, deptName = null) {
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
        department_name: deptName,
        is_active: true,
        permissions,
      },
    ],
  };
}

const ORG_ADMIN_PERMS = [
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

const ISSUE_SUMMARY = {
  id: ISSUE_ID,
  tracking_code: 'CP-2026-1111AAAA',
  organization_id: ORG_ID,
  organization_name: 'Alpha University',
  category_id: 'cat-1',
  category_name: 'Water & Drainage',
  custom_category_label: null,
  department_id: DEPT_ID,
  department_name: 'Water Works',
  duplicate_of_id: null,
  title: 'Burst main valve near Block A',
  status: 'assigned',
  has_photo: true,
  has_resolution_proof: false,
  created_at: '2026-11-30T09:00:00Z',
  updated_at: '2026-11-30T09:30:00Z',
  resolved_at: null,
};

const ORIG_SUMMARY = {
  ...ISSUE_SUMMARY,
  id: ORIG_ID,
  tracking_code: 'CP-2026-ORIG0001',
  title: 'Primary valve burst report',
  status: 'in_progress',
};

const ASSIGNED_DETAIL = {
  ...ISSUE_SUMMARY,
  description: 'Water pooling heavily across sidewalk near entrance.',
  latitude: 28.6141,
  longitude: 77.2092,
  location_label: 'Block A Courtyard',
  reporter_name: 'Priya Citizen',
  reporter_email: 'priya@example.com',
  reporter_phone: '9876500000',
  resolution_note: null,
  status_history: [
    {
      id: 'sh-1',
      old_status: null,
      new_status: 'submitted',
      changed_by_id: 'u-cit',
      changed_by_name: 'Priya Citizen',
      note: 'Issue submitted.',
      created_at: '2026-11-30T09:00:00Z',
    },
    {
      id: 'sh-2',
      old_status: 'submitted',
      new_status: 'assigned',
      changed_by_id: 'u-mod',
      changed_by_name: 'Moderator User',
      note: 'Assigned to Water Works.',
      created_at: '2026-11-30T09:30:00Z',
    },
  ],
  duplicate_history: [],
  feedback: null,
  reopen_requests: [],
};

describe('Phase 5 Step 4A Staff Issue Workflows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('adminIssueService invokes exact staff workflow endpoints and FormData payloads', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: {} });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: {} });

    await adminIssueService.listAdminIssues({
      organization_id: ORG_ID,
      department_id: DEPT_ID,
      status: 'assigned',
      category_id: '',
      page: 2,
      page_size: 20,
    });
    expect(getSpy).toHaveBeenCalledWith('/admin/issues', {
      params: {
        organization_id: ORG_ID,
        department_id: DEPT_ID,
        status: 'assigned',
        page: 2,
        page_size: 20,
      },
    });

    await adminIssueService.getAdminIssue(ISSUE_ID);
    expect(getSpy).toHaveBeenCalledWith(`/admin/issues/${ISSUE_ID}`);

    await adminIssueService.fetchAdminIssueMediaBlob(ISSUE_ID, 'photo');
    expect(getSpy).toHaveBeenCalledWith(`/admin/issues/${ISSUE_ID}/photo`, {
      responseType: 'blob',
    });

    await adminIssueService.triageAdminIssue(ISSUE_ID, {
      action: 'under_review',
      note: ' Checked photo ',
    });
    expect(postSpy).toHaveBeenCalledWith(`/admin/issues/${ISSUE_ID}/triage`, {
      action: 'under_review',
      note: 'Checked photo',
    });

    await adminIssueService.assignIssueDepartment(ISSUE_ID, {
      department_id: DEPT_ID,
      note: '',
    });
    expect(postSpy).toHaveBeenCalledWith(`/admin/issues/${ISSUE_ID}/assign`, {
      department_id: DEPT_ID,
      note: null,
    });

    await adminIssueService.updateAdminIssueStatus(ISSUE_ID, {
      status: 'in_progress',
      note: 'Dispatched crew',
    });
    expect(patchSpy).toHaveBeenCalledWith(`/admin/issues/${ISSUE_ID}/status`, {
      status: 'in_progress',
      note: 'Dispatched crew',
    });

    const proof = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'proof.png', {
      type: 'image/png',
    });
    await adminIssueService.resolveAdminIssue(ISSUE_ID, {
      resolution_note: '  Replaced main valve cleanly.  ',
      resolution_proof: proof,
    });
    const [resolveUrl, resolveBody] = postSpy.mock.calls.at(-1);
    expect(resolveUrl).toBe(`/admin/issues/${ISSUE_ID}/resolve`);
    expect(resolveBody).toBeInstanceOf(FormData);
    expect(resolveBody.get('resolution_note')).toBe('Replaced main valve cleanly.');
    expect(resolveBody.get('resolution_proof')).toBe(proof);

    await adminIssueService.markIssueDuplicate(ISSUE_ID, {
      original_issue_id: ORIG_ID,
      reason: 'Duplicate of burst report',
    });
    expect(postSpy).toHaveBeenLastCalledWith(`/admin/issues/${ISSUE_ID}/duplicate`, {
      original_issue_id: ORIG_ID,
      reason: 'Duplicate of burst report',
    });

    expect(adminIssueService.canTransitionStatus('submitted', 'resolved')).toBe(false);
    expect(adminIssueService.canTransitionStatus('assigned', 'resolved')).toBe(true);
    expect(adminIssueService.canTransitionStatus('rejected', 'assigned')).toBe(false);
  });

  it('Department Admin queue scopes strictly to department_id, uses public categories, and hides restricted actions', async () => {
    setStoredToken('dept-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeStaffProfile('department_admin', DEPT_ADMIN_PERMS, DEPT_ID, 'Water Works'),
    );
    const listSpy = vi
      .spyOn(adminIssueService, 'listAdminIssues')
      .mockResolvedValue({ items: [ISSUE_SUMMARY], total: 1, page: 1, page_size: 20 });
    const getDeptSpy = vi
      .spyOn(adminIssueService, 'getScopedDepartment')
      .mockResolvedValue({ id: DEPT_ID, organization_id: ORG_ID, name: 'Water Works', is_active: true });
    const pubCatSpy = vi
      .spyOn(publicService, 'listPublicOrgCategories')
      .mockResolvedValue([{ id: 'cat-1', name: 'Water & Drainage', is_other: false }]);
    const orgDeptSpy = vi.spyOn(adminIssueService, 'listScopedOrgDepartments');

    render(
      <MemoryRouter initialEntries={['/admin/department']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('CP-2026-1111AAAA').length).toBeGreaterThanOrEqual(1);
    });
    expect(getDeptSpy).toHaveBeenCalledWith(ORG_ID, DEPT_ID);
    expect(pubCatSpy).toHaveBeenCalledWith(ORG_ID);
    expect(orgDeptSpy).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/^department$/i)).not.toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledWith({
      organization_id: ORG_ID,
      department_id: DEPT_ID,
      category_id: undefined,
      status: undefined,
      page: 1,
      page_size: 20,
    });
  });

  it('enforces exact role permissions on StaffIssueDetailPage for Moderator vs Department Admin', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:staff-photo');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(adminIssueService, 'fetchAdminIssueMediaBlob').mockResolvedValue(
      new Blob(['img'], { type: 'image/png' }),
    );
    vi.spyOn(adminIssueService, 'getAdminIssue').mockResolvedValue(ASSIGNED_DETAIL);
    vi.spyOn(adminIssueService, 'listScopedOrgDepartments').mockResolvedValue([
      { id: DEPT_ID, name: 'Water Works', is_active: true },
    ]);
    vi.spyOn(adminIssueService, 'listAdminIssues').mockResolvedValue({
      items: [ISSUE_SUMMARY, ORIG_SUMMARY],
      total: 2,
      page: 1,
      page_size: 50,
    });

    // 1. Moderator: sees Assign, Duplicate, and Reject only — NEVER Resolve or In Progress
    setStoredToken('mod-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(
      makeStaffProfile('moderator', MODERATOR_PERMS),
    );
    const { unmount } = render(
      <MemoryRouter initialEntries={[`/admin/moderator/issues/${ISSUE_ID}`]}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-1111AAAA')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /assign department/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /mark duplicate/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /update status/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /in progress/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /resolve issue/i })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByAltText('Citizen submitted issue photo')).toHaveAttribute(
        'src',
        'blob:staff-photo',
      );
    });
    unmount();

    // 2. Department Admin: sees Status progression (in_progress) & Resolve — NEVER Triage/Assign/Reject/Duplicate
    setStoredToken('dept-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(
      makeStaffProfile('department_admin', DEPT_ADMIN_PERMS, DEPT_ID, 'Water Works'),
    );
    render(
      <MemoryRouter initialEntries={[`/admin/department/issues/${ISSUE_ID}`]}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-1111AAAA')).toBeInTheDocument();
    });
    expect(screen.getByRole('option', { name: /in progress/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /rejected/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resolve issue/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /assign department/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /mark duplicate/i })).not.toBeInTheDocument();
  });

  it('Organization Admin can triage, assign, update status, resolve with proof, mark duplicate, and handle 403/404/409/422 errors', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:oa-media');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(adminIssueService, 'fetchAdminIssueMediaBlob').mockResolvedValue(
      new Blob(['img'], { type: 'image/png' }),
    );
    vi.spyOn(adminIssueService, 'listScopedOrgDepartments').mockResolvedValue([
      { id: DEPT_ID, name: 'Water Works', is_active: true },
    ]);
    vi.spyOn(adminIssueService, 'listAdminIssues').mockResolvedValue({
      items: [ORIG_SUMMARY],
      total: 1,
      page: 1,
      page_size: 50,
    });

    const submittedDetail = {
      ...ASSIGNED_DETAIL,
      department_id: null,
      department_name: null,
      status: 'submitted',
    };
    const underReviewDetail = { ...submittedDetail, status: 'under_review' };
    const resolvedDetail = {
      ...ASSIGNED_DETAIL,
      status: 'resolved',
      resolution_note: 'Replaced burst pipe and restored pressure.',
      has_resolution_proof: true,
      resolved_at: '2026-11-30T11:30:00Z',
    };
    const duplicateDetail = {
      ...submittedDetail,
      status: 'duplicate',
      duplicate_of_id: ORIG_ID,
      duplicate_history: [
        {
          id: 'dh-1',
          issue_id: ISSUE_ID,
          original_issue_id: ORIG_ID,
          original_tracking_code: 'CP-2026-ORIG0001',
          marked_by_id: 'user-organization_admin',
          marked_by_name: 'organization_admin User',
          action: 'marked_duplicate',
          reason: 'Same pipe burst near Block A.',
          created_at: '2026-11-30T10:00:00Z',
        },
      ],
    };

    vi.spyOn(adminIssueService, 'getAdminIssue')
      .mockResolvedValueOnce(submittedDetail)
      .mockRejectedValueOnce({ userMessage: 'Issue was not found.', response: { status: 404 } });

    const triageSpy = vi
      .spyOn(adminIssueService, 'triageAdminIssue')
      .mockResolvedValue(underReviewDetail);
    const assignSpy = vi
      .spyOn(adminIssueService, 'assignIssueDepartment')
      .mockResolvedValue(ASSIGNED_DETAIL);
    const resolveSpy = vi
      .spyOn(adminIssueService, 'resolveAdminIssue')
      .mockRejectedValueOnce({
        userMessage: 'Conflicting update (409).',
        response: { status: 409 },
      })
      .mockResolvedValueOnce(resolvedDetail);
    const dupSpy = vi
      .spyOn(adminIssueService, 'markIssueDuplicate')
      .mockResolvedValue(duplicateDetail);

    setStoredToken('oa-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeStaffProfile('organization_admin', ORG_ADMIN_PERMS),
    );

    const { unmount } = render(
      <MemoryRouter initialEntries={[`/admin/org/issues/${ISSUE_ID}`]}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-1111AAAA')).toBeInTheDocument();
    });

    // Triage validation: reject without note blocked locally
    fireEvent.change(screen.getByLabelText(/triage decision/i), {
      target: { value: 'rejected' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply triage/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/reason note is required/i);

    // Valid triage -> under_review
    fireEvent.change(screen.getByLabelText(/triage decision/i), {
      target: { value: 'under_review' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply triage/i }));
    await waitFor(() => {
      expect(triageSpy).toHaveBeenCalledTimes(1);
    });

    // Assign department -> assigned (exposes Resolve panel)
    fireEvent.change(screen.getByLabelText(/target active department/i), {
      target: { value: DEPT_ID },
    });
    fireEvent.click(screen.getByRole('button', { name: /assign department/i }));
    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: /resolve issue/i })).toBeInTheDocument();
    });

    // Self-duplicate prevented locally
    fireEvent.change(screen.getByLabelText(/original issue uuid/i), {
      target: { value: ISSUE_ID },
    });
    fireEvent.change(screen.getByLabelText(/duplicate reason/i), {
      target: { value: 'Same issue test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /mark duplicate/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/cannot be marked as a duplicate of itself/i);

    // Bad proof extension rejected locally
    const badFile = new File(['bad'], 'proof.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText(/resolution proof image/i), {
      target: { files: [badFile] },
    });
    await waitFor(() => {
      expect(screen.getByText(/unsupported file extension/i)).toBeInTheDocument();
    });

    // Valid PNG proof hits 409 error first, then succeeds cleanly on retry
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const validProof = new File([pngBytes], 'fixed.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/resolution proof image/i), {
      target: { files: [validProof] },
    });
    await waitFor(() => {
      expect(screen.getByText(/selected: fixed\.png/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/resolution note/i), {
      target: { value: 'Replaced burst pipe and restored pressure.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /resolve issue/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Conflicting update (409).');
    });

    fireEvent.click(screen.getByRole('button', { name: /resolve issue/i }));
    await waitFor(() => {
      expect(resolveSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByAltText('Department resolution proof photo')).toHaveAttribute(
        'src',
        'blob:oa-media',
      );
    });
    unmount();

    // 404 detail fetch renders clean error view
    const missingView = render(
      <MemoryRouter initialEntries={['/admin/org/issues/missing-uuid']}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Issue was not found.');
    });
    missingView.unmount();

    // Duplicate audit history rendering check when detail loads as duplicate
    vi.spyOn(adminIssueService, 'getAdminIssue').mockResolvedValueOnce(submittedDetail);
    render(
      <MemoryRouter initialEntries={[`/admin/org/issues/${ISSUE_ID}`]}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/quick pick/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/quick pick/i), { target: { value: ORIG_ID } });
    fireEvent.change(screen.getByLabelText(/duplicate reason/i), {
      target: { value: 'Same pipe burst near Block A.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /mark duplicate/i }));
    await waitFor(() => {
      expect(dupSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/duplicate audit history/i)).toBeInTheDocument();
      expect(screen.getByText(/marked duplicate/i)).toBeInTheDocument();
      expect(screen.getAllByText(/CP-2026-ORIG0001/).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('denies Department Admin access to /admin/org routes (403 Forbidden)', async () => {
    setStoredToken('dept-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeStaffProfile('department_admin', DEPT_ADMIN_PERMS, DEPT_ID, 'Water Works'),
    );

    render(
      <MemoryRouter initialEntries={[`/admin/org/issues/${ISSUE_ID}`]}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
    });
  });

  it('syncs triageAction to rejected when issue status is under_review', async () => {
    setStoredToken('mod-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeStaffProfile('moderator', MODERATOR_PERMS),
    );
    vi.spyOn(adminIssueService, 'listScopedOrgDepartments').mockResolvedValue([]);
    vi.spyOn(adminIssueService, 'listAdminIssues').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 50,
    });

    const underReviewDetail = {
      ...ASSIGNED_DETAIL,
      status: 'under_review',
      department_id: null,
      department_name: null,
    };
    const rejectedDetail = {
      ...underReviewDetail,
      status: 'rejected',
    };
    vi.spyOn(adminIssueService, 'getAdminIssue').mockResolvedValue(underReviewDetail);
    const triageSpy = vi
      .spyOn(adminIssueService, 'triageAdminIssue')
      .mockResolvedValue(rejectedDetail);

    render(
      <MemoryRouter initialEntries={[`/admin/moderator/issues/${ISSUE_ID}`]}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/triage decision/i)).toHaveValue('rejected');
    });

    fireEvent.change(screen.getByPlaceholderText(/explain triage decision/i), {
      target: { value: 'Outside municipal jurisdiction.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply triage/i }));

    await waitFor(() => {
      expect(triageSpy).toHaveBeenCalledWith(ISSUE_ID, {
        action: 'rejected',
        note: 'Outside municipal jurisdiction.',
      });
    });
  });
});
