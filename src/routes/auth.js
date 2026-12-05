import { requireUser } from '../http/guards.js';

export function registerAuthRoutes(router, {
  authService,
  tokenSecret,
  loginRateLimiter,
  enforceIpLimit,
  passwordResetDeliveryUrl = process.env.PASSWORD_RESET_DELIVERY_URL,
  repository,
  auditService,
  emailService,
}) {
  router.post('/api/auth/signup', async ({ response, body }) => {
    const result = await authService.signup(body);
    response.statusCode = 201;
    return result;
  });

  router.post('/api/auth/login', ({ request, response, body }) => {
    enforceIpLimit(loginRateLimiter, request, response, 'login');
    return authService.login(body).then((result) => {
      if (auditService) auditService.record({ request, userId: result.user.id, eventType: 'login', outcome: 'success', metadata: {} });
      return result;
    }).catch((error) => {
      if (auditService) auditService.record({ request, eventType: 'login', outcome: 'failure', metadata: { code: error.code } });
      throw error;
    });
  });

  router.get('/api/auth/me', async ({ request }) => {
    const user = requireUser(request, tokenSecret, repository);
    return { user: await authService.getCurrentUser(user.sub) };
  });

  router.post('/api/auth/forgot-password', async ({ body, request, response }) => {
    enforceIpLimit(loginRateLimiter, request, response, 'password recovery');
    const result = await authService.forgotPassword(body ?? {});
    if (auditService) await auditService.record({ request, eventType: 'password_reset_requested', outcome: 'success', metadata: { accountFound: Boolean(result.resetToken) } });
    if (result.resetToken && emailService) {
      await emailService.send({
        workflow: 'password_reset',
        to: typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '',
        kind: 'password_reset',
        actionPath: `/login.html?resetToken=${encodeURIComponent(result.resetToken)}`,
        expiresAt: '30 minutes',
      });
    }
    return { message: result.message };
  });

  router.post('/api/auth/reset-password', ({ body, request, response }) => {
    enforceIpLimit(loginRateLimiter, request, response, 'password reset');
    return authService.resetPassword(body ?? {}).then(({ user }) => {
      if (auditService) auditService.record({ request, userId: user.id, eventType: 'password_reset_completed', outcome: 'success', metadata: { sessionRevoked: true } });
      return { user };
    }).catch((error) => {
      if (auditService) auditService.record({ request, eventType: 'password_reset_completed', outcome: 'failure', metadata: { code: error.code } });
      throw error;
    });
  });

  router.post('/api/auth/admin/bootstrap', ({ request, response, body }) => {
    enforceIpLimit(loginRateLimiter, request, response, 'administrator bootstrap');
    response.statusCode = 201;
    return authService.bootstrapAdmin(body ?? {}).then((result) => {
      if (auditService) auditService.record({ request, userId: result.user.id, eventType: 'administrator_bootstrap', outcome: 'success', metadata: {} });
      return result;
    }).catch((error) => {
      if (auditService) auditService.record({ request, eventType: 'administrator_bootstrap', outcome: 'failure', metadata: { code: error.code } });
      throw error;
    });
  });
}
