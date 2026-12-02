import { StatusBadge, formatStatusLabel } from '../common/StatusBadge.jsx';

export function formatTimestamp(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value);
  }
  return parsed.toLocaleString();
}

export function StatusTimeline({
  entries = [],
  showActor = false,
  emptyMessage = 'No status transitions recorded yet.',
}) {
  if (!entries || entries.length === 0) {
    return <p className="text-sm text-slate-500">{emptyMessage}</p>;
  }

  return (
    <ol className="relative space-y-4 border-l-2 border-emerald-200 pl-5">
      {entries.map((entry, idx) => (
        <li
          key={entry.id || `${entry.new_status}-${entry.created_at}-${idx}`}
          className="relative"
        >
          <span
            aria-hidden="true"
            className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-[#087A50] ring-2 ring-emerald-100"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {entry.old_status && (
                <span className="text-xs font-medium text-slate-500">
                  {formatStatusLabel(entry.old_status)} →
                </span>
              )}
              <StatusBadge status={entry.new_status} />
            </div>
            <time className="text-xs text-slate-500">{formatTimestamp(entry.created_at)}</time>
          </div>
          {showActor && entry.changed_by_name && (
            <p className="mt-1 text-xs font-semibold text-[#075B3D]">
              Updated by {entry.changed_by_name}
            </p>
          )}
          {entry.note && <p className="mt-1 text-sm text-[#172B24]">{entry.note}</p>}
        </li>
      ))}
    </ol>
  );
}
