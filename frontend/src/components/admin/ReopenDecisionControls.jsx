import { useState } from 'react';
import { reviewReopenRequest } from '../../services/reopenModerationService.js';

export function ReopenDecisionControls({
  reopenRequestId,
  onReviewed,
  onConflict,
}) {
  const [decision, setDecision] = useState('approved');
  const [reviewNote, setReviewNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setErrorMessage('');

    const cleanedNote = reviewNote.trim();
    if (decision === 'rejected' && !cleanedNote) {
      setErrorMessage('A review_note is required when rejecting a reopen request.');
      return;
    }
    if (cleanedNote.length > 1000) {
      setErrorMessage('Review note cannot exceed 1000 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await reviewReopenRequest(reopenRequestId, {
        decision,
        review_note: cleanedNote || null,
      });
      setReviewNote('');
      await onReviewed?.(updated);
    } catch (err) {
      const status = err?.response?.status ?? err?.normalized?.status;
      setErrorMessage(err.userMessage || 'Unable to submit reopen decision.');
      if (status === 409) {
        await onConflict?.();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 border-t border-emerald-900/10 pt-3"
      noValidate
    >
      {errorMessage && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {errorMessage}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`reopen-decision-${reopenRequestId}`}
            className="block text-xs font-semibold text-[#172B24]"
          >
            Moderation Decision
          </label>
          <select
            id={`reopen-decision-${reopenRequestId}`}
            disabled={submitting}
            value={decision}
            onChange={(e) => setDecision(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
          >
            <option value="approved">Approve Reopen (Move to Under Review)</option>
            <option value="rejected">Reject Reopen (Keep Resolved)</option>
          </select>
        </div>

        <div>
          <label
            htmlFor={`reopen-note-${reopenRequestId}`}
            className="block text-xs font-semibold text-[#172B24]"
          >
            Review Note {decision === 'rejected' ? '(Required)' : '(Optional)'}
          </label>
          <input
            id={`reopen-note-${reopenRequestId}`}
            type="text"
            maxLength={1000}
            disabled={submitting}
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
            placeholder={
              decision === 'rejected'
                ? 'Explain why reopen is rejected...'
                : 'Optional moderation note...'
            }
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className={`rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-60 ${
            decision === 'rejected'
              ? 'bg-rose-700 hover:bg-rose-800'
              : 'bg-[#087A50] hover:bg-[#075B3D]'
          }`}
        >
          {submitting
            ? 'Submitting Decision...'
            : decision === 'rejected'
              ? 'Reject Reopen Request'
              : 'Approve Reopen Request'}
        </button>
      </div>
    </form>
  );
}
