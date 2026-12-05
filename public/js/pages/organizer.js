import {
  addTier,
  createEvent,
  me,
  publishEvent,
  unpublishEvent,
  updateEvent,
  updateTier,
  listOrganizerBookings,
  createStaffInvitation,
  listStaff,
  createStaffAssignment,
  listStaffAssignments,
  revokeStaffAssignment,
  createOrganizerInvitation,
  listOrganizerInvitations,
  revokeOrganizerInvitation,
  resendOrganizerInvitation,
} from '../api.js';
import { getToken } from '../session.js';
import { el, formatPrice } from '../ui.js';

const feedback = document.querySelector('#organizer-feedback');
const createSection = document.querySelector('#create-event-section');
const createForm = document.querySelector('#create-event-form');
const eventList = document.querySelector('#organizer-events');
const editEventDialog = document.querySelector('#edit-event-dialog');
const editEventForm = document.querySelector('#edit-event-form');
const editTierDialog = document.querySelector('#edit-tier-dialog');
const editTierForm = document.querySelector('#edit-tier-form');
const unpublishDialog = document.querySelector('#unpublish-dialog');
const bookingsSection = document.querySelector('#organizer-bookings-section');
const bookingsFilter = document.querySelector('#organizer-bookings-filter');
const bookingsEventSelect = document.querySelector('#booking-event');
const bookingsBody = document.querySelector('#organizer-bookings-body');
const bookingsFeedback = document.querySelector('#organizer-bookings-feedback');
const bookingsPage = document.querySelector('#organizer-bookings-page');
const bookingsPrev = document.querySelector('#organizer-bookings-prev');
const bookingsNext = document.querySelector('#organizer-bookings-next');
const bookingDetailsDialog = document.querySelector('#booking-details-dialog');
const bookingDetailsContent = document.querySelector('#booking-details-content');
const staffSection = document.querySelector('#organizer-staff-section');
const inviteStaffForm = document.querySelector('#invite-staff-form');
const staffInviteFeedback = document.querySelector('#staff-invite-feedback');
const assignStaffForm = document.querySelector('#assign-staff-form');
const assignmentStaffSelect = document.querySelector('#assignment-staff');
const assignmentEventSelect = document.querySelector('#assignment-event');
const staffAssignmentFeedback = document.querySelector('#staff-assignment-feedback');
const organizerStaffList = document.querySelector('#organizer-staff-list');
const organizerStaffAssignmentList = document.querySelector('#organizer-staff-assignment-list');
const adminInvitationSection = document.querySelector('#admin-invitation-section');
const adminInvitationForm = document.querySelector('#admin-organizer-invitation-form');
const adminInvitationFeedback = document.querySelector('#admin-organizer-invitation-feedback');
const adminInvitationList = document.querySelector('#admin-organizer-invitation-list');
let editEventSelection;
let editTierSelection;
let unpublishSelection;
let organizerBookingsPage = 1;
let organizerBookingsPagination;
const ownedEvents = new Map();

function showError(message) {
  feedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, message));
}

function parsePrice(value) {
  const cents = Number(value) * 100;
  const rounded = Math.round(cents);
  if (!Number.isFinite(cents) || cents < 0 || Math.abs(cents - rounded) > 1e-8) {
    throw new Error('Enter a non-negative price with no more than two decimal places.');
  }
  return rounded;
}

function toDateTimeLocal(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

document.querySelectorAll('[data-close-dialog]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelector(`#${button.dataset.closeDialog}`)?.close();
  });
});

editEventForm.addEventListener('submit', async (submitEvent) => {
  submitEvent.preventDefault();
  if (!editEventSelection) return;
  const button = editEventForm.querySelector('button[type="submit"]');
  const values = new FormData(editEventForm);
  button.disabled = true;
  try {
    const updated = await updateEvent(editEventSelection.event.id, {
      title: values.get('title'),
      city: values.get('city'),
      venue: values.get('venue'),
      date: new Date(values.get('date')).toISOString(),
    });
    editEventSelection.event = { ...editEventSelection.event, ...updated };
    editEventSelection.card.querySelector('.organizer-event-card-title').textContent = updated.title;
    editEventSelection.card.querySelector('.event-venue').textContent =
      `${updated.venue} · ${new Date(updated.date).toLocaleString()}`;
    editEventDialog.close();
    feedback.replaceChildren(el('p', { className: 'success-message', role: 'status' }, 'Event changes saved.'));
  } catch (error) {
    feedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
  } finally {
    button.disabled = false;
  }
});

