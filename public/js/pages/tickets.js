import {
  acceptWaitlistOffer,
  cancelBooking,
  getEvent,
  listBookings,
  listWaitlistOffers,
  me,
  pay,
  previewRefund,
} from '../api.js';
import { clearToken, getToken } from '../session.js';
import { el, formatPrice } from '../ui.js';

const root = document.querySelector('#ticket-list');
const offersRoot = document.querySelector('#waitlist-offers');
const cancelDialog = document.querySelector('#cancel-confirmation');
const cancelMessage = document.querySelector('#cancel-message');
let pendingCancellation;
let offerCountdown;

cancelDialog.addEventListener('close', () => {
  const choice = cancelDialog.returnValue;
  cancelDialog.returnValue = '';
  const selected = pendingCancellation;
  pendingCancellation = null;
  if (choice !== 'confirm' || !selected) {
    selected?.button.removeAttribute('disabled');
    return;
  }
  void (async () => {
    try {
      await cancelBooking(selected.booking.reference);
      await renderTickets();
    } catch (error) {
      selected.card.append(el('p', { className: 'error-message', role: 'alert' }, error.message));
      selected.button.disabled = false;
    }
  })();
});

function loginLink() {
  return el('p', {}, [
    'Please ',
    el('a', { href: './login.html?next=%2Ftickets.html' }, 'log in'),
    ' to view your tickets.',
  ]);
}

function bookingCard(booking, event, tier) {
  const card = el('article', { className: 'booking-card' }, [
    el('p', { className: 'eyebrow' }, booking.status),
    el('h2', {}, `Booking ${booking.reference}`),
    el('dl', { className: 'booking-details' }, [
      el('div', {}, [el('dt', {}, 'Event'), el('dd', {}, [
        el('a', { href: `./event.html?id=${encodeURIComponent(event.id)}` }, event.title),
      ])]),
      el('div', {}, [el('dt', {}, 'Tier'), el('dd', {}, tier?.name ?? 'Ticket tier')]),
      el('div', {}, [el('dt', {}, 'Tickets'), el('dd', {}, booking.quantity)]),
      el('div', {}, [el('dt', {}, 'Total'), el('dd', {}, formatPrice(booking.totalCents))]),
    ]),
  ]);

  if (booking.status === 'paid') {
    if (typeof booking.ticketToken !== 'string' || typeof window.qrcode !== 'function') {
      throw new Error('The ticket QR code could not be created. Reload the page and try again.');
    }
    const encoder = window.qrcode(0, 'M');
    encoder.addData(booking.ticketToken);
    encoder.make();
    const dimension = encoder.getModuleCount() * 5 + 40;
    card.append(el('figure', { className: 'ticket-qr' }, [
      el('img', {
        src: encoder.createDataURL(5, 20),
        width: dimension,
        height: dimension,
        alt: `Check-in QR code for booking ${booking.reference}`,
      }),
      el('figcaption', {}, 'Show this code to staff at the event entrance.'),
    ]));
  }

  if (booking.status === 'pending') {
    const payButton = el('button', { className: 'button button-primary', type: 'button' }, 'Pay now');
    payButton.addEventListener('click', async () => {
      payButton.disabled = true;
      try {
        await pay(booking.reference);
        await renderTickets();
      } catch (error) {
        card.append(el('p', { className: 'error-message', role: 'alert' }, error.message));
        payButton.disabled = false;
      }
    });
    card.append(payButton);
  }

  if (booking.status === 'pending' || booking.status === 'paid') {
    const cancel = el('button', { className: 'button button-quiet', type: 'button' }, 'Cancel booking');
    cancel.addEventListener('click', async () => {
      cancel.disabled = true;
      try {
        const { refundAmountCents } = await previewRefund(booking.reference);
        cancelMessage.textContent = `You will receive a refund of ${formatPrice(refundAmountCents)}.`;
        pendingCancellation = { booking, card, button: cancel };
        cancelDialog.showModal();
      } catch (error) {
        card.append(el('p', { className: 'error-message', role: 'alert' }, error.message));
        cancel.disabled = false;
      }
    });
    card.append(cancel);
  }
  return card;
}

function offerCard(offer, countdowns) {
  const countdown = el('p', { className: 'offer-countdown' });
  const accept = el('button', { className: 'button button-primary', type: 'button' }, 'Accept offer');
  const expiresAt = Date.parse(offer.offerExpiresAt);
  const update = () => {
    const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
    const minutes = Math.floor(remaining / 60);
    const seconds = String(remaining % 60).padStart(2, '0');
    countdown.textContent = remaining > 0
      ? `Accept within ${minutes}:${seconds}.`
      : 'This offer has expired.';
    accept.disabled = remaining === 0;
  };
  update();
  countdowns.push(update);
  accept.addEventListener('click', async () => {
    accept.disabled = true;
    try {
      await acceptWaitlistOffer(offer.id);
      await renderTickets();
    } catch (error) {
      countdown.textContent = error.message;
      accept.disabled = false;
    }
  });
  return el('article', { className: 'booking-card waitlist-offer' }, [
    el('p', { className: 'eyebrow' }, 'Waitlist offer'),
    el('h3', {}, offer.eventTitle),
    el('p', {}, `${offer.offerQuantity} ${offer.offerQuantity === 1 ? 'ticket' : 'tickets'} · ${offer.tierName}`),
    countdown,
    accept,
  ]);
}

async function renderTickets() {
  clearInterval(offerCountdown);
  root.setAttribute('aria-busy', 'true');
  offersRoot.setAttribute('aria-busy', 'true');
  root.replaceChildren(el('p', { className: 'loading-message', role: 'status' }, 'Loading your tickets…'));
  offersRoot.replaceChildren();
  try {
    if (!getToken()) {
      root.replaceChildren(loginLink());
      return;
    }
    const [{ user }, bookings, offers] = await Promise.all([me(), listBookings(), listWaitlistOffers()]);
    if (user.role !== 'attendee') {
      root.replaceChildren(el('p', { className: 'error-message', role: 'alert' }, 'This page is for attendee accounts.'));
      return;
    }
    const countdowns = [];
    offersRoot.replaceChildren(...offers.map((offer) => offerCard(offer, countdowns)));
    if (countdowns.length) {
      offerCountdown = setInterval(() => countdowns.forEach((update) => update()), 1000);
    }
    if (bookings.length === 0) {
      root.replaceChildren(el('p', { className: 'empty-state' }, 'You do not have any bookings yet.'));
      return;
    }
    const details = await Promise.all(bookings.map(async (booking) => {
      const event = await getEvent(booking.eventId);
      return bookingCard(booking, event, event.tiers.find((tier) => tier.id === booking.tierId));
    }));
    root.replaceChildren(...details);
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') clearToken();
    root.replaceChildren(
      el('p', { className: 'error-message', role: 'alert' }, error.message),
      loginLink(),
    );
  } finally {
    root.setAttribute('aria-busy', 'false');
    offersRoot.setAttribute('aria-busy', 'false');
  }
}

await renderTickets();
