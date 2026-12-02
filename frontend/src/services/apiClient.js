import axios from 'axios';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
).replace(/\/+$/, '');

const ACCESS_TOKEN_KEY = 'civicpulse.access_token';
const ACTIVE_MEMBERSHIP_KEY = 'civicpulse.active_membership_id';

let unauthorizedCallback = null;

export function registerUnauthorizedHandler(handler) {
  unauthorizedCallback = handler;
  return () => {
    if (unauthorizedCallback === handler) {
      unauthorizedCallback = null;
    }
  };
}

export function getStoredToken() {
  try {
    return window.sessionStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      window.sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
    } else {
      window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts.
  }
}

export function getStoredActiveMembershipId() {
  try {
    return window.sessionStorage.getItem(ACTIVE_MEMBERSHIP_KEY);
  } catch {
    return null;
  }
}

export function setStoredActiveMembershipId(membershipId) {
  try {
    if (membershipId) {
      window.sessionStorage.setItem(ACTIVE_MEMBERSHIP_KEY, membershipId);
    } else {
      window.sessionStorage.removeItem(ACTIVE_MEMBERSHIP_KEY);
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts.
  }
}

export function clearStoredAuth() {
  try {
    window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    window.sessionStorage.removeItem(ACTIVE_MEMBERSHIP_KEY);
  } catch {
    // Ignore storage unavailability.
  }
}

export function normalizeApiError(error) {
  if (!error) {
    return { status: 0, message: 'An unexpected error occurred.', fieldErrors: [] };
  }

  const status = error.response?.status ?? 0;
  const data = error.response?.data;

  if (data && typeof data === 'object' && 'detail' in data) {
    const { detail } = data;
    if (typeof detail === 'string' && detail.trim()) {
      return { status, message: detail.trim(), fieldErrors: [] };
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const fieldErrors = detail.map((entry) => {
        const loc = Array.isArray(entry?.loc)
          ? entry.loc.filter((part) => part !== 'body').join('.')
          : '';
        const msg = typeof entry?.msg === 'string' ? entry.msg : 'Invalid value';
        return loc ? `${loc}: ${msg}` : msg;
      });
      return {
        status,
        message: fieldErrors[0],
        fieldErrors,
      };
    }
  }

  if (error.code === 'ECONNABORTED') {
    return {
      status,
      message: 'Request timed out. Please try again.',
      fieldErrors: [],
    };
  }

  if (!error.response) {
    return {
      status: 0,
      message: 'Unable to connect to the CivicPulse API server.',
      fieldErrors: [],
    };
  }

  return {
    status,
    message: error.message || 'Request failed. Please try again.',
    fieldErrors: [],
  };
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token && !config.headers?.Authorization) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }

  // Let the browser set multipart/form-data with the exact boundary for file uploads.
  if (typeof FormData !== 'undefined' && config.data instanceof FormData && config.headers) {
    if (typeof config.headers.delete === 'function') {
      config.headers.delete('Content-Type');
    } else {
      delete config.headers['Content-Type'];
    }
  }

  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const normalized = normalizeApiError(error);
    error.normalized = normalized;
    error.userMessage = normalized.message;

    const status = error.response?.status;
    const requestUrl = String(error.config?.url || '');
    const isLoginEndpoint = requestUrl.endsWith('/auth/login');

    if (status === 401 && !isLoginEndpoint) {
      clearStoredAuth();
      if (typeof unauthorizedCallback === 'function') {
        unauthorizedCallback(normalized.message);
      }
    }

    return Promise.reject(error);
  },
);
