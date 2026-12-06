export const API_BASE = (import.meta.env.VITE_API_BASE || 'https://campus-connect-3-6g2j.onrender.com').replace(/\/$/, '');

async function request(path, { userId, ...options } = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body) headers.set('Content-Type', 'application/json');
  const url = new URL(`${API_BASE}${path}`);
  if (userId && path === '/api/me/registrations') url.searchParams.set('user_id', userId);
  let response;
  try {
    response = await fetch(url, { ...options, headers });
  } catch (cause) {
    const error = new Error(`Cannot reach the campus API at ${API_BASE}. Check the API URL, server status, and CORS settings.`);
    error.cause = cause;
    throw error;
  }
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const error = new Error(data?.detail || data?.message || (typeof data === 'string' ? data : `Request failed (${response.status})`));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export const api = {
  events: () => request('/api/events'),
  event: (id, userId) => request(`/api/events/${encodeURIComponent(id)}`, { userId }),
  register: (eventId, userId) => request('/api/registrations', {
    method: 'POST', userId,
    body: JSON.stringify({ event_id: eventId, user_id: userId }),
  }),
  myRegistrations: (userId) => request('/api/me/registrations', { userId }),
  attendees: (eventId, userId) => request(`/api/events/${encodeURIComponent(eventId)}/registrations`, { userId }),
};

export function rows(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of ['events', 'registrations', 'attendees', 'data', 'items', 'results']) {
    if (Array.isArray(data[key])) return data[key];
  }
  return [];
}
