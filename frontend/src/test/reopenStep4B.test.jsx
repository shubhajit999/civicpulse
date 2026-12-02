import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { apiClient, setStoredToken } from '../services/apiClient.js';
import * as adminIssueService from '../services/adminIssueService.js';
import * as authService from '../services/authService.js';
import * as reopenService from '../services/reopenModerationService.js';

vi.mock('../services/authService.js', () => ({
  loginRequest: vi.fn(),
  registerCitizenRequest: vi.fn(),
  acceptInvitationRequest: vi.fn(),
  fetchCurrentUserRequest: vi.fn(),
}));

const ORG_ID = 'org-alpha-uuid';
const ISSUE_ID = 'issue-res-100';
const REOPEN_ID_1 = 'reopen-req-1';
const REOPEN_ID_2 = 'reopen-req-2';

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
        scope: deptId ? 'department' : role === 'citizen' || role === 'platform_super_admin' ? 'platform' : 'organization',
        organization_id: role === 'citizen' || role === 'platform_super_admin' ? null : ORG_ID,
        organization_name: role === 'citizen' || role === 'platform_super_admin' ? null : 'Alpha University',
        department_id: deptId,
        department_name: deptId ? 'Water Works' : null,
        is_active: true,
        permissions,
      },
    ],
  };
}

const PENDING_REQ_1 = {
  id: REOPEN_ID_1,
  issue_id: ISSUE_ID,
  issue_tracking_code: 'CP-2026-REOP0001',
  organization_id: ORG_ID,
  requested_by_id: 'cit-1',
  reason: 'Water leak started dripping again after 2 days.',
  review_status: 'pending',
  reviewed_by_id: null,
  review_note: null,
  created_at: '2026-11-30T09:00:00Z',
  reviewed_at: null,
};

const APPROVED_REQ_1 = {
  ...PENDING_REQ_1,
  review_status: 'approved',
  reviewed_by_id: 'user-moderator',
  review_note: 'Reopened for Water Works inspection.',
  reviewed_at: '2026-11-30T10:30:00Z',
};

const REJECTED_REQ_2 = {
  id: REOPEN_ID_2,
  issue_id: 'issue-res-200',
  issue_tracking_code: 'CP-2026-REOP0002',
  organization_id: ORG_ID,
  requested_by_id: 'cit-2',
  reason: 'Requesting reopen without new symptoms.',
  review_status: 'rejected',
  reviewed_by_id: 'user-organization_admin',
  review_note: 'Confirmed fixed during post-resolution check.',
  created_at: '2026-11-29T08:00:00Z',
  reviewed_at: '2026-11-29T12:00:00Z',
};

const RESOLVED_ISSUE_DETAIL = {
  id: ISSUE_ID,
  tracking_code: 'CP-2026-REOP0001',
  organization_id: ORG_ID,
  organization_name: 'Alpha University',
  category_id: 'cat-1',
  category_name: 'Water & Drainage',
  custom_category_label: null,
  department_id: 'dept-1',
  department_name: 'Water Works',
  duplicate_of_id: null,
  title: 'Leaking pipe joint in Block B',
  description: 'Pipe joint dripping continuously.',
  status: 'resolved',
  has_photo: false,
  has_resolution_proof: false,
  latitude: 28.6139,
  longitude: 77.209,
  location_label: 'Block B',
  reporter_name: 'Citizen One',
  reporter_email: 'cit1@example.com',
  reporter_phone: '9876500001',
  resolution_note: 'Tightened seal and wrapped tape.',
  created_at: '2026-11-28T09:00:00Z',
  updated_at: '2026-11-29T09:00:00Z',
  resolved_at: '2026-11-29T09:00:00Z',
  status_history: [],
  duplicate_history: [],
  feedback: null,
  reopen_requests: [PENDING_REQ_1],
};

