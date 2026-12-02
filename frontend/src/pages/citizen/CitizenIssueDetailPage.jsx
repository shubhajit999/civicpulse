import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { StatusTimeline, formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { SecureImage } from '../../components/media/SecureImage.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  fetchMyIssueMediaBlob,
  getMyIssue,
  requestIssueReopen,
  upsertIssueFeedback,
} from '../../services/citizenService.js';

const PROGRESS_STAGES = [
  { key: 'submitted', label: 'Submitted' },
  { key: 'under_review', label: 'Under Review' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'resolved', label: 'Resolved' },
];

export function CitizenIssueDetailPage() {
  const { issueId } = useParams();
  const { hasPermission } = useAuth();

  const [issue, setIssue] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  const [rating, setRating] = useState(5);
  const [isSatisfied, setIsSatisfied] = useState(true);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState('');
  const [feedbackError, setFeedbackError] = useState('');

  const [reopenReason, setReopenReason] = useState('');
  const [reopenSaving, setReopenSaving] = useState(false);
  const [reopenError, setReopenError] = useState('');
  const [reopenSuccess, setReopenSuccess] = useState('');

  const loadIssueDetail = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await getMyIssue(issueId);
      setIssue(data);
      if (data.feedback) {
        setRating(data.feedback.rating);
        setIsSatisfied(data.feedback.is_satisfied);
        setFeedbackText(data.feedback.feedback_text || '');
      }
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to load issue details.');
      setIssue(null);
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    loadIssueDetail();
  }, [loadIssueDetail]);

  const fetchPhoto = useCallback(
    () => fetchMyIssueMediaBlob(issueId, 'photo'),
    [issueId],
  );
  const fetchResolutionProof = useCallback(
    () => fetchMyIssueMediaBlob(issueId, 'resolution_proof'),
    [issueId],
  );

  const handleFeedbackSubmit = async (event) => {
    event.preventDefault();
    if (feedbackSaving) return;
    setFeedbackError('');
    setFeedbackStatus('');

    if (rating < 1 || rating > 5) {
      setFeedbackError('Rating must be between 1 and 5.');
      return;
    }
    if (feedbackText.trim().length > 2000) {
      setFeedbackError('Feedback comment cannot exceed 2000 characters.');
      return;
    }

    setFeedbackSaving(true);
    try {
      const saved = await upsertIssueFeedback(issueId, {
        rating: Number(rating),
        is_satisfied: Boolean(isSatisfied),
        feedback_text: feedbackText,
      });
      setIssue((prev) => (prev ? { ...prev, feedback: saved } : prev));
      setFeedbackStatus('Resolution feedback saved.');
    } catch (err) {
      setFeedbackError(err.userMessage || 'Unable to save resolution feedback.');
    } finally {
      setFeedbackSaving(false);
    }
  };

  const handleReopenSubmit = async (event) => {
    event.preventDefault();
    if (reopenSaving) return;
    setReopenError('');
    setReopenSuccess('');

    const cleaned = reopenReason.trim();
    if (cleaned.length < 10 || cleaned.length > 2000) {
      setReopenError('Reopen reason must be between 10 and 2000 characters.');
      return;
    }

    setReopenSaving(true);
    try {
      const created = await requestIssueReopen(issueId, { reason: cleaned });
      setIssue((prev) =>
        prev
          ? { ...prev, reopen_requests: [...(prev.reopen_requests || []), created] }
          : prev,
      );
      setReopenReason('');
      setReopenSuccess('Reopen request submitted for moderation review.');
    } catch (err) {
      setReopenError(err.userMessage || 'Unable to submit reopen request.');
      if (err?.response?.status === 409) {
        loadIssueDetail();
      }
    } finally {
      setReopenSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl rounded-2xl border border-emerald-900/10 bg-white p-6 shadow-xs">
        <p className="text-sm font-medium text-[#075B3D]" role="status">
          Loading issue tracking details...
        </p>
      </div>
    );
  }

  if (errorMessage || !issue) {
    return (
      <div className="mx-auto max-w-4xl rounded-2xl border border-rose-200 bg-rose-50 p-6 space-y-3">
        <p className="text-sm font-medium text-rose-800" role="alert">
          {errorMessage || 'Issue not found.'}
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={loadIssueDetail}
            className="rounded-lg border border-rose-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
          <Link
            to="/citizen"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Back to My Issues
          </Link>
        </div>
      </div>
    );
  }

  const isResolved = issue.status === 'resolved';
  const hasPendingReopen = (issue.reopen_requests || []).some(
    (req) => req.review_status === 'pending',
  );
  const canGiveFeedback = isResolved && hasPermission('issue:feedback');
  const canRequestReopen =
    isResolved && !hasPendingReopen && hasPermission('issue:request_reopen');
  const currentStageIndex = PROGRESS_STAGES.findIndex((s) => s.key === issue.status);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Colored Header Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-lg bg-[#FACC15] px-3 py-1 font-mono text-xs font-extrabold text-[#172B24]">
              {issue.tracking_code}
            </span>
            <StatusBadge status={issue.status} />
          </div>
          <Link
            to="/citizen"
            className="rounded-xl border border-white/40 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
          >
            Back to My Issues
          </Link>
        </div>
        <h2 className="mt-4 text-2xl font-extrabold tracking-tight">{issue.title}</h2>
      </section>

      {/* Visual Progress Tracker */}
      <section
        aria-label="Issue progress stages"
        className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs"
      >
        <p className="text-xs font-bold uppercase tracking-wider text-[#075B3D]">
          Resolution Progress
        </p>
        {currentStageIndex >= 0 ? (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {PROGRESS_STAGES.map((stage, idx) => {
              const completed = idx <= currentStageIndex;
              const current = idx === currentStageIndex;
              return (
                <div
                  key={stage.key}
                  className={`rounded-xl border px-3 py-2.5 text-center transition-colors ${
                    current
                      ? 'border-[#087A50] bg-[#087A50] text-white shadow-xs'
                      : completed
                        ? 'border-emerald-200 bg-emerald-50 text-[#075B3D]'
                        : 'border-slate-200 bg-[#F5F8F6] text-slate-400'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider">Stage {idx + 1}</p>
                  <p className="mt-0.5 text-xs font-bold">{stage.label}</p>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-600">
            This report is currently marked as{' '}
            <span className="font-semibold text-[#172B24]">
              {issue.status === 'duplicate' ? 'Duplicate' : 'Rejected'}
            </span>
            . See details and history below.
          </p>
        )}
      </section>

      {/* Main Details */}
      <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6 space-y-4">
        <p className="whitespace-pre-line text-sm leading-relaxed text-[#172B24]">
          {issue.description}
        </p>

        <dl className="grid gap-4 border-t border-emerald-900/10 pt-4 text-sm sm:grid-cols-2">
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
              {issue.department_name || 'Pending triage / assignment'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Selected Location</dt>
            <dd className="mt-0.5 text-slate-800">
              {issue.location_label ? `${issue.location_label} · ` : ''}
              <span className="font-mono text-xs">
                {issue.latitude}, {issue.longitude}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Reported On</dt>
            <dd className="mt-0.5 text-slate-700">{formatTimestamp(issue.created_at)}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-500">Last Updated</dt>
            <dd className="mt-0.5 text-slate-700">{formatTimestamp(issue.updated_at)}</dd>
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

      {/* Anonymized Duplicate Original Progress */}
      {issue.duplicate_of_progress && (
        <section
          aria-label="Linked canonical issue progress"
          className="rounded-2xl border border-purple-200 bg-purple-50/50 p-5 shadow-xs sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#172B24]">
                Linked Canonical Issue Progress
              </h3>
              <p className="text-xs text-slate-600">
                Your report was linked as a duplicate of{' '}
                <span className="font-mono font-bold text-[#172B24]">
                  {issue.duplicate_of_progress.tracking_code}
                </span>
                . Only anonymized progress milestones are shown.
              </p>
            </div>
            <StatusBadge status={issue.duplicate_of_progress.status} />
          </div>

          <div className="text-xs text-slate-700 flex flex-wrap gap-4">
            <span>Organization: {issue.duplicate_of_progress.organization_name}</span>
            <span>Category: {issue.duplicate_of_progress.category_name}</span>
            {issue.duplicate_of_progress.department_name && (
              <span>Department: {issue.duplicate_of_progress.department_name}</span>
            )}
          </div>

          <StatusTimeline entries={issue.duplicate_of_progress.status_milestones} />
        </section>
      )}

      {/* Private Media */}
      {(issue.has_photo || issue.has_resolution_proof) && (
        <section className="grid gap-4 sm:grid-cols-2">
          {issue.has_photo && (
            <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-[#172B24]">Submitted Photo</h3>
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
                fetchBlob={fetchResolutionProof}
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
        <StatusTimeline entries={issue.status_history} showActor={false} />
      </section>

      {/* Resolution Feedback */}
      {(canGiveFeedback || issue.feedback) && (
        <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6 space-y-4">
          <h3 className="text-base font-bold text-[#172B24]">Resolution Feedback</h3>

          {canGiveFeedback ? (
            <form onSubmit={handleFeedbackSubmit} className="space-y-4" noValidate>
              {feedbackError && (
                <p role="alert" className="text-sm text-rose-700">
                  {feedbackError}
                </p>
              )}
              {feedbackStatus && (
                <p role="status" className="text-sm font-semibold text-[#075B3D]">
                  {feedbackStatus}
                </p>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="feedback-rating"
                    className="block text-sm font-semibold text-[#172B24]"
                  >
                    Rating (1–5)
                  </label>
                  <select
                    id="feedback-rating"
                    value={rating}
                    onChange={(e) => setRating(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  >
                    {[5, 4, 3, 2, 1].map((val) => (
                      <option key={val} value={val}>
                        {val} Star{val === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-[#172B24] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSatisfied}
                      onChange={(e) => setIsSatisfied(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#087A50] focus:ring-[#087A50]"
                    />
                    <span>I am satisfied with this resolution</span>
                  </label>
                </div>
              </div>

              <div>
                <label
                  htmlFor="feedback-text"
                  className="block text-sm font-semibold text-[#172B24]"
                >
                  Comments (optional, max 2000 chars)
                </label>
                <textarea
                  id="feedback-text"
                  rows={3}
                  maxLength={2000}
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  placeholder="Share optional feedback on the resolution quality..."
                />
              </div>

              <button
                type="submit"
                disabled={feedbackSaving}
                className="rounded-xl bg-[#087A50] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#075B3D] disabled:opacity-60"
              >
                {feedbackSaving
                  ? 'Saving...'
                  : issue.feedback
                    ? 'Update Feedback'
                    : 'Submit Feedback'}
              </button>
            </form>
          ) : (
            <div className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-4 text-sm text-slate-700 space-y-1">
              <p>
                Rating: <span className="font-bold text-[#172B24]">{issue.feedback.rating}/5</span> ·{' '}
                {issue.feedback.is_satisfied ? 'Satisfied' : 'Not satisfied'}
              </p>
              {issue.feedback.feedback_text && <p>{issue.feedback.feedback_text}</p>}
            </div>
          )}
        </section>
      )}

      {/* Reopen Requests */}
      {(isResolved || (issue.reopen_requests && issue.reopen_requests.length > 0)) && (
        <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6 space-y-4">
          <h3 className="text-base font-bold text-[#172B24]">Reopen Requests</h3>

          {issue.reopen_requests && issue.reopen_requests.length > 0 && (
            <ul className="space-y-3">
              {issue.reopen_requests.map((req, idx) => (
                <li
                  key={`${req.created_at}-${idx}`}
                  className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-4 text-sm space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded-full border border-emerald-900/15 bg-white px-2.5 py-0.5 text-xs font-bold uppercase text-[#075B3D]">
                      {req.review_status}
                    </span>
                    <span className="text-xs text-slate-500">
                      Requested {formatTimestamp(req.created_at)}
                    </span>
                  </div>
                  <p className="text-[#172B24]">{req.reason}</p>
                  {req.review_note && (
                    <p className="text-xs text-slate-600">Moderator note: {req.review_note}</p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {reopenSuccess && (
            <p role="status" className="text-sm font-semibold text-[#075B3D]">
              {reopenSuccess}
            </p>
          )}

          {isResolved && hasPendingReopen && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              A pending reopen request is currently awaiting review. You cannot submit another
              reopen request until this one is reviewed.
            </p>
          )}

          {canRequestReopen && (
            <form
              onSubmit={handleReopenSubmit}
              className="space-y-3 border-t border-emerald-900/10 pt-4"
              noValidate
            >
              {reopenError && (
                <p role="alert" className="text-sm text-rose-700">
                  {reopenError}
                </p>
              )}

              <div>
                <label
                  htmlFor="reopen-reason"
                  className="block text-sm font-semibold text-[#172B24]"
                >
                  Request Reopen (10–2000 characters)
                </label>
                <textarea
                  id="reopen-reason"
                  rows={3}
                  maxLength={2000}
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                  placeholder="Explain why the issue needs further work..."
                />
              </div>

              <button
                type="submit"
                disabled={reopenSaving}
                className="rounded-xl border border-[#087A50] bg-white px-4 py-2 text-sm font-bold text-[#075B3D] transition-colors hover:bg-emerald-50 disabled:opacity-60"
              >
                {reopenSaving ? 'Submitting Request...' : 'Request Reopen'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
