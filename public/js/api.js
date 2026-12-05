import { getToken } from './session.js';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;

  const response = await fetch(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new ApiError(
      payload.error?.code ?? 'HTTP_ERROR',
      payload.error?.message ?? 'The request could not be completed',
      response.status,
    );
  }
  return payload;
}

export function signup(details) {
  return request('/api/auth/signup', { method: 'POST', body: details });
}

export function login(credentials) {
  return request('/api/auth/login', { method: 'POST', body: credentials });
}

export function forgotPassword(email) {
  return request('/api/auth/forgot-password', { method: 'POST', body: { email } });
}

export function resetPassword(token, password) {
  return request('/api/auth/reset-password', { method: 'POST', body: { token, password } });
}

export function me() {
  return request('/api/auth/me');
}

export function listEvents(criteria = {}) {
  const query = new URLSearchParams();
  for (const key of ['q', 'city', 'from', 'to', 'maxPriceCents', 'onlyAvailable', 'sortBy']) {
    if (criteria[key] !== undefined && criteria[key] !== '') query.set(key, String(criteria[key]));
  }
  const serialized = query.toString();
  const suffix = serialized ? `?${serialized}` : '';
  return request(`/api/events${suffix}`);
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export function createBooking(tierId, quantity) {
  return request('/api/bookings', { method: 'POST', body: { tierId, quantity } });
}

export function pay(reference, { decline = false } = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: { decline },
  });
}

export function listBookings() {
  return request('/api/bookings');
}

export function checkInTicket(code, eventId) {
  return request('/api/checkin', {
    method: 'POST',
    body: { code, eventId },
  });
}

export function getBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`);
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

export function previewRefund(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
}

export function joinWaitlist(tierId, quantity) {
  return request('/api/waitlist', { method: 'POST', body: { tierId, quantity } });
}

export function listWaitlistOffers() {
  return request('/api/waitlist/offers');
}

export function acceptWaitlistOffer(entryId) {
  return request(`/api/waitlist/${encodeURIComponent(entryId)}/accept`, { method: 'POST' });
}

export function createEvent(details) {
  return request('/api/events', { method: 'POST', body: details });
}

export function addTier(eventId, details) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, { method: 'POST', body: details });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export function updateEvent(eventId, details) {
  return request(`/api/events/${encodeURIComponent(eventId)}`, { method: 'PUT', body: details });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}

export function updateTier(eventId, tierId, details) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers/${encodeURIComponent(tierId)}`, {
    method: 'PUT',
    body: details,
  });
}

export function listOrganizerBookings(criteria = {}) {
  const query = new URLSearchParams();
  for (const key of ['eventId', 'status', 'paymentStatus', 'search', 'sortBy', 'page', 'pageSize']) {
    if (criteria[key] !== undefined && criteria[key] !== '') query.set(key, String(criteria[key]));
  }
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request(`/api/organizer/bookings${suffix}`);
}

export function createStaffInvitation(details) {
  return request('/api/organizer/staff/invitations', { method: 'POST', body: details });
}

export function listStaff() {
  return request('/api/organizer/staff');
}

export function createStaffAssignment(staffUserId, eventId) {
  return request('/api/organizer/staff/assignments', {
    method: 'POST',
    body: { staffUserId, eventId },
  });
}

export function revokeStaffAssignment(assignmentId) {
  return request(`/api/organizer/staff/assignments/${encodeURIComponent(assignmentId)}/revoke`, {
    method: 'POST',
  });
}

export function listStaffAssignments() {
  return request('/api/organizer/staff/assignments');
}

export function listStaffEvents() {
  return request('/api/staff/events');
}

export function getStaffSetup(token) {
  return request(`/api/auth/staff/setup?token=${encodeURIComponent(token)}`);
}

export function completeStaffSetup(token, password) {
  return request('/api/auth/staff/setup', {
    method: 'POST',
    body: { token, password },
  });
}

export function getOrganizerSetup(token) {
  return request(`/api/auth/organizer/setup?token=${encodeURIComponent(token)}`);
}

export function completeOrganizerSetup(token, password) {
  return request('/api/auth/organizer/setup', {
    method: 'POST',
    body: { token, password },
  });
}

export function createOrganizerInvitation(details) {
  return request('/api/admin/organizer-invitations', { method: 'POST', body: details });
}

export function listOrganizerInvitations() {
  return request('/api/admin/organizer-invitations');
}

export function revokeOrganizerInvitation(id) {
  return request(`/api/admin/organizer-invitations/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
}

export function resendOrganizerInvitation(id) {
  return request(`/api/admin/organizer-invitations/${encodeURIComponent(id)}/resend`, { method: 'POST' });
}
