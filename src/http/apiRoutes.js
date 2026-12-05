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
import { createOrganizerBookingService } from '../services/organizerBookingService.js';
import { createStaffProvisioningService } from '../services/staffProvisioningService.js';
import { createAuditService } from '../services/auditService.js';
import { createEmailService, createMockEmailProvider, createResendEmailProvider } from '../lib/email.js';
import { createOrganizerInvitationService } from '../services/organizerInvitationService.js';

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
  bootstrapToken = process.env.ADMIN_SETUP_TOKEN,
  passwordResetDeliveryUrl = process.env.PASSWORD_RESET_DELIVERY_URL,
  emailProviderName = process.env.EMAIL_PROVIDER ?? 'mock',
  emailApiKey = process.env.EMAIL_API_KEY,
  emailFromAddress = process.env.EMAIL_FROM_ADDRESS,
  emailFromName = process.env.EMAIL_FROM_NAME,
  appBaseUrl = process.env.APP_BASE_URL ?? 'http://localhost:3000',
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
  const auth = createAuthService(repository, { tokenSecret, bootstrapToken, clock });
  const checkin = createCheckinService(repository, { ticketTokenSecret, clock });
  const organizerBookings = createOrganizerBookingService(repository);
  const audit = createAuditService(repository);
  let provider;
  if (emailProviderName === 'resend') {
    provider = createResendEmailProvider({
      apiKey: emailApiKey,
      fromAddress: emailFromAddress,
      fromName: emailFromName,
    });
  } else {
    provider = createMockEmailProvider();
  }
  const email = createEmailService({ provider, repository, appBaseUrl });
  const staffProvisioning = createStaffProvisioningService(repository, { tokenSecret, clock, emailService: email, auditService: audit });
  const organizerInvitations = createOrganizerInvitationService(repository, {
    emailService: email,
    auditService: audit,
    tokenSecret,
    clock,
  });
  const loginRateLimiter = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const checkinRateLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 1000 });
  const userFrom = (request) => requireUser(request, tokenSecret, repository);
  const organizerFrom = (request) => requireRole(userFrom(request), 'organizer');
  const attendeeFrom = (request) => requireRole(userFrom(request), 'attendee');
  const staffFrom = (request) => requireRole(userFrom(request), 'staff');
  const adminFrom = (request) => requireRole(userFrom(request), 'admin');
  registerAuthRoutes(router, {
    authService: auth,
    tokenSecret,
    loginRateLimiter,
    enforceIpLimit,
    passwordResetDeliveryUrl,
    repository,
    auditService: audit,
    emailService: email,
  });

  router.post('/api/checkin', ({ request, response, body }) => {
    enforceIpLimit(checkinRateLimiter, request, response, 'check-in');
    const user = staffFrom(request);
    return checkin.checkIn({ ...(body ?? {}), staffUserId: user.sub });
  });
  router.get('/api/auth/staff/setup', ({ query }) => staffProvisioning.validateSetupToken(query.get('token')));
  router.post('/api/auth/staff/setup', ({ request, body }) => staffProvisioning.completeSetup(body ?? {}, request));
  router.post('/api/organizer/staff/invitations', ({ request, response, body }) => {
    const user = organizerFrom(request);
    response.statusCode = 201;
    return staffProvisioning.createInvitation(body ?? {}, user.sub, request);
  });
  router.get('/api/organizer/staff', ({ request }) => {
    const user = organizerFrom(request);
    return staffProvisioning.listStaff(user.sub);
  });
  router.post('/api/organizer/staff/assignments', ({ request, response, body }) => {
    const user = organizerFrom(request);
    response.statusCode = 201;
    return staffProvisioning.createAssignment(body ?? {}, user.sub);
  });
  router.post('/api/organizer/staff/assignments/:id/revoke', ({ request, params }) => {
    const user = organizerFrom(request);
    return staffProvisioning.revokeAssignment(params.id, user.sub);
  });
  router.get('/api/organizer/staff/assignments', ({ request }) => {
    const user = organizerFrom(request);
    return staffProvisioning.listAssignments(user.sub);
  });
  router.get('/api/staff/events', ({ request }) => {
    const user = requireRole(userFrom(request), 'staff');
    return staffProvisioning.listAssignedEvents(user.sub);
  });
  router.post('/api/admin/organizer-invitations', ({ request, response, body }) => {
    const user = adminFrom(request);
    response.statusCode = 201;
    return organizerInvitations.create(body ?? {}, user.sub, request);
  });
  router.get('/api/admin/organizer-invitations', ({ request }) => {
    const user = adminFrom(request);
    return organizerInvitations.list(user.sub);
  });
  router.get('/api/admin/auth-audit', ({ request, query }) => {
    const user = adminFrom(request);
    const criteria = {};
    if (query.has('eventType')) criteria.eventType = query.get('eventType');
    if (query.has('userId')) criteria.userId = query.get('userId');
    if (query.has('from')) criteria.from = query.get('from');
    if (query.has('limit')) criteria.limit = Number(query.get('limit'));
    return audit.list(criteria);
  });
  router.post('/api/admin/organizer-invitations/:id/revoke', ({ request, params }) => {
    const user = adminFrom(request);
    return organizerInvitations.revoke(params.id, user.sub, request);
  });
  router.post('/api/admin/organizer-invitations/:id/resend', ({ request, params }) => {
    const user = adminFrom(request);
    return organizerInvitations.resend(params.id, user.sub, request);
  });
  router.get('/api/auth/organizer/setup', ({ query }) =>
    organizerInvitations.validate(query.get('token')));
  router.post('/api/auth/organizer/setup', ({ request, body, response }) => {
    response.statusCode = 200;
    return organizerInvitations.accept(body ?? {}, request);
  });
  router.post('/api/admin/organizers', ({ request }) => {
    adminFrom(request);
    throw new DomainError('NOT_FOUND', 'Organizer accounts must be provisioned by invitation');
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
  router.put('/api/events/:id', ({ request, params, body }) => {
    const user = organizerFrom(request);
    return events.update(params.id, body ?? {}, user.sub);
  });
  router.post('/api/events/:id/unpublish', ({ request, params }) => {
    const user = organizerFrom(request);
    return events.unpublish(params.id, user.sub);
  });
  router.put('/api/events/:id/tiers/:tierId', ({ request, params, body }) => {
    const user = organizerFrom(request);
    return events.updateTier(params.id, params.tierId, body ?? {}, user.sub);
  });
  router.get('/api/events', ({ query }) => events.search(queryCriteria(query), query.get('sortBy') ?? 'date'));
  router.get('/api/events/:id', ({ params }) => events.getPublic(params.id));
  router.get('/api/organizer/bookings', ({ request, query }) => {
    const user = organizerFrom(request);
    const criteria = {};
    for (const key of ['eventId', 'status', 'paymentStatus', 'search', 'sortBy']) {
      if (query.has(key) && query.get(key) !== '') criteria[key] = query.get(key);
    }
    if (query.has('page')) criteria.page = query.get('page');
    if (query.has('pageSize')) criteria.pageSize = query.get('pageSize');
    return organizerBookings.listForOrganizer(user.sub, criteria);
  });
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
