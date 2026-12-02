function renderBucketCount(bucket) {
  if (bucket.is_suppressed || bucket.count === null || bucket.count === undefined) {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-medium text-amber-800">
        Suppressed for privacy
      </span>
    );
  }
  return <span className="text-sm font-bold text-[#172B24]">{bucket.count}</span>;
}

function getStatusBucketDisplay(buckets, statusKey) {
  const bucket = Array.isArray(buckets) ? buckets.find((item) => item.key === statusKey) : null;
  if (!bucket) {
    return { suppressed: false, value: 0 };
  }
  if (bucket.is_suppressed || bucket.count === null || bucket.count === undefined) {
    return { suppressed: true, value: null };
  }
  return { suppressed: false, value: bucket.count };
}

function BucketListCard({ title, buckets, emptyMessage }) {
  return (
    <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs">
      <h3 className="text-sm font-bold text-[#172B24]">{title}</h3>
      {!buckets || buckets.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{emptyMessage}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {buckets.map((bucket) => (
            <li
              key={bucket.key}
              className="flex items-center justify-between gap-3 py-2.5 text-sm"
            >
              <span className="text-slate-700 truncate">{bucket.label}</span>
              <span className="shrink-0">{renderBucketCount(bucket)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PublicStatsSection({
  stats,
  loading = false,
  errorMessage = '',
  onRetry,
  selectedOrgName = '',
}) {
  if (loading) {
    return (
      <section
        aria-label="Public statistics"
        className="rounded-2xl border border-emerald-900/10 bg-white p-6 shadow-xs"
      >
        <p className="text-sm text-slate-600" role="status">
          Loading aggregated public statistics...
        </p>
      </section>
    );
  }

  if (errorMessage) {
    return (
      <section
        aria-label="Public statistics"
        className="rounded-2xl border border-rose-200 bg-rose-50 p-6"
      >
        <p className="text-sm font-medium text-rose-800" role="alert">
          {errorMessage}
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 rounded-lg border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        )}
      </section>
    );
  }

  if (!stats) {
    return null;
  }

  const totalSuppressed =
    Boolean(stats.total_issues_suppressed) ||
    stats.total_issues === null ||
    stats.total_issues === undefined;

  const resolvedMetric = getStatusBucketDisplay(stats.by_status, 'resolved');
  const inProgressMetric = getStatusBucketDisplay(stats.by_status, 'in_progress');

  return (
    <section aria-label="Public statistics" className="space-y-5">
      {/* Summary KPI Row */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-[#087A50]/20 bg-gradient-to-br from-[#087A50] to-[#075B3D] p-5 text-white shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">
            {selectedOrgName ? `${selectedOrgName} — Total Reports` : 'Total Reports'}
          </p>
          <div className="mt-2">
            {totalSuppressed ? (
              <span
                data-testid="total-issues-suppressed"
                className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900"
              >
                Suppressed for privacy
              </span>
            ) : (
              <p className="text-3xl font-extrabold tracking-tight" data-testid="total-issues-count">
                {stats.total_issues}
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-emerald-100/90">
            {selectedOrgName
              ? `Aggregated public reports for ${selectedOrgName}`
              : 'Platform-wide anonymized public reports'}
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#075B3D]">
              Resolved Issues
            </p>
            <span className="h-2.5 w-2.5 rounded-full bg-[#087A50]" aria-hidden="true" />
          </div>
          <div className="mt-2">
            {resolvedMetric.suppressed ? (
              <span
                data-testid="resolved-issues-suppressed"
                className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
              >
                Suppressed for privacy
              </span>
            ) : (
              <p
                data-testid="resolved-issues-count"
                className="text-3xl font-extrabold tracking-tight text-[#172B24]"
              >
                {resolvedMetric.value}
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Completed and verified with resolution updates
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#075B3D]">
              In Progress
            </p>
            <span className="h-2.5 w-2.5 rounded-full bg-[#FACC15]" aria-hidden="true" />
          </div>
          <div className="mt-2">
            {inProgressMetric.suppressed ? (
              <span
                data-testid="in-progress-issues-suppressed"
                className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
              >
                Suppressed for privacy
              </span>
            ) : (
              <p
                data-testid="in-progress-issues-count"
                className="text-3xl font-extrabold tracking-tight text-[#172B24]"
              >
                {inProgressMetric.value}
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Actively being handled by assigned departments
          </p>
        </div>
      </div>

      {/* Privacy threshold explanation */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-900/10 bg-white px-4 py-3 text-xs text-slate-600">
        <span className="font-semibold text-[#075B3D]">Privacy Suppression Active</span>
        <span>
          Any non-zero group count smaller than {stats.min_group_threshold} is automatically
          suppressed for privacy instead of showing exact counts.
        </span>
      </div>

      {/* Detailed Breakdown Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <BucketListCard
          title="By Status"
          buckets={stats.by_status}
          emptyMessage="No status statistics available yet."
        />
        <BucketListCard
          title="By Category"
          buckets={stats.by_category}
          emptyMessage="No category statistics available yet."
        />
        <BucketListCard
          title="By Organization"
          buckets={stats.by_organization}
          emptyMessage="No organization statistics available yet."
        />
      </div>
    </section>
  );
}