describe('Phase 5 Step 4B Reopen Request Moderation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('reopenModerationService calls exact GET and POST endpoints and trims payloads', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: {} });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });

    await reopenService.listReopenRequests({
      organization_id: ORG_ID,
      review_status: 'pending',
      page: 2,
      page_size: 20,
    });
    expect(getSpy).toHaveBeenCalledWith('/admin/reopen-requests', {
      params: {
        organization_id: ORG_ID,
        review_status: 'pending',
        page: 2,
        page_size: 20,
      },
    });

    await reopenService.reviewReopenRequest(REOPEN_ID_1, {
      decision: 'rejected',
      review_note: '  Already verified complete.  ',
    });
    expect(postSpy).toHaveBeenCalledWith(`/admin/reopen-requests/${REOPEN_ID_1}/review`, {
      decision: 'rejected',
      review_note: 'Already verified complete.',
    });
  });

  it('denies Department Admin, Citizen, Platform Super Admin, and users missing issue:review_reopen', async () => {
    const cases = [
      makeProfile('department_admin', ['issue:view_dept', 'issue:update_status', 'issue:resolve'], 'dept-1'),
      makeProfile('citizen', ['issue:create', 'issue:view_own']),
      makeProfile('platform_super_admin', ['org:create', 'org:manage']),
      makeProfile('moderator', ['issue:view_org', 'issue:triage']), // missing issue:review_reopen
    ];

    for (const profile of cases) {
      window.sessionStorage.clear();
      setStoredToken(`tok-${profile.memberships[0].role}`);
      authService.fetchCurrentUserRequest.mockResolvedValueOnce(profile);

      const view = render(
        <MemoryRouter initialEntries={['/admin/reopen-requests']}>
          <App />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
      });
      view.unmount();
    }

    // Department Admin queue page also must NOT display Reopen Requests navigation link
    setStoredToken('tok-da-nav');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce(
      makeProfile('department_admin', ['issue:view_dept'], 'dept-1'),
    );
    vi.spyOn(adminIssueService, 'listAdminIssues').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    });
    vi.spyOn(adminIssueService, 'getScopedDepartment').mockResolvedValue({
      id: 'dept-1',
      name: 'Water Works',
    });
    render(
      <MemoryRouter initialEntries={['/admin/department']}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: /department assigned queue/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: /reopen requests/i })).not.toBeInTheDocument();
  });

  it('allows Organization Admin queue access, supports filtering, pagination, approval, and refreshes issue summary', async () => {
    setStoredToken('oa-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeProfile('organization_admin', ['issue:view_org', 'issue:review_reopen']),
    );

    const listSpy = vi
      .spyOn(reopenService, 'listReopenRequests')
      .mockResolvedValueOnce({ items: [PENDING_REQ_1], total: 25, page: 1, page_size: 20 })
      .mockResolvedValueOnce({ items: [REJECTED_REQ_2], total: 25, page: 2, page_size: 20 })
      .mockResolvedValueOnce({ items: [PENDING_REQ_1], total: 1, page: 1, page_size: 20 })
      .mockResolvedValueOnce({ items: [APPROVED_REQ_1], total: 1, page: 1, page_size: 20 });

    const issueDetailSpy = vi
      .spyOn(adminIssueService, 'getAdminIssue')
      .mockResolvedValueOnce(RESOLVED_ISSUE_DETAIL)
      .mockResolvedValueOnce({ ...RESOLVED_ISSUE_DETAIL, status: 'under_review' });

    const reviewSpy = vi
      .spyOn(reopenService, 'reviewReopenRequest')
      .mockResolvedValueOnce(APPROVED_REQ_1);

    render(
      <MemoryRouter initialEntries={['/admin/reopen-requests']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-REOP0001')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /reopen requests/i })).toBeInTheDocument();

    // Pagination page 2
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenNthCalledWith(2, {
        organization_id: ORG_ID,
        review_status: undefined,
        page: 2,
        page_size: 20,
      });
    });

    // Filter to pending
    fireEvent.change(screen.getByLabelText(/review status/i), { target: { value: 'pending' } });
    await waitFor(() => {
      expect(listSpy).toHaveBeenNthCalledWith(3, {
        organization_id: ORG_ID,
        review_status: 'pending',
        page: 1,
        page_size: 20,
      });
    });

    // Preview linked issue details before approving
    fireEvent.click(screen.getByRole('button', { name: /preview issue summary/i }));
    await waitFor(() => {
      expect(screen.getByText('Leaking pipe joint in Block B')).toBeInTheDocument();
    });

    // Approve reopen request -> refreshes queue AND expanded issue summary
    fireEvent.change(screen.getByLabelText(/review note/i), {
      target: { value: 'Reopened for Water Works inspection.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /approve reopen request/i }));

    await waitFor(() => {
      expect(reviewSpy).toHaveBeenCalledWith(REOPEN_ID_1, {
        decision: 'approved',
        review_note: 'Reopened for Water Works inspection.',
      });
      expect(
        screen.getByText(/reopen request for CP-2026-REOP0001 was approved/i),
      ).toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledTimes(4);
    expect(issueDetailSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Under Review')).toBeInTheDocument();
  });

  it('allows Moderator rejection with mandatory note, blocks empty rejection note, and handles 409 conflict', async () => {
    setStoredToken('mod-jwt');
    authService.fetchCurrentUserRequest.mockResolvedValue(
      makeProfile('moderator', ['issue:view_org', 'issue:triage', 'issue:review_reopen']),
    );

    const listSpy = vi
      .spyOn(reopenService, 'listReopenRequests')
      .mockResolvedValueOnce({ items: [PENDING_REQ_1], total: 1, page: 1, page_size: 20 })
      .mockResolvedValueOnce({
        items: [{ ...PENDING_REQ_1, review_status: 'rejected', review_note: 'Already reviewed.' }],
        total: 1,
        page: 1,
        page_size: 20,
      })
      .mockResolvedValueOnce({
        items: [{ ...PENDING_REQ_1, review_status: 'rejected', review_note: 'Verified resolved.' }],
        total: 1,
        page: 1,
        page_size: 20,
      });

    const reviewSpy = vi
      .spyOn(reopenService, 'reviewReopenRequest')
      .mockRejectedValueOnce({
        userMessage: 'Reopen request has already been reviewed.',
        response: { status: 409 },
      });

    const view = render(
      <MemoryRouter initialEntries={['/admin/reopen-requests']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-REOP0001')).toBeInTheDocument();
    });

    // Reject without note is blocked client-side before API call
    fireEvent.change(screen.getByLabelText(/moderation decision/i), {
      target: { value: 'rejected' },
    });
    fireEvent.click(screen.getByRole('button', { name: /reject reopen request/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /review_note is required when rejecting/i,
    );
    expect(reviewSpy).not.toHaveBeenCalled();

    // Provide rejection note -> hits 409 Conflict -> shows error and refreshes queue
    fireEvent.change(screen.getByLabelText(/review note/i), {
      target: { value: 'Verified fixed with maintenance log.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /reject reopen request/i }));
    await waitFor(() => {
      expect(reviewSpy).toHaveBeenCalledTimes(1);
      expect(listSpy).toHaveBeenCalledTimes(2);
    });
    view.unmount();

    // Inline reopen rejection inside StaffIssueDetailPage refreshes detail state cleanly
    vi.spyOn(adminIssueService, 'getAdminIssue')
      .mockResolvedValueOnce(RESOLVED_ISSUE_DETAIL)
      .mockResolvedValueOnce({
        ...RESOLVED_ISSUE_DETAIL,
        reopen_requests: [
          {
            ...PENDING_REQ_1,
            review_status: 'rejected',
            review_note: 'Verified dry pipe in follow-up.',
          },
        ],
      });
    vi.spyOn(adminIssueService, 'listAdminIssues').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 50,
    });
    reviewSpy.mockResolvedValueOnce({
      ...PENDING_REQ_1,
      review_status: 'rejected',
      review_note: 'Verified dry pipe in follow-up.',
    });

    render(
      <MemoryRouter initialEntries={[`/admin/moderator/issues/${ISSUE_ID}`]}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-REOP0001')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/moderation decision/i), {
      target: { value: 'rejected' },
    });
    fireEvent.change(screen.getByLabelText(/review note/i), {
      target: { value: 'Verified dry pipe in follow-up.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /reject reopen request/i }));

    await waitFor(() => {
      expect(screen.getByText(/reopen request rejected\. refreshing issue details\./i)).toBeInTheDocument();
      expect(screen.getByText(/verified dry pipe in follow-up/i)).toBeInTheDocument();
    });
  });
});
