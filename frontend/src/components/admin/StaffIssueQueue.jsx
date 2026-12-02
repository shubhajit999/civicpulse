import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pagination } from '../common/Pagination.jsx';
import { StatusBadge } from '../common/StatusBadge.jsx';
import { formatTimestamp } from '../issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  getScopedDepartment,
  listAdminIssues,
  listScopedOrgCategories,
  listScopedOrgDepartments,
} from '../../services/adminIssueService.js';
import {
  PUBLIC_ISSUE_STATUS_OPTIONS,
  listPublicOrgCategories,
} from '../../services/publicService.js';
import { getRoleHomePath } from '../../utils/rbac.js';

const DEFAULT_PAGE_SIZE = 20;

export function StaffIssueQueue({
  title = 'Issue Queue',
  subtitle = 'Review and manage issues within your authorized scope.',
}) {
  const { activeMembership, hasPermission } = useAuth();

  const canViewOrg = hasPermission('issue:view_org');
  const canViewDept = hasPermission('issue:view_dept');
  const orgId = activeMembership?.organization_id || '';
  const assignedDeptId = activeMembership?.department_id || '';
  const basePath = activeMembership ? getRoleHomePath(activeMembership.role) : '/admin/org';

  const [departments, setDepartments] = useState([]);
  const [categories, setCategories] = useState([]);
  const [scopedDeptInfo, setScopedDeptInfo] = useState(null);

  const [departmentFilter, setDepartmentFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [issues, setIssues] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!orgId) {
      return () => {
        cancelled = true;
      };
    }

    if (canViewOrg) {
      Promise.allSettled([
        listScopedOrgDepartments(orgId),
        listScopedOrgCategories(orgId, { include_global: true, include_inactive: true }),
      ]).then(([deptRes, catRes]) => {
        if (cancelled) return;
        if (deptRes.status === 'fulfilled') setDepartments(deptRes.value || []);
        if (catRes.status === 'fulfilled') setCategories(catRes.value || []);
      });
    } else if (canViewDept && assignedDeptId) {
      Promise.allSettled([
        getScopedDepartment(orgId, assignedDeptId),
        listPublicOrgCategories(orgId),
      ]).then(([deptRes, catRes]) => {
        if (cancelled) return;
        if (deptRes.status === 'fulfilled') setScopedDeptInfo(deptRes.value);
        if (catRes.status === 'fulfilled') setCategories(catRes.value || []);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [orgId, assignedDeptId, canViewOrg, canViewDept]);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const response = await listAdminIssues({
        organization_id: orgId || undefined,
        department_id: canViewOrg ? departmentFilter || undefined : assignedDeptId || undefined,
        category_id: categoryFilter || undefined,
        status: statusFilter || undefined,
        page,
        page_size: pageSize,
      });
      setIssues(response.items || []);
      setTotal(response.total ?? 0);
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to load scoped issue queue.');
      setIssues([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [
    orgId,
    canViewOrg,
    departmentFilter,
    assignedDeptId,
    categoryFilter,
    statusFilter,
    page,
    pageSize,
  ]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  const pageSummary = useMemo(() => {
    let pendingAction = 0;
    let resolvedCount = 0;
    for (const item of issues) {
      if (item.status === 'resolved') {
        resolvedCount += 1;
      } else if (['submitted', 'under_review', 'assigned', 'in_progress'].includes(item.status)) {
        pendingAction += 1;
      }
    }
    return { pendingAction, resolvedCount };
  }, [issues]);

  const handleResetFilters = () => {
    setDepartmentFilter('');
    setCategoryFilter('');
    setStatusFilter('');
    setPage(1);
    setPageSize(DEFAULT_PAGE_SIZE);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Colored Header Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
              Staff Issue Management
            </span>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h2>
            <p className="mt-1 text-sm text-emerald-50/90">{subtitle}</p>
            {scopedDeptInfo && (
              <p className="mt-2 inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white">
                Assigned Department: {scopedDeptInfo.name}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={fetchQueue}
            disabled={loading}
            className="rounded-xl border border-white/40 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-60"
          >
            Refresh Queue
          </button>
        </div>
      </section>

      {/* Summary Cards from Real Loaded Data */}
      <section aria-label="Queue summary" className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
            Matching Issues
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#172B24]">{total}</p>
          <p className="mt-1 text-xs text-slate-500">Total reports in authorized scope</p>
        </div>

        <div className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
            Open on This Page
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#172B24]">
            {pageSummary.pendingAction}
          </p>
          <p className="mt-1 text-xs text-slate-500">Submitted, under review, assigned, or active</p>
        </div>

        <div className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
            Resolved on This Page
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#087A50]">
            {pageSummary.resolvedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Completed with resolution proof</p>
        </div>
      </section>

      {/* Filters matching verified GET /api/v1/admin/issues query params */}
      <section
        aria-label="Staff issue filters"
        className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
      >
        {canViewOrg && (
          <div>
            <label
              htmlFor="staff-filter-dept"
              className="mb-1 block text-xs font-semibold text-slate-600"
            >
              Department
            </label>
            <select
              id="staff-filter-dept"
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
            >
              <option value="">All departments</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                  {!dept.is_active ? ' (Inactive)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label
            htmlFor="staff-filter-category"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Category
          </label>
          <select
            id="staff-filter-category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
          >
            <option value="">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="staff-filter-status"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Status
          </label>
          <select
            id="staff-filter-status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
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
            htmlFor="staff-filter-pagesize"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Per Page
          </label>
          <select
            id="staff-filter-pagesize"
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
            Loading scoped issues...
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
      ) : issues.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-emerald-900/20 bg-white p-8 text-center shadow-xs">
          <p className="text-sm font-medium text-slate-600">
            No issues found within your scope matching the selected filters.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-emerald-900/10 bg-white shadow-xs">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#F5F8F6] text-xs font-bold uppercase tracking-wider text-[#075B3D]">
                <tr>
                  <th className="px-4 py-3.5">Tracking</th>
                  <th className="px-4 py-3.5">Title &amp; Category</th>
                  <th className="px-4 py-3.5">Department</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Reported</th>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {issues.map((issue) => (
                  <tr key={issue.id} className="hover:bg-[#F5F8F6]/70">
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-[#075B3D]/10 px-2 py-0.5 font-mono text-xs font-bold text-[#075B3D]">
                        {issue.tracking_code}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172B24]">{issue.title}</p>
                      <p className="text-xs text-slate-500">
                        {issue.category_name}
                        {issue.custom_category_label ? ` (${issue.custom_category_label})` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {issue.department_name || 'Unassigned'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={issue.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatTimestamp(issue.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`${basePath}/issues/${issue.id}`}
                        className="inline-flex items-center rounded-xl border border-[#087A50]/25 bg-emerald-50/70 px-3.5 py-1.5 text-xs font-bold text-[#075B3D] transition-colors hover:bg-[#087A50] hover:text-white"
                      >
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-3 md:hidden">
            {issues.map((issue) => (
              <article
                key={issue.id}
                className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-lg bg-[#075B3D] px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
                    {issue.tracking_code}
                  </span>
                  <StatusBadge status={issue.status} />
                </div>
                <h3 className="text-sm font-bold text-[#172B24]">{issue.title}</h3>
                <p className="text-xs text-slate-600">
                  {issue.category_name}
                  {issue.custom_category_label ? ` (${issue.custom_category_label})` : ''} · Dept:{' '}
                  {issue.department_name || 'Unassigned'}
                </p>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500">
                    {formatTimestamp(issue.created_at)}
                  </span>
                  <Link
                    to={`${basePath}/issues/${issue.id}`}
                    className="rounded-xl border border-[#087A50]/25 bg-emerald-50/70 px-3.5 py-1.5 text-xs font-bold text-[#075B3D]"
                  >
                    Manage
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
