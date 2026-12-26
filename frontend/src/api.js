export const API_BASE = (import.meta.env.VITE_API_BASE || 'https://campus-connect-3-6g2j.onrender.com').replace(/\/$/, '');

async function request(path, options = {}) {
  const { userId, ...fetchOptions } = options;
  const url = new URL(`${API_BASE}${path}`);
  if (userId) url.searchParams.set('user_id', userId);
  const headers = new Headers(fetchOptions.headers || {});
  headers.set('Accept', 'application/json');
  if (fetchOptions.body) headers.set('Content-Type', 'application/json');
  let response;
  try {
    response = await fetch(url, { ...fetchOptions, headers });
  } catch (cause) {
    const error = new Error(`Could not reach Campus Connect API at ${API_BASE}.`);
    error.cause = cause;
    throw error;
  }
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const error = new Error(data?.error || data?.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export const api = {
  users: () => request('/api/users'),
  events: () => request('/api/events'),
  event: (id) => request(`/api/events/${encodeURIComponent(id)}`),
  register: (eventId, userId) => request('/api/registrations', {
    method: 'POST', body: JSON.stringify({ event_id: eventId, user_id: userId }),
  }),
  myRegistrations: (userId) => request('/api/me/registrations', { userId }),
  attendees: (eventId, userId) => request(`/api/events/${encodeURIComponent(eventId)}/registrations`, { userId }),
  createEvent: (event) => request('/api/events', { method: 'POST', body: JSON.stringify(event) }),
};

export function rows(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of ['events', 'users', 'registrations', 'attendees', 'data', 'items', 'results']) {
    if (Array.isArray(data[key])) return data[key];
  }
  return [];
}
