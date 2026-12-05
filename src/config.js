const parsedPort = Number.parseInt(process.env.PORT ?? '3000', 10);

export const PENDING_HOLD_MS = 30 * 60 * 1000;
export const WAITLIST_OFFER_MS = 60 * 60 * 1000;

export const config = Object.freeze({
  port: Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3000,
  authTokenSecret: process.env.AUTH_TOKEN_SECRET,
  ticketTokenSecret: process.env.TICKET_TOKEN_SECRET,
  bootstrapToken: process.env.ADMIN_SETUP_TOKEN,
  emailProvider: process.env.EMAIL_PROVIDER ?? 'mock',
  emailApiKey: process.env.EMAIL_API_KEY,
  emailFromAddress: process.env.EMAIL_FROM_ADDRESS,
  emailFromName: process.env.EMAIL_FROM_NAME,
  appBaseUrl: process.env.APP_BASE_URL ?? 'http://localhost:3000',
});
