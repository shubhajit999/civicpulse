import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import L from 'leaflet';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { SecureImage } from '../components/media/SecureImage.jsx';
import { CitizenDashboardPage } from '../pages/citizen/CitizenDashboardPage.jsx';
import { CitizenIssueDetailPage } from '../pages/citizen/CitizenIssueDetailPage.jsx';
import { ReportIssuePage } from '../pages/citizen/ReportIssuePage.jsx';
import { apiClient, setStoredToken } from '../services/apiClient.js';
import * as authService from '../services/authService.js';
import * as citizenService from '../services/citizenService.js';
import * as publicService from '../services/publicService.js';

const leafletMocks = vi.hoisted(() => {
  const remove = vi.fn();
  const addTo = vi.fn().mockReturnThis();
  const on = vi.fn();
  const setView = vi.fn();
  const getZoom = vi.fn(() => 14);
  const setLatLng = vi.fn();
  const mapInstance = { setView, getZoom, on, remove };
  const markerInstance = { addTo, on, setLatLng, remove };
  return { remove, addTo, on, setView, getZoom, setLatLng, mapInstance, markerInstance };
});

vi.mock('leaflet', () => ({
  default: {
    map: vi.fn(() => leafletMocks.mapInstance),
    tileLayer: vi.fn(() => ({ addTo: leafletMocks.addTo })),
    marker: vi.fn(() => leafletMocks.markerInstance),
    divIcon: vi.fn((opts) => opts),
  },
}));

vi.mock('../services/authService.js', () => ({
  loginRequest: vi.fn(),
  registerCitizenRequest: vi.fn(),
  acceptInvitationRequest: vi.fn(),
  fetchCurrentUserRequest: vi.fn(),
}));

const ORG_A = {
  id: 'org-a-uuid',
  name: 'Alpha University',
  slug: 'alpha-univ',
  type: 'university',
  center_lat: 28.6139,
  center_lng: 77.209,
};

const CAT_ROADS = {
  id: 'cat-roads-uuid',
  organization_id: null,
  name: 'Roads & Infrastructure',
  is_other: false,
};

const CAT_OTHER = {
  id: 'cat-other-uuid',
  organization_id: null,
  name: 'Other',
  is_other: true,
};

