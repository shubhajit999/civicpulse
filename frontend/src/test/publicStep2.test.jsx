import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import L from 'leaflet';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PublicIssueMap,
  groupPublicIssuesByCell,
  isValidCoordinate,
} from '../components/map/PublicIssueMap.jsx';
import { ProtectedRoute } from '../components/auth/ProtectedRoute.jsx';
import { PublicStatsSection } from '../components/public/PublicStatsSection.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { LoginPage } from '../pages/auth/LoginPage.jsx';
import { LandingPage } from '../pages/public/LandingPage.jsx';
import { PublicMapPage } from '../pages/public/PublicMapPage.jsx';
import { apiClient } from '../services/apiClient.js';
import * as publicService from '../services/publicService.js';

const leafletMocks = vi.hoisted(() => {
  const remove = vi.fn();
  const clearLayers = vi.fn();
  const addTo = vi.fn().mockReturnThis();
  const bindPopup = vi.fn().mockReturnThis();
  const setView = vi.fn();
  const fitBounds = vi.fn();
  const mapInstance = { setView, fitBounds, remove };
  const layerGroupInstance = { clearLayers, addTo };
  const circleMarkerInstance = { bindPopup, addTo };

  return {
    remove,
    clearLayers,
    addTo,
    bindPopup,
    setView,
    fitBounds,
    mapInstance,
    layerGroupInstance,
    circleMarkerInstance,
  };
});

vi.mock('leaflet', () => ({
  default: {
    map: vi.fn(() => leafletMocks.mapInstance),
    tileLayer: vi.fn(() => ({ addTo: leafletMocks.addTo })),
    layerGroup: vi.fn(() => leafletMocks.layerGroupInstance),
    circleMarker: vi.fn(() => leafletMocks.circleMarkerInstance),
    latLngBounds: vi.fn((pts) => ({ pts })),
  },
}));

const ORG_A = {
  id: 'org-a-uuid',
  name: 'Alpha University',
  slug: 'alpha-university',
  type: 'university',
  center_lat: 28.6139,
  center_lng: 77.209,
};

const ORG_B = {
  id: 'org-b-uuid',
  name: 'Beta Municipality',
  slug: 'beta-municipality',
  type: 'municipality',
  center_lat: 19.076,
  center_lng: 72.8777,
};

const CAT_ROADS = {
  id: 'cat-roads-uuid',
  organization_id: null,
  name: 'Roads & Infrastructure',
  is_other: false,
};

const CAT_SHUTTLE = {
  id: 'cat-shuttle-uuid',
  organization_id: 'org-a-uuid',
  name: 'Campus Shuttle',
  is_other: false,
};

const ISSUE_ITEM_1 = {
  organization_id: 'org-a-uuid',
  organization_name: 'Alpha University',
  organization_type: 'university',
  category_name: 'Roads & Infrastructure',
  status: 'under_review',
  approx_latitude: 28.614,
  approx_longitude: 77.209,
  created_date: '2026-11-30',
  resolved_date: null,
};

const ISSUE_ITEM_2 = {
  organization_id: 'org-a-uuid',
  organization_name: 'Alpha University',
  organization_type: 'university',
  category_name: 'Other',
  status: 'resolved',
  approx_latitude: 28.614,
  approx_longitude: 77.209,
  created_date: '2026-11-29',
  resolved_date: '2026-11-30',
};

const ISSUE_ITEM_3 = {
  organization_id: 'org-b-uuid',
  organization_name: 'Beta Municipality',
  organization_type: 'municipality',
  category_name: 'Roads & Infrastructure',
  status: 'submitted',
  approx_latitude: 19.076,
  approx_longitude: 72.878,
  created_date: '2026-11-28',
  resolved_date: null,
};

