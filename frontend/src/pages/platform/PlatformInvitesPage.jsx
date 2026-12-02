import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { INVITE_EXPIRY_PRESETS } from '../../services/orgManagementService.js';
import {
  createOrgAdminInvitation,
  listOrgAdminInvitations,
  listPlatformOrganizations,
  revokeOrgAdminInvitation,
} from '../../services/platformService.js';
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

export function PlatformInvitesPage() {
  const { hasPermission } = useAuth();
  const canManageInvites = hasPermission('invite:create_org_admin');
  const canListOrganizations = hasPermission('org:manage');

  const [organizations, setOrganizations] = useState([]);
  const [orgLoadError, setOrgLoadError] = useState('');

  const [filterOrgId, setFilterOrgId] = useState('');
  const [invitations, setInvitations] = useState([]);
  const [loadingInvites, setLoadingInvites] = useState(Boolean(canManageInvites));
  const [loadError, setLoadError] = useState('');

  // Form state
  const [email, setEmail] = useState('');
  const [organizationId, setOrganizationId] = useState('');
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

  const activeOrganizations = useMemo(
    () => (organizations || []).filter((org) => org.is_active),
    [organizations],
  );

  // Clear one-time token from memory on unmount.
  useEffect(() => {
    return () => {
      setCreatedInvite(null);
    };
  }, []);

  const fetchOrganizations = useCallback(async () => {
    if (!canListOrganizations) return;
    setOrgLoadError('');
    try {
      const rows = await listPlatformOrganizations();
      setOrganizations(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setOrgLoadError(err.userMessage || 'Unable to load platform organizations.');
      setOrganizations([]);
    }
  }, [canListOrganizations]);

  const fetchInvitations = useCallback(async () => {
    if (!canManageInvites) {
      setLoadingInvites(false);
      return;
    }

    setLoadingInvites(true);
    setLoadError('');
    try {
      const rows = await listOrgAdminInvitations(filterOrgId || null);
      setInvitations(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setLoadError(err.userMessage || 'Unable to load Organization Admin invitations.');
      setInvitations([]);
    } finally {
      setLoadingInvites(false);
    }
  }, [canManageInvites, filterOrgId]);

  useEffect(() => {
    fetchOrganizations();
  }, [fetchOrganizations]);

  useEffect(() => {
    fetchInvitations();
  }, [fetchInvitations]);

  const handleCreateInvitation = async (event) => {
    event.preventDefault();
    if (!canManageInvites || creating) return;

    setFormError('');
    setActionError('');
    setActionBanner('');
    setCreatedInvite(null);
    setCopiedToken(false);

    const cleanedEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanedEmail)) {
      setFormError('Please enter a valid Organization Admin email address.');
      return;
    }

    if (!organizationId) {
      setFormError('Please select a target organization.');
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
      const response = await createOrgAdminInvitation({
        email: cleanedEmail,
        organization_id: organizationId,
        expires_in_hours: parsedHours,
      });

      setCreatedInvite(response);
      setEmail('');
      setOrganizationId('');
      setExpiresInHours('48');
      await fetchInvitations();
    } catch (err) {
      setFormError(err.userMessage || 'Unable to create Organization Admin invitation.');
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
      const revoked = await revokeOrgAdminInvitation(inviteId);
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
          Platform Administration
        </span>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight">
          Organization Admin Invitations
        </h2>
        <p className="mt-1 text-sm text-emerald-50/90">
          Invite primary Organization Administrators for onboarded organizations. Invitation tokens
          are displayed only once upon creation and cannot be retrieved later.
        </p>
      </section>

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
                {createdInvite.organization_name ? ` — ${createdInvite.organization_name}` : ''}).
                It will not be shown again once dismissed and is required on{' '}
                <code className="font-mono">/accept-invite</code>.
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

      {canManageInvites && (
        <section
          aria-label="Create organization admin invitation"
          className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6"
        >
          <h3 className="text-base font-bold text-[#172B24]">Invite Organization Admin</h3>
          <p className="mt-1 text-xs text-slate-500">
            Organization Admin invitations are organization-wide and always omit any department.
          </p>

          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {formError}
            </div>
          )}

          {orgLoadError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
            >
              {orgLoadError}
            </div>
          )}

          {!canListOrganizations && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Organization selection requires <code className="font-mono">org:manage</code>{' '}
              permission to load available organizations.
            </div>
          )}

          <form onSubmit={handleCreateInvitation} className="mt-4 space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="platform-invite-email"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Admin Email Address
                </label>
                <input
                  id="platform-invite-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="org.admin@example.com"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="platform-invite-org"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Target Organization
                </label>
                <select
                  id="platform-invite-org"
                  value={organizationId}
                  onChange={(e) => setOrganizationId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  <option value="">Select active organization</option>
                  {activeOrganizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
                {canListOrganizations && activeOrganizations.length === 0 && !orgLoadError && (
                  <p className="mt-1 text-xs text-amber-700">
                    No active organizations available.{' '}
                    <Link to="/platform/organizations" className="underline font-semibold">
                      Create an organization first
                    </Link>
                    .
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] px-3.5 py-2 text-xs text-slate-600 flex items-center">
                Role is fixed to <span className="mx-1 font-bold text-[#172B24]">Organization Admin</span>{' '}
                with organization-wide scope (no department).
              </div>

              <div>
                <label
                  htmlFor="platform-invite-expiry"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Expiry (1–168 hours)
                </label>
                <input
                  id="platform-invite-expiry"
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
                {creating ? 'Creating Invitation...' : 'Send Organization Admin Invitation'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section
        aria-label="Platform invitations list"
        className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#172B24]">
              Organization Admin Invitation History
            </h3>
            <p className="text-xs text-slate-500">
              Tokens are hashed server-side and are never returned in invitation listings.
            </p>
          </div>

          {canManageInvites && (
            <div className="flex flex-wrap items-center gap-2">
              {canListOrganizations && (
                <select
                  aria-label="Filter invitations by organization"
                  value={filterOrgId}
                  onChange={(e) => setFilterOrgId(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#172B24] focus:border-[#087A50] focus:outline-none"
                >
                  <option value="">All organizations</option>
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={fetchInvitations}
                disabled={loadingInvites}
                className="rounded-xl border border-emerald-900/15 bg-[#F5F8F6] px-3.5 py-1.5 text-xs font-semibold text-[#172B24] hover:bg-emerald-50 disabled:opacity-60"
              >
                Refresh
              </button>
            </div>
          )}
        </div>

        {!canManageInvites ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            You do not have <code className="font-mono">invite:create_org_admin</code> permission.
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
            No Organization Admin invitations found.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-emerald-900/10">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-[#F5F8F6] text-left text-xs font-bold uppercase tracking-wider text-[#075B3D]">
                <tr>
                  <th className="px-4 py-3">Invitee</th>
                  <th className="px-4 py-3">Organization &amp; Role</th>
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
                        <p className="font-semibold text-[#172B24]">
                          {invite.organization_name || invite.organization_id || '—'}
                        </p>
                        <p className="text-xs text-slate-500">{getRoleLabel(invite.role)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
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
