import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { listMyIssues } from '../../services/citizenService.js';
import {
  PUBLIC_ISSUE_STATUS_OPTIONS,
  listPublicOrganizations,
} from '../../services/publicService.js';

const DEFAULT_PAGE_SIZE = 20;

export function CitizenDashboardPage() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('issue:create');

  const [organizations, setOrganizations] = useState([]);
  const [organizationId, setOrganizationId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [issues, setIssues] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    listPublicOrganizations({ page: 1, page_size: 100 })
      .then((list) => {
        if (!cancelled) setOrganizations(list);
      })
      .catch(() => {
        // Non-blocking: organization dropdown simply starts empty if org list fails.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchMyIssues = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const response = await listMyIssues({
        organization_id: organizationId || undefined,
        status: statusFilter || undefined,
        page,
        page_size: pageSize,
      });
      setIssues(response.items || []);
      setTotal(response.total ?? 0);
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to load your reported issues.');
      setIssues([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [organizationId, statusFilter, page, pageSize]);

  useEffect(() => {
    fetchMyIssues();
  }, [fetchMyIssues]);

  const pageSummary = useMemo(() => {
    let resolvedOnPage = 0;
    let activeOnPage = 0;
    for (const item of issues) {
      if (item.status === 'resolved') {
        resolvedOnPage += 1;
      } else if (['submitted', 'under_review', 'assigned', 'in_progress'].includes(item.status)) {
        activeOnPage += 1;
      }
    }
    return { resolvedOnPage, activeOnPage };
  }, [issues]);

  const handleOrgChange = (nextOrg) => {
    setOrganizationId(nextOrg);
    setPage(1);
  };

  const handleStatusChange = (nextStatus) => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  const handleResetFilters = () => {
    setOrganizationId('');
    setStatusFilter('');
    setPage(1);
    setPageSize(DEFAULT_PAGE_SIZE);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Colored Header Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
              Citizen Portal
            </span>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
              My Reported Issues
            </h2>
            <p className="mt-1 text-sm text-emerald-50/90">
              Track status updates, view private media, submit resolution feedback, or request
              reopens.
            </p>
          </div>

          {canCreate && (
            <Link
              to="/citizen/issues/new"
              className="inline-flex items-center rounded-xl bg-[#FACC15] px-5 py-2.5 text-sm font-bold text-[#172B24] shadow-sm transition-colors hover:bg-yellow-300"
            >
              Report Issue
            </Link>
          )}
        </div>
      </section>

      {/* Summary Cards from Real Loaded Data */}
      <section aria-label="Issue summary" className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
            Matching Reports
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#172B24]">{total}</p>
          <p className="mt-1 text-xs text-slate-500">Total reports matching active filters</p>
        </div>

        <div className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
            Active on This Page
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#172B24]">
            {pageSummary.activeOnPage}
          </p>
          <p className="mt-1 text-xs text-slate-500">Submitted, under review, assigned, or active</p>
        </div>

        <div className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
            Resolved on This Page
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#087A50]">
            {pageSummary.resolvedOnPage}
          </p>
          <p className="mt-1 text-xs text-slate-500">Completed issues eligible for feedback</p>
        </div>
      </section>

      {/* Filters strictly matching verified API query params */}
      <section
        aria-label="Filter my issues"
        className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div>
          <label
            htmlFor="citizen-filter-org"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Organization
          </label>
          <select
            id="citizen-filter-org"
            value={organizationId}
            onChange={(e) => handleOrgChange(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
          >
            <option value="">All organizations</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="citizen-filter-status"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Status
          </label>
          <select
            id="citizen-filter-status"
            value={statusFilter}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
          >
            <option value="">All statuses</option>
            {PUBLIC_ISSUE_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="citizen-page-size"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Per Page
          </label>
          <select
            id="citizen-page-size"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value) || DEFAULT_PAGE_SIZE);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
          >
            <option value={10}>10 per page</option>
            <option value={20}>20 per page</option>
            <option value={50}>50 per page</option>
          </select>
        </div>

        <div className="flex items-end">
          <button
            type="button"
            onClick={handleResetFilters}
            className="w-full rounded-xl border border-emerald-900/15 bg-[#F5F8F6] px-3 py-2 text-sm font-semibold text-[#172B24] transition-colors hover:bg-emerald-50"
          >
            Reset Filters
          </button>
        </div>
      </section>

      {loading && issues.length === 0 ? (
        <div className="rounded-2xl border border-emerald-900/10 bg-white p-6 shadow-xs">
          <p className="text-sm font-medium text-[#075B3D]" role="status">
            Loading your issues...
          </p>
        </div>
      ) : errorMessage ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
          <p className="text-sm font-medium text-rose-800" role="alert">
            {errorMessage}
          </p>
          <button
            type="button"
            onClick={fetchMyIssues}
            className="mt-3 rounded-lg border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      ) : issues.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-emerald-900/20 bg-white p-8 text-center space-y-3 shadow-xs">
          <p className="text-sm font-medium text-slate-600">
            No issues found matching your current filters.
          </p>
          {canCreate && (
            <Link
              to="/citizen/issues/new"
              className="inline-block rounded-xl bg-[#FACC15] px-5 py-2.5 text-sm font-bold text-[#172B24] shadow-xs hover:bg-yellow-300"
            >
              Submit Your First Report
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {issues.map((issue) => (
              <article
                key={issue.id}
                className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs transition-shadow hover:shadow-sm sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[#075B3D] px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
                      {issue.tracking_code}
                    </span>
                    <StatusBadge status={issue.status} />
                  </div>
                  <h3 className="text-base font-bold text-[#172B24] truncate">{issue.title}</h3>
                  <p className="text-xs text-slate-600">
                    {issue.organization_name} · {issue.category_name}
                    {issue.custom_category_label ? ` (${issue.custom_category_label})` : ''}
                    {issue.department_name ? ` · Dept: ${issue.department_name}` : ''}
                  </p>
                  <p className="text-xs text-slate-500">
                    Reported {formatTimestamp(issue.created_at)}
                  </p>
                </div>

                <div className="shrink-0">
                  <Link
                    to={`/citizen/issues/${issue.id}`}
                    className="inline-flex items-center rounded-xl border border-[#087A50]/25 bg-emerald-50/70 px-4 py-2 text-xs font-bold text-[#075B3D] transition-colors hover:bg-[#087A50] hover:text-white"
                  >
                    View Details →
                  </Link>
                </div>
              </article>
            ))}
          </div>

          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            disabled={loading}
          />
        </div>
      )}
    </div>
  );
}
