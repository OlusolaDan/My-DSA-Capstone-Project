import { DomainError } from '../domain/errors.js';
import { createRouter } from './router.js';
import { createEventService } from '../services/eventService.js';
import { createBookingService } from '../services/bookingService.js';
import { createAuthService } from '../services/authService.js';
import { requireRole, requireUser } from './guards.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { createSeatService } from '../services/seatService.js';
import { createWaitlistService } from '../services/waitlistService.js';
import { createMaintenanceJob } from '../jobs/maintenance.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { createCheckinService } from '../services/checkinService.js';

function queryCriteria(query) {
  const criteria = {};
  for (const key of ['q', 'city', 'from', 'to']) {
    if (query.has(key)) criteria[key] = query.get(key);
  }
  if (query.has('maxPriceCents')) {
    const raw = query.get('maxPriceCents');
    criteria.maxPriceCents = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  }
  if (query.has('onlyAvailable')) {
    const raw = query.get('onlyAvailable');
    if (raw !== 'true' && raw !== 'false') {
      throw new DomainError('VALIDATION', 'onlyAvailable must be true or false');
    }
    criteria.onlyAvailable = raw === 'true';
  }
  return criteria;
}

function enforceIpLimit(limiter, request, response, action) {
  const result = limiter.consume(request.socket?.remoteAddress ?? 'unknown');
  if (!result.allowed) {
    response.setHeader('retry-after', String(result.retryAfterSeconds));
    throw new DomainError('RATE_LIMITED', `Too many ${action} attempts. Try again later.`);
  }
}

export function createApiRouter({
  repository,
  paymentGateway,
  tokenSecret = process.env.AUTH_TOKEN_SECRET,
  ticketTokenSecret = process.env.TICKET_TOKEN_SECRET,
  clock = systemClock,
}) {
  if (tokenSecret && ticketTokenSecret && tokenSecret === ticketTokenSecret) {
    throw new Error('TICKET_TOKEN_SECRET must be different from AUTH_TOKEN_SECRET');
  }
  const router = createRouter();
  const events = createEventService(repository);
  const waitlist = createWaitlistService(repository, { clock });
  const seats = createSeatService(repository, { waitlistService: waitlist });
  const bookings = createBookingService(repository, paymentGateway, { clock, seatService: seats });
  const maintenance = createMaintenanceJob({ repository, seatService: seats, waitlistService: waitlist, clock });
  const auth = createAuthService(repository, { tokenSecret });
  const checkin = createCheckinService(repository, { ticketTokenSecret, clock });
  const loginRateLimiter = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const checkinRateLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 1000 });
  const userFrom = (request) => requireUser(request, tokenSecret);
  const organizerFrom = (request) => requireRole(userFrom(request), 'organizer');
  const attendeeFrom = (request) => requireRole(userFrom(request), 'attendee');
  const staffFrom = (request) => requireRole(userFrom(request), 'staff');
  registerAuthRoutes(router, {
    authService: auth,
    tokenSecret,
    loginRateLimiter,
    enforceIpLimit,
  });

  router.post('/api/checkin', ({ request, response, body }) => {
    enforceIpLimit(checkinRateLimiter, request, response, 'check-in');
    staffFrom(request);
    return checkin.checkIn(body ?? {});
  });
  router.post('/api/events', async ({ request, response, body }) => {
    const user = organizerFrom(request);
    const event = await events.create(body, user.sub);
    response.statusCode = 201;
    return event;
  });
  router.post('/api/events/:id/tiers', async ({ request, response, params, body }) => {
    const user = organizerFrom(request);
    const tier = await events.addTier(params.id, body, user.sub);
    response.statusCode = 201;
    return tier;
  });
  router.post('/api/events/:id/publish', ({ request, params }) => {
    const user = organizerFrom(request);
    return events.publish(params.id, user.sub);
  });
  router.get('/api/events', ({ query }) => events.search(queryCriteria(query), query.get('sortBy') ?? 'date'));
  router.get('/api/events/:id', ({ params }) => events.getPublic(params.id));
  router.get('/api/bookings', ({ request }) => {
    const user = attendeeFrom(request);
    return bookings.listForUser(user.sub).then((userBookings) => userBookings.map((booking) => (
      booking.status === 'paid'
        ? {
          ...booking,
          ticketToken: signTicketToken(booking.reference, {
            secret: ticketTokenSecret,
            now: clock.now().getTime(),
          }),
        }
        : booking
    )));
  });
  router.get('/api/bookings/:reference', ({ request, params }) => {
    const user = attendeeFrom(request);
    return bookings.getForUser(params.reference, user.sub);
  });
  router.post('/api/bookings', async ({ request, response, body }) => {
    const user = attendeeFrom(request);
    const booking = await bookings.book(body ?? {}, user.sub);
    response.statusCode = 201;
    return booking;
  });
  router.post('/api/bookings/:reference/pay', ({ request, params, body }) => {
    const user = attendeeFrom(request);
    return bookings.pay(params.reference, user.sub, { decline: body?.decline === true });
  });
  router.get('/api/bookings/:reference/refund-preview', ({ request, params }) => {
    const user = attendeeFrom(request);
    return bookings.previewRefund(params.reference, user.sub);
  });
  router.post('/api/bookings/:reference/cancel', ({ request, params }) => {
    const user = attendeeFrom(request);
    return bookings.cancel(params.reference, user.sub);
  });
  router.post('/api/waitlist', async ({ request, response, body }) => {
    const user = attendeeFrom(request);
    const entry = await waitlist.join(body ?? {}, user.sub);
    response.statusCode = 201;
    return entry;
  });
  router.get('/api/waitlist/offers', ({ request }) => {
    const user = attendeeFrom(request);
    return waitlist.listOffers(user.sub);
  });
  router.post('/api/waitlist/:id/accept', ({ request, params }) => {
    const user = attendeeFrom(request);
    return waitlist.accept(params.id, user.sub);
  });
  router.runMaintenance = () => maintenance.run();
  return router;
}
