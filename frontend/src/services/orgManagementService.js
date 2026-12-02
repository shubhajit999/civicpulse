import { apiClient } from './apiClient.js';

export const STAFF_INVITE_ROLE_OPTIONS = [
  { value: 'moderator', label: 'Moderator' },
  { value: 'department_admin', label: 'Department Admin' },
];

export const INVITE_EXPIRY_PRESETS = [
  { value: 24, label: '24 hours (1 day)' },
  { value: 48, label: '48 hours (2 days)' },
  { value: 72, label: '72 hours (3 days)' },
  { value: 168, label: '168 hours (7 days)' },
];

export async function listOrgDepartments(orgId) {
  const { data } = await apiClient.get(`/admin/organizations/${orgId}/departments`);
  return data;
}

export async function createOrgDepartment(orgId, { name }) {
  const { data } = await apiClient.post(`/admin/organizations/${orgId}/departments`, {
    name: name.trim(),
  });
  return data;
}

export async function listOrgCategories(
  orgId,
  { include_global = false, include_inactive = true } = {},
) {
  const { data } = await apiClient.get(`/admin/organizations/${orgId}/categories`, {
    params: { include_global, include_inactive },
  });
  return data;
}

export async function createOrgCategory(orgId, { name, description }) {
  const cleanedDescription = description && description.trim() ? description.trim() : null;
  const { data } = await apiClient.post(`/admin/organizations/${orgId}/categories`, {
    name: name.trim(),
    description: cleanedDescription,
  });
  return data;
}

export async function updateOrgCategory(orgId, categoryId, { name, description, is_active }) {
  const payload = {};
  if (name !== undefined && name !== null) {
    payload.name = name.trim();
  }
  if (description !== undefined && description !== null) {
    const cleaned = description.trim();
    if (cleaned) {
      payload.description = cleaned;
    }
  }
  if (typeof is_active === 'boolean') {
    payload.is_active = is_active;
  }

  const { data } = await apiClient.patch(
    `/admin/organizations/${orgId}/categories/${categoryId}`,
    payload,
  );
  return data;
}

export async function deleteOrgCategory(orgId, categoryId) {
  const { data } = await apiClient.delete(
    `/admin/organizations/${orgId}/categories/${categoryId}`,
  );
  return data;
}

export async function listOrgInvitations(orgId) {
  const params = orgId ? { organization_id: orgId } : {};
  const { data } = await apiClient.get('/admin/invites', { params });
  return data;
}

export async function createStaffInvitation({
  email,
  role,
  organization_id,
  department_id = null,
  expires_in_hours = 48,
}) {
  const payload = {
    email: email.trim().toLowerCase(),
    role,
    organization_id,
    department_id: role === 'department_admin' ? department_id : null,
    expires_in_hours: Number(expires_in_hours),
  };

  const { data } = await apiClient.post('/admin/invites', payload);
  return data;
}

export async function revokeStaffInvitation(inviteId) {
  const { data } = await apiClient.delete(`/admin/invites/${inviteId}`);
  return data;
}