editTierForm.addEventListener('submit', async (submitEvent) => {
  submitEvent.preventDefault();
  if (!editTierSelection) return;
  const button = editTierForm.querySelector('button[type="submit"]');
  const values = new FormData(editTierForm);
  button.disabled = true;
  try {
    const updated = await updateTier(
      editTierSelection.eventId,
      editTierSelection.tier.id,
      {
        name: values.get('name'),
        priceCents: parsePrice(values.get('price')),
        capacity: Number(values.get('capacity')),
      },
    );
    editTierSelection.tier = updated;
    editTierSelection.item.replaceChildren(
      document.createTextNode(`${updated.name} · ${formatPrice(updated.priceCents)} · ${updated.capacity} seats`),
      editTierSelection.editButton,
    );
    editTierDialog.close();
    feedback.replaceChildren(el('p', { className: 'success-message', role: 'status' }, 'Ticket tier changes saved.'));
  } catch (error) {
    feedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
  } finally {
    button.disabled = false;
  }
});

unpublishDialog.addEventListener('close', () => {
  const confirmed = unpublishDialog.returnValue === 'confirm';
  unpublishDialog.returnValue = '';
  if (!confirmed || !unpublishSelection) return;
  void (async () => {
    const { card, event } = unpublishSelection;
    unpublishSelection = null;
    try {
      const updated = await unpublishEvent(event.id);
      event.status = updated.status;
      card.querySelector('.event-date').textContent = 'Draft';
      card.querySelector('[data-action="publish"]').hidden = false;
      card.querySelector('[data-action="publish"]').disabled = false;
      card.querySelector('[data-action="unpublish"]').hidden = true;
      card.querySelector('.organizer-tier-form').hidden = false;
      feedback.replaceChildren(el('p', { className: 'success-message', role: 'status' }, 'Event unpublished. Existing bookings were preserved.'));
    } catch (error) {
      feedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
    }
  })();
});

async function renderStaff() {
  try {
    const [staff, assignments] = await Promise.all([listStaff(), listStaffAssignments()]);
    assignmentStaffSelect.replaceChildren(el('option', { value: '' }, 'Choose staff'));
    organizerStaffList.replaceChildren();
    for (const member of staff) {
      assignmentStaffSelect.append(el('option', { value: member.id }, `${member.name ?? member.email} (${member.status})`));
      organizerStaffList.append(el('article', { className: 'organizer-staff-card' }, [
        el('strong', {}, member.name ?? member.email),
        el('p', {}, `${member.email} · ${member.status}`),
      ]));
    }
    organizerStaffAssignmentList.replaceChildren();
    for (const assignment of assignments) {
      const revokeButton = el('button', {
        className: 'button button-quiet',
        type: 'button',
        disabled: assignment.status !== 'active',
      }, assignment.status === 'active' ? 'Revoke' : 'Revoked');
      revokeButton.addEventListener('click', async () => {
        revokeButton.disabled = true;
        try {
          await revokeStaffAssignment(assignment.id);
          await renderStaff();
        } catch (error) {
          staffAssignmentFeedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
          revokeButton.disabled = false;
        }
      });
      organizerStaffAssignmentList.append(el('article', { className: 'organizer-staff-card' }, [
        el('strong', {}, `${assignment.staffName ?? assignment.staffEmail}`),
        el('p', {}, `${assignment.eventTitle} · ${assignment.status}`),
        revokeButton,
      ]));
    }
  } catch (error) {
    organizerStaffList.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
  }
}

inviteStaffForm.addEventListener('submit', async (submitEvent) => {
  submitEvent.preventDefault();
  const button = inviteStaffForm.querySelector('button[type="submit"]');
  const values = new FormData(inviteStaffForm);
  button.disabled = true;
  try {
    const invitation = await createStaffInvitation({
      name: values.get('name'),
      email: values.get('email'),
    });
    staffInviteFeedback.replaceChildren(
      el('p', { className: 'success-message', role: 'status' }, [
        'Staff setup link created: ',
        el('a', { href: invitation.setupLink }, 'Open setup link'),
      ]),
    );
    inviteStaffForm.reset();
    await renderStaff();
  } catch (error) {
    staffInviteFeedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
  } finally {
    button.disabled = false;
  }
});

