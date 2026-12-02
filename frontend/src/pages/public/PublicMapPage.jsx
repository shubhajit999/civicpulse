import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Pagination } from '../../components/common/Pagination.jsx';
import { PublicIssueMap } from '../../components/map/PublicIssueMap.jsx';
import { PublicIssueList } from '../../components/public/PublicIssueList.jsx';
import {
  PUBLIC_ISSUE_STATUS_OPTIONS,
  listPublicCategories,
  listPublicIssues,
  listPublicOrgCategories,
  listPublicOrganizations,
} from '../../services/publicService.js';

const DEFAULT_PAGE_SIZE = 20;

export function PublicMapPage() {
  const [searchParams] = useSearchParams();
  const urlOrgId = searchParams.get('organization_id') || '';

  const [organizations, setOrganizations] = useState([]);
  const [orgsLoading, setOrgsLoading] = useState(true);
  const [orgsError, setOrgsError] = useState('');

  const [organizationId, setOrganizationId] = useState(urlOrgId);
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState('');

  const [categoryId, setCategoryId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  // Keep organization filter synchronized if URL search params change after initial mount.
  useEffect(() => {
    setOrganizationId(urlOrgId);
    setCategoryId('');
    setPage(1);
  }, [urlOrgId]);

  const selectedOrg = useMemo(
    () => organizations.find((org) => org.id === organizationId) || null,
    [organizations, organizationId],
  );

  useEffect(() => {
    let cancelled = false;
    setOrgsLoading(true);
    listPublicOrganizations({ page: 1, page_size: 100 })
      .then((data) => {
        if (!cancelled) {
          setOrganizations(Array.isArray(data) ? data : []);
          setOrgsError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setOrgsError(err.userMessage || 'Unable to load organizations.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setOrgsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setCategoriesLoading(true);
    setCategoriesError('');

    const loader = organizationId
      ? listPublicOrgCategories(organizationId)
      : listPublicCategories();

    loader
      .then((list) => {
        if (!cancelled) {
          const nextCategories = Array.isArray(list) ? list : [];
          setCategories(nextCategories);
          setCategoryId((prev) =>
            prev && !nextCategories.some((cat) => cat.id === prev) ? '' : prev,
          );
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCategories([]);
          setCategoryId('');
          setCategoriesError(err.userMessage || 'Unable to load categories.');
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
  }, [organizationId]);

  const fetchIssues = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const response = await listPublicIssues({
        organization_id: organizationId || undefined,
        category_id: categoryId || undefined,
        status: statusFilter || undefined,
        page,
        page_size: pageSize,
      });
      setItems(response.items || []);
      setTotal(response.total ?? 0);
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to load public issue data.');
      setItems([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [organizationId, categoryId, statusFilter, page, pageSize]);

  useEffect(() => {
    fetchIssues();
  }, [fetchIssues]);

  const handleOrgChange = (nextOrgId) => {
    setOrganizationId(nextOrgId);
    if (categoryId) {
      const selectedCategory = categories.find((cat) => cat.id === categoryId);
      const remainsValid =
        selectedCategory &&
        (selectedCategory.organization_id === null ||
          selectedCategory.organization_id === nextOrgId);
      if (!remainsValid) {
        setCategoryId('');
      }
    }
    setPage(1);
  };

  const handleCategoryChange = (nextCatId) => {
    setCategoryId(nextCatId);
    setPage(1);
  };

  const handleStatusChange = (nextStatus) => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  const handlePageSizeChange = (nextSize) => {
    setPageSize(Number(nextSize) || DEFAULT_PAGE_SIZE);
    setPage(1);
  };

  const handleResetFilters = () => {
    setOrganizationId('');
    setCategoryId('');
    setStatusFilter('');
    setPage(1);
    setPageSize(DEFAULT_PAGE_SIZE);
  };

  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));

  return (
    <div className="bg-[#F5F8F6] text-[#172B24]">
      {/* Emerald Page Header */}
      <section className="bg-gradient-to-r from-[#087A50] to-[#075B3D] text-white">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-50">
                <span className="h-2 w-2 rounded-full bg-[#FACC15]" aria-hidden="true" />
                Public Transparency Explorer
              </span>
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                Public Anonymized Issue Map
              </h1>
              <p className="text-sm text-emerald-50/90">
                View approximate issue activity across active organizations. Displaying page {page}{' '}
                of {totalPages} ({items.length} shown out of {total} total reports).
              </p>
            </div>

            <Link
              to="/citizen/issues/new"
              className="inline-flex items-center rounded-xl bg-[#FACC15] px-5 py-2.5 text-sm font-bold text-[#172B24] shadow-sm transition-colors hover:bg-yellow-300"
            >
              Report an Issue
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-8 space-y-6 sm:px-6">
        {/* Filter Bar */}
        <section
          aria-label="Issue filters"
          className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3"
        >
          {orgsError && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800" role="alert">
              {orgsError}
            </p>
          )}
          {categoriesError && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800" role="alert">
              {categoriesError}
            </p>
          )}
          {!orgsLoading && !orgsError && organizations.length === 0 && (
            <p className="rounded-lg border border-slate-200 bg-[#F5F8F6] px-3 py-2 text-xs font-medium text-slate-700">
              No active organizations available yet.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label
                htmlFor="map-filter-org"
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                Organization
              </label>
              <select
                id="map-filter-org"
                value={organizationId}
                onChange={(e) => handleOrgChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              >
                <option value="">All active organizations</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="map-filter-category"
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                Category
              </label>
              <select
                id="map-filter-category"
                value={categoryId}
                onChange={(e) => handleCategoryChange(e.target.value)}
                disabled={categoriesLoading || Boolean(categoriesError) || categories.length === 0}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="">
                  {categoriesLoading
                    ? 'Loading categories...'
                    : categoriesError
                      ? 'Unable to load categories'
                      : categories.length === 0
                        ? 'No categories available'
                        : !organizationId
                          ? 'All global categories'
                          : 'All org categories'}
                </option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="map-filter-status"
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                Status
              </label>
              <select
                id="map-filter-status"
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
                htmlFor="map-page-size"
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                Reports Per Page
              </label>
              <select
                id="map-page-size"
                value={pageSize}
                onChange={(e) => handlePageSizeChange(e.target.value)}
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
          </div>
        </section>

        {/* Map Container Card */}
        <section className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-xs sm:p-5">
          <PublicIssueMap
            items={items}
            centerLat={selectedOrg?.center_lat ?? null}
            centerLng={selectedOrg?.center_lng ?? null}
            loading={loading}
          />
        </section>

        <section aria-label="Anonymized issue list" className="space-y-4">
          <PublicIssueList
            items={items}
            loading={loading}
            errorMessage={errorMessage}
            onRetry={fetchIssues}
            emptyMessage="No anonymized public reports match the selected filters."
          />

          {!errorMessage && (
            <Pagination
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              disabled={loading}
            />
          )}
        </section>
      </div>
    </div>
  );
}
