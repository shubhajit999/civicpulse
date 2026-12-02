import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  INVITE_EXPIRY_PRESETS,
  STAFF_INVITE_ROLE_OPTIONS,
  createStaffInvitation,
  listOrgDepartments,
  listOrgInvitations,
  revokeStaffInvitation,
} from '../../services/orgManagementService.js';
import { getRoleLabel } from '../../utils/rbac.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getInviteStatusMeta(invite) {
  if (invite.revoked_at) {
    return {
      key: 'revoked',
      label: 'Revoked',
      badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
    };
  }
  if (invite.accepted_at) {
    return {
      key: 'accepted',
      label: 'Accepted',
      badgeClass: 'border-emerald-200 bg-emerald-50 text-[#075B3D]',
    };
  }
  const expiresMs = new Date(invite.expires_at).getTime();
  if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
    return {
      key: 'expired',
      label: 'Expired',
      badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
    };
  }
  return {
    key: 'pending',
    label: 'Pending',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-900',
  };
}

export function OrgInvitesPage() {
  const { activeMembership, hasPermission } = useAuth();
  const orgId = activeMembership?.organization_id || '';
  const orgName = activeMembership?.organization_name || 'your organization';

  const canManageInvites = hasPermission('invite:create_org_staff');
  const canViewDepartments = hasPermission('issue:view_org');

  const [invitations, setInvitations] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loadingInvites, setLoadingInvites] = useState(Boolean(orgId && canManageInvites));
  const [loadError, setLoadError] = useState('');
  const [deptLoadError, setDeptLoadError] = useState('');

  // Form state
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('moderator');
  const [departmentId, setDepartmentId] = useState('');
  const [expiresInHours, setExpiresInHours] = useState('48');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  // Ephemeral one-time creation token (never persisted to storage, URLs, or logs)
  const [createdInvite, setCreatedInvite] = useState(null);
  const [copiedToken, setCopiedToken] = useState(false);

  // Revoke state
  const [confirmRevokeId, setConfirmRevokeId] = useState(null);
  const [revokingId, setRevokingId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [actionBanner, setActionBanner] = useState('');

  const activeDepartments = useMemo(
    () => (departments || []).filter((dept) => dept.is_active),
    [departments],
  );

  // Clear one-time token from memory on unmount or workspace organization change.
  useEffect(() => {
    setCreatedInvite(null);
    setCopiedToken(false);
    return () => {
      setCreatedInvite(null);
    };
  }, [orgId]);

  const fetchInvitations = useCallback(async () => {
    if (!orgId || !canManageInvites) {
      setLoadingInvites(false);
      return;
    }

    setLoadingInvites(true);
    setLoadError('');
    try {
      const rows = await listOrgInvitations(orgId);
      setInvitations(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setLoadError(err.userMessage || 'Unable to load organization staff invitations.');
      setInvitations([]);
    } finally {
      setLoadingInvites(false);
    }
  }, [orgId, canManageInvites]);

  const fetchDepartments = useCallback(async () => {
    if (!orgId || !canViewDepartments) return;
    setDeptLoadError('');
    try {
      const rows = await listOrgDepartments(orgId);
      setDepartments(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setDeptLoadError(err.userMessage || 'Unable to load organization departments.');
      setDepartments([]);
    }
  }, [orgId, canViewDepartments]);

  useEffect(() => {
    fetchInvitations();
    fetchDepartments();
  }, [fetchInvitations, fetchDepartments]);

  const handleRoleChange = (nextRole) => {
    setRole(nextRole);
    setFormError('');
    if (nextRole !== 'department_admin') {
      setDepartmentId('');
    }
  };

  const handleCreateInvitation = async (event) => {
    event.preventDefault();
    if (!canManageInvites || !orgId || creating) return;

    setFormError('');
    setActionError('');
    setActionBanner('');
    setCreatedInvite(null);
    setCopiedToken(false);

    const cleanedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanedEmail)) {
      setFormError('Please enter a valid staff email address.');
      return;
    }

    if (role !== 'moderator' && role !== 'department_admin') {
      setFormError('Organization Admins may invite only Moderator or Department Admin roles.');
      return;
    }

    if (role === 'department_admin' && !departmentId) {
      setFormError('Please select a target department for the Department Admin invitation.');
      return;
    }

    const trimmedHours = String(expiresInHours).trim();
    const parsedHours = Number(trimmedHours);
    if (!trimmedHours || !Number.isInteger(parsedHours) || parsedHours < 1 || parsedHours > 168) {
      setFormError('Invitation expiry must be a whole number between 1 and 168 hours.');
      return;
    }

    setCreating(true);
    try {
      const response = await createStaffInvitation({
        email: cleanedEmail,
        role,
        organization_id: orgId,
        department_id: role === 'department_admin' ? departmentId : null,
        expires_in_hours: parsedHours,
      });

      setCreatedInvite(response);
      setEmail('');
      if (role === 'department_admin') {
        setDepartmentId('');
      }
      setExpiresInHours('48');
      await fetchInvitations();
    } catch (err) {
      setFormError(err.userMessage || 'Unable to create staff invitation.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyToken = async () => {
    if (!createdInvite?.invite_token) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(createdInvite.invite_token);
        setCopiedToken(true);
      }
    } catch {
      setCopiedToken(false);
    }
  };

  const handleRevokeInvitation = async (inviteId) => {
    if (!canManageInvites || revokingId) return;

    setActionError('');
    setActionBanner('');
    setRevokingId(inviteId);
    try {
      const revoked = await revokeStaffInvitation(inviteId);
      setConfirmRevokeId(null);
      setActionBanner(`Invitation for ${revoked.email} has been revoked.`);
      await fetchInvitations();
    } catch (err) {
      setConfirmRevokeId(null);
      setActionError(err.userMessage || 'Unable to revoke invitation.');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
          Organization Administration
        </span>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight">Staff Invitations</h2>
        <p className="mt-1 text-sm text-emerald-50/90">
          Invite Moderators and Department Admins to{' '}
          <span className="font-bold text-white">{orgName}</span>. Invitation tokens are shown only
          once upon creation and cannot be retrieved later.
        </p>
      </section>

      {!orgId && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          Active workspace is missing an organization context.
        </div>
      )}

      {actionBanner && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-[#075B3D]"
        >
          {actionBanner}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          {actionError}
        </div>
      )}

      {createdInvite && (
        <section
          aria-label="One-time invitation token"
          role="status"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-5 shadow-xs space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-amber-950">
                One-Time Invitation Token Created
              </h3>
              <p className="mt-1 text-xs text-amber-900">
                Share this token securely with{' '}
                <span className="font-semibold">{createdInvite.email}</span> (
                {getRoleLabel(createdInvite.role)}
                {createdInvite.department_name ? ` — ${createdInvite.department_name}` : ''}). It
                will not be shown again once dismissed and is required on the Activate Staff
                Invitation page (<code className="font-mono">/accept-invite</code>).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCreatedInvite(null);
                setCopiedToken(false);
              }}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Dismiss Token
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code
              data-testid="one-time-invite-token"
              className="flex-1 break-all rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 font-mono text-xs text-[#172B24] select-all"
            >
              {createdInvite.invite_token}
            </code>
            <button
              type="button"
              onClick={handleCopyToken}
              className="rounded-xl bg-[#087A50] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#075B3D] shrink-0"
            >
              {copiedToken ? 'Copied' : 'Copy Token'}
            </button>
          </div>

          <p className="text-xs text-amber-800">
            Expires at: {formatTimestamp(createdInvite.expires_at)}
          </p>
        </section>
      )}

      {canManageInvites && orgId && (
        <section
          aria-label="Create staff invitation"
          className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6"
        >
          <h3 className="text-base font-bold text-[#172B24]">Create Staff Invitation</h3>
          <p className="mt-1 text-xs text-slate-500">
            Department Admin invitations must target an active department; Moderator invitations are
            organization-wide and must omit a department.
          </p>

          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {formError}
            </div>
          )}

          {deptLoadError && role === 'department_admin' && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
            >
              {deptLoadError}
            </div>
          )}

          <form onSubmit={handleCreateInvitation} className="mt-4 space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="invite-email-input"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Staff Email Address
                </label>
                <input
                  id="invite-email-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff.member@example.com"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="invite-role-select"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Role
                </label>
                <select
                  id="invite-role-select"
                  value={role}
                  onChange={(e) => handleRoleChange(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  {STAFF_INVITE_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {role === 'department_admin' ? (
                <div>
                  <label
                    htmlFor="invite-dept-select"
                    className="mb-1 block text-xs font-semibold text-[#172B24]"
                  >
                    Target Department (Required)
                  </label>
                  <select
                    id="invite-dept-select"
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  >
                    <option value="">Select active department</option>
                    {activeDepartments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                  {activeDepartments.length === 0 && !deptLoadError && (
                    <p className="mt-1 text-xs text-amber-700">
                      No active departments found.{' '}
                      <Link to="/admin/org/departments" className="underline font-semibold">
                        Create a department first
                      </Link>
                      .
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] px-3.5 py-2 text-xs text-slate-600 flex items-center">
                  Moderator invitations apply across the entire organization and do not take a
                  department.
                </div>
              )}

              <div>
                <label
                  htmlFor="invite-expiry-hours"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Expiry (1–168 hours)
                </label>
                <input
                  id="invite-expiry-hours"
                  type="number"
                  min={1}
                  max={168}
                  step={1}
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {INVITE_EXPIRY_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setExpiresInHours(String(preset.value))}
                      className={`rounded-lg border px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                        String(preset.value) === String(expiresInHours)
                          ? 'border-[#087A50] bg-[#087A50] text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-emerald-50'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-[#FACC15] px-5 py-2 text-sm font-bold text-[#172B24] shadow-xs transition-colors hover:bg-yellow-300 disabled:opacity-60"
              >
                {creating ? 'Creating Invitation...' : 'Send Staff Invitation'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section
        aria-label="Organization invitations list"
        className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#172B24]">Invitation History</h3>
            <p className="text-xs text-slate-500">
              Tokens are hashed server-side and are never returned by the invitation directory.
            </p>
          </div>
          {canManageInvites && (
            <button
              type="button"
              onClick={fetchInvitations}
              disabled={loadingInvites}
              className="rounded-xl border border-emerald-900/15 bg-[#F5F8F6] px-3.5 py-1.5 text-xs font-semibold text-[#172B24] hover:bg-emerald-50 disabled:opacity-60"
            >
              Refresh
            </button>
          )}
        </div>

        {!canManageInvites ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            You do not have <code className="font-mono">invite:create_org_staff</code> permission.
          </div>
        ) : loadingInvites ? (
          <div className="py-8 text-center text-sm font-medium text-[#075B3D]" role="status">
            Loading invitations...
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <p className="text-sm text-rose-800">{loadError}</p>
            <button
              type="button"
              onClick={fetchInvitations}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Retry
            </button>
          </div>
        ) : invitations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-emerald-900/20 bg-[#F5F8F6] p-6 text-center text-sm text-slate-600">
            No staff invitations have been issued for this organization yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-emerald-900/10">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-[#F5F8F6] text-left text-xs font-bold uppercase tracking-wider text-[#075B3D]">
                <tr>
                  <th className="px-4 py-3">Invitee</th>
                  <th className="px-4 py-3">Role &amp; Scope</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {invitations.map((invite) => {
                  const statusMeta = getInviteStatusMeta(invite);
                  const isPending = statusMeta.key === 'pending';
                  const isRevoking = revokingId === invite.id;

                  return (
                    <tr key={invite.id} className="hover:bg-[#F5F8F6]/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#172B24]">{invite.email}</p>
                        <p className="text-xs text-slate-400">
                          Sent {formatTimestamp(invite.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <p className="font-semibold text-[#172B24]">{getRoleLabel(invite.role)}</p>
                        <p className="text-xs text-slate-500">
                          {invite.department_name || 'Organization-wide'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 text-xs">
                        {formatTimestamp(invite.expires_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isPending && canManageInvites ? (
                          confirmRevokeId === invite.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => handleRevokeInvitation(invite.id)}
                                className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                              >
                                {isRevoking ? 'Revoking...' : 'Confirm Revoke'}
                              </button>
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => setConfirmRevokeId(null)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(revokingId)}
                              onClick={() => {
                                setActionError('');
                                setConfirmRevokeId(invite.id);
                              }}
                              className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                            >
                              Revoke
                            </button>
                          )
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