assignStaffForm.addEventListener('submit', async (submitEvent) => {
  submitEvent.preventDefault();
  const button = assignStaffForm.querySelector('button[type="submit"]');
  const values = new FormData(assignStaffForm);
  button.disabled = true;
  try {
    await createStaffAssignment(values.get('staffUserId'), values.get('eventId'));
    staffAssignmentFeedback.replaceChildren(el('p', { className: 'success-message', role: 'status' }, 'Staff assigned to the event.'));
    await renderStaff();
  } catch (error) {
    staffAssignmentFeedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
  } finally {
    button.disabled = false;
  }
});

function paymentStatusLabel(status) {
  if (status === 'paid') return 'Paid';
  if (status === 'pending') return 'Pending';
  if (status === 'refunded') return 'Refunded';
  if (status === 'cancelled') return 'Cancelled';
  return status;
}

function showBookingDetails(booking) {
  bookingDetailsContent.replaceChildren(
    el('div', {}, [el('dt', {}, 'Reference'), el('dd', {}, booking.reference)]),
    el('div', {}, [el('dt', {}, 'Event'), el('dd', {}, booking.eventTitle)]),
    el('div', {}, [el('dt', {}, 'Attendee'), el('dd', {}, booking.attendeeEmail ?? 'Unknown')]),
    el('div', {}, [el('dt', {}, 'Ticket type'), el('dd', {}, booking.tierName ?? 'Ticket tier')]),
    el('div', {}, [el('dt', {}, 'Quantity'), el('dd', {}, booking.quantity)]),
    el('div', {}, [el('dt', {}, 'Total'), el('dd', {}, formatPrice(booking.totalCents))]),
    el('div', {}, [el('dt', {}, 'Booking status'), el('dd', {}, booking.status)]),
    el('div', {}, [el('dt', {}, 'Payment status'), el('dd', {}, paymentStatusLabel(booking.paymentStatus))]),
  );
  bookingDetailsDialog.showModal();
}

function bookingRow(booking) {
  const detailsButton = el('button', { className: 'button button-quiet', type: 'button' }, 'View');
  detailsButton.addEventListener('click', () => showBookingDetails(booking));
  return el('tr', {}, [
    el('th', { scope: 'row' }, booking.reference),
    el('td', {}, booking.eventTitle),
    el('td', {}, booking.attendeeEmail ?? 'Unknown'),
    el('td', {}, booking.tierName ?? 'Ticket tier'),
    el('td', {}, booking.quantity),
    el('td', {}, formatPrice(booking.totalCents)),
    el('td', {}, booking.status),
    el('td', {}, paymentStatusLabel(booking.paymentStatus)),
    el('td', {}, [
      el('time', { datetime: booking.createdAt }, new Date(booking.createdAt).toLocaleString()),
      el('br'),
      detailsButton,
    ]),
  ]);
}

async function renderOrganizerBookings() {
  bookingsFeedback.textContent = 'Loading bookings…';
  bookingsBody.replaceChildren();
  try {
    const values = new FormData(bookingsFilter);
    const result = await listOrganizerBookings({
      search: values.get('search'),
      eventId: values.get('eventId'),
      status: values.get('status'),
      paymentStatus: values.get('paymentStatus'),
      sortBy: values.get('sortBy'),
      page: organizerBookingsPage,
      pageSize: 20,
    });
    organizerBookingsPagination = result.pagination;
    const selectedEvent = bookingsEventSelect.value;
    bookingsEventSelect.replaceChildren(el('option', { value: '' }, 'All events'));
    for (const event of result.events ?? []) {
      bookingsEventSelect.append(el('option', { value: event.id }, event.title));
    }
    bookingsEventSelect.value = selectedEvent;
    bookingsBody.replaceChildren(...(result.items ?? []).map(bookingRow));
    if (!result.items?.length) {
      bookingsBody.append(el('tr', {}, [
        el('td', { colspan: 9 }, 'No bookings match these filters.'),
      ]));
    }
    bookingsFeedback.textContent = `${result.pagination.total} ${result.pagination.total === 1 ? 'booking' : 'bookings'} found`;
    bookingsPage.textContent = `Page ${result.pagination.page} of ${result.pagination.totalPages}`;
    bookingsPrev.disabled = result.pagination.page <= 1;
    bookingsNext.disabled = result.pagination.page >= result.pagination.totalPages;
  } catch (error) {
    bookingsFeedback.replaceChildren(el('span', { className: 'error-message', role: 'alert' }, error.message));
  }
}

bookingsFilter.addEventListener('submit', (submitEvent) => {
  submitEvent.preventDefault();
  organizerBookingsPage = 1;
  void renderOrganizerBookings();
});

bookingsPrev.addEventListener('click', () => {
  if (organizerBookingsPage > 1) {
    organizerBookingsPage -= 1;
    void renderOrganizerBookings();
  }
});

