import { apiClient } from './apiClient.js';

export async function listPlatformOrganizations() {
  const { data } = await apiClient.get('/platform/organizations');
  return data;
}

export async function createPlatformOrganization({
  name,
  slug,
  type,
  center_lat,
  center_lng,
}) {
  const { data } = await apiClient.post('/platform/organizations', {
    name: name.trim(),
    slug: slug.trim().toLowerCase(),
    type,
    center_lat: Number(center_lat),
    center_lng: Number(center_lng),
  });
  return data;
}

export async function listGlobalCategories({ include_inactive = true } = {}) {
  const { data } = await apiClient.get('/platform/categories', {
    params: { include_inactive },
  });
  return data;
}

export async function createGlobalCategory({ name, description }) {
  const cleanedDescription = description && description.trim() ? description.trim() : null;
  const { data } = await apiClient.post('/platform/categories', {
    name: name.trim(),
    description: cleanedDescription,
  });
  return data;
}

export async function updateGlobalCategory(categoryId, { name, description, is_active }) {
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

  const { data } = await apiClient.patch(`/platform/categories/${categoryId}`, payload);
  return data;
}

export async function deleteGlobalCategory(categoryId) {
  const { data } = await apiClient.delete(`/platform/categories/${categoryId}`);
  return data;
}

export async function listOrgAdminInvitations(organizationId = null) {
  const params = organizationId ? { organization_id: organizationId } : {};
  const { data } = await apiClient.get('/admin/invites', { params });
  return data;
}

export async function createOrgAdminInvitation({
  email,
  organization_id,
  expires_in_hours = 48,
}) {
  const { data } = await apiClient.post('/admin/invites', {
    email: email.trim().toLowerCase(),
    role: 'organization_admin',
    organization_id,
    department_id: null,
    expires_in_hours: Number(expires_in_hours),
  });
  return data;
}

export async function revokeOrgAdminInvitation(inviteId) {
  const { data } = await apiClient.delete(`/admin/invites/${inviteId}`);
  return data;
}
