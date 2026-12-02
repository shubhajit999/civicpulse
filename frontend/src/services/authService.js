import { apiClient } from './apiClient.js';

export async function loginRequest({ email, password }) {
  const { data } = await apiClient.post('/auth/login', { email, password });
  return data;
}

export async function registerCitizenRequest({ name, email, phone_number, password }) {
  const { data } = await apiClient.post('/auth/register', {
    name,
    email,
    phone_number,
    password,
  });
  return data;
}

export async function acceptInvitationRequest({ token, name, phone_number, password }) {
  const { data } = await apiClient.post('/auth/accept-invite', {
    token,
    name,
    phone_number,
    password,
  });
  return data;
}

export async function fetchCurrentUserRequest() {
  const { data } = await apiClient.get('/auth/me');
  return data;
}
