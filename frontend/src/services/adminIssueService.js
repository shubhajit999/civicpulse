import { apiClient } from './apiClient.js';

// Mirrors backend admin_issue_service.ALLOWED_STATUS_TRANSITIONS exactly.
export const ALLOWED_STATUS_TRANSITIONS = {
  submitted: ['under_review', 'assigned', 'rejected', 'duplicate'],
  under_review: ['assigned', 'in_progress', 'rejected', 'duplicate'],
  assigned: ['in_progress', 'resolved', 'rejected', 'duplicate'],
  in_progress: ['assigned', 'resolved', 'rejected', 'duplicate'],
  resolved: ['under_review'], // Only via approved reopen request (Step 4B)
  rejected: [],
  duplicate: [],
};

export function canTransitionStatus(currentStatus, targetStatus) {
  const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus] || [];
  return allowed.includes(targetStatus);
}

function cleanParams(rawParams) {
  const params = {};
  for (const [key, value] of Object.entries(rawParams)) {
    if (value !== undefined && value !== null && value !== '') {
      params[key] = value;
    }
  }
  return params;
}

export async function listAdminIssues({
  organization_id,
  department_id,
  status,
  category_id,
  page = 1,
  page_size = 20,
} = {}) {
  const { data } = await apiClient.get('/admin/issues', {
    params: cleanParams({
      organization_id,
      department_id,
      status,
      category_id,
      page,
      page_size,
    }),
  });
  return data;
}

export async function getAdminIssue(issueId) {
  const { data } = await apiClient.get(`/admin/issues/${issueId}`);
  return data;
}

export async function fetchAdminIssueMediaBlob(issueId, mediaKind) {
  const endpointSegment = mediaKind === 'resolution_proof' ? 'resolution-proof' : 'photo';
  const { data } = await apiClient.get(`/admin/issues/${issueId}/${endpointSegment}`, {
    responseType: 'blob',
  });
  return data;
}

export async function triageAdminIssue(issueId, { action, note }) {
  const cleanedNote = note && note.trim() ? note.trim() : null;
  const { data } = await apiClient.post(`/admin/issues/${issueId}/triage`, {
    action,
    note: cleanedNote,
  });
  return data;
}

export async function assignIssueDepartment(issueId, { department_id, note }) {
  const cleanedNote = note && note.trim() ? note.trim() : null;
  const { data } = await apiClient.post(`/admin/issues/${issueId}/assign`, {
    department_id,
    note: cleanedNote,
  });
  return data;
}

export async function updateAdminIssueStatus(issueId, { status, note }) {
  const cleanedNote = note && note.trim() ? note.trim() : null;
  const { data } = await apiClient.patch(`/admin/issues/${issueId}/status`, {
    status,
    note: cleanedNote,
  });
  return data;
}

export async function resolveAdminIssue(issueId, { resolution_note, resolution_proof }) {
  const formData = new FormData();
  formData.append('resolution_note', resolution_note.trim());
  formData.append('resolution_proof', resolution_proof);

  const { data } = await apiClient.post(`/admin/issues/${issueId}/resolve`, formData);
  return data;
}

export async function markIssueDuplicate(issueId, { original_issue_id, reason }) {
  const { data } = await apiClient.post(`/admin/issues/${issueId}/duplicate`, {
    original_issue_id: original_issue_id.trim(),
    reason: reason.trim(),
  });
  return data;
}

export async function listScopedOrgDepartments(orgId) {
  const { data } = await apiClient.get(`/admin/organizations/${orgId}/departments`);
  return data;
}

export async function getScopedDepartment(orgId, deptId) {
  const { data } = await apiClient.get(`/admin/organizations/${orgId}/departments/${deptId}`);
  return data;
}

export async function listScopedOrgCategories(
  orgId,
  { include_global = true, include_inactive = true } = {},
) {
  const { data } = await apiClient.get(`/admin/organizations/${orgId}/categories`, {
    params: { include_global, include_inactive },
  });
  return data;
}