bookingsNext.addEventListener('click', () => {
  if (organizerBookingsPagination && organizerBookingsPage < organizerBookingsPagination.totalPages) {
    organizerBookingsPage += 1;
    void renderOrganizerBookings();
  }
});

function eventCard(event) {
  ownedEvents.set(event.id, event);
  assignmentEventSelect.replaceChildren(el('option', { value: '' }, 'Choose event'));
  for (const ownedEvent of ownedEvents.values()) {
    assignmentEventSelect.append(el('option', { value: ownedEvent.id }, ownedEvent.title));
  }
  const tierList = el('ul', { className: 'organizer-tier-list' });
  const card = el('article', { className: 'organizer-event-card' }, [
    el('div', { className: 'event-card-top' }, [
      el('span', { className: 'event-city' }, event.city),
      el('span', { className: 'event-date' }, 'Draft'),
    ]),
    el('h2', { className: 'organizer-event-card-title' }, event.title),
    el('p', { className: 'event-venue' }, `${event.venue} · ${new Date(event.date).toLocaleString()}`),
    tierList,
  ]);
  const editEventButton = el('button', {
    className: 'button button-quiet',
    type: 'button',
  }, 'Edit event');
  editEventButton.addEventListener('click', () => {
    editEventSelection = { event, card };
    editEventForm.elements.title.value = event.title;
    editEventForm.elements.city.value = event.city;
    editEventForm.elements.venue.value = event.venue;
    editEventForm.elements.date.value = toDateTimeLocal(event.date);
    editEventDialog.showModal();
  });

  const unpublishButton = el('button', {
    className: 'button button-quiet',
    type: 'button',
    'data-action': 'unpublish',
  }, 'Unpublish event');
  unpublishButton.hidden = true;
  unpublishButton.addEventListener('click', () => {
    unpublishSelection = { event, card };
    unpublishDialog.showModal();
  });

  const managementActions = el('div', { className: 'organizer-management-actions' }, [
    editEventButton,
    unpublishButton,
  ]);

  const tierForm = el('form', {
    className: 'organizer-tier-form',
    action: `/api/events/${encodeURIComponent(event.id)}/tiers`,
    method: 'post',
  }, [
    el('div', { className: 'field' }, [
      el('label', { htmlFor: `tier-name-${event.id}` }, 'Tier name'),
      el('input', { id: `tier-name-${event.id}`, name: 'name', type: 'text', required: true }),
    ]),
    el('div', { className: 'field' }, [
      el('label', { htmlFor: `tier-price-${event.id}` }, 'Price (₦)'),
      el('input', { id: `tier-price-${event.id}`, name: 'price', type: 'number', min: 0, step: '0.01', required: true }),
    ]),
    el('div', { className: 'field' }, [
      el('label', { htmlFor: `tier-capacity-${event.id}` }, 'Capacity'),
      el('input', { id: `tier-capacity-${event.id}`, name: 'capacity', type: 'number', min: 1, step: 1, required: true }),
    ]),
    el('button', { className: 'button button-quiet', type: 'submit' }, 'Add tier'),
  ]);
  const publishButton = el('button', {
    className: 'button button-primary',
    type: 'button',
    disabled: true,
    'data-action': 'publish',
  }, 'Publish event');
  const status = el('p', { className: 'organizer-status', role: 'status' }, 'Add at least one tier before publishing.');

  tierForm.addEventListener('submit', async (submitEvent) => {
    submitEvent.preventDefault();
    const button = tierForm.querySelector('button[type="submit"]');
    const values = new FormData(tierForm);
    button.disabled = true;
    status.textContent = 'Adding ticket tier…';
    try {
      const tier = await addTier(event.id, {
        name: values.get('name'),
        priceCents: parsePrice(values.get('price')),
        capacity: Number(values.get('capacity')),
      });
      const editTierButton = el('button', {
        className: 'button button-quiet organizer-tier-edit',
        type: 'button',
      }, 'Edit tier');
      const tierItem = el('li', {}, [
        `${tier.name} · ${formatPrice(tier.priceCents)} · ${tier.capacity} seats`,
        editTierButton,
      ]);
      editTierButton.addEventListener('click', () => {
        editTierSelection = { eventId: event.id, tier, item: tierItem, editButton: editTierButton };
        editTierForm.elements.name.value = tier.name;
        editTierForm.elements.price.value = (tier.priceCents / 100).toFixed(2);
        editTierForm.elements.capacity.value = tier.capacity;
        editTierForm.elements.capacity.min = tier.sold;
        editTierDialog.showModal();
      });
      tierList.append(tierItem);
      tierForm.reset();
      publishButton.disabled = false;
      status.textContent = 'Tier added. You can add another or publish this event.';
    } catch (error) {
      status.replaceChildren(el('span', { className: 'error-message', role: 'alert' }, error.message));
    } finally {
      button.disabled = false;
    }
  });

  publishButton.addEventListener('click', async () => {
    publishButton.disabled = true;
    status.textContent = 'Publishing event…';
    try {
      await publishEvent(event.id);
      tierForm.hidden = true;
      publishButton.hidden = true;
      unpublishButton.hidden = false;
      card.querySelector('.event-date').textContent = 'Published';
      feedback.replaceChildren();
      status.textContent = 'Your event is now visible in Explore.';
    } catch (error) {
      status.replaceChildren(el('span', { className: 'error-message', role: 'alert' }, error.message));
      publishButton.disabled = false;
    }
  });

  card.append(managementActions, tierForm, publishButton, status);
  return card;
}

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = createForm.querySelector('button[type="submit"]');
  const values = new FormData(createForm);
  button.disabled = true;
  feedback.replaceChildren(el('p', { className: 'loading-message', role: 'status' }, 'Creating your event…'));
  try {
    const created = await createEvent({
      title: values.get('title'),
      city: values.get('city'),
      venue: values.get('venue'),
      date: new Date(values.get('date')).toISOString(),
    });
    eventList.prepend(eventCard(created));
    createForm.reset();
    feedback.replaceChildren(el('p', { className: 'success-message', role: 'status' }, 'Draft created. Add a ticket tier to continue.'));
  } catch (error) {
    showError(error.message);
  } finally {
    button.disabled = false;
  }
});

