export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  disabled = false,
}) {
  const safePageSize = Math.max(1, Number(pageSize) || 20);
  const safeTotal = Math.max(0, Number(total) || 0);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-900/10 bg-white px-4 py-3 text-sm text-slate-600 shadow-xs"
    >
      <p>
        Page <span className="font-bold text-[#172B24]">{currentPage}</span> of{' '}
        <span className="font-bold text-[#172B24]">{totalPages}</span> ({safeTotal} total
        {safeTotal === 1 ? ' report' : ' reports'})
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={disabled || currentPage <= 1}
          className="rounded-lg border border-emerald-900/15 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#172B24] transition-colors hover:bg-emerald-50 hover:border-[#087A50]/40 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Previous
        </button>
        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={disabled || currentPage >= totalPages}
          className="rounded-lg border border-emerald-900/15 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#172B24] transition-colors hover:bg-emerald-50 hover:border-[#087A50]/40 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </nav>
  );
}
