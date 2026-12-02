import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HeroPhoneMockup } from '../../components/public/HeroPhoneMockup.jsx';
import { PublicIssueList } from '../../components/public/PublicIssueList.jsx';
import { PublicStatsSection } from '../../components/public/PublicStatsSection.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  PUBLIC_ORG_TYPE_OPTIONS,
  getPublicStats,
  listPublicIssues,
  listPublicOrgCategories,
  listPublicOrganizations,
} from '../../services/publicService.js';
import { formatMembershipScope, getRoleHomePath, getRoleLabel } from '../../utils/rbac.js';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Report',
    description:
      'Sign in as a citizen, select your municipality or campus, attach photo evidence, and pin the location.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    step: '02',
    title: 'Review',
    description:
      'Moderators verify incoming submissions, link duplicate reports, and route each issue to the right department.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0 1 12 2.944a11.955 11.955 0 0 1-8.618 3.04A12.02 12.02 0 0 0 3 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    step: '03',
    title: 'Resolution',
    description:
      'Departments update live progress, record resolution proof, and reflect verified outcomes in public metrics.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

const COMMON_CATEGORIES = [
  {
    title: 'Roads & Potholes',
    description: 'Damaged pavement, potholes, faded crosswalks, and blocked pathways.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M4 19h16M6 19l3-12h6l3 12M12 7v3m0 4v2"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: 'Garbage & Sanitation',
    description: 'Overflowing waste bins, illegal dumping, and delayed collection.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0 1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: 'Broken Streetlights',
    description: 'Non-functioning street lamps, dark corridors, and exposed wiring.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.5 10.87c.64.46 1 1.19 1 1.98V16h5v-.15c0-.79.36-1.52 1-1.98A6 6 0 0 0 12 3Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: 'Water & Drainage',
    description: 'Leaking pipelines, clogged storm drains, and localized waterlogging.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M12 3.5c-3.5 4.3-6 7.4-6 10.5a6 6 0 1 0 12 0c0-3.1-2.5-6.2-6-10.5Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: 'Public Safety & Hazards',
    description: 'Missing signage, broken railings, fallen branches, and access barriers.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: 'Campus & Facilities',
    description: 'Shared building maintenance, transit stops, and public utility upkeep.',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6 text-[#087A50]" aria-hidden="true">
        <path
          d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-4h6v4M9 10h.01M15 10h.01M9 14h.01M15 14h.01"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

export function LandingPage() {
  const { isAuthenticated, user, activeMembership, needsWorkspaceSelection } = useAuth();

  const [orgTypeFilter, setOrgTypeFilter] = useState('');
  const [organizations, setOrganizations] = useState([]);
  const [orgsLoading, setOrgsLoading] = useState(true);
  const [orgsError, setOrgsError] = useState('');

  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [orgCategories, setOrgCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);

  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState('');

  const [recentIssues, setRecentIssues] = useState([]);
  const [recentTotal, setRecentTotal] = useState(0);
  const [issuesLoading, setIssuesLoading] = useState(true);
  const [issuesError, setIssuesError] = useState('');

  const workspacePath = needsWorkspaceSelection
    ? '/select-workspace'
    : activeMembership
      ? getRoleHomePath(activeMembership.role)
      : '/unauthorized';

  const mapPath = selectedOrgId ? `/map?organization_id=${selectedOrgId}` : '/map';

  const selectedOrg = useMemo(
    () => organizations.find((org) => org.id === selectedOrgId) || null,
    [organizations, selectedOrgId],
  );

  const loadOrganizations = useCallback(async () => {
    setOrgsLoading(true);
    setOrgsError('');
    try {
      const list = await listPublicOrganizations({
        org_type: orgTypeFilter || undefined,
        page: 1,
        page_size: 50,
      });
      setOrganizations(list);
      if (selectedOrgId && !list.some((o) => o.id === selectedOrgId)) {
        setSelectedOrgId('');
      }
    } catch (err) {
      setOrgsError(err.userMessage || 'Unable to load public organizations.');
    } finally {
      setOrgsLoading(false);
    }
  }, [orgTypeFilter, selectedOrgId]);

  const loadStatsAndIssues = useCallback(async () => {
    setStatsLoading(true);
    setStatsError('');
    setIssuesLoading(true);
    setIssuesError('');

    const params = selectedOrgId ? { organization_id: selectedOrgId } : {};

    const [statsResult, issuesResult] = await Promise.allSettled([
      getPublicStats(params),
      listPublicIssues({ ...params, page: 1, page_size: 20 }),
    ]);

    if (statsResult.status === 'fulfilled') {
      setStats(statsResult.value);
    } else {
      setStatsError(statsResult.reason?.userMessage || 'Unable to load public statistics.');
    }
    setStatsLoading(false);

    if (issuesResult.status === 'fulfilled') {
      setRecentIssues(issuesResult.value.items || []);
      setRecentTotal(issuesResult.value.total || 0);
    } else {
      setIssuesError(issuesResult.reason?.userMessage || 'Unable to load public issue feed.');
    }
    setIssuesLoading(false);
  }, [selectedOrgId]);

  useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    loadStatsAndIssues();
  }, [loadStatsAndIssues]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedOrgId) {
      setOrgCategories([]);
      setCategoriesLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setCategoriesLoading(true);
    listPublicOrgCategories(selectedOrgId)
      .then((list) => {
        if (!cancelled) {
          setOrgCategories(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOrgCategories([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCategoriesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedOrgId]);

  return (
    <div className="bg-[#F5F8F6] text-[#172B24]">
      {/* 1. Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#087A50] via-[#076944] to-[#075B3D] text-white">
        {/* Subtle decorative background accents */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 18% 20%, rgba(250, 204, 21, 0.35), transparent 42%), radial-gradient(circle at 82% 75%, rgba(255, 255, 255, 0.25), transparent 45%)',
          }}
        />

        <div className="relative mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left content column */}
            <div className="lg:col-span-7 space-y-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-50 backdrop-blur-xs">
                <span className="h-2 w-2 rounded-full bg-[#FACC15]" aria-hidden="true" />
                CivicPulse • Civic &amp; Campus Service Portal
              </span>

              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:leading-[1.12]">
                Make Your City Better, One Report at a Time.
              </h1>

              <p className="max-w-2xl text-base leading-relaxed text-emerald-50/95 sm:text-lg">
                Report local civic and campus issues in seconds, attach photo evidence, and track
                every update transparently from review through verified resolution—while protecting
                citizen privacy on the public map.
              </p>

              {/* Primary Hero CTAs */}
              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link
                  to="/citizen/issues/new"
                  className="inline-flex items-center justify-center rounded-xl bg-[#FACC15] px-6 py-3 text-sm font-bold text-[#172B24] shadow-md transition-colors hover:bg-yellow-300 focus:outline-none focus:ring-2 focus:ring-[#FACC15] focus:ring-offset-2 focus:ring-offset-[#075B3D]"
                >
                  Report an Issue
                </Link>

                <Link
                  to={mapPath}
                  className="inline-flex items-center justify-center rounded-xl border border-white/60 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur-xs transition-colors hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#075B3D]"
                >
                  Explore Public Issues
                </Link>
              </div>

              {/* Account / Workspace quick navigation */}
              <div className="pt-2">
                {!isAuthenticated ? (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-emerald-100">
                    <Link
                      to="/login"
                      className="font-semibold text-white underline-offset-4 hover:text-[#FACC15] hover:underline"
                    >
                      Sign In
                    </Link>
                    <span className="text-emerald-300/50" aria-hidden="true">
                      •
                    </span>
                    <Link
                      to="/register"
                      className="font-semibold text-white underline-offset-4 hover:text-[#FACC15] hover:underline"
                    >
                      Register as Citizen
                    </Link>
                    <span className="text-emerald-300/50" aria-hidden="true">
                      •
                    </span>
                    <Link
                      to="/accept-invite"
                      className="font-semibold text-white underline-offset-4 hover:text-[#FACC15] hover:underline"
                    >
                      Activate Staff Invite
                    </Link>
                  </div>
                ) : (
                  <div className="inline-flex flex-wrap items-center gap-3 rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-sm text-emerald-50 backdrop-blur-xs">
                    {user && (
                      <span>
                        Signed in as <span className="font-bold text-white">{user.name}</span>
                        {activeMembership && (
                          <span>
                            {' '}
                            ({getRoleLabel(activeMembership.role)} —{' '}
                            {formatMembershipScope(activeMembership)})
                          </span>
                        )}
                      </span>
                    )}
                    <Link
                      to={workspacePath}
                      className="inline-flex items-center rounded-lg bg-white px-3.5 py-1.5 text-xs font-bold text-[#075B3D] transition-colors hover:bg-emerald-50"
                    >
                      Open{' '}
                      {activeMembership
                        ? `${getRoleLabel(activeMembership.role)} Workspace`
                        : 'Workspace Selector'}
                    </Link>
                  </div>
                )}
              </div>
            </div>

            {/* Right phone mockup column */}
            <div className="lg:col-span-5">
              <HeroPhoneMockup />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Participating Organizations & Real Public Statistics */}
      <section className="mx-auto max-w-6xl px-4 py-12 space-y-6 sm:px-6 lg:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#087A50]">
              Live Public Transparency
            </span>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-[#172B24] sm:text-3xl">
              Public Reporting Metrics &amp; Participating Organizations
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
              Filter live aggregated metrics and anonymized issue reports by organization type or
              participating organization. Small groups remain suppressed for citizen privacy.
            </p>
          </div>
        </div>

        <section
          aria-label="Participating organizations"
          className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-4 sm:p-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-[#172B24]">Participating Organizations</h3>
              <p className="text-sm text-slate-600">
                Select an organization to scope live statistics, categories, and public reports.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <div>
                <label
                  htmlFor="landing-org-type"
                  className="mb-1 block text-xs font-semibold text-slate-600"
                >
                  Organization Type
                </label>
                <select
                  id="landing-org-type"
                  value={orgTypeFilter}
                  onChange={(e) => setOrgTypeFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  <option value="">All Types</option>
                  {PUBLIC_ORG_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="landing-org-select"
                  className="mb-1 block text-xs font-semibold text-slate-600"
                >
                  Organization Scope
                </label>
                <select
                  id="landing-org-select"
                  aria-label="Select organization"
                  value={selectedOrgId}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                  disabled={orgsLoading}
                  className="min-w-[220px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  <option value="">All Active Organizations</option>
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} ({org.type})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {orgsError && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <span role="alert">{orgsError}</span>
              <button
                type="button"
                onClick={loadOrganizations}
                className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
              >
                Retry
              </button>
            </div>
          )}

          {!orgsLoading && !orgsError && organizations.length === 0 && (
            <p className="text-sm text-slate-500">
              No active organizations match the selected type.
            </p>
          )}

          {selectedOrg && (
            <div className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#172B24]">
                  {selectedOrg.name} — Available Issue Categories
                </p>
                <span className="rounded-full bg-[#087A50]/10 px-2.5 py-0.5 text-xs font-semibold capitalize text-[#075B3D]">
                  {selectedOrg.type}
                </span>
              </div>
              {categoriesLoading ? (
                <p className="text-xs text-slate-600">Loading categories...</p>
              ) : orgCategories.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No active categories listed for this organization yet.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {orgCategories.map((cat) => (
                    <span
                      key={cat.id}
                      className="inline-flex items-center rounded-lg border border-emerald-900/15 bg-white px-3 py-1 text-xs font-medium text-[#172B24]"
                    >
                      {cat.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        <PublicStatsSection
          stats={stats}
          loading={statsLoading}
          errorMessage={statsError}
          onRetry={loadStatsAndIssues}
          selectedOrgName={selectedOrg?.name || ''}
        />
      </section>

      {/* 3. How CivicPulse Works */}
      <section className="border-y border-emerald-900/10 bg-white py-12 lg:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#087A50]">
              Simple Three-Stage Process
            </span>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-[#172B24] sm:text-3xl">
              How CivicPulse Works
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Every submission follows a structured, auditable lifecycle from initial report to
              verified resolution.
            </p>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {WORKFLOW_STEPS.map((item) => (
              <div
                key={item.step}
                className="relative rounded-2xl border border-emerald-900/10 bg-[#F5F8F6] p-6 shadow-xs"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white shadow-xs ring-1 ring-emerald-900/10">
                    {item.icon}
                  </span>
                  <span className="rounded-full bg-[#087A50] px-3 py-1 text-xs font-bold text-white">
                    Step {item.step}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-bold text-[#172B24]">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Common Civic Issue Categories */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#087A50]">
              What You Can Report
            </span>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-[#172B24] sm:text-3xl">
              Common Civic Issue Categories
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Citizens can report everyday infrastructure, sanitation, lighting, and facility issues
              to participating organizations.
            </p>
          </div>
          <Link
            to="/citizen/issues/new"
            className="inline-flex items-center rounded-xl border border-[#087A50] bg-white px-4 py-2 text-sm font-semibold text-[#075B3D] transition-colors hover:bg-emerald-50"
          >
            Start a Report →
          </Link>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {COMMON_CATEGORIES.map((category) => (
            <div
              key={category.title}
              className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs transition-shadow hover:shadow-sm"
            >
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#087A50]/10">
                {category.icon}
              </div>
              <h3 className="mt-4 text-base font-bold text-[#172B24]">{category.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {category.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. Recent Public Reports */}
      <section
        aria-label="Recent anonymized public reports"
        className="border-t border-emerald-900/10 bg-white py-12 lg:py-16"
      >
        <div className="mx-auto max-w-6xl px-4 space-y-5 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#087A50]">
                Public Feed
              </span>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-[#172B24]">
                Recent Public Issue Activity
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Showing {recentIssues.length} of {recentTotal} anonymized public reports (newest
                first). Personal details and exact locations are omitted.
              </p>
            </div>
            <Link
              to={mapPath}
              className="inline-flex items-center rounded-xl bg-[#087A50] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#075B3D]"
            >
              View Full Map &amp; Filters →
            </Link>
          </div>

          <PublicIssueList
            items={recentIssues}
            loading={issuesLoading}
            errorMessage={issuesError}
            onRetry={loadStatsAndIssues}
          />
        </div>
      </section>

      {/* 6. Call-to-Action Section */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-14">
        <div className="rounded-3xl bg-gradient-to-r from-[#075B3D] to-[#087A50] px-6 py-10 text-white shadow-lg sm:px-10 lg:flex lg:items-center lg:justify-between lg:gap-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Spot a civic issue in your area?
            </h2>
            <p className="mt-2 text-sm text-emerald-50/95 sm:text-base">
              Submit a report through CivicPulse or browse the live anonymized map to see what
              participating organizations are resolving right now.
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-3 lg:mt-0 lg:shrink-0">
            <Link
              to="/citizen/issues/new"
              className="inline-flex items-center justify-center rounded-xl bg-[#FACC15] px-5 py-3 text-sm font-bold text-[#172B24] shadow-sm transition-colors hover:bg-yellow-300"
            >
              Report an Issue
            </Link>
            <Link
              to={mapPath}
              className="inline-flex items-center justify-center rounded-xl border border-white/60 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/20"
            >
              Explore Public Issues
            </Link>
            {!isAuthenticated && (
              <Link
                to="/register"
                className="inline-flex items-center justify-center rounded-xl border border-white/30 px-5 py-3 text-sm font-semibold text-emerald-50 transition-colors hover:bg-white/10"
              >
                Citizen Register
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* 7. Landing Footer with Existing Navigation Links */}
      <footer
        aria-label="CivicPulse landing navigation footer"
        className="bg-[#172B24] text-emerald-100"
      >
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#FACC15] text-xs font-extrabold text-[#172B24]">
                  CP
                </span>
                <span className="text-base font-bold text-white">CivicPulse</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-emerald-100/80">
                Local civic and campus issue reporting platform with transparent status tracking and
                privacy-preserving public statistics.
              </p>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#FACC15]">
                Public Portal
              </h3>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  <Link to="/" className="hover:text-white hover:underline">
                    Home
                  </Link>
                </li>
                <li>
                  <Link to={mapPath} className="hover:text-white hover:underline">
                    Public Map
                  </Link>
                </li>
                <li>
                  <Link to="/citizen/issues/new" className="hover:text-white hover:underline">
                    Report an Issue
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#FACC15]">
                Accounts &amp; Access
              </h3>
              <ul className="mt-3 space-y-2 text-sm">
                {!isAuthenticated ? (
                  <>
                    <li>
                      <Link to="/login" className="hover:text-white hover:underline">
                        Sign In
                      </Link>
                    </li>
                    <li>
                      <Link to="/register" className="hover:text-white hover:underline">
                        Citizen Register
                      </Link>
                    </li>
                    <li>
                      <Link to="/accept-invite" className="hover:text-white hover:underline">
                        Accept Invite
                      </Link>
                    </li>
                  </>
                ) : (
                  <li>
                    <Link to={workspacePath} className="hover:text-white hover:underline">
                      Open Workspace
                    </Link>
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
