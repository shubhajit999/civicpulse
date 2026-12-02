import { useCallback, useEffect, useState } from 'react';
import { formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  createPlatformOrganization,
  listPlatformOrganizations,
} from '../../services/platformService.js';
import { PUBLIC_ORG_TYPE_OPTIONS } from '../../services/publicService.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function getOrgTypeLabel(value) {
  return PUBLIC_ORG_TYPE_OPTIONS.find((opt) => opt.value === value)?.label || value;
}

function validateOrganizationForm({ name, slug, type, centerLat, centerLng }) {
  const cleanedName = (name || '').trim();
  if (cleanedName.length < 2) {
    return 'Organization name must be at least 2 characters long.';
  }
  if (cleanedName.length > 200) {
    return 'Organization name must not exceed 200 characters.';
  }

  const cleanedSlug = (slug || '').trim().toLowerCase();
  if (cleanedSlug.length < 2 || cleanedSlug.length > 120 || !SLUG_PATTERN.test(cleanedSlug)) {
    return 'Slug must be 2–120 characters using lowercase letters, numbers, and single hyphens.';
  }

  if (!PUBLIC_ORG_TYPE_OPTIONS.some((opt) => opt.value === type)) {
    return 'Please select a valid organization type.';
  }

  const latRaw = String(centerLat ?? '').trim();
  const lngRaw = String(centerLng ?? '').trim();
  const lat = Number(latRaw);
  const lng = Number(lngRaw);

  if (!latRaw || Number.isNaN(lat) || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return 'Center latitude must be a valid number between -90 and 90.';
  }
  if (!lngRaw || Number.isNaN(lng) || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return 'Center longitude must be a valid number between -180 and 180.';
  }

  return '';
}

export function PlatformOrganizationsPage() {
  const { hasPermission } = useAuth();
  const canListOrganizations = hasPermission('org:manage');
  const canCreateOrganization = hasPermission('org:create');

  const [organizations, setOrganizations] = useState([]);
  const [loading, setLoading] = useState(Boolean(canListOrganizations));
  const [loadError, setLoadError] = useState('');

  // Create form state
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [type, setType] = useState('university');
  const [centerLat, setCenterLat] = useState('');
  const [centerLng, setCenterLng] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  const fetchOrganizations = useCallback(async () => {
    if (!canListOrganizations) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError('');
    try {
      const rows = await listPlatformOrganizations();
      setOrganizations(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setLoadError(err.userMessage || 'Unable to load platform organizations.');
      setOrganizations([]);
    } finally {
      setLoading(false);
    }
  }, [canListOrganizations]);

  useEffect(() => {
    fetchOrganizations();
  }, [fetchOrganizations]);

  const handleCreateOrganization = async (event) => {
    event.preventDefault();
    if (!canCreateOrganization || creating) return;

    setFormError('');
    setSuccessBanner('');

    const validationMsg = validateOrganizationForm({
      name,
      slug,
      type,
      centerLat,
      centerLng,
    });
    if (validationMsg) {
      setFormError(validationMsg);
      return;
    }

    setCreating(true);
    try {
      const created = await createPlatformOrganization({
        name,
        slug,
        type,
        center_lat: centerLat,
        center_lng: centerLng,
      });
      setName('');
      setSlug('');
      setType('university');
      setCenterLat('');
      setCenterLng('');
      setSuccessBanner(`Organization "${created.name}" (${created.slug}) created.`);
      if (canListOrganizations) {
        await fetchOrganizations();
      } else {
        setOrganizations((prev) => [...prev, created]);
      }
    } catch (err) {
      setFormError(err.userMessage || 'Unable to create organization.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
          Platform Administration
        </span>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight">Platform Organizations</h2>
        <p className="mt-1 text-sm text-emerald-50/90">
          Onboard and review multi-tenant civic organizations across the platform.
        </p>
      </section>

      {successBanner && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-[#075B3D]"
        >
          {successBanner}
        </div>
      )}

      {canCreateOrganization && (
        <section
          aria-label="Create organization"
          className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6"
        >
          <h3 className="text-base font-bold text-[#172B24]">Create Organization</h3>
          <p className="mt-1 text-xs text-slate-500">
            Provide a unique URL-safe slug and geographic map center coordinates for the
            organization.
          </p>

          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {formError}
            </div>
          )}

          <form onSubmit={handleCreateOrganization} className="mt-4 space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="org-create-name"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Organization Name
                </label>
                <input
                  id="org-create-name"
                  type="text"
                  maxLength={200}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Alpha University"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="org-create-slug"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Organization Slug
                </label>
                <input
                  id="org-create-slug"
                  type="text"
                  maxLength={120}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="e.g., alpha-university"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="org-create-type"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Organization Type
                </label>
                <select
                  id="org-create-type"
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  {PUBLIC_ORG_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="org-create-lat"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Center Latitude
                </label>
                <input
                  id="org-create-lat"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  value={centerLat}
                  onChange={(e) => setCenterLat(e.target.value)}
                  placeholder="e.g., 28.6139"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="org-create-lng"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Center Longitude
                </label>
                <input
                  id="org-create-lng"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  value={centerLng}
                  onChange={(e) => setCenterLng(e.target.value)}
                  placeholder="e.g., 77.2090"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-[#FACC15] px-5 py-2 text-sm font-bold text-[#172B24] shadow-xs transition-colors hover:bg-yellow-300 disabled:opacity-60"
              >
                {creating ? 'Creating...' : 'Create Organization'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section
        aria-label="Platform organizations list"
        className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#172B24]">Organization Directory</h3>
            <p className="text-xs text-slate-500">
              {canListOrganizations
                ? `${organizations.length} organization${organizations.length === 1 ? '' : 's'} registered on the platform.`
                : 'Listing organizations requires org:manage permission.'}
            </p>
          </div>
          {canListOrganizations && (
            <button
              type="button"
              onClick={fetchOrganizations}
              disabled={loading}
              className="rounded-xl border border-emerald-900/15 bg-[#F5F8F6] px-3.5 py-1.5 text-xs font-semibold text-[#172B24] hover:bg-emerald-50 disabled:opacity-60"
            >
              Refresh
            </button>
          )}
        </div>

        {!canListOrganizations ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            You do not have <code className="font-mono">org:manage</code> permission to list
            platform organizations.
          </div>
        ) : loading ? (
          <div className="py-8 text-center text-sm font-medium text-[#075B3D]" role="status">
            Loading organizations...
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <p className="text-sm text-rose-800">{loadError}</p>
            <button
              type="button"
              onClick={fetchOrganizations}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Retry
            </button>
          </div>
        ) : organizations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-emerald-900/20 bg-[#F5F8F6] p-6 text-center text-sm text-slate-600">
            No organizations have been registered on the platform yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-emerald-900/10">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-[#F5F8F6] text-left text-xs font-bold uppercase tracking-wider text-[#075B3D]">
                <tr>
                  <th className="px-4 py-3">Organization</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Coordinates</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {organizations.map((org) => (
                  <tr key={org.id} className="hover:bg-[#F5F8F6]/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#172B24]">{org.name}</p>
                      <p className="font-mono text-xs text-slate-500">{org.slug}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{getOrgTypeLabel(org.type)}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {Number(org.center_lat).toFixed(4)}, {Number(org.center_lng).toFixed(4)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          org.is_active
                            ? 'border-emerald-200 bg-emerald-50 text-[#075B3D]'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {org.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatTimestamp(org.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
