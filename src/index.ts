import { Hono } from 'hono';
import { attachContextMiddleware } from './lib/auth';
import { processDueReminders } from './lib/reminders';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { notesRoutes } from './routes/notes';
import type { AppEnv, Env } from './types';

const app = new Hono<AppEnv>();

// Security Headers Middleware
app.use('*', async (c, next) => {
  await next();
  const url = new URL(c.req.url);
  const isHttps = url.protocol === 'https:' || c.req.header('X-Forwarded-Proto') === 'https';

  c.header('X-Frame-Options', 'DENY');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Strict CSP on HTML pages (attachment routes set their own stricter sandbox CSP)
  if (!c.res.headers.has('Content-Security-Policy')) {
    c.header(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' https://cdn.jsdelivr.net",
        "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com",
        "font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; ')
    );
  }

  if (isHttps) {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Prevent caching of private authenticated pages in shared browsers/proxies
  const contentType = c.res.headers.get('Content-Type') || '';
  if (contentType.includes('text/html') && !c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    c.header('Pragma', 'no-cache');
  }
});

// Load isolated user/admin session & flash message
app.use('*', attachContextMiddleware);

// Health check endpoint
app.get('/health', (c) => c.json({ status: 'ok', app: c.env.APP_NAME || 'NoteSaw' }));

// Separate Admin Portal
app.route('/manage-admin', adminRoutes);

// Auth routes (/login, /logout, /force-change-password, /profile)
app.route('/', authRoutes);

// User Notes & Reminders routes (/, /notes, /categories, /attachments, /export.*)
app.route('/', notesRoutes);

// 404 fallback
app.notFound((c) => {
  return c.html(
    `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ไม่พบหน้านี้ — NoteSaw</title><link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css" rel="stylesheet"></head><body class="bg-light d-flex align-items-center justify-content-center min-vh-100"><div class="text-center p-4"><h1 class="display-4 fw-bold text-primary">404</h1><p class="text-muted">ไม่พบหน้าที่คุณต้องการ</p><a href="/" class="btn btn-primary">กลับหน้าแรก</a></div></body></html>`,
    404
  );
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      processDueReminders(env)
        .then((summary) => {
          console.log('[NoteSaw Cron] Reminder run completed:', JSON.stringify(summary));
        })
        .catch((err) => {
          console.error('[NoteSaw Cron] Reminder run failed:', err);
        })
    );
  },
};