async function renderOrganizerInvitations() {
  const invitations = await listOrganizerInvitations();
  adminInvitationList.replaceChildren(...invitations.map((invitation) => {
    const status = invitation.acceptedAt ? 'Accepted' : invitation.revokedAt ? 'Revoked' : 'Pending';
    const card = el('article', { className: 'account-card' }, [
      el('strong', {}, invitation.email),
      el('p', {}, `${invitation.name} · ${status}`),
    ]);
    if (!invitation.acceptedAt && !invitation.revokedAt) {
      const resend = el('button', { className: 'button button-quiet', type: 'button' }, 'Resend');
      resend.addEventListener('click', async () => {
        resend.disabled = true;
        try {
          await resendOrganizerInvitation(invitation.id);
          await renderOrganizerInvitations();
        } catch (error) {
          adminInvitationFeedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
        }
      });
      const revoke = el('button', { className: 'button button-dark', type: 'button' }, 'Revoke');
      revoke.addEventListener('click', async () => {
        revoke.disabled = true;
        try {
          await revokeOrganizerInvitation(invitation.id);
          await renderOrganizerInvitations();
        } catch (error) {
          adminInvitationFeedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
        }
      });
      card.append(resend, revoke);
    }
    return card;
  }));
}

adminInvitationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = adminInvitationForm.querySelector('button[type="submit"]');
  const values = new FormData(adminInvitationForm);
  button.disabled = true;
  try {
    const invitation = await createOrganizerInvitation({
      name: values.get('name'),
      email: values.get('email'),
    });
    adminInvitationFeedback.replaceChildren(el('p', { className: 'success-message', role: 'status' }, `Invitation created. Delivery: ${invitation.deliveryStatus}.`));
    adminInvitationForm.reset();
    await renderOrganizerInvitations();
  } catch (error) {
    adminInvitationFeedback.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, error.message));
  } finally {
    button.disabled = false;
  }
});

async function initialize() {
  feedback.replaceChildren(el('p', { className: 'loading-message', role: 'status' }, 'Checking organizer access…'));
  if (!getToken()) {
    showError('Please log in with an organizer account to manage events.');
    return;
  }
  try {
    const { user } = await me();
    if (user.role === 'admin') {
      feedback.replaceChildren();
      adminInvitationSection.hidden = false;
      await renderOrganizerInvitations();
      return;
    }
    if (user.role !== 'organizer') {
      showError('Only organizer accounts can create and publish events.');
      return;
    }
    feedback.replaceChildren();
    createSection.hidden = false;
    staffSection.hidden = false;
    bookingsSection.hidden = false;
    await renderOrganizerBookings();
    await renderStaff();
  } catch (error) {
    showError(error.message);
  }
}

await initialize();
