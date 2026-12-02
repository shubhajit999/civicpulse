import { apiClient } from './apiClient.js';

export const REOPEN_REVIEW_STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

function cleanParams(rawParams) {
  const params = {};
  for (const [key, value] of Object.entries(rawParams)) {
    if (value !== undefined && value !== null && value !== '') {
      params[key] = value;
    }
  }
  return params;
}

export async function listReopenRequests({
  organization_id,
  review_status,
  page = 1,
  page_size = 20,
} = {}) {
  const { data } = await apiClient.get('/admin/reopen-requests', {
    params: cleanParams({
      organization_id,
      review_status,
      page,
      page_size,
    }),
  });
  return data;
}

export async function reviewReopenRequest(reopenRequestId, { decision, review_note }) {
  const cleanedNote = review_note && review_note.trim() ? review_note.trim() : null;
  const { data } = await apiClient.post(`/admin/reopen-requests/${reopenRequestId}/review`, {
    decision,
    review_note: cleanedNote,
  });
  return data;
}
