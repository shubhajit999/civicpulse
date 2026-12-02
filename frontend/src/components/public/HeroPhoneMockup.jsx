export function HeroPhoneMockup() {
  const sampleCategories = [
    {
      title: 'Potholes & Road Damage',
      subtitle: 'Surface cracks, sinkholes, uneven crossings',
      status: 'Submitted',
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 text-[#087A50]" aria-hidden="true">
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
      subtitle: 'Overflowing bins, uncollected waste',
      status: 'In Progress',
      badgeClass: 'bg-emerald-100 text-[#075B3D] border-emerald-200',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 text-[#087A50]" aria-hidden="true">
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
      subtitle: 'Dark walkways, flickering or damaged poles',
      status: 'Resolved',
      badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-200',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 text-[#087A50]" aria-hidden="true">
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
  ];

  return (
    <figure
      aria-label="Illustration of CivicPulse mobile issue reporting interface"
      className="relative mx-auto w-full max-w-[320px] select-none"
    >
      {/* Subtle decorative backdrop glow */}
      <div
        aria-hidden="true"
        className="absolute -inset-4 rounded-[2.75rem] bg-gradient-to-tr from-[#FACC15]/25 via-emerald-300/20 to-white/15 blur-xl"
      />

      {/* Smartphone chassis */}
      <div
        aria-hidden="true"
        className="relative rounded-[2.4rem] border-[6px] border-[#0E291F] bg-[#F5F8F6] p-3 shadow-2xl ring-1 ring-white/25"
      >
        {/* Top speaker notch */}
        <div className="mx-auto mb-3 flex w-24 items-center justify-center gap-1.5 rounded-full bg-[#0E291F] py-1">
          <span className="h-1.5 w-10 rounded-full bg-emerald-800" />
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
        </div>

        {/* App top bar */}
        <div className="rounded-2xl bg-[#075B3D] px-3.5 py-3 text-white shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#FACC15] text-xs font-extrabold text-[#172B24]">
                CP
              </span>
              <div>
                <p className="text-xs font-bold leading-tight">CivicPulse</p>
                <p className="text-[10px] text-emerald-100/90">Issue Reporting Preview</p>
              </div>
            </div>
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-[#FACC15]">
              Mobile UI
            </span>
          </div>
        </div>

        {/* Mini map & location preview */}
        <div className="mt-3 rounded-xl border border-emerald-900/10 bg-white p-3 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#172B24]">
            <span>1. Pin Location & Photo</span>
            <span className="text-[#087A50]">Grid Protected</span>
          </div>
          <div className="mt-2 flex items-center gap-2.5 rounded-lg bg-[#F5F8F6] px-2.5 py-2 border border-emerald-900/10">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#087A50]/10 text-[#087A50]">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <path
                  d="M12 21s6-5.69 6-10.5a6 6 0 1 0-12 0C6 15.31 12 21 12 21Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <circle cx="12" cy="10.5" r="2" fill="currentColor" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-[#172B24]">
                Select Organization & Pin
              </p>
              <p className="truncate text-[10px] text-slate-500">
                Exact coordinates stay private on public map
              </p>
            </div>
          </div>
        </div>

        {/* Example category cards */}
        <div className="mt-2.5 space-y-2">
          <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-[#075B3D]">
            Example Civic Categories
          </p>
          {sampleCategories.map((item) => (
            <div
              key={item.title}
              className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/10 bg-white px-3 py-2.5 shadow-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#087A50]/10">
                  {item.icon}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#172B24]">{item.title}</p>
                  <p className="truncate text-[10px] text-slate-500">{item.subtitle}</p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.badgeClass}`}
              >
                {item.status}
              </span>
            </div>
          ))}
        </div>

        {/* Bottom mock action bar */}
        <div className="mt-3 rounded-xl bg-[#FACC15] px-3 py-2 text-center text-xs font-bold text-[#172B24] shadow-xs">
          Submit & Track Progress
        </div>

        {/* Home indicator */}
        <div className="mx-auto mt-3 h-1 w-20 rounded-full bg-slate-300" />
      </div>
    </figure>
  );
}
