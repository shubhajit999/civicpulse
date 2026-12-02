import { apiClient } from './apiClient.js';

function cleanParams(rawParams) {
  const params = {};
  for (const [key, value] of Object.entries(rawParams)) {
    if (value !== undefined && value !== null && value !== '') {
      params[key] = value;
    }
  }
  return params;
}

export async function createCitizenIssue({
  organization_id,
  category_id,
  custom_category_label,
  title,
  description,
  latitude,
  longitude,
  location_label,
  photo,
}) {
  const formData = new FormData();
  formData.append('organization_id', organization_id);
  formData.append('category_id', category_id);
  if (custom_category_label !== undefined && custom_category_label !== null && custom_category_label.trim() !== '') {
    formData.append('custom_category_label', custom_category_label.trim());
  }
  formData.append('title', title);
  formData.append('description', description);
  formData.append('latitude', String(latitude));
  formData.append('longitude', String(longitude));
  if (location_label !== undefined && location_label !== null && location_label.trim() !== '') {
    formData.append('location_label', location_label.trim());
  }
  if (photo) {
    formData.append('photo', photo);
  }

  const { data } = await apiClient.post('/citizen/issues', formData);
  return data;
}

export async function listMyIssues({
  organization_id,
  status,
  page = 1,
  page_size = 20,
} = {}) {
  const { data } = await apiClient.get('/citizen/issues', {
    params: cleanParams({
      organization_id,
      status,
      page,
      page_size,
    }),
  });
  return data;
}

export async function getMyIssue(issueId) {
  const { data } = await apiClient.get(`/citizen/issues/${issueId}`);
  return data;
}

export async function fetchMyIssueMediaBlob(issueId, mediaKind) {
  const endpointSegment = mediaKind === 'resolution_proof' ? 'resolution-proof' : 'photo';
  const { data } = await apiClient.get(`/citizen/issues/${issueId}/${endpointSegment}`, {
    responseType: 'blob',
  });
  return data;
}

export async function upsertIssueFeedback(issueId, { rating, is_satisfied, feedback_text }) {
  const { data } = await apiClient.put(`/citizen/issues/${issueId}/feedback`, {
    rating,
    is_satisfied,
    feedback_text: feedback_text && feedback_text.trim() ? feedback_text.trim() : null,
  });
  return data;
}

export async function requestIssueReopen(issueId, { reason }) {
  const { data } = await apiClient.post(`/citizen/issues/${issueId}/reopen`, {
    reason,
  });
  return data;
}
