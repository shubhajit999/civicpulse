import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ReopenDecisionControls } from '../../components/admin/ReopenDecisionControls.jsx';
import { formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { getAdminIssue } from '../../services/adminIssueService.js';
import {
  REOPEN_REVIEW_STATUS_OPTIONS,
  listReopenRequests,
} from '../../services/reopenModerationService.js';
import { getRoleHomePath } from '../../utils/rbac.js';

const DEFAULT_PAGE_SIZE = 20;

const REVIEW_BADGE_CLASSES = {
  pending: 'border-amber-200 bg-amber-50 text-amber-900',
  approved: 'border-emerald-200 bg-emerald-50 text-[#075B3D]',
  rejected: 'border-rose-200 bg-rose-50 text-rose-800',
};

export function ReopenRequestsPage() {
  const { activeMembership, hasPermission } = useAuth();
  const canReview = hasPermission('issue:review_reopen');
  const orgId = activeMembership?.organization_id || '';
  const basePath = activeMembership ? getRoleHomePath(activeMembership.role) : '/admin/org';

  const [reviewStatusFilter, setReviewStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [requests, setRequests] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [actionBanner, setActionBanner] = useState('');

  // Optional per-issue expanded details fetched lazily via GET /admin/issues/{issue_id}
  const [issueDetailsById, setIssueDetailsById] = useState({});
  const [loadingIssueIds, setLoadingIssueIds] = useState({});
  const [issueLoadErrors, setIssueLoadErrors] = useState({});

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const response = await listReopenRequests({
        organization_id: orgId || undefined,
        review_status: reviewStatusFilter || undefined,
        page,
        page_size: pageSize,
      });
      setRequests(response.items || []);
      setTotal(response.total ?? 0);
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to load reopen moderation queue.');
      setRequests([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [orgId, reviewStatusFilter, page, pageSize]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  const loadIssueSummary = useCallback(async (issueId) => {
    setLoadingIssueIds((prev) => ({ ...prev, [issueId]: true }));
    setIssueLoadErrors((prev) => ({ ...prev, [issueId]: '' }));
    try {
      const detail = await getAdminIssue(issueId);
      setIssueDetailsById((prev) => ({ ...prev, [issueId]: detail }));
    } catch (err) {
      setIssueLoadErrors((prev) => ({
        ...prev,
        [issueId]: err.userMessage || 'Unable to load linked issue summary.',
      }));
    } finally {
      setLoadingIssueIds((prev) => ({ ...prev, [issueId]: false }));
    }
  }, []);

  const handleReviewed = async (updatedRequest) => {
    const label = updatedRequest.review_status === 'approved' ? 'approved' : 'rejected';
    setActionBanner(
      `Reopen request for ${updatedRequest.issue_tracking_code} was ${label}.`,
    );
    await fetchQueue();
    if (issueDetailsById[updatedRequest.issue_id]) {
      await loadIssueSummary(updatedRequest.issue_id);
    }
  };

  const handleConflict = async () => {
    await fetchQueue();
  };

  const handleResetFilters = () => {
    setReviewStatusFilter('');
    setPage(1);
    setPageSize(DEFAULT_PAGE_SIZE);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
          Moderation Queue
        </span>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight">Reopen Request Moderation</h2>
        <p className="mt-1 text-sm text-emerald-50/90">
          Review citizen reopen requests for resolved issues within your organization. Approving
          transitions the issue back to under review; rejecting preserves resolved status.
        </p>
      </section>

      {actionBanner && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-[#075B3D]"
        >
          {actionBanner}
        </div>
      )}

      {/* Filter Bar */}
      <section
        aria-label="Reopen moderation filters"
        className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs grid gap-3 sm:grid-cols-3"
      >
        <div>
          <label
            htmlFor="reopen-filter-status"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Review Status
          </label>
          <select
            id="reopen-filter-status"
            value={reviewStatusFilter}
            onChange={(e) => {
              setReviewStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
          >
            <option value="">All review statuses</option>
            {REOPEN_REVIEW_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="reopen-filter-pagesize"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Per Page
          </label>
          <select
            id="reopen-filter-pagesize"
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

      {loading && requests.length === 0 ? (
        <div className="rounded-2xl border border-emerald-900/10 bg-white p-6 shadow-xs">
          <p className="text-sm font-medium text-[#075B3D]" role="status">
            Loading reopen requests...
          </p>
        </div>
      ) : errorMessage ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 space-y-3">
          <p className="text-sm font-medium text-rose-800" role="alert">
            {errorMessage}
          </p>
          <button
            type="button"
            onClick={fetchQueue}
            className="rounded-lg border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-emerald-900/20 bg-white p-8 text-center shadow-xs">
          <p className="text-sm font-medium text-slate-600">
            No reopen requests match the selected filters.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-4">
            {requests.map((req) => {
              const badgeClasses =
                REVIEW_BADGE_CLASSES[req.review_status] ||
                'border-slate-200 bg-slate-100 text-slate-800';
              const issueSummary = issueDetailsById[req.issue_id];
              const issueSummaryLoading = Boolean(loadingIssueIds[req.issue_id]);
              const issueSummaryError = issueLoadErrors[req.issue_id];

              return (
                <article
                  key={req.id}
                  className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-[#075B3D] px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
                        {req.issue_tracking_code}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold uppercase ${badgeClasses}`}
                      >
                        {req.review_status}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">
                      Requested {formatTimestamp(req.created_at)}
                    </span>
                  </div>

                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Citizen Reopen Reason
                    </p>
                    <p className="mt-1 text-sm text-[#172B24]">{req.reason}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <Link
                      to={`${basePath}/issues/${req.issue_id}`}
                      className="font-bold text-[#075B3D] hover:underline"
                    >
                      Open Issue Detail →
                    </Link>
                    {!issueSummary && (
                      <button
                        type="button"
                        disabled={issueSummaryLoading}
                        onClick={() => loadIssueSummary(req.issue_id)}
                        className="rounded-lg border border-emerald-900/15 bg-[#F5F8F6] px-3 py-1 font-semibold text-[#172B24] hover:bg-emerald-50 disabled:opacity-60"
                      >
                        {issueSummaryLoading ? 'Loading Issue...' : 'Preview Issue Summary'}
                      </button>
                    )}
                  </div>

                  {issueSummaryError && (
                    <p role="alert" className="text-xs text-rose-700">
                      {issueSummaryError}
                    </p>
                  )}

                  {issueSummary && (
                    <div className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-3.5 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#172B24]">{issueSummary.title}</span>
                        <StatusBadge status={issueSummary.status} />
                      </div>
                      <p className="text-slate-600">
                        {issueSummary.category_name} · Dept:{' '}
                        {issueSummary.department_name || 'Unassigned'}
                      </p>
                      {issueSummary.resolution_note && (
                        <p className="text-[#172B24]">
                          Resolution Note: {issueSummary.resolution_note}
                        </p>
                      )}
                    </div>
                  )}

                  {req.review_status !== 'pending' && (
                    <div className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-3.5 text-xs text-slate-700 space-y-0.5">
                      <p className="font-bold text-[#172B24]">
                        Reviewed {formatTimestamp(req.reviewed_at)}
                      </p>
                      {req.review_note && <p>Review Note: {req.review_note}</p>}
                    </div>
                  )}

                  {req.review_status === 'pending' && canReview && (
                    <ReopenDecisionControls
                      reopenRequestId={req.id}
                      onReviewed={handleReviewed}
                      onConflict={handleConflict}
                    />
                  )}
                </article>
              );
            })}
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
