const STATUS_META = {
  submitted: {
    label: 'Submitted',
    classes: 'bg-slate-100 text-slate-800 border-slate-200',
    dotClass: 'bg-slate-500',
  },
  under_review: {
    label: 'Under Review',
    classes: 'bg-amber-50 text-amber-900 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  assigned: {
    label: 'Assigned',
    classes: 'bg-sky-50 text-sky-900 border-sky-200',
    dotClass: 'bg-sky-500',
  },
  in_progress: {
    label: 'In Progress',
    classes: 'bg-yellow-50 text-amber-900 border-yellow-300',
    dotClass: 'bg-[#FACC15]',
  },
  resolved: {
    label: 'Resolved',
    classes: 'bg-emerald-50 text-[#075B3D] border-emerald-200',
    dotClass: 'bg-[#087A50]',
  },
  rejected: {
    label: 'Rejected',
    classes: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
  },
  duplicate: {
    label: 'Duplicate',
    classes: 'bg-purple-50 text-purple-800 border-purple-200',
    dotClass: 'bg-purple-500',
  },
};

export function formatStatusLabel(status) {
  return STATUS_META[status]?.label || String(status || '').replaceAll('_', ' ');
}

export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || {
    label: formatStatusLabel(status),
    classes: 'bg-slate-100 text-slate-800 border-slate-200',
    dotClass: 'bg-slate-500',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.classes}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
}