describe('Phase 5 Step 2 Public Service, Stats, Map & Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('publicService sends exact endpoints and strips empty query params', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });

    await publicService.listPublicOrganizations({ org_type: 'college', page: 2, page_size: 25 });
    expect(getSpy).toHaveBeenCalledWith('/public/organizations', {
      params: { org_type: 'college', page: 2, page_size: 25 },
    });

    await publicService.listPublicCategories();
    expect(getSpy).toHaveBeenCalledWith('/public/categories');

    await publicService.listPublicOrgCategories('org-a-uuid');
    expect(getSpy).toHaveBeenCalledWith('/public/organizations/org-a-uuid/categories');

    await publicService.listPublicIssues({
      organization_id: 'org-a-uuid',
      category_id: '',
      status: 'under_review',
      page: 1,
      page_size: 20,
    });
    expect(getSpy).toHaveBeenCalledWith('/public/issues', {
      params: {
        organization_id: 'org-a-uuid',
        status: 'under_review',
        page: 1,
        page_size: 20,
      },
    });

    await publicService.getPublicStats({ organization_id: '' });
    expect(getSpy).toHaveBeenCalledWith('/public/stats', { params: {} });
  });

  it('renders suppressed total and bucket statistics without converting null to zero', () => {
    const suppressedStats = {
      total_issues: null,
      total_issues_suppressed: true,
      min_group_threshold: 3,
      by_status: [{ key: 'submitted', label: 'Submitted', count: null, is_suppressed: true }],
      by_category: [
        {
          key: 'cat-custom',
          label: 'Suppressed Custom Category',
          count: null,
          is_suppressed: true,
        },
        {
          key: 'cat-roads',
          label: 'Roads & Infrastructure',
          count: 4,
          is_suppressed: false,
        },
      ],
      by_organization: [
        { key: 'org-a', label: 'Alpha University', count: null, is_suppressed: true },
      ],
    };

    render(<PublicStatsSection stats={suppressedStats} selectedOrgName="Alpha University" />);

    expect(screen.getByTestId('total-issues-suppressed')).toHaveTextContent('Suppressed for privacy');
    expect(screen.queryByTestId('total-issues-count')).not.toBeInTheDocument();
    expect(screen.getAllByText('Suppressed for privacy').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText('Suppressed Custom Category')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('groups identical coordinate grid cells and skips invalid coordinates', () => {
    expect(isValidCoordinate(28.614, 77.209)).toBe(true);
    expect(isValidCoordinate(95, 77.209)).toBe(false);
    expect(isValidCoordinate(NaN, 77.209)).toBe(false);
    expect(isValidCoordinate(null, 77.209)).toBe(false);

    const invalidItem = { ...ISSUE_ITEM_1, approx_latitude: 120.5, approx_longitude: null };
    const { grouped, skippedInvalidCount } = groupPublicIssuesByCell([
      ISSUE_ITEM_1,
      ISSUE_ITEM_2,
      ISSUE_ITEM_3,
      invalidItem,
    ]);

    expect(skippedInvalidCount).toBe(1);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].count).toBe(2);
    expect(grouped[0].approx_latitude).toBe(28.614);
    expect(grouped[1].count).toBe(1);
  });

  it('initializes Leaflet map once, creates grouped markers, cleans up on unmount, and handles init failure', () => {
    const { unmount } = render(
      <PublicIssueMap items={[ISSUE_ITEM_1, ISSUE_ITEM_2, ISSUE_ITEM_3]} />,
    );

    expect(L.map).toHaveBeenCalledTimes(1);
    expect(L.circleMarker).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/2 map clusters/i)).toBeInTheDocument();

    unmount();
    expect(leafletMocks.remove).toHaveBeenCalledTimes(1);

    // Simulated Leaflet init error falls back safely without crashing
    L.map.mockImplementationOnce(() => {
      throw new Error('Canvas/WebGL unavailable');
    });
    render(<PublicIssueMap items={[ISSUE_ITEM_1]} />);
    expect(
      screen.getByText(/interactive map view is unavailable in this environment/i),
    ).toBeInTheDocument();
  });

  it('renders LandingPage with live org selector, stats, categories, zero PII, and error retry', async () => {
    const orgSpy = vi
      .spyOn(publicService, 'listPublicOrganizations')
      .mockResolvedValue([ORG_A, ORG_B]);
    const catSpy = vi
      .spyOn(publicService, 'listPublicOrgCategories')
      .mockResolvedValue([CAT_ROADS, CAT_SHUTTLE]);
    const statsSpy = vi.spyOn(publicService, 'getPublicStats').mockRejectedValueOnce({
      userMessage: 'Temporary stats error.',
    });
    statsSpy.mockResolvedValue({
      total_issues: 5,
      total_issues_suppressed: false,
      min_group_threshold: 3,
      by_status: [{ key: 'under_review', label: 'Under Review', count: 3, is_suppressed: false }],
      by_category: [],
      by_organization: [],
    });
    vi.spyOn(publicService, 'listPublicIssues').mockResolvedValue({
      items: [ISSUE_ITEM_1],
      total: 1,
      page: 1,
      page_size: 20,
    });

    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<LandingPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Temporary stats error.');
    });

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByTestId('total-issues-count')).toHaveTextContent('5');
    });

    // Zero PII / private fields rendered
    const text = container.textContent || '';
    expect(text).toContain('Alpha University');
    expect(text).toContain('28.614, 77.209');
    expect(text).not.toContain('CP-2026');
    expect(text).not.toContain('photo_path');

    // Selecting organization triggers org categories + scoped stats/issues
    fireEvent.change(screen.getByLabelText(/select organization/i), {
      target: { value: 'org-a-uuid' },
    });

    await waitFor(() => {
      expect(catSpy).toHaveBeenCalledWith('org-a-uuid');
      expect(screen.getByText('Campus Shuttle')).toBeInTheDocument();
    });
    expect(orgSpy).toHaveBeenCalled();
  });

  it('renders redesigned CivicPulse LandingPage hero, sections, footer links, and preserves auth-protected Report Issue routing', async () => {
    vi.spyOn(publicService, 'listPublicOrganizations').mockResolvedValue([ORG_A, ORG_B]);
    vi.spyOn(publicService, 'listPublicOrgCategories').mockResolvedValue([CAT_ROADS]);
    vi.spyOn(publicService, 'getPublicStats').mockResolvedValue({
      total_issues: 14,
      total_issues_suppressed: false,
      min_group_threshold: 3,
      by_status: [
        { key: 'in_progress', label: 'In Progress', count: 4, is_suppressed: false },
        { key: 'resolved', label: 'Resolved', count: 7, is_suppressed: false },
      ],
      by_category: [],
      by_organization: [],
    });
    vi.spyOn(publicService, 'listPublicIssues').mockResolvedValue({
      items: [ISSUE_ITEM_1],
      total: 1,
      page: 1,
      page_size: 20,
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/map" element={<div>Public Map Destination</div>} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<div>Register Destination</div>} />
            <Route path="/accept-invite" element={<div>Accept Invite Destination</div>} />
            <Route
              path="/citizen/issues/new"
              element={
                <ProtectedRoute allowedRoles={['citizen']} requiredPermissions={['issue:create']}>
                  <div>Protected Report Page</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /make your city better, one report at a time\./i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('figure', {
        name: /illustration of civicpulse mobile issue reporting interface/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: /how civicpulse works/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /common civic issue categories/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('total-issues-count')).toHaveTextContent('14');
    });
    expect(screen.getByText('Resolved Issues')).toBeInTheDocument();
    expect(screen.getByTestId('resolved-issues-count')).toHaveTextContent('7');
    expect(screen.getAllByText('In Progress').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('in-progress-issues-count')).toHaveTextContent('4');

    const reportLinks = screen.getAllByRole('link', { name: /report an issue/i });
    expect(reportLinks.length).toBeGreaterThanOrEqual(2);
    reportLinks.forEach((link) => {
      expect(link).toHaveAttribute('href', '/citizen/issues/new');
    });

    const exploreLinks = screen.getAllByRole('link', { name: /explore public issues/i });
    expect(exploreLinks.length).toBeGreaterThanOrEqual(2);
    exploreLinks.forEach((link) => {
      expect(link).toHaveAttribute('href', '/map');
    });

    expect(screen.getAllByRole('link', { name: /sign in/i })[0]).toHaveAttribute('href', '/login');
    expect(screen.getAllByRole('link', { name: /register as citizen/i })[0]).toHaveAttribute(
      'href',
      '/register',
    );
    expect(screen.getAllByRole('link', { name: /activate staff invite/i })[0]).toHaveAttribute(
      'href',
      '/accept-invite',
    );

    // Clicking Report an Issue while unauthenticated redirects to /login via ProtectedRoute
    fireEvent.click(reportLinks[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in to civicpulse/i })).toBeInTheDocument();
    });
  });

  it('supports PublicMapPage filters, pagination, empty state, and loading/error handling', async () => {
    vi.spyOn(publicService, 'listPublicOrganizations').mockResolvedValue([ORG_A, ORG_B]);
    vi.spyOn(publicService, 'listPublicCategories').mockResolvedValue([CAT_ROADS]);
    const catSpy = vi
      .spyOn(publicService, 'listPublicOrgCategories')
      .mockResolvedValue([CAT_ROADS, CAT_SHUTTLE]);

    const issuesSpy = vi
      .spyOn(publicService, 'listPublicIssues')
      .mockResolvedValueOnce({
        items: [ISSUE_ITEM_1, ISSUE_ITEM_3],
        total: 25,
        page: 1,
        page_size: 20,
      })
      .mockResolvedValueOnce({
        items: [ISSUE_ITEM_2],
        total: 25,
        page: 2,
        page_size: 20,
      })
      .mockResolvedValueOnce({
        items: [ISSUE_ITEM_1],
        total: 1,
        page: 1,
        page_size: 20,
      })
      .mockResolvedValueOnce({
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
      })
      .mockRejectedValueOnce({ userMessage: 'Failed to load public issues.' })
      .mockResolvedValueOnce({
        items: [ISSUE_ITEM_1],
        total: 1,
        page: 1,
        page_size: 20,
      });

    render(
      <MemoryRouter initialEntries={['/map']}>
        <PublicMapPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/loading anonymized public reports/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/displaying page 1 of 2/i)).toBeInTheDocument();
    });
    expect(issuesSpy).toHaveBeenNthCalledWith(1, {
      organization_id: undefined,
      category_id: undefined,
      status: undefined,
      page: 1,
      page_size: 20,
    });

    // Next page advances pagination
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => {
      expect(issuesSpy).toHaveBeenNthCalledWith(2, {
        organization_id: undefined,
        category_id: undefined,
        status: undefined,
        page: 2,
        page_size: 20,
      });
    });

    // Filtering by organization loads org categories & resets page to 1
    fireEvent.change(screen.getByLabelText(/^organization$/i), {
      target: { value: 'org-a-uuid' },
    });
    await waitFor(() => {
      expect(catSpy).toHaveBeenCalledWith('org-a-uuid');
      expect(issuesSpy).toHaveBeenNthCalledWith(3, {
        organization_id: 'org-a-uuid',
        category_id: undefined,
        status: undefined,
        page: 1,
        page_size: 20,
      });
    });

    // Filtering by category passes category_id
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Campus Shuttle' })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/^category$/i), {
      target: { value: 'cat-shuttle-uuid' },
    });
    await waitFor(() => {
      expect(issuesSpy).toHaveBeenNthCalledWith(4, {
        organization_id: 'org-a-uuid',
        category_id: 'cat-shuttle-uuid',
        status: undefined,
        page: 1,
        page_size: 20,
      });
    });

    // Filtering by status shows API error and supports retry
    fireEvent.change(screen.getByLabelText(/^status$/i), {
      target: { value: 'rejected' },
    });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to load public issues.');
    });

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText(/displaying page 1 of 1/i)).toBeInTheDocument();
    });
  });

  it('syncs PublicMapPage organization filter when URL query parameter changes after mount', async () => {
    vi.spyOn(publicService, 'listPublicOrganizations').mockResolvedValue([ORG_A, ORG_B]);
    vi.spyOn(publicService, 'listPublicCategories').mockResolvedValue([CAT_ROADS]);
    vi.spyOn(publicService, 'listPublicOrgCategories').mockResolvedValue([CAT_ROADS]);
    const issuesSpy = vi.spyOn(publicService, 'listPublicIssues').mockResolvedValue({
      items: [ISSUE_ITEM_1],
      total: 1,
      page: 1,
      page_size: 20,
    });

    const { Link } = await import('react-router-dom');

    render(
      <MemoryRouter initialEntries={['/map?organization_id=org-a-uuid']}>
        <AuthProvider>
          <Routes>
            <Route
              path="/map"
              element={
                <div>
                  <Link to="/map">Clear Org Query</Link>
                  <PublicMapPage />
                </div>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/^organization$/i)).toHaveValue('org-a-uuid');
    });

    fireEvent.click(screen.getByRole('link', { name: /clear org query/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/^organization$/i)).toHaveValue('');
      expect(issuesSpy).toHaveBeenLastCalledWith({
        organization_id: undefined,
        category_id: undefined,
        status: undefined,
        page: 1,
        page_size: 20,
      });
    });
  });

  it('shows empty organizations message only after loading succeeds and suppresses it during loading or API errors', async () => {
    let resolveOrgs;
    const deferredOrgs = new Promise((resolve) => {
      resolveOrgs = resolve;
    });

    vi.spyOn(publicService, 'listPublicOrganizations')
      .mockReturnValueOnce(deferredOrgs)
      .mockRejectedValueOnce({ userMessage: 'Failed to load organizations.' });
    vi.spyOn(publicService, 'listPublicCategories').mockResolvedValue([CAT_ROADS]);
    vi.spyOn(publicService, 'listPublicIssues').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/map']}>
        <PublicMapPage />
      </MemoryRouter>,
    );

    // Must not appear while organization loading is still pending
    expect(screen.queryByText('No active organizations available yet.')).not.toBeInTheDocument();

    resolveOrgs([]);

    await waitFor(() => {
      expect(screen.getByText('No active organizations available yet.')).toBeInTheDocument();
    });

    // Global categories remain usable even when no organizations exist
    expect(screen.getByLabelText(/^category$/i)).not.toBeDisabled();
    expect(screen.getByRole('option', { name: 'All global categories' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Roads & Infrastructure' })).toBeInTheDocument();

    unmount();

    // Must not show empty-state message when organization API fails
    render(
      <MemoryRouter initialEntries={['/map']}>
        <PublicMapPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to load organizations.');
    });
    expect(screen.queryByText('No active organizations available yet.')).not.toBeInTheDocument();
  });

  it('supports global category filtering, resets invalid org categories on switch, updates map & list, and handles category API failures', async () => {
    const CAT_WATER = {
      id: 'cat-water-uuid',
      organization_id: null,
      name: 'Water & Drainage',
      is_other: false,
    };

    vi.spyOn(publicService, 'listPublicOrganizations').mockResolvedValue([ORG_A, ORG_B]);
    const globalCatSpy = vi
      .spyOn(publicService, 'listPublicCategories')
      .mockResolvedValue([CAT_ROADS, CAT_WATER]);
    const orgCatSpy = vi
      .spyOn(publicService, 'listPublicOrgCategories')
      .mockImplementation(async (orgId) => {
        if (orgId === 'org-a-uuid') {
          return [CAT_ROADS, CAT_SHUTTLE];
        }
        if (orgId === 'org-b-uuid') {
          throw { userMessage: 'Unable to load org B categories.' };
        }
        return [CAT_ROADS];
      });

    const issuesSpy = vi
      .spyOn(publicService, 'listPublicIssues')
      .mockImplementation(async ({ organization_id, category_id, status }) => {
        if (category_id === 'cat-roads-uuid' && !organization_id) {
          return { items: [ISSUE_ITEM_3], total: 1, page: 1, page_size: 20 };
        }
        if (organization_id === 'org-a-uuid' && category_id === 'cat-shuttle-uuid') {
          return { items: [ISSUE_ITEM_2], total: 1, page: 1, page_size: 20 };
        }
        if (status === 'resolved') {
          return { items: [ISSUE_ITEM_2], total: 1, page: 1, page_size: 20 };
        }
        return {
          items: [ISSUE_ITEM_1, ISSUE_ITEM_3],
          total: 2,
          page: 1,
          page_size: 20,
        };
      });

    render(
      <MemoryRouter initialEntries={['/map']}>
        <PublicMapPage />
      </MemoryRouter>,
    );

    // 1. Organizations dropdown populates actual names & global categories load under All active organizations
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Alpha University' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Beta Municipality' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Water & Drainage' })).toBeInTheDocument();
    });
    expect(globalCatSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('No active organizations available yet.')).not.toBeInTheDocument();
    expect(screen.getByText(/2 map clusters/i)).toBeInTheDocument();

    // 2. Selecting a global category filters both list and map
    fireEvent.change(screen.getByLabelText(/^category$/i), {
      target: { value: 'cat-roads-uuid' },
    });
    await waitFor(() => {
      expect(issuesSpy).toHaveBeenLastCalledWith({
        organization_id: undefined,
        category_id: 'cat-roads-uuid',
        status: undefined,
        page: 1,
        page_size: 20,
      });
      expect(screen.getByText(/1 map cluster\)/i)).toBeInTheDocument();
      expect(screen.getByText(/1 shown out of 1 total reports/i)).toBeInTheDocument();
      expect(L.circleMarker).toHaveBeenLastCalledWith([19.076, 72.878], expect.any(Object));
      expect(screen.getAllByText('Beta Municipality').length).toBeGreaterThanOrEqual(2);
    });

    // 3. Selecting Alpha University loads org-specific categories & keeps valid global category
    fireEvent.change(screen.getByLabelText(/^organization$/i), {
      target: { value: 'org-a-uuid' },
    });
    await waitFor(() => {
      expect(orgCatSpy).toHaveBeenCalledWith('org-a-uuid');
      expect(screen.getByRole('option', { name: 'Campus Shuttle' })).toBeInTheDocument();
    });
    expect(screen.getByLabelText(/^category$/i)).toHaveValue('cat-roads-uuid');

    // 4. Selecting org-specific category then switching org resets the invalid category selection
    fireEvent.change(screen.getByLabelText(/^category$/i), {
      target: { value: 'cat-shuttle-uuid' },
    });
    await waitFor(() => {
      expect(issuesSpy).toHaveBeenLastCalledWith({
        organization_id: 'org-a-uuid',
        category_id: 'cat-shuttle-uuid',
        status: undefined,
        page: 1,
        page_size: 20,
      });
    });

    // Switch back to All active organizations -> org-specific Campus Shuttle is invalid and resets
    fireEvent.change(screen.getByLabelText(/^organization$/i), {
      target: { value: '' },
    });
    await waitFor(() => {
      expect(screen.getByLabelText(/^category$/i)).toHaveValue('');
      expect(issuesSpy).toHaveBeenLastCalledWith({
        organization_id: undefined,
        category_id: undefined,
        status: undefined,
        page: 1,
        page_size: 20,
      });
    });

    // 5. Status filter continues working alongside global category & org filters
    fireEvent.change(screen.getByLabelText(/^status$/i), {
      target: { value: 'resolved' },
    });
    await waitFor(() => {
      expect(issuesSpy).toHaveBeenLastCalledWith({
        organization_id: undefined,
        category_id: undefined,
        status: 'resolved',
        page: 1,
        page_size: 20,
      });
    });

    // 6. Category API error displays clear alert and disables category select cleanly
    fireEvent.change(screen.getByLabelText(/^organization$/i), {
      target: { value: 'org-b-uuid' },
    });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Unable to load org B categories.');
      expect(screen.getByLabelText(/^category$/i)).toBeDisabled();
      expect(screen.getByRole('option', { name: 'Unable to load categories' })).toBeInTheDocument();
    });
  });
});
