import { useCallback, useEffect, useState } from 'react';
import { formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  createOrgDepartment,
  listOrgDepartments,
} from '../../services/orgManagementService.js';

export function OrgDepartmentsPage() {
  const { activeMembership, hasPermission } = useAuth();
  const orgId = activeMembership?.organization_id || '';
  const orgName = activeMembership?.organization_name || 'your organization';

  const canViewDepartments = hasPermission('issue:view_org');
  const canManageDepartments = hasPermission('dept:manage');

  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(Boolean(orgId && canViewDepartments));
  const [loadError, setLoadError] = useState('');

  const [departmentName, setDepartmentName] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  const fetchDepartments = useCallback(async () => {
    if (!orgId || !canViewDepartments) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError('');
    try {
      const rows = await listOrgDepartments(orgId);
      setDepartments(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setLoadError(err.userMessage || 'Unable to load organization departments.');
      setDepartments([]);
    } finally {
      setLoading(false);
    }
  }, [orgId, canViewDepartments]);

  useEffect(() => {
    fetchDepartments();
  }, [fetchDepartments]);

  const handleCreateDepartment = async (event) => {
    event.preventDefault();
    if (!canManageDepartments || !orgId || creating) return;

    setFormError('');
    setSuccessBanner('');

    const cleaned = departmentName.trim();
    if (cleaned.length < 2) {
      setFormError('Department name must be at least 2 characters long.');
      return;
    }
    if (cleaned.length > 150) {
      setFormError('Department name must not exceed 150 characters.');
      return;
    }

    setCreating(true);
    try {
      const created = await createOrgDepartment(orgId, { name: cleaned });
      setDepartmentName('');
      setSuccessBanner(`Department "${created.name}" created.`);
      if (canViewDepartments) {
        await fetchDepartments();
      } else {
        setDepartments((prev) => [...prev, created]);
      }
    } catch (err) {
      setFormError(err.userMessage || 'Unable to create department.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
          Organization Administration
        </span>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight">Department Management</h2>
        <p className="mt-1 text-sm text-emerald-50/90">
          Manage operational departments for <span className="font-bold text-white">{orgName}</span>.
          Created departments become available for issue assignment and Department Admin invitations.
        </p>
      </section>

      {!orgId && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          Active workspace is missing an organization context. Please select an organization
          workspace.
        </div>
      )}

      {successBanner && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-[#075B3D]"
        >
          {successBanner}
        </div>
      )}

      {canManageDepartments && orgId && (
        <section
          aria-label="Create department"
          className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6"
        >
          <h3 className="text-base font-bold text-[#172B24]">Create Department</h3>
          <p className="mt-1 text-xs text-slate-500">
            Department names must be unique within your organization (2–150 characters).
          </p>

          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {formError}
            </div>
          )}

          <form
            onSubmit={handleCreateDepartment}
            className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
            noValidate
          >
            <div className="flex-1">
              <label
                htmlFor="dept-name-input"
                className="mb-1 block text-xs font-semibold text-[#172B24]"
              >
                Department Name
              </label>
              <input
                id="dept-name-input"
                type="text"
                maxLength={150}
                value={departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                placeholder="e.g., Water Works"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              />
            </div>
            <button
              type="submit"
              disabled={creating}
              className="rounded-xl bg-[#FACC15] px-5 py-2 text-sm font-bold text-[#172B24] shadow-xs transition-colors hover:bg-yellow-300 disabled:opacity-60"
            >
              {creating ? 'Creating...' : 'Create Department'}
            </button>
          </form>
        </section>
      )}

      <section
        aria-label="Organization departments list"
        className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#172B24]">Departments</h3>
            <p className="text-xs text-slate-500">
              {canViewDepartments
                ? `${departments.length} department${departments.length === 1 ? '' : 's'} registered in this organization.`
                : 'Listing departments requires issue:view_org permission.'}
            </p>
          </div>
          {canViewDepartments && (
            <button
              type="button"
              onClick={fetchDepartments}
              disabled={loading}
              className="rounded-xl border border-emerald-900/15 bg-[#F5F8F6] px-3.5 py-1.5 text-xs font-semibold text-[#172B24] hover:bg-emerald-50 disabled:opacity-60"
            >
              Refresh
            </button>
          )}
        </div>

        {!canViewDepartments ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            You do not have <code className="font-mono">issue:view_org</code> permission to view the
            organization department directory.
          </div>
        ) : loading ? (
          <div className="py-8 text-center text-sm font-medium text-[#075B3D]" role="status">
            Loading departments...
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <p className="text-sm text-rose-800">{loadError}</p>
            <button
              type="button"
              onClick={fetchDepartments}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Retry
            </button>
          </div>
        ) : departments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-emerald-900/20 bg-[#F5F8F6] p-6 text-center text-sm text-slate-600">
            No departments have been created for this organization yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-emerald-900/10">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-[#F5F8F6] text-left text-xs font-bold uppercase tracking-wider text-[#075B3D]">
                <tr>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {departments.map((dept) => (
                  <tr key={dept.id} className="hover:bg-[#F5F8F6]/70">
                    <td className="px-4 py-3 font-semibold text-[#172B24]">{dept.name}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          dept.is_active
                            ? 'border-emerald-200 bg-emerald-50 text-[#075B3D]'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {dept.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatTimestamp(dept.created_at)}</td>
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
