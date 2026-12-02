import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ReopenDecisionControls } from '../../components/admin/ReopenDecisionControls.jsx';
import { StatusTimeline, formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { SecureImage } from '../../components/media/SecureImage.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  assignIssueDepartment,
  canTransitionStatus,
  fetchAdminIssueMediaBlob,
  getAdminIssue,
  listAdminIssues,
  listScopedOrgDepartments,
  markIssueDuplicate,
  resolveAdminIssue,
  triageAdminIssue,
  updateAdminIssueStatus,
} from '../../services/adminIssueService.js';
import { validateImageFile } from '../../utils/imageValidation.js';
import { getRoleHomePath } from '../../utils/rbac.js';

export function StaffIssueDetailPage() {
  const { issueId } = useParams();
  const { activeMembership, hasPermission } = useAuth();
  const backPath = activeMembership ? getRoleHomePath(activeMembership.role) : '/admin/org';

  const canTriage = hasPermission('issue:triage');
  const canAssignDept = hasPermission('issue:assign_dept');
  const canUpdateStatus = hasPermission('issue:update_status');
  const canResolve = hasPermission('issue:resolve');
  const canMarkDuplicate = hasPermission('issue:mark_duplicate');
  const canReviewReopen = hasPermission('issue:review_reopen');

  const [issue, setIssue] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [candidateOriginals, setCandidateOriginals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  const [actionBusy, setActionBusy] = useState(false);
  const [actionSuccess, setActionSuccess] = useState('');
  const [actionError, setActionError] = useState('');

  // Triage form state
  const [triageAction, setTriageAction] = useState('under_review');
  const [triageNote, setTriageNote] = useState('');

  // Department assignment state
  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [assignNote, setAssignNote] = useState('');

  // Status update state
  const [targetStatus, setTargetStatus] = useState('');
  const [statusNote, setStatusNote] = useState('');

  // Resolution state
  const [resolutionNote, setResolutionNote] = useState('');
  const [proofFile, setProofFile] = useState(null);
  const [proofError, setProofError] = useState('');

  // Duplicate linking state
  const [originalIssueId, setOriginalIssueId] = useState('');
  const [duplicateReason, setDuplicateReason] = useState('');

  // Keep triageAction synchronized with valid options for the issue's current status.
  useEffect(() => {
    if (issue?.status === 'under_review') {
      setTriageAction('rejected');
    } else if (issue?.status === 'submitted') {
      setTriageAction('under_review');
    }
  }, [issue?.status]);

  const loadIssue = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const detail = await getAdminIssue(issueId);
      setIssue(detail);
      setSelectedDeptId(detail.department_id || '');
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to load issue details.');
      setIssue(null);
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    loadIssue();
  }, [loadIssue]);

  useEffect(() => {
    let cancelled = false;
    if (!issue?.organization_id) {
      return () => {
        cancelled = true;
      };
    }

    if (canAssignDept) {
      listScopedOrgDepartments(issue.organization_id)
        .then((list) => {
          if (!cancelled) {
            setDepartments((list || []).filter((d) => d.is_active));
          }
        })
        .catch(() => {
          if (!cancelled) setDepartments([]);
        });
    }

    if (canMarkDuplicate) {
      listAdminIssues({ organization_id: issue.organization_id, page: 1, page_size: 50 })
        .then((res) => {
          if (!cancelled) {
            const eligible = (res.items || []).filter(
              (item) =>
                item.id !== issue.id &&
                item.status !== 'duplicate' &&
                item.status !== 'rejected',
            );
            setCandidateOriginals(eligible);
          }
        })
        .catch(() => {
          if (!cancelled) setCandidateOriginals([]);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [issue?.id, issue?.organization_id, canAssignDept, canMarkDuplicate]);

  const fetchPhoto = useCallback(
    () => fetchAdminIssueMediaBlob(issueId, 'photo'),
    [issueId],
  );
  const fetchProof = useCallback(
    () => fetchAdminIssueMediaBlob(issueId, 'resolution_proof'),
    [issueId],
  );

  const availableStatusOptions = useMemo(() => {
    if (!issue) return [];
    const options = [];
    if (canUpdateStatus) {
      if (
        canTransitionStatus(issue.status, 'in_progress') &&
        issue.department_id !== null
      ) {
        options.push({ value: 'in_progress', label: 'In Progress' });
      }
      if (
        issue.status === 'in_progress' &&
        canTransitionStatus(issue.status, 'assigned') &&
        issue.department_id !== null
      ) {
        options.push({ value: 'assigned', label: 'Return to Assigned' });
      }
    }
    if (canTriage && canTransitionStatus(issue.status, 'rejected')) {
      options.push({ value: 'rejected', label: 'Rejected' });
    }
    return options;
  }, [issue, canUpdateStatus, canTriage]);

  useEffect(() => {
    if (availableStatusOptions.length > 0) {
      if (!availableStatusOptions.some((o) => o.value === targetStatus)) {
        setTargetStatus(availableStatusOptions[0].value);
      }
    } else {
      setTargetStatus('');
    }
  }, [availableStatusOptions, targetStatus]);

  const runAction = async (fn, successMsg, resetFn) => {
    if (actionBusy) return;
    setActionError('');
    setActionSuccess('');
    setActionBusy(true);
    try {
      const updated = await fn();
      setIssue(updated);
      setActionSuccess(successMsg);
      resetFn?.();
    } catch (err) {
      setActionError(err.userMessage || 'Action failed. Please check your inputs and permissions.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleTriageSubmit = async (e) => {
    e.preventDefault();
    if (triageAction === 'rejected' && !triageNote.trim()) {
      setActionError('A reason note is required when rejecting an issue.');
      return;
    }
    await runAction(
      () => triageAdminIssue(issue.id, { action: triageAction, note: triageNote }),
      triageAction === 'rejected'
        ? 'Issue marked as rejected.'
        : 'Issue moved to under review.',
      () => setTriageNote(''),
    );
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDeptId) {
      setActionError('Please choose an active department to assign.');
      return;
    }
    await runAction(
      () => assignIssueDepartment(issue.id, { department_id: selectedDeptId, note: assignNote }),
      'Department assignment updated.',
      () => setAssignNote(''),
    );
  };

  const handleStatusSubmit = async (e) => {
    e.preventDefault();
    if (!targetStatus) return;
    if (targetStatus === 'rejected' && !statusNote.trim()) {
      setActionError('A reason note is required when rejecting an issue.');
      return;
    }
    await runAction(
      () => updateAdminIssueStatus(issue.id, { status: targetStatus, note: statusNote }),
      `Issue status updated to ${targetStatus.replaceAll('_', ' ')}.`,
      () => setStatusNote(''),
    );
  };

  const handleProofFileChange = async (e) => {
    setProofError('');
    const file = e.target.files?.[0] || null;
    if (!file) {
      setProofFile(null);
      return;
    }
    const validation = await validateImageFile(file);
    if (!validation.valid) {
      setProofFile(null);
      setProofError(validation.error);
      return;
    }
    setProofFile(file);
  };

  const handleResolveSubmit = async (e) => {
    e.preventDefault();
    const cleanedNote = resolutionNote.trim();
    if (cleanedNote.length < 5 || cleanedNote.length > 2000) {
      setActionError('Resolution note must be between 5 and 2000 characters.');
      return;
    }
    if (!proofFile) {
      setActionError('Please upload a valid resolution proof image (.jpg, .jpeg, .png, .webp).');
      return;
    }
    if (proofError) {
      setActionError(proofError);
      return;
    }
    await runAction(
      () =>
        resolveAdminIssue(issue.id, {
          resolution_note: cleanedNote,
          resolution_proof: proofFile,
        }),
      'Issue marked resolved with proof.',
      () => {
        setResolutionNote('');
        setProofFile(null);
      },
    );
  };

  const handleDuplicateSubmit = async (e) => {
    e.preventDefault();
    const cleanedOriginal = originalIssueId.trim();
    const cleanedReason = duplicateReason.trim();
    if (!cleanedOriginal) {
      setActionError('Please select or enter the canonical original issue ID.');
      return;
    }
    if (cleanedOriginal === issue.id) {
      setActionError('An issue cannot be marked as a duplicate of itself.');
      return;
    }
    if (cleanedReason.length < 5 || cleanedReason.length > 1000) {
      setActionError('Duplicate reason must be between 5 and 1000 characters.');
      return;
    }
    await runAction(
      () =>
        markIssueDuplicate(issue.id, {
          original_issue_id: cleanedOriginal,
          reason: cleanedReason,
        }),
      'Issue linked as duplicate and audit record saved.',
      () => {
        setDuplicateReason('');
      },
    );
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl rounded-2xl border border-emerald-900/10 bg-white p-6 shadow-xs">
        <p className="text-sm font-medium text-[#075B3D]" role="status">
          Loading issue details...
        </p>
      </div>
    );
  }

  if (errorMessage || !issue) {
    return (
      <div className="mx-auto max-w-5xl rounded-2xl border border-rose-200 bg-rose-50 p-6 space-y-3">
        <p className="text-sm font-medium text-rose-800" role="alert">
          {errorMessage || 'Issue not found.'}
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={loadIssue}
            className="rounded-lg border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
          <Link
            to={backPath}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Back to Queue
          </Link>
        </div>
      </div>
    );
  }

  const showTriagePanel =
    canTriage && (issue.status === 'submitted' || issue.status === 'under_review');
  const showAssignPanel =
    canAssignDept &&
    ['submitted', 'under_review', 'assigned', 'in_progress'].includes(issue.status);
  const showStatusPanel = availableStatusOptions.length > 0;
  const showResolvePanel =
    canResolve &&
    canTransitionStatus(issue.status, 'resolved') &&
    Boolean(issue.department_id);
  const showDuplicatePanel =
    canMarkDuplicate &&
    (canTransitionStatus(issue.status, 'duplicate') || issue.status === 'duplicate');

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Colored Issue Header Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-lg bg-[#FACC15] px-3 py-1 font-mono text-xs font-extrabold text-[#172B24]">
              {issue.tracking_code}
            </span>
            <StatusBadge status={issue.status} />
          </div>
          <Link
            to={backPath}
            className="rounded-xl border border-white/40 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
          >
            Back to Issue Queue
          </Link>
        </div>
        <h2 className="mt-4 text-2xl font-extrabold tracking-tight">{issue.title}</h2>
      </section>

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-[#075B3D]"
        >
          {actionSuccess}
        </div>
      )}

      {/* Core Issue & Scoped Reporter Details */}
      <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6 space-y-4">
        <p className="whitespace-pre-line text-sm leading-relaxed text-[#172B24]">
          {issue.description}
        </p>

        <dl className="grid gap-4 border-t border-emerald-900/10 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold text-slate-500">Organization</dt>
            <dd className="mt-0.5 font-semibold text-[#172B24]">{issue.organization_name}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Category</dt>
            <dd className="mt-0.5 font-semibold text-[#172B24]">
              {issue.category_name}
              {issue.custom_category_label ? ` (${issue.custom_category_label})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Assigned Department</dt>
            <dd className="mt-0.5 font-semibold text-[#172B24]">
              {issue.department_name || 'Unassigned'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Reporter</dt>
            <dd className="mt-0.5 text-slate-800">
              <p className="font-semibold text-[#172B24]">{issue.reporter_name}</p>
              <p className="text-xs text-slate-600">{issue.reporter_email}</p>
              <p className="text-xs text-slate-600">{issue.reporter_phone}</p>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Location</dt>
            <dd className="mt-0.5 text-slate-800">
              {issue.location_label ? `${issue.location_label} · ` : ''}
              <span className="font-mono text-xs">
                {issue.latitude}, {issue.longitude}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Timestamps</dt>
            <dd className="mt-0.5 text-xs text-slate-600 space-y-0.5">
              <p>Created: {formatTimestamp(issue.created_at)}</p>
              <p>Updated: {formatTimestamp(issue.updated_at)}</p>
              {issue.resolved_at && <p>Resolved: {formatTimestamp(issue.resolved_at)}</p>}
            </dd>
          </div>
        </dl>

        {issue.resolution_note && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
              Resolution Note
            </p>
            <p className="mt-1 text-sm text-[#172B24]">{issue.resolution_note}</p>
          </div>
        )}
      </section>

      {/* Permission-Gated Workflow Action Panels */}
      {(showTriagePanel ||
        showAssignPanel ||
        showStatusPanel ||
        showResolvePanel ||
        showDuplicatePanel) && (
        <section
          aria-label="Workflow actions"
          className="grid gap-4 lg:grid-cols-2"
        >
          {showTriagePanel && (
            <form
              onSubmit={handleTriageSubmit}
              className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3"
              noValidate
            >
              <h3 className="text-base font-bold text-[#172B24]">Triage Issue</h3>
              <div>
                <label
                  htmlFor="triage-action"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Triage Decision
                </label>
                <select
                  id="triage-action"
                  value={triageAction}
                  onChange={(e) => setTriageAction(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  {issue.status === 'submitted' && (
                    <option value="under_review">Move to Under Review</option>
                  )}
                  <option value="rejected">Reject Issue</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="triage-note"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Note {triageAction === 'rejected' ? '(Required for rejection)' : '(Optional)'}
                </label>
                <textarea
                  id="triage-note"
                  rows={2}
                  maxLength={1000}
                  value={triageNote}
                  onChange={(e) => setTriageNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  placeholder="Explain triage decision..."
                />
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded-xl bg-[#087A50] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#075B3D] disabled:opacity-60"
              >
                Apply Triage
              </button>
            </form>
          )}

          {showAssignPanel && (
            <form
              onSubmit={handleAssignSubmit}
              className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3"
              noValidate
            >
              <h3 className="text-base font-bold text-[#172B24]">Assign Department</h3>
              <div>
                <label
                  htmlFor="assign-dept"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Target Active Department
                </label>
                <select
                  id="assign-dept"
                  value={selectedDeptId}
                  onChange={(e) => setSelectedDeptId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  <option value="">Select department</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="assign-note"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Assignment Note (Optional)
                </label>
                <input
                  id="assign-note"
                  type="text"
                  maxLength={1000}
                  value={assignNote}
                  onChange={(e) => setAssignNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  placeholder="Instructions for department team..."
                />
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded-xl bg-[#087A50] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#075B3D] disabled:opacity-60"
              >
                Assign Department
              </button>
            </form>
          )}

          {showStatusPanel && (
            <form
              onSubmit={handleStatusSubmit}
              className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3"
              noValidate
            >
              <h3 className="text-base font-bold text-[#172B24]">Update Processing Status</h3>
              <div>
                <label
                  htmlFor="status-target"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Next Status
                </label>
                <select
                  id="status-target"
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                >
                  {availableStatusOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="status-note"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Note {targetStatus === 'rejected' ? '(Required for rejection)' : '(Optional)'}
                </label>
                <textarea
                  id="status-note"
                  rows={2}
                  maxLength={1000}
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  placeholder="Progress or transition note..."
                />
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded-xl bg-[#087A50] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#075B3D] disabled:opacity-60"
              >
                Update Status
              </button>
            </form>
          )}

          {showResolvePanel && (
            <form
              onSubmit={handleResolveSubmit}
              className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-xs space-y-3"
              noValidate
            >
              <h3 className="text-base font-bold text-[#075B3D]">Resolve Issue with Proof</h3>
              <div>
                <label
                  htmlFor="resolve-note"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Resolution Note (5–2000 characters)
                </label>
                <textarea
                  id="resolve-note"
                  rows={2}
                  maxLength={2000}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  placeholder="Describe the completed fix..."
                />
              </div>
              <div>
                <label
                  htmlFor="resolve-proof"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Resolution Proof Image (.jpg, .jpeg, .png, .webp — max 5 MB)
                </label>
                <input
                  id="resolve-proof"
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  onChange={handleProofFileChange}
                  className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-[#087A50]/25 file:bg-white file:px-3 py-1.5 file:font-semibold file:text-[#075B3D]"
                />
                {proofError && (
                  <p role="alert" className="mt-1 text-xs text-rose-700">
                    {proofError}
                  </p>
                )}
                {proofFile && !proofError && (
                  <p className="mt-1 text-xs font-semibold text-[#075B3D]">
                    Selected: {proofFile.name}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded-xl bg-[#FACC15] px-5 py-2 text-xs font-bold text-[#172B24] shadow-xs transition-colors hover:bg-yellow-300 disabled:opacity-60"
              >
                Resolve Issue
              </button>
            </form>
          )}

          {showDuplicatePanel && (
            <form
              onSubmit={handleDuplicateSubmit}
              className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3 lg:col-span-2"
              noValidate
            >
              <h3 className="text-base font-bold text-[#172B24]">
                {issue.status === 'duplicate' ? 'Relink Canonical Original Issue' : 'Mark as Duplicate'}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {candidateOriginals.length > 0 && (
                  <div>
                    <label
                      htmlFor="dup-candidate-select"
                      className="block text-xs font-semibold text-[#172B24]"
                    >
                      Quick Pick (Eligible Org Issues)
                    </label>
                    <select
                      id="dup-candidate-select"
                      value={originalIssueId}
                      onChange={(e) => setOriginalIssueId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                    >
                      <option value="">Choose canonical original...</option>
                      {candidateOriginals.map((cand) => (
                        <option key={cand.id} value={cand.id}>
                          {cand.tracking_code} — {cand.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label
                    htmlFor="dup-original-id"
                    className="block text-xs font-semibold text-[#172B24]"
                  >
                    Original Issue UUID
                  </label>
                  <input
                    id="dup-original-id"
                    type="text"
                    value={originalIssueId}
                    onChange={(e) => setOriginalIssueId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                    placeholder="Canonical original issue UUID"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="dup-reason"
                  className="block text-xs font-semibold text-[#172B24]"
                >
                  Duplicate Reason (5–1000 characters)
                </label>
                <input
                  id="dup-reason"
                  type="text"
                  maxLength={1000}
                  value={duplicateReason}
                  onChange={(e) => setDuplicateReason(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  placeholder="Why this matches the canonical issue..."
                />
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="rounded-xl bg-[#087A50] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#075B3D] disabled:opacity-60"
              >
                {issue.status === 'duplicate' ? 'Relink Duplicate' : 'Mark Duplicate'}
              </button>
            </form>
          )}
        </section>
      )}

      {/* Private Media */}
      {(issue.has_photo || issue.has_resolution_proof) && (
        <section className="grid gap-4 sm:grid-cols-2">
          {issue.has_photo && (
            <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-[#172B24]">Citizen Submitted Photo</h3>
              <SecureImage
                fetchBlob={fetchPhoto}
                enabled={issue.has_photo}
                deps={[issueId, issue.has_photo]}
                alt="Citizen submitted issue photo"
              />
            </div>
          )}
          {issue.has_resolution_proof && (
            <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-[#172B24]">Resolution Proof</h3>
              <SecureImage
                fetchBlob={fetchProof}
                enabled={issue.has_resolution_proof}
                deps={[issueId, issue.has_resolution_proof]}
                alt="Department resolution proof photo"
              />
            </div>
          )}
        </section>
      )}

      {/* Status History */}
      <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-[#172B24]">Status History</h3>
        <StatusTimeline entries={issue.status_history} showActor />
      </section>

      {/* Duplicate Audit History */}
      {issue.duplicate_history && issue.duplicate_history.length > 0 && (
        <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6 space-y-3">
          <h3 className="text-base font-bold text-[#172B24]">Duplicate Audit History</h3>
          <ul className="space-y-2">
            {issue.duplicate_history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-3.5 text-sm space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold uppercase text-[#075B3D]">
                    {entry.action.replaceAll('_', ' ')} →{' '}
                    <span className="font-mono">{entry.original_tracking_code}</span>
                  </span>
                  <span className="text-slate-500">
                    By {entry.marked_by_name} · {formatTimestamp(entry.created_at)}
                  </span>
                </div>
                <p className="text-[#172B24]">{entry.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Read-only Citizen Feedback & Reopen Requests Summary */}
      {(issue.feedback || (issue.reopen_requests && issue.reopen_requests.length > 0)) && (
        <section className="grid gap-4 sm:grid-cols-2">
          {issue.feedback && (
            <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-2">
              <h3 className="text-sm font-bold text-[#172B24]">Citizen Resolution Feedback</h3>
              <p className="text-sm text-[#172B24]">
                Rating: <span className="font-bold">{issue.feedback.rating}/5</span> ·{' '}
                {issue.feedback.is_satisfied ? 'Satisfied' : 'Not satisfied'}
              </p>
              {issue.feedback.feedback_text && (
                <p className="text-sm text-slate-600">{issue.feedback.feedback_text}</p>
              )}
            </div>
          )}

          {issue.reopen_requests && issue.reopen_requests.length > 0 && (
            <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#172B24]">Reopen Requests</h3>
                {canReviewReopen && (
                  <Link
                    to="/admin/reopen-requests"
                    className="text-xs font-bold text-[#075B3D] hover:underline"
                  >
                    Open Reopen Queue →
                  </Link>
                )}
              </div>
              <ul className="space-y-3 text-xs">
                {issue.reopen_requests.map((req) => (
                  <li
                    key={req.id}
                    className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold uppercase text-[#075B3D]">
                        {req.review_status}
                      </span>
                      <span className="text-slate-500">{formatTimestamp(req.created_at)}</span>
                    </div>
                    <p className="text-[#172B24]">{req.reason}</p>
                    {req.review_note && (
                      <p className="text-slate-600">Review note: {req.review_note}</p>
                    )}
                    {req.review_status === 'pending' && canReviewReopen && (
                      <ReopenDecisionControls
                        reopenRequestId={req.id}
                        onReviewed={async (updatedReq) => {
                          setActionSuccess(
                            `Reopen request ${updatedReq.review_status}. Refreshing issue details.`,
                          );
                          await loadIssue();
                        }}
                        onConflict={loadIssue}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
