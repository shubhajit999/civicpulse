import { StatusBadge } from '../common/StatusBadge.jsx';

export function PublicIssueList({
  items = [],
  loading = false,
  errorMessage = '',
  onRetry,
  emptyMessage = 'No public issue reports are available yet.',
}) {
  if (loading && items.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <p className="text-sm text-slate-600" role="status">
          Loading anonymized public reports...
        </p>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6">
        <p className="text-sm font-medium text-rose-800" role="alert">
          {errorMessage}
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (!items || items.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-sm text-slate-600">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Desktop & tablet table */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Organization</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Approx. Grid</th>
              <th className="px-4 py-3">Reported</th>
              <th className="px-4 py-3">Resolved</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item, idx) => {
              const rowKey = `${idx}-${item.organization_id}-${item.created_date}-${item.approx_latitude}-${item.approx_longitude}`;
              return (
                <tr key={rowKey} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{item.organization_name}</p>
                    <p className="text-xs capitalize text-slate-500">{item.organization_type}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{item.category_name}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={item.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">
                    {item.approx_latitude}, {item.approx_longitude}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{item.created_date}</td>
                  <td className="px-4 py-3 text-slate-600">{item.resolved_date || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards */}
      <div className="grid gap-3 md:hidden">
        {items.map((item, idx) => {
          const cardKey = `m-${idx}-${item.organization_id}-${item.created_date}-${item.approx_latitude}-${item.approx_longitude}`;
          return (
            <article
              key={cardKey}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{item.organization_name}</p>
                  <p className="text-xs capitalize text-slate-500">{item.organization_type}</p>
                </div>
                <StatusBadge status={item.status} />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1 border-t border-slate-100">
                <div>
                  <span className="text-slate-400">Category: </span>
                  <span className="font-medium text-slate-800">{item.category_name}</span>
                </div>
                <div>
                  <span className="text-slate-400">Reported: </span>
                  <span>{item.created_date}</span>
                </div>
                <div>
                  <span className="text-slate-400">Approx. Grid: </span>
                  <span className="font-mono">
                    {item.approx_latitude}, {item.approx_longitude}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Resolved: </span>
                  <span>{item.resolved_date || 'Pending'}</span>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
