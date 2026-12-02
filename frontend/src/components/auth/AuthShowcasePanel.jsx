import { useState } from 'react';

export function AuthSplitLayout({ badge, title, subtitle, highlights = [], children }) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-14">
      <div className="overflow-hidden rounded-3xl border border-emerald-900/10 bg-white shadow-lg lg:grid lg:grid-cols-12">
        {/* Left Emerald Civic Showcase Panel */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#087A50] via-[#076944] to-[#075B3D] p-7 text-white sm:p-10 lg:col-span-5 lg:flex lg:flex-col lg:justify-between">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'radial-gradient(circle at 18% 18%, rgba(250, 204, 21, 0.35), transparent 45%), radial-gradient(circle at 85% 85%, rgba(255, 255, 255, 0.25), transparent 50%)',
            }}
          />

          <div className="relative space-y-5">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-50">
              <span className="h-2 w-2 rounded-full bg-[#FACC15]" aria-hidden="true" />
              {badge}
            </span>

            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                {title}
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-emerald-50/90">{subtitle}</p>
            </div>

            {/* Local Civic SVG Illustration */}
            <div
              aria-hidden="true"
              className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs"
            >
              <svg viewBox="0 0 280 120" fill="none" className="w-full h-auto">
                <rect x="8" y="88" width="264" height="6" rx="3" fill="rgba(255,255,255,0.22)" />
                <rect x="26" y="42" width="38" height="46" rx="6" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.3)" />
                <rect x="36" y="52" width="8" height="8" rx="1.5" fill="#FACC15" />
                <rect x="48" y="52" width="8" height="8" rx="1.5" fill="rgba(255,255,255,0.55)" />
                <rect x="36" y="66" width="8" height="8" rx="1.5" fill="rgba(255,255,255,0.55)" />
                <rect x="48" y="66" width="8" height="8" rx="1.5" fill="rgba(255,255,255,0.55)" />

                <rect x="76" y="24" width="52" height="64" rx="8" fill="rgba(255,255,255,0.2)" stroke="rgba(255,255,255,0.38)" />
                <path d="M102 14v10M97 19h10" stroke="#FACC15" strokeWidth="2.5" strokeLinecap="round" />
                <rect x="88" y="36" width="10" height="10" rx="2" fill="rgba(255,255,255,0.7)" />
                <rect x="106" y="36" width="10" height="10" rx="2" fill="#FACC15" />
                <rect x="88" y="54" width="10" height="10" rx="2" fill="rgba(255,255,255,0.7)" />
                <rect x="106" y="54" width="10" height="10" rx="2" fill="rgba(255,255,255,0.7)" />
                <rect x="96" y="72" width="12" height="16" rx="2" fill="rgba(14,41,31,0.55)" />

                {/* Location pin & verified check */}
                <path
                  d="M174 34c-11.046 0-20 8.954-20 20 0 14 20 34 20 34s20-20 20-34c0-11.046-8.954-20-20-20Z"
                  fill="#FACC15"
                />
                <circle cx="174" cy="54" r="7" fill="#075B3D" />
                <circle cx="234" cy="56" r="20" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.45)" />
                <path
                  d="M225 56l6 6 12-13"
                  stroke="#FACC15"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>

          {highlights.length > 0 && (
            <ul className="relative mt-6 space-y-2.5 text-xs text-emerald-50/90">
              {highlights.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#FACC15]"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Right Form Column */}
        <div className="p-6 sm:p-10 lg:col-span-7">{children}</div>
      </div>
    </div>
  );
}

export function SecretInput({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  required = false,
  className = '',
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="mt-1 flex items-center rounded-xl border border-slate-300 bg-white focus-within:border-[#087A50] focus-within:ring-2 focus-within:ring-[#087A50]/20">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        required={required}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={`min-w-0 flex-1 rounded-l-xl bg-transparent py-2.5 pl-3.5 pr-1.5 text-sm text-[#172B24] placeholder:font-sans placeholder:text-xs sm:placeholder:text-sm focus:outline-none ${className}`}
      />
      <button
        type="button"
        aria-label={visible ? 'Hide value' : 'Show value'}
        aria-pressed={visible}
        onClick={() => setVisible((prev) => !prev)}
        className="mr-1.5 shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#075B3D] hover:bg-emerald-50"
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
