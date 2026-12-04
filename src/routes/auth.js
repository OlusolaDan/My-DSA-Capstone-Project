import { requireUser } from '../http/guards.js';

export function registerAuthRoutes(router, {
  authService,
  tokenSecret,
  loginRateLimiter,
  enforceIpLimit,
}) {
  router.post('/api/auth/signup', async ({ response, body }) => {
    const result = await authService.signup(body);
    response.statusCode = 201;
    return result;
  });

  router.post('/api/auth/login', ({ request, response, body }) => {
    enforceIpLimit(loginRateLimiter, request, response, 'login');
    return authService.login(body);
  });

  router.get('/api/auth/me', async ({ request }) => {
    const user = requireUser(request, tokenSecret);
    return { user: await authService.getCurrentUser(user.sub) };
  });
}