const CITIZEN_PROFILE = {
  id: 'user-cit-1',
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

const SUMMARY_1 = {
  id: 'issue-1-uuid',
  tracking_code: 'CP-2026-A1B2C3D4',
  organization_id: 'org-a-uuid',
  organization_name: 'Alpha University',
  category_id: 'cat-roads-uuid',
  category_name: 'Roads & Infrastructure',
  custom_category_label: null,
  department_name: 'Civil Works',
  title: 'Collapsed drain cover',
  status: 'resolved',
  has_photo: true,
  has_resolution_proof: true,
  created_at: '2026-11-29T10:00:00Z',
  updated_at: '2026-11-30T11:00:00Z',
  resolved_at: '2026-11-30T11:00:00Z',
};

const RESOLVED_DETAIL = {
  ...SUMMARY_1,
  description: 'Metal grate near main gate is cracked and hazardous.',
  latitude: 28.6142,
  longitude: 77.2093,
  location_label: 'North Gate Walkway',
  resolution_note: 'Installed reinforced steel grate.',
  status_history: [
    { old_status: null, new_status: 'submitted', note: 'Issue submitted.', created_at: '2026-11-29T10:00:00Z' },
    { old_status: 'submitted', new_status: 'resolved', note: 'Installed reinforced steel grate.', created_at: '2026-11-30T11:00:00Z' },
  ],
  duplicate_of_progress: null,
  feedback: null,
  reopen_requests: [],
};

describe('Phase 5 Step 3 Citizen Service, Media, Reporting & Tracking', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('citizenService builds exact multipart FormData and calls expected endpoints', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: RESOLVED_DETAIL });
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: {} });
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: {} });

    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'photo.jpg', {
      type: 'image/jpeg',
    });

    await citizenService.createCitizenIssue({
      organization_id: 'org-a-uuid',
      category_id: 'cat-other-uuid',
      custom_category_label: 'Cycle Rack',
      title: 'Damaged rack',
      description: 'Rack welds are broken outside library.',
      latitude: 28.6139,
      longitude: 77.209,
      location_label: 'Main Library',
      photo,
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    const [url, sentBody] = postSpy.mock.calls[0];
    expect(url).toBe('/citizen/issues');
    expect(sentBody).toBeInstanceOf(FormData);
    expect(sentBody.get('organization_id')).toBe('org-a-uuid');
    expect(sentBody.get('category_id')).toBe('cat-other-uuid');
    expect(sentBody.get('custom_category_label')).toBe('Cycle Rack');
    expect(sentBody.get('title')).toBe('Damaged rack');
    expect(sentBody.get('latitude')).toBe('28.6139');
    expect(sentBody.get('location_label')).toBe('Main Library');
    expect(sentBody.get('photo')).toBe(photo);

    await citizenService.listMyIssues({ organization_id: 'org-a-uuid', status: '', page: 2, page_size: 20 });
    expect(getSpy).toHaveBeenCalledWith('/citizen/issues', {
      params: { organization_id: 'org-a-uuid', page: 2, page_size: 20 },
    });

    await citizenService.fetchMyIssueMediaBlob('issue-1-uuid', 'resolution_proof');
    expect(getSpy).toHaveBeenCalledWith('/citizen/issues/issue-1-uuid/resolution-proof', {
      responseType: 'blob',
    });

    await citizenService.upsertIssueFeedback('issue-1-uuid', {
      rating: 5,
      is_satisfied: true,
      feedback_text: 'Quick repair!',
    });
    expect(putSpy).toHaveBeenCalledWith('/citizen/issues/issue-1-uuid/feedback', {
      rating: 5,
      is_satisfied: true,
      feedback_text: 'Quick repair!',
    });

    await citizenService.requestIssueReopen('issue-1-uuid', {
      reason: 'Grate became loose again after heavy truck passed.',
    });
    expect(postSpy).toHaveBeenLastCalledWith('/citizen/issues/issue-1-uuid/reopen', {
      reason: 'Grate became loose again after heavy truck passed.',
    });
  });

  it('SecureImage loads Blob via URL.createObjectURL, handles 404, and revokes URL on unmount', async () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url-123');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const loader = vi.fn().mockResolvedValue(new Blob(['img'], { type: 'image/png' }));
    const { unmount } = render(
      <SecureImage fetchBlob={loader} enabled deps={['id-1']} alt="Private Evidence" />,
    );

    await waitFor(() => {
      const img = screen.getByAltText('Private Evidence');
      expect(img).toHaveAttribute('src', 'blob:mock-url-123');
    });
    expect(createUrlSpy).toHaveBeenCalledTimes(1);

    unmount();
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-url-123');

    // HTTP 404 renders missingText gracefully instead of error crash
    const missingLoader = vi.fn().mockRejectedValue({ response: { status: 404 } });
    render(
      <SecureImage
        fetchBlob={missingLoader}
        enabled
        deps={['id-missing']}
        alt="Missing"
        missingText="Photo not available."
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Photo not available.')).toBeInTheDocument();
    });
  });

  it('CitizenDashboardPage supports pagination, org/status filters, and retry on error', async () => {
    vi.spyOn(publicService, 'listPublicOrganizations').mockResolvedValue([ORG_A]);
    const listSpy = vi
      .spyOn(citizenService, 'listMyIssues')
      .mockResolvedValueOnce({ items: [SUMMARY_1], total: 25, page: 1, page_size: 20 })
      .mockResolvedValueOnce({ items: [], total: 25, page: 2, page_size: 20 })
      .mockRejectedValueOnce({ userMessage: 'Network glitch loading own issues.' })
      .mockResolvedValueOnce({ items: [SUMMARY_1], total: 1, page: 1, page_size: 20 });

    authService.fetchCurrentUserRequest.mockResolvedValue(CITIZEN_PROFILE);
    setStoredToken('cit-jwt');

    render(
      <MemoryRouter initialEntries={['/citizen']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-A1B2C3D4')).toBeInTheDocument();
    });
    expect(screen.getAllByRole('link', { name: /^report issue$/i }).length).toBeGreaterThanOrEqual(
      1,
    );

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenNthCalledWith(2, {
        organization_id: undefined,
        status: undefined,
        page: 2,
        page_size: 20,
      });
    });

    fireEvent.change(screen.getByLabelText(/^status$/i), { target: { value: 'resolved' } });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Network glitch loading own issues.');
    });

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText('Collapsed drain cover')).toBeInTheDocument();
    });
  });

  it('ReportIssuePage enforces org->category dependency, custom label on Other, validation, location, and submission', async () => {
    vi.spyOn(publicService, 'listPublicOrganizations').mockResolvedValue([ORG_A]);
    const catSpy = vi
      .spyOn(publicService, 'listPublicOrgCategories')
      .mockResolvedValue([CAT_ROADS, CAT_OTHER]);
    const createSpy = vi
      .spyOn(citizenService, 'createCitizenIssue')
      .mockResolvedValue(RESOLVED_DETAIL);

    render(
      <MemoryRouter initialEntries={['/citizen/issues/new']}>
        <Routes>
          <Route path="/citizen/issues/new" element={<ReportIssuePage />} />
          <Route path="/citizen/issues/:issueId" element={<div>Issue Created View</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('option', { name: /alpha university/i })).toBeInTheDocument();
    });
    expect(L.map).toHaveBeenCalledTimes(1);

    // Category disabled until org selected
    expect(screen.getByLabelText(/^category$/i)).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^organization$/i), {
      target: { value: 'org-a-uuid' },
    });

    await waitFor(() => {
      expect(catSpy).toHaveBeenCalledWith('org-a-uuid');
      expect(screen.getByRole('option', { name: 'Other' })).toBeInTheDocument();
    });
    // Initialized lat/lng to org center
    expect(screen.getByLabelText(/latitude/i)).toHaveValue(28.6139);
    expect(screen.getByLabelText(/longitude/i)).toHaveValue(77.209);

    // Custom category label hidden for non-Other, shown for Other
    fireEvent.change(screen.getByLabelText(/^category$/i), {
      target: { value: 'cat-roads-uuid' },
    });
    expect(screen.queryByLabelText(/custom category label/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^category$/i), {
      target: { value: 'cat-other-uuid' },
    });
    expect(screen.getByLabelText(/custom category label/i)).toBeInTheDocument();

    // Invalid photo extension rejected after validation check
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText(/evidence photo/i), { target: { files: [badFile] } });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/unsupported file extension/i);
    });

    // Clear bad file via Clear Photo button, validate short title rejected, invalid coordinates rejected
    fireEvent.click(screen.getByRole('button', { name: /clear photo/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^title/i), { target: { value: 'Hi' } });
    fireEvent.click(screen.getByRole('button', { name: /submit issue report/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/between 3 and 200 characters/i);

    fireEvent.change(screen.getByLabelText(/^title/i), { target: { value: 'Damaged bike shed' } });
    fireEvent.change(screen.getByLabelText(/^description/i), {
      target: { value: 'Roof sheets are loose and leaking near block C.' },
    });
    fireEvent.change(screen.getByLabelText(/latitude/i), { target: { value: '95' } });
    fireEvent.click(screen.getByRole('button', { name: /submit issue report/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid coordinates/i);

    // Fix coordinates and upload valid PNG
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const validPng = new File([pngBytes], 'shed.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/evidence photo/i), { target: { files: [validPng] } });
    await waitFor(() => {
      expect(screen.getByText(/selected: shed\.png/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/latitude/i), { target: { value: '28.6145' } });
    fireEvent.change(screen.getByLabelText(/custom category label/i), {
      target: { value: 'Cycle Shed' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit issue report/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Issue Created View')).toBeInTheDocument();
    });
  });

  it('CitizenIssueDetailPage renders timeline, duplicate progress, feedback upsert, and reopen rules', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:detail-img');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(citizenService, 'fetchMyIssueMediaBlob').mockResolvedValue(
      new Blob(['img'], { type: 'image/png' }),
    );
    const feedbackSpy = vi.spyOn(citizenService, 'upsertIssueFeedback').mockResolvedValue({
      id: 'fb-1',
      issue_id: 'issue-1-uuid',
      rating: 4,
      is_satisfied: true,
      feedback_text: 'Good work overall.',
      created_at: '2026-11-30T12:00:00Z',
      updated_at: '2026-11-30T12:00:00Z',
    });
    const reopenSpy = vi
      .spyOn(citizenService, 'requestIssueReopen')
      .mockResolvedValue({
        id: 'reopen-2',
        issue_id: 'issue-1-uuid',
        reason: 'Drain grate still wobbles heavily.',
        review_status: 'pending',
        review_note: null,
        created_at: '2026-11-30T12:15:00Z',
        reviewed_at: null,
      });

    // Resolved issue with a previously rejected reopen request allows a new reopen request
    const detailWithRejectedReopen = {
      ...RESOLVED_DETAIL,
      reopen_requests: [
        {
          id: 'reopen-1',
          issue_id: 'issue-1-uuid',
          reason: 'Old rejected request text.',
          review_status: 'rejected',
          review_note: 'Need clearer justification.',
          created_at: '2026-11-30T11:30:00Z',
          reviewed_at: '2026-11-30T11:45:00Z',
        },
      ],
    };

    vi.spyOn(citizenService, 'getMyIssue').mockResolvedValueOnce(detailWithRejectedReopen);

    authService.fetchCurrentUserRequest.mockResolvedValue(CITIZEN_PROFILE);
    setStoredToken('cit-jwt');

    const { container } = render(
      <MemoryRouter initialEntries={['/citizen/issues/issue-1-uuid']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CP-2026-A1B2C3D4')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Installed reinforced steel grate.').length).toBe(2);
    expect(screen.getByText(/need clearer justification/i)).toBeInTheDocument();
    // Internal database UUIDs must not render in visible detail text
    expect(container.textContent).not.toContain('issue-1-uuid');

    // Submit feedback
    fireEvent.change(screen.getByLabelText(/rating/i), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/comments/i), {
      target: { value: 'Good work overall.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit feedback/i }));
    await waitFor(() => {
      expect(feedbackSpy).toHaveBeenCalledWith('issue-1-uuid', {
        rating: 4,
        is_satisfied: true,
        feedback_text: 'Good work overall.',
      });
      expect(screen.getByText('Resolution feedback saved.')).toBeInTheDocument();
    });

    // Submit new reopen request -> transitions UI to pending notice & hides form
    fireEvent.change(screen.getByLabelText(/request reopen/i), {
      target: { value: 'Drain grate still wobbles heavily.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /request reopen/i }));
    await waitFor(() => {
      expect(reopenSpy).toHaveBeenCalled();
      expect(
        screen.getByText(/pending reopen request is currently awaiting review/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByLabelText(/request reopen/i)).not.toBeInTheDocument();

    // Duplicate issue detail shows anonymized duplicate_of_progress and hides feedback/reopen
    vi.spyOn(citizenService, 'getMyIssue').mockResolvedValueOnce({
      ...RESOLVED_DETAIL,
      status: 'duplicate',
      resolution_note: null,
      has_resolution_proof: false,
      duplicate_of_progress: {
        tracking_code: 'CP-2026-ORIG9999',
        organization_name: 'Alpha University',
        category_name: 'Roads & Infrastructure',
        department_name: 'Civil Works',
        status: 'in_progress',
        updated_at: '2026-11-30T12:00:00Z',
        resolved_at: null,
        status_milestones: [
          {
            old_status: 'submitted',
            new_status: 'in_progress',
            note: null,
            created_at: '2026-11-30T12:00:00Z',
          },
        ],
      },
    });

    render(
      <MemoryRouter initialEntries={['/citizen/issues/issue-dup-uuid']}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText('CP-2026-ORIG9999')).toBeInTheDocument();
    });
  });

  it('denies /citizen/issues/new when citizen lacks issue:create permission', async () => {
    setStoredToken('restricted-cit');
    authService.fetchCurrentUserRequest.mockResolvedValueOnce({
      ...CITIZEN_PROFILE,
      memberships: [
        {
          ...CITIZEN_PROFILE.memberships[0],
          permissions: ['issue:view_own'], // lacks issue:create
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/citizen/issues/new']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/403 forbidden/i)).toBeInTheDocument();
    });
  });
});
