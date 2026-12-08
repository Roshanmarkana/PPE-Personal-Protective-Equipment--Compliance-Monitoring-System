export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
export const AI_WORKER_URL = import.meta.env.VITE_AI_WORKER_URL || 'http://localhost:8000';
export const BACKEND_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

const TOKEN_KEY = 'safeguard_admin_token';
const USER_KEY = 'safeguard_admin_user';

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setAuthSession(token, user, remember = true) {
  clearAuthSession();
  const storage = remember ? localStorage : sessionStorage;
  if (token) storage.setItem(TOKEN_KEY, token);
  if (user) storage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

export function resolveMediaUrl(url) {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  if (url.startsWith('/api/')) {
    return `${BACKEND_ORIGIN}${url}`;
  }
  return `${BACKEND_ORIGIN}${url.startsWith('/') ? '' : '/'}${url}`;
}

async function request(endpoint, options = {}) {
  const token = getAuthToken();
  const isFormData = options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
    clearAuthSession();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.assign('/login');
    }
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const message =
      errorData.message ||
      (typeof errorData.error === 'string' ? errorData.error : errorData.error?.message) ||
      `API Error: ${response.status} ${response.statusText}`;
    throw new Error(message);
  }

  const json = await response.json();
  return json.data !== undefined ? json.data : json;
}

// Authentication
export const authApi = {
  login: async (credentials, remember = true) => {
    const data = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    if (data?.accessToken) {
      setAuthSession(data.accessToken, data.user, remember);
    }
    return data;
  },
  logout: async () => {
    try {
      await request('/auth/logout', { method: 'POST' });
    } finally {
      clearAuthSession();
    }
  },
  me: async () => {
    return request('/auth/me');
  },
};

// Dashboard API
export const dashboardApi = {
  getOverview: async () => {
    return request('/dashboard/overview');
  },
  getRecentViolations: async (limit = 4) => {
    return request(`/dashboard/recent-violations?limit=${limit}`);
  },
  getCameraStatus: async (limit = 5) => {
    return request(`/dashboard/camera-status?limit=${limit}`);
  },
};

// Employees API
export const employeeApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams({ limit: '100', ...params }).toString();
    const data = await request(`/employees${query ? `?${query}` : ''}`);
    return Array.isArray(data) ? data : data.items || [];
  },
  getById: async (id) => {
    return request(`/employees/${id}`);
  },
  create: async (employee) => {
    return request('/employees', {
      method: 'POST',
      body: JSON.stringify(employee),
    });
  },
  update: async (id, data) => {
    return request(`/employees/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  delete: async (id) => {
    return request(`/employees/${id}`, { method: 'DELETE' });
  },
  uploadPhoto: async (id, file) => {
    const formData = new FormData();
    formData.append('file', file);
    return request(`/employees/${id}/photo`, {
      method: 'POST',
      body: formData,
    });
  },
  enrollFace: async (id, base64Image) => {
    return request(`/face/employees/${id}/face`, {
      method: 'POST',
      body: JSON.stringify({ image_base64: base64Image }),
    });
  },
};

// Cameras API
export const cameraApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const data = await request(`/cameras${query ? `?${query}` : ''}`);
    return Array.isArray(data) ? data : data.items || [];
  },
  getById: async (id) => {
    return request(`/cameras/${id}`);
  },
  create: async (camera) => {
    return request('/cameras', {
      method: 'POST',
      body: JSON.stringify(camera),
    });
  },
  update: async (id, data) => {
    return request(`/cameras/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  delete: async (id) => {
    return request(`/cameras/${id}`, { method: 'DELETE' });
  },
};

// Monitoring Sessions API
export const sessionApi = {
  start: async (cameraId) => {
    return request('/sessions/start', {
      method: 'POST',
      body: JSON.stringify({ camera_id: cameraId, mode: 'live' }),
    });
  },
  stop: async (sessionId) => {
    return request(`/sessions/${sessionId}/stop`, { method: 'POST' });
  },
  stopAll: async () => {
    return request('/sessions/stop-all', { method: 'POST' });
  },
};

// Violations API
export const violationApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams({ limit: '100', ...params }).toString();
    const data = await request(`/violations${query ? `?${query}` : ''}`);
    return Array.isArray(data) ? data : data.items || [];
  },
  resolve: async (id) => {
    return request(`/violations/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'Resolved' }),
    });
  },
  updateStatus: async (id, status) => {
    return request(`/violations/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },
  delete: async (id) => {
    return request(`/violations/${id}`, { method: 'DELETE' });
  },
};

// Reports API
export const reportApi = {
  getOverview: async () => {
    return request('/reports');
  },
  exportPdf: async () => {
    return request('/reports/export/pdf');
  },
  exportExcel: async () => {
    return request('/reports/export/excel');
  },
  downloadReport: async (format) => {
    const token = getAuthToken();
    const target = format === 'pdf' ? '/reports/download/pdf' : '/reports/download/csv';
    const response = await fetch(`${API_BASE_URL}${target}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      throw new Error(`Export download failed (${response.status})`);
    }
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : `ppe-compliance-report.${format === 'pdf' ? 'pdf' : 'csv'}`;

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);
    return filename;
  },
};

// Notifications API
export const notificationApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams({ limit: '50', ...params }).toString();
    const data = await request(`/notifications${query ? `?${query}` : ''}`);
    return Array.isArray(data) ? data : data.items || [];
  },
  markRead: async (id) => {
    return request(`/notifications/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'read' }),
    });
  },
  markAllRead: async () => {
    return request('/notifications/read-all', { method: 'PATCH' });
  },
};

// Departments API
export const departmentApi = {
  getAll: async () => {
    const data = await request('/departments');
    return Array.isArray(data) ? data : data.items || [];
  },
  getById: async (id) => {
    return request(`/departments/${id}`);
  },
  create: async (department) => {
    return request('/departments', {
      method: 'POST',
      body: JSON.stringify(department),
    });
  },
  update: async (id, data) => {
    return request(`/departments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  delete: async (id) => {
    return request(`/departments/${id}`, { method: 'DELETE' });
  },
};

// Zones API
export const zoneApi = {
  getAll: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const data = await request(`/zones${query ? `?${query}` : ''}`);
    return Array.isArray(data) ? data : data.items || [];
  },
  getById: async (id) => {
    return request(`/zones/${id}`);
  },
  getZonePpe: async (zoneId) => {
    const data = await request(`/zones/${zoneId}/ppe`);
    return Array.isArray(data) ? data : data.items || [];
  },
  create: async (zone) => {
    return request('/zones', {
      method: 'POST',
      body: JSON.stringify(zone),
    });
  },
  update: async (id, data) => {
    return request(`/zones/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  delete: async (id) => {
    return request(`/zones/${id}`, { method: 'DELETE' });
  },
};

// PPE Master & Zone PPE Requirements API
export const ppeApi = {
  getAll: async () => {
    const data = await request('/ppe');
    return Array.isArray(data) ? data : data.items || [];
  },
  create: async (item) => {
    return request('/ppe', {
      method: 'POST',
      body: JSON.stringify(item),
    });
  },
  delete: async (id) => {
    return request(`/ppe/${id}`, { method: 'DELETE' });
  },
  updateZoneRequirements: async (zoneId, ppeItemIds) => {
    return request(`/ppe/zones/${zoneId}/requirements`, {
      method: 'PUT',
      body: JSON.stringify({
        ppe_item_ids: ppeItemIds.map((id) => ({
          ppe_item_id: typeof id === 'string' ? id : id.ppe_item_id,
          mandatory: true,
        })),
      }),
    });
  },
};
