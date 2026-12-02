import { apiClient } from './apiClient.js';

export const PUBLIC_ISSUE_STATUS_OPTIONS = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_review', label: 'Under Review' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'duplicate', label: 'Duplicate' },
];

export const PUBLIC_ORG_TYPE_OPTIONS = [
  { value: 'college', label: 'College' },
  { value: 'university', label: 'University' },
  { value: 'municipality', label: 'Municipality' },
  { value: 'other', label: 'Other' },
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

export async function listPublicOrganizations({ org_type, page = 1, page_size = 50 } = {}) {
  const { data } = await apiClient.get('/public/organizations', {
    params: cleanParams({ org_type, page, page_size }),
  });
  return data;
}

export async function listPublicCategories() {
  const { data } = await apiClient.get('/public/categories');
  return data;
}

export async function listPublicOrgCategories(orgId) {
  if (!orgId) {
    return [];
  }
  const { data } = await apiClient.get(`/public/organizations/${orgId}/categories`);
  return data;
}

export async function listPublicIssues({
  organization_id,
  category_id,
  status,
  page = 1,
  page_size = 20,
} = {}) {
  const { data } = await apiClient.get('/public/issues', {
    params: cleanParams({
      organization_id,
      category_id,
      status,
      page,
      page_size,
    }),
  });
  return data;
}

export async function getPublicStats({ organization_id } = {}) {
  const { data } = await apiClient.get('/public/stats', {
    params: cleanParams({ organization_id }),
  });
  return data;
}
