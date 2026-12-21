import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { logAuditFromContext } from '../lib/audit';
import {
  checkLoginRateLimit,
  clearFailedLogin,
  clearMfaChallenge,
  createMfaChallenge,
  createSession,
  destroyAllUserSessions,
  destroyOtherUserSessions,
  destroySession,
  ensureInitialAdmin,
  getClientIp,
  loadMfaChallenge,
  MAX_MFA_ATTEMPTS,
  recordFailedLogin,
  requireAdminMiddleware,
  setFlash,
} from '../lib/auth';
import { hashPassword, timingSafeEqual, validateAccountId, validatePasswordStrength, verifyPassword } from '../lib/crypto';
import { getOrCreateAnonCsrfToken, isSecureRequest, verifyAnonCsrfToken, verifySessionCsrfToken } from '../lib/csrf';
import { DEFAULT_TIMEZONE, nowIso } from '../lib/dates';
import { generateQrSvgDataUri } from '../lib/qrcode';
import { deleteNoteAttachment, deleteUserAvatarObject, getStoredFileBlob, uploadUserAvatar } from '../lib/r2';
import { processDueReminders, sendTestEmail } from '../lib/reminders';
import { getEffectiveEmailSettings, saveEmailSettings } from '../lib/settings';
import {
  buildOtpAuthUri,
  consumeBackupCode,
  countBackupCodes,
  decryptTotpSecret,
  encryptTotpSecret,
  formatSecretForDisplay,
  generateBackupCodes,
  generateTotpSecret,
  verifyTotpCode,
} from '../lib/totp';
import {
  AdminDashboardPage,
  AdminEmailSettingsPage,
  AdminEventsPage,
  AdminLoginPage,
  AdminLogsPage,
  AdminMfaBackupCodesPage,
  AdminMfaPage,
  AdminMfaSetupPage,
  AdminUserCreatePage,
  AdminUserEditPage,
  AdminUsersListPage,
} from '../views/admin-pages';
import { MfaVerifyLoginPage } from '../views/mfa-pages';
import type { AppEnv, AttachmentRow, AuditEventRow, NotificationLogRow, UserRow } from '../types';

const ADMIN_MFA_SETUP_COOKIE = 'notesaw_admin_mfa_setup';

export const adminRoutes = new Hono<AppEnv>();

// Admin Login
adminRoutes.get('/login', async (c) => {
  await ensureInitialAdmin(c.env);
  if (c.get('adminUser')) {
    return c.redirect('/manage-admin');
  }
  const csrfToken = getOrCreateAnonCsrfToken(c);
  return c.html(
    <AdminLoginPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      csrfToken={csrfToken}
      flash={c.get('flash')}
    />
  );
});

adminRoutes.post('/login', async (c) => {
  await ensureInitialAdmin(c.env);
  const body = await c.req.parseBody();
  const appName = c.env.APP_NAME || 'NoteSaw';
  const accountIdRaw = String(body['account_id'] ?? '').trim();
  const password = String(body['password'] ?? '');

  if (!verifyAnonCsrfToken(c, String(body['_csrf'] ?? ''))) {
    return c.html(
      <AdminLoginPage
        appName={appName}
        csrfToken={getOrCreateAnonCsrfToken(c)}
        flash={null}
        accountIdValue={accountIdRaw}
        error="เซสชันหมดอายุ กรุณาลองใหม่"
      />,
      400
    );
  }

  const accountIdLower = accountIdRaw.toLowerCase();
  const ip = getClientIp(c);
  const rate = await checkLoginRateLimit(c.env, ip, `admin:${accountIdLower}`);
  if (!rate.allowed) {
    await logAuditFromContext(c, {
      category: 'auth',
      action: 'admin.login.locked',
      severity: 'danger',
      actorAccountId: accountIdRaw,
      detail: `ถูกบล็อกเข้าสู่ระบบ Admin ชั่วคราว (เหลือ ${rate.retryAfterMinutes} นาที)`,
    });
    return c.html(
      <AdminLoginPage
        appName={appName}
        csrfToken={getOrCreateAnonCsrfToken(c)}
        flash={null}
        accountIdValue={accountIdRaw}
        error={`พยายามเข้าสู่ระบบผิดเกินกำหนด กรุณารออีก ${rate.retryAfterMinutes} นาที`}
      />,
      429
    );
  }

  const user = await c.env.DB.prepare(
    'SELECT * FROM users WHERE account_id_lower = ? AND is_admin = 1 AND is_active = 1'
  )
    .bind(accountIdLower)
    .first<UserRow>();

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    await recordFailedLogin(c.env, ip, `admin:${accountIdLower}`);
    await logAuditFromContext(c, {
      category: 'auth',
      action: 'admin.login.failed',
      severity: 'warning',
      actorAccountId: accountIdRaw,
      detail: 'บัญชีผู้ดูแลระบบหรือรหัสผ่านไม่ถูกต้อง',
    });
    return c.html(
      <AdminLoginPage
        appName={appName}
        csrfToken={getOrCreateAnonCsrfToken(c)}
        flash={null}
        accountIdValue={accountIdRaw}
        error="บัญชีผู้ดูแลระบบหรือรหัสผ่านไม่ถูกต้อง"
      />,
      401
    );
  }

  await clearFailedLogin(c.env, ip, `admin:${accountIdLower}`);

  if (user.totp_enabled === 1 && user.totp_secret_enc) {
    await createMfaChallenge(c, user.id, 'admin');
    return c.redirect('/manage-admin/login/mfa');
  }

  await createSession(c, user.id, 'admin');
  await logAuditFromContext(c, {
    category: 'auth',
    action: 'admin.login.success',
    severity: 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: 'เข้าสู่ระบบ Admin Portal สำเร็จ',
  });
  setFlash(c, 'success', 'เข้าสู่ระบบผู้ดูแลระบบเรียบร้อยแล้ว');
  return c.redirect('/manage-admin');
});

adminRoutes.get('/login/mfa', async (c) => {
  if (c.get('adminUser')) return c.redirect('/manage-admin');
  const loaded = await loadMfaChallenge(c, 'admin');
  if (!loaded) {
    setFlash(c, 'warning', 'กรุณาเข้าสู่ระบบผู้ดูแลระบบก่อน');
    return c.redirect('/manage-admin/login');
  }
  return c.html(
    <MfaVerifyLoginPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      scope="admin"
      accountId={loaded.user.account_id}
      csrfToken={loaded.challenge.csrf_token}
      flash={c.get('flash')}
    />
  );
});

adminRoutes.post('/login/mfa', async (c) => {
  const loaded = await loadMfaChallenge(c, 'admin');
  const appName = c.env.APP_NAME || 'NoteSaw';
  if (!loaded) {
    setFlash(c, 'warning', 'เซสชันยืนยันตัวตนหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    return c.redirect('/manage-admin/login');
  }

  const { challenge, user } = loaded;
  const body = await c.req.parseBody();
  if (!timingSafeEqual(String(body['_csrf'] ?? ''), challenge.csrf_token)) {
    setFlash(c, 'danger', 'คำขอไม่ถูกต้อง กรุณาลองใหม่');
    return c.redirect('/manage-admin/login/mfa');
  }

  const code = String(body['mfa_code'] ?? '').trim();
  const secret = await decryptTotpSecret(c.env, user.totp_secret_enc);

  let verified = false;
  let usedBackupMsg = '';

  const totpRes = await verifyTotpCode(secret, code, user.totp_last_used_step || 0);
  if (totpRes.valid) {
    verified = true;
    await c.env.DB.prepare('UPDATE users SET totp_last_used_step = ?, updated_at = ? WHERE id = ?')
      .bind(totpRes.matchedStep, nowIso(), user.id)
      .run();
  } else {
    const backupRes = await consumeBackupCode(user.totp_backup_codes_json, code);
    if (backupRes.valid) {
      verified = true;
      await c.env.DB.prepare('UPDATE users SET totp_backup_codes_json = ?, updated_at = ? WHERE id = ?')
        .bind(backupRes.remainingJson, nowIso(), user.id)
        .run();
      usedBackupMsg = `เข้าสู่ระบบด้วยรหัสกู้คืนสำรองเรียบร้อยแล้ว (เหลือรหัสสำรองอีก ${backupRes.remainingCount} ชุด)`;
    }
  }

  if (!verified) {
    const ip = getClientIp(c);
    await recordFailedLogin(c.env, ip, `admin:${user.account_id_lower}`);
    const nextAttempts = (challenge.attempts || 0) + 1;
    await logAuditFromContext(c, {
      category: 'mfa',
      action: nextAttempts >= MAX_MFA_ATTEMPTS ? 'admin.mfa.locked' : 'admin.mfa.failed',
      severity: nextAttempts >= MAX_MFA_ATTEMPTS ? 'danger' : 'warning',
      actorUserId: user.id,
      actorAccountId: user.account_id,
      detail: `กรอกรหัส MFA ฝั่ง Admin ไม่ถูกต้อง (ครั้งที่ ${nextAttempts}/${MAX_MFA_ATTEMPTS})`,
    });
    if (nextAttempts >= MAX_MFA_ATTEMPTS) {
      await clearMfaChallenge(c, 'admin');
      setFlash(c, 'danger', 'กรอกรหัส MFA ผิดเกินกำหนด บัญชีถูกล็อกชั่วคราว 15 นาที');
      return c.redirect('/manage-admin/login');
    }
    await c.env.DB.prepare('UPDATE mfa_challenges SET attempts = ? WHERE id = ?')
      .bind(nextAttempts, challenge.id)
      .run();
    return c.html(
      <MfaVerifyLoginPage
        appName={appName}
        scope="admin"
        accountId={user.account_id}
        csrfToken={challenge.csrf_token}
        flash={null}
        error={`รหัส MFA ไม่ถูกต้อง (เหลือโอกาสอีก ${MAX_MFA_ATTEMPTS - nextAttempts} ครั้ง)`}
      />,
      401
    );
  }

  await clearMfaChallenge(c, 'admin');
  await createSession(c, user.id, 'admin');
  await logAuditFromContext(c, {
    category: 'mfa',
    action: usedBackupMsg ? 'admin.mfa.backup_used' : 'admin.mfa.success',
    severity: usedBackupMsg ? 'warning' : 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: usedBackupMsg || 'ยืนยัน MFA เข้าสู่ระบบ Admin สำเร็จ',
  });
  if (usedBackupMsg) {
    setFlash(c, 'warning', usedBackupMsg);
  } else {
    setFlash(c, 'success', 'เข้าสู่ระบบผู้ดูแลระบบเรียบร้อยแล้ว');
  }
  return c.redirect('/manage-admin');
});

adminRoutes.post('/logout', async (c) => {
  const adminUser = c.get('adminUser');
  const adminSession = c.get('adminSession');
  const body = await c.req.parseBody();
  if (adminSession && verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    await destroySession(c, 'admin');
    if (adminUser) {
      await logAuditFromContext(c, {
        category: 'auth',
        action: 'admin.logout',
        severity: 'info',
        actorUserId: adminUser.id,
        actorAccountId: adminUser.account_id,
        detail: 'ออกจากระบบ Admin Portal',
      });
    }
  }
  setFlash(c, 'info', 'ออกจากระบบผู้ดูแลระบบแล้ว');
  return c.redirect('/manage-admin/login');
});

// Protect all other admin routes
adminRoutes.use('*', requireAdminMiddleware);

// Admin Dashboard
adminRoutes.get('/', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;

  const [usersStats, notesStats, attStats, emailStats, emailSettings, userStorageRes] = await Promise.all([
    c.env.DB.prepare(
      'SELECT COUNT(*) AS total, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active FROM users'
    ).first<{ total: number; active: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total,
         SUM(CASE WHEN reminder_enabled = 1 AND reminder_completed = 0 AND is_archived = 0 THEN 1 ELSE 0 END) AS active_rem
       FROM notes`
    ).first<{ total: number; active_rem: number }>(),
    c.env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM attachments) + (SELECT COUNT(*) FROM users WHERE avatar_r2_key != '') AS cnt,
         (SELECT COALESCE(SUM(file_size), 0) FROM attachments) + (SELECT COALESCE(SUM(avatar_size), 0) FROM users) AS total_bytes`
    ).first<{ cnt: number; total_bytes: number }>(),
    c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM notification_logs`
    ).first<{ sent: number; failed: number }>(),
    getEffectiveEmailSettings(c.env),
    c.env.DB.prepare(
      `SELECT u.id, u.account_id, u.full_name, u.avatar_r2_key, u.updated_at,
         COUNT(a.id) AS attachment_count,
         COALESCE(SUM(a.file_size), 0) AS attachment_bytes,
         COUNT(a.id) + (CASE WHEN u.avatar_r2_key != '' THEN 1 ELSE 0 END) AS file_count,
         COALESCE(SUM(a.file_size), 0) + COALESCE(u.avatar_size, 0) AS total_bytes
       FROM users u
       LEFT JOIN attachments a ON a.user_id = u.id
       GROUP BY u.id
       ORDER BY total_bytes DESC, u.account_id ASC`
    ).all<{
      id: string;
      account_id: string;
      full_name: string;
      avatar_r2_key: string;
      updated_at: string;
      attachment_count: number;
      attachment_bytes: number;
      file_count: number;
      total_bytes: number;
    }>(),
  ]);

  return c.html(
    <AdminDashboardPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      stats={{
        totalUsers: usersStats?.total ?? 0,
        activeUsers: usersStats?.active ?? 0,
        totalNotes: notesStats?.total ?? 0,
        activeReminders: notesStats?.active_rem ?? 0,
        attachmentCount: attStats?.cnt ?? 0,
        attachmentBytes: attStats?.total_bytes ?? 0,
        emailsSent: emailStats?.sent ?? 0,
        emailsFailed: emailStats?.failed ?? 0,
      }}
      userStorage={userStorageRes.results}
      emailConfig={{
        provider: emailSettings.provider,
        displayName: emailSettings.displayName,
        from:
          emailSettings.provider === 'gmail' && emailSettings.gmailUser
            ? `${emailSettings.displayName} <${emailSettings.gmailUser}>`
            : emailSettings.emailFrom,
        appUrl: emailSettings.appUrl,
        hasCredential:
          emailSettings.provider === 'gmail'
            ? Boolean(emailSettings.gmailUser && emailSettings.hasGmailAppPassword)
            : emailSettings.hasEmailApiKey,
      }}
      flash={c.get('flash')}
    />
  );
});

// Email Settings Page
adminRoutes.get('/settings', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const settings = await getEffectiveEmailSettings(c.env);

  return c.html(
    <AdminEmailSettingsPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      settings={settings}
      flash={c.get('flash')}
    />
  );
});

adminRoutes.post('/settings', async (c) => {
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/settings');
  }

  const provider = String(body['email_provider'] ?? 'gmail').trim();
  const displayName = String(body['email_display_name'] ?? '').trim();
  const gmailUser = String(body['gmail_user'] ?? '').trim();
  const gmailAppPassword = String(body['gmail_app_password'] ?? '');
  const clearGmailAppPassword = Boolean(body['clear_gmail_app_password']);
  const emailFrom = String(body['email_from'] ?? '').trim();
  const emailApiKey = String(body['email_api_key'] ?? '');
  const appUrl = String(body['app_url'] ?? '').trim();

  if (!displayName || displayName.length > 80) {
    setFlash(c, 'danger', 'กรุณากรอกชื่อผู้ส่ง (Display Name) ไม่เกิน 80 ตัวอักษร');
    return c.redirect('/manage-admin/settings');
  }

  if (gmailUser && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmailUser)) {
    setFlash(c, 'danger', 'รูปแบบอีเมล Gmail ไม่ถูกต้อง');
    return c.redirect('/manage-admin/settings');
  }

  if (provider === 'gmail' && !gmailUser) {
    setFlash(c, 'danger', 'เมื่อเลือกส่งผ่าน Gmail กรุณากรอกอีเมล Gmail ที่ใช้ส่ง');
    return c.redirect('/manage-admin/settings');
  }

  if (appUrl && !/^https?:\/\/.+/.test(appUrl)) {
    setFlash(c, 'danger', 'URL เว็บไซต์ต้องขึ้นต้นด้วย http:// หรือ https://');
    return c.redirect('/manage-admin/settings');
  }

  await saveEmailSettings(c.env, {
    provider,
    displayName,
    gmailUser,
    gmailAppPassword,
    clearGmailAppPassword,
    emailFrom,
    emailApiKey,
    appUrl,
  });

  const adminUser = c.get('adminUser')!;
  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.email_settings.updated',
    severity: 'info',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: `อัปเดตการตั้งค่าอีเมล (Provider: ${provider}, Display Name: ${displayName})`,
  });

  setFlash(c, 'success', 'บันทึกการตั้งค่าอีเมลและชื่อผู้ส่งเรียบร้อยแล้ว');
  return c.redirect('/manage-admin/settings');
});

// Trigger Reminder Check Manually
adminRoutes.post('/run-reminders', async (c) => {
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();
  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin');
  }

  const summary = await processDueReminders(c.env);
  const adminUser = c.get('adminUser')!;
  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.reminders.manual_run',
    severity: summary.failed > 0 ? 'warning' : 'info',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: `สั่งรันแจ้งเตือนด้วยตนเอง: ตรวจ ${summary.checked}, ส่ง ${summary.sent}, ล้มเหลว ${summary.failed}, ข้าม ${summary.skipped}`,
  });
  setFlash(
    c,
    'info',
    `ตรวจสอบแจ้งเตือนเรียบร้อย: ตรวจ ${summary.checked} รายการ · ส่งสำเร็จ ${summary.sent} · ล้มเหลว ${summary.failed} · ข้าม ${summary.skipped}`
  );
  return c.redirect('/manage-admin');
});

// Send Test Email
adminRoutes.post('/test-email', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();
  const redirectRaw = String(body['redirect_to'] ?? '/manage-admin');
  const redirectTo = redirectRaw === '/manage-admin/settings' ? '/manage-admin/settings' : '/manage-admin';

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(redirectTo);
  }

  const toEmail = String(body['test_email'] ?? '').trim();
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    setFlash(c, 'danger', 'กรุณากรอกอีเมลปลายทางให้ถูกต้อง');
    return c.redirect(redirectTo);
  }

  const res = await sendTestEmail(c.env, adminUser.id, toEmail, adminUser.full_name);
  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.email.test_sent',
    severity: res.ok ? 'info' : 'warning',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: res.ok
      ? `ส่งอีเมลทดสอบไปยัง ${toEmail} สำเร็จ`
      : `ส่งอีเมลทดสอบไปยัง ${toEmail} ไม่สำเร็จ: ${res.error || 'Unknown'}`,
  });
  if (res.ok) {
    setFlash(c, 'success', `ส่งอีเมลทดสอบไปยัง ${toEmail} เรียบร้อยแล้ว`);
  } else {
    setFlash(c, 'danger', `ส่งอีเมลทดสอบไม่สำเร็จ: ${res.error || 'Unknown error'}`);
  }
  return c.redirect(redirectTo);
});

// Users List
adminRoutes.get('/users', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const tz = c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;

  const usersRes = await c.env.DB.prepare(
    `SELECT u.*,
       (SELECT COUNT(*) FROM notes n WHERE n.user_id = u.id) AS note_count,
       (SELECT COUNT(*) FROM attachments a WHERE a.user_id = u.id) + (CASE WHEN u.avatar_r2_key != '' THEN 1 ELSE 0 END) AS r2_file_count,
       (SELECT COALESCE(SUM(a.file_size), 0) FROM attachments a WHERE a.user_id = u.id) + COALESCE(u.avatar_size, 0) AS r2_bytes
     FROM users u
     ORDER BY u.is_admin DESC, u.created_at ASC`
  ).all<UserRow & { note_count: number; r2_file_count: number; r2_bytes: number }>();

  return c.html(
    <AdminUsersListPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      users={usersRes.results}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// Create User Form
adminRoutes.get('/users/new', (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;

  return c.html(
    <AdminUserCreatePage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      flash={c.get('flash')}
    />
  );
});

// Create User Submit
adminRoutes.post('/users/new', async (c) => {
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/users/new');
  }

  const accountId = String(body['account_id'] ?? '').trim();
  const fullName = String(body['full_name'] ?? '').trim();
  const email = String(body['email'] ?? '').trim();
  const password = String(body['password'] ?? '');
  const isAdmin = String(body['is_admin'] ?? '0') === '1' ? 1 : 0;
  const mustChangePassword = body['must_change_password'] ? 1 : 0;

  const idErr = validateAccountId(accountId);
  if (idErr) {
    setFlash(c, 'danger', idErr);
    return c.redirect('/manage-admin/users/new');
  }

  if (!fullName || fullName.length > 100) {
    setFlash(c, 'danger', 'กรุณากรอกชื่อที่แสดง (ไม่เกิน 100 ตัวอักษร)');
    return c.redirect('/manage-admin/users/new');
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFlash(c, 'danger', 'รูปแบบอีเมลแจ้งเตือนไม่ถูกต้อง');
    return c.redirect('/manage-admin/users/new');
  }

  const pwdErr = validatePasswordStrength(password);
  if (pwdErr) {
    setFlash(c, 'danger', pwdErr);
    return c.redirect('/manage-admin/users/new');
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE account_id_lower = ?')
    .bind(accountId.toLowerCase())
    .first();
  if (existing) {
    setFlash(c, 'danger', `Account ID "${accountId}" มีอยู่ในระบบแล้ว`);
    return c.redirect('/manage-admin/users/new');
  }

  const passwordHash = await hashPassword(password);
  const now = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO users
      (id, account_id, account_id_lower, full_name, email, password_hash, is_admin, is_active, must_change_password, timezone, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      accountId,
      accountId.toLowerCase(),
      fullName,
      email,
      passwordHash,
      isAdmin,
      mustChangePassword,
      c.env.APP_TIMEZONE || DEFAULT_TIMEZONE,
      now,
      now
    )
    .run();

  const adminUser = c.get('adminUser')!;
  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.user.created',
    severity: 'info',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    targetAccountId: accountId,
    detail: `สร้างบัญชีใหม่ (สิทธิ์: ${isAdmin ? 'Admin' : 'User'})`,
  });

  setFlash(c, 'success', `สร้างบัญชี "${accountId}" เรียบร้อยแล้ว`);
  return c.redirect('/manage-admin/users');
});

// Edit User Form
adminRoutes.get('/users/:id/edit', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const targetId = c.req.param('id');
  const tz = c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;

  const targetUser = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(targetId)
    .first<UserRow>();

  if (!targetUser) {
    setFlash(c, 'danger', 'ไม่พบบัญชีผู้ใช้');
    return c.redirect('/manage-admin/users');
  }

  return c.html(
    <AdminUserEditPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      targetUser={targetUser}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// Update User
adminRoutes.post('/users/:id/edit', async (c) => {
  const adminSession = c.get('adminSession')!;
  const targetId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/manage-admin/users/${targetId}/edit`);
  }

  const targetUser = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(targetId)
    .first<UserRow>();
  if (!targetUser) {
    setFlash(c, 'danger', 'ไม่พบบัญชีผู้ใช้');
    return c.redirect('/manage-admin/users');
  }

  const fullName = String(body['full_name'] ?? '').trim();
  const email = String(body['email'] ?? '').trim();
  const isAdmin = String(body['is_admin'] ?? '0') === '1' ? 1 : 0;
  const isActive = String(body['is_active'] ?? '1') === '1' ? 1 : 0;

  if (!fullName || fullName.length > 100) {
    setFlash(c, 'danger', 'กรุณากรอกชื่อที่แสดง');
    return c.redirect(`/manage-admin/users/${targetId}/edit`);
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFlash(c, 'danger', 'รูปแบบอีเมลไม่ถูกต้อง');
    return c.redirect(`/manage-admin/users/${targetId}/edit`);
  }

  // Prevent removing or disabling the last active admin
  if (targetUser.is_admin === 1 && (isAdmin === 0 || isActive === 0)) {
    const otherAdmins = await c.env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM users WHERE is_admin = 1 AND is_active = 1 AND id != ?'
    )
      .bind(targetId)
      .first<{ cnt: number }>();

    if ((otherAdmins?.cnt ?? 0) === 0) {
      setFlash(c, 'danger', 'ไม่สามารถลดสิทธิ์หรือระงับผู้ดูแลระบบคนสุดท้ายได้');
      return c.redirect(`/manage-admin/users/${targetId}/edit`);
    }
  }

  await c.env.DB.prepare(
    'UPDATE users SET full_name = ?, email = ?, is_admin = ?, is_active = ?, updated_at = ? WHERE id = ?'
  )
    .bind(fullName, email, isAdmin, isActive, nowIso(), targetId)
    .run();

  if (isActive === 0) {
    await destroyAllUserSessions(c.env, targetId);
  }

  const adminUser = c.get('adminUser')!;
  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.user.updated',
    severity: isActive === 0 ? 'warning' : 'info',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    targetAccountId: targetUser.account_id,
    detail: `แก้ไขบัญชี (สิทธิ์: ${isAdmin ? 'Admin' : 'User'}, สถานะ: ${isActive ? 'เปิดใช้งาน' : 'ระงับ'})`,
  });

  setFlash(c, 'success', `อัปเดตข้อมูลบัญชี "${targetUser.account_id}" เรียบร้อยแล้ว`);
  return c.redirect(`/manage-admin/users/${targetId}/edit`);
});

// Reset User Password
adminRoutes.post('/users/:id/reset-password', async (c) => {
  const adminSession = c.get('adminSession')!;
  const targetId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/manage-admin/users/${targetId}/edit`);
  }

  const targetUser = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(targetId)
    .first<UserRow>();
  if (!targetUser) {
    setFlash(c, 'danger', 'ไม่พบบัญชีผู้ใช้');
    return c.redirect('/manage-admin/users');
  }

  const newPassword = String(body['new_password'] ?? '');
  const mustChange = body['must_change_password'] ? 1 : 0;

  const pwdErr = validatePasswordStrength(newPassword);
  if (pwdErr) {
    setFlash(c, 'danger', pwdErr);
    return c.redirect(`/manage-admin/users/${targetId}/edit`);
  }

  const newHash = await hashPassword(newPassword);
  await c.env.DB.prepare(
    'UPDATE users SET password_hash = ?, must_change_password = ?, updated_at = ? WHERE id = ?'
  )
    .bind(newHash, mustChange, nowIso(), targetId)
    .run();

  await destroyAllUserSessions(c.env, targetId);
  const adminUser = c.get('adminUser')!;
  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.user.password_reset',
    severity: 'warning',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    targetAccountId: targetUser.account_id,
    detail: 'รีเซ็ตรหัสผ่านและล้าง Session เดิมทั้งหมด',
  });

  setFlash(c, 'success', `รีเซ็ตรหัสผ่านของ "${targetUser.account_id}" เรียบร้อยแล้ว`);
  return c.redirect(`/manage-admin/users/${targetId}/edit`);
});

// Reset User MFA (Lost Phone Recovery)
adminRoutes.post('/users/:id/reset-mfa', async (c) => {
  const adminSession = c.get('adminSession')!;
  const targetId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/manage-admin/users/${targetId}/edit`);
  }

  const targetUser = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(targetId)
    .first<UserRow>();
  if (!targetUser) {
    setFlash(c, 'danger', 'ไม่พบบัญชีผู้ใช้');
    return c.redirect('/manage-admin/users');
  }

  await c.env.DB.prepare(
    `UPDATE users
     SET totp_enabled = 0, totp_secret_enc = '', totp_backup_codes_json = '[]', totp_last_used_step = 0, updated_at = ?
     WHERE id = ?`
  )
    .bind(nowIso(), targetId)
    .run();

  await c.env.DB.prepare('DELETE FROM mfa_challenges WHERE user_id = ?').bind(targetId).run();
  await destroyAllUserSessions(c.env, targetId);
  const adminUser = c.get('adminUser')!;
  await logAuditFromContext(c, {
    category: 'mfa',
    action: 'admin.user.mfa_reset',
    severity: 'warning',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    targetAccountId: targetUser.account_id,
    detail: 'Admin รีเซ็ต (ปิด) MFA ของบัญชีนี้',
  });

  setFlash(c, 'success', `รีเซ็ต MFA ของบัญชี "${targetUser.account_id}" เรียบร้อยแล้ว`);
  return c.redirect(`/manage-admin/users/${targetId}/edit`);
});

// Admin Own Avatar & Member Avatar Viewer
adminRoutes.get('/avatar', async (c) => {
  const adminUser = c.get('adminUser')!;
  if (!adminUser.avatar_r2_key) return c.text('Not Found', 404);
  const blobData = await getStoredFileBlob(c.env, adminUser.avatar_r2_key);
  if (!blobData) return c.text('Not Found', 404);
  return new Response(blobData, {
    headers: {
      'Content-Type': adminUser.avatar_content_type || 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

adminRoutes.get('/users/:id/avatar', async (c) => {
  const targetId = c.req.param('id');
  const user = await c.env.DB.prepare(
    'SELECT avatar_r2_key, avatar_content_type FROM users WHERE id = ?'
  )
    .bind(targetId)
    .first<{ avatar_r2_key: string; avatar_content_type: string }>();
  if (!user?.avatar_r2_key) return c.text('Not Found', 404);
  const blobData = await getStoredFileBlob(c.env, user.avatar_r2_key);
  if (!blobData) return c.text('Not Found', 404);
  return new Response(blobData, {
    headers: {
      'Content-Type': user.avatar_content_type || 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

adminRoutes.post('/avatar', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/mfa');
  }

  const rawFile = body['avatar'];
  if (!(rawFile instanceof File)) {
    setFlash(c, 'danger', 'กรุณาเลือกไฟล์รูปภาพ');
    return c.redirect('/manage-admin/mfa');
  }

  const uploaded = await uploadUserAvatar(c.env, adminUser.id, adminUser.avatar_r2_key || '', rawFile);
  if (!uploaded.ok) {
    setFlash(c, 'danger', uploaded.error);
    return c.redirect('/manage-admin/mfa');
  }

  await c.env.DB.prepare(
    'UPDATE users SET avatar_r2_key = ?, avatar_content_type = ?, avatar_size = ?, updated_at = ? WHERE id = ?'
  )
    .bind(uploaded.r2Key, uploaded.contentType, uploaded.size, nowIso(), adminUser.id)
    .run();

  await logAuditFromContext(c, {
    category: 'storage',
    action: 'admin.avatar.updated',
    severity: 'info',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: `อัปเดตรูปโปรไฟล์ Admin (${(uploaded.size / 1024).toFixed(1)} KB)`,
  });

  setFlash(c, 'success', `อัปเดตรูปโปรไฟล์เรียบร้อยแล้ว (ขนาด ${(uploaded.size / 1024).toFixed(1)} KB)`);
  return c.redirect('/manage-admin/mfa');
});

adminRoutes.post('/avatar/delete', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/mfa');
  }

  if (adminUser.avatar_r2_key) {
    await deleteUserAvatarObject(c.env, adminUser.avatar_r2_key);
    await c.env.DB.prepare(
      "UPDATE users SET avatar_r2_key = '', avatar_content_type = '', avatar_size = 0, updated_at = ? WHERE id = ?"
    )
      .bind(nowIso(), adminUser.id)
      .run();
  }

  setFlash(c, 'info', 'ลบรูปโปรไฟล์เรียบร้อยแล้ว');
  return c.redirect('/manage-admin/mfa');
});

// Admin Own MFA Management
adminRoutes.get('/mfa', (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;

  return c.html(
    <AdminMfaPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      backupCodeCount={countBackupCodes(adminUser.totp_backup_codes_json)}
      csrfToken={adminSession.csrf_token}
      flash={c.get('flash')}
    />
  );
});

adminRoutes.get('/mfa/setup', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const appName = c.env.APP_NAME || 'NoteSaw';

  if (adminUser.totp_enabled === 1) {
    setFlash(c, 'info', 'บัญชีผู้ดูแลระบบของคุณเปิดใช้งาน MFA อยู่แล้ว');
    return c.redirect('/manage-admin/mfa');
  }

  let secret = '';
  const existingCookie = getCookie(c, ADMIN_MFA_SETUP_COOKIE);
  if (existingCookie) {
    const decoded = await decryptTotpSecret(c.env, existingCookie);
    if (decoded.startsWith(`${adminUser.id}:`)) {
      secret = decoded.slice(adminUser.id.length + 1);
    }
  }
  if (!secret) {
    secret = generateTotpSecret();
    const enc = await encryptTotpSecret(c.env, `${adminUser.id}:${secret}`);
    setCookie(c, ADMIN_MFA_SETUP_COOKIE, enc, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isSecureRequest(c),
      path: '/manage-admin/mfa',
      maxAge: 600,
    });
  }

  const uri = buildOtpAuthUri({ issuer: appName, accountId: adminUser.account_id, secretBase32: secret });

  return c.html(
    <AdminMfaSetupPage
      appName={appName}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      qrDataUri={generateQrSvgDataUri(uri)}
      formattedSecret={formatSecretForDisplay(secret)}
      flash={c.get('flash')}
    />
  );
});

adminRoutes.post('/mfa/setup', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const appName = c.env.APP_NAME || 'NoteSaw';
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/mfa/setup');
  }

  if (adminUser.totp_enabled === 1) {
    setFlash(c, 'info', 'บัญชีผู้ดูแลระบบของคุณเปิดใช้งาน MFA อยู่แล้ว');
    return c.redirect('/manage-admin/mfa');
  }

  const setupCookie = getCookie(c, ADMIN_MFA_SETUP_COOKIE);
  const decoded = setupCookie ? await decryptTotpSecret(c.env, setupCookie) : '';
  if (!decoded.startsWith(`${adminUser.id}:`)) {
    setFlash(c, 'warning', 'รหัสตั้งค่า MFA หมดอายุ กรุณาสแกน QR Code ใหม่');
    return c.redirect('/manage-admin/mfa/setup');
  }

  const secret = decoded.slice(adminUser.id.length + 1);
  const code = String(body['totp_code'] ?? '').trim();
  const check = await verifyTotpCode(secret, code, 0);

  if (!check.valid) {
    const uri = buildOtpAuthUri({ issuer: appName, accountId: adminUser.account_id, secretBase32: secret });
    return c.html(
      <AdminMfaSetupPage
        appName={appName}
        adminUser={adminUser}
        csrfToken={adminSession.csrf_token}
        qrDataUri={generateQrSvgDataUri(uri)}
        formattedSecret={formatSecretForDisplay(secret)}
        flash={null}
        error="รหัส 6 หลักไม่ถูกต้อง กรุณาตรวจสอบเวลาบนมือถือแล้วลองใหม่อีกครั้ง"
      />,
      400
    );
  }

  const encryptedSecret = await encryptTotpSecret(c.env, secret);
  const { plainCodes, hashedCodes } = await generateBackupCodes(8);

  await c.env.DB.prepare(
    `UPDATE users
     SET totp_enabled = 1, totp_secret_enc = ?, totp_backup_codes_json = ?, totp_last_used_step = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(encryptedSecret, JSON.stringify(hashedCodes), check.matchedStep, nowIso(), adminUser.id)
    .run();

  deleteCookie(c, ADMIN_MFA_SETUP_COOKIE, { path: '/manage-admin/mfa' });
  await destroyOtherUserSessions(c.env, adminUser.id, adminSession.id);
  await logAuditFromContext(c, {
    category: 'mfa',
    action: 'admin.mfa.enabled',
    severity: 'info',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: 'เปิดใช้งาน MFA (Authenticator) ในหน้า Admin',
  });

  return c.html(
    <AdminMfaBackupCodesPage
      appName={appName}
      adminUser={{ ...adminUser, totp_enabled: 1 }}
      csrfToken={adminSession.csrf_token}
      plainCodes={plainCodes}
      flash={{ type: 'success', message: 'เปิดใช้งาน MFA เรียบร้อยแล้ว กรุณาเก็บรหัสกู้คืนสำรองด้านล่างไว้ในที่ปลอดภัย' }}
    />
  );
});

adminRoutes.post('/mfa/regenerate-codes', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const appName = c.env.APP_NAME || 'NoteSaw';
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/mfa');
  }

  if (adminUser.totp_enabled !== 1) {
    setFlash(c, 'warning', 'กรุณาเปิดใช้งาน MFA ก่อน');
    return c.redirect('/manage-admin/mfa');
  }

  if (!(await verifyPassword(String(body['current_password'] ?? ''), adminUser.password_hash))) {
    setFlash(c, 'danger', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    return c.redirect('/manage-admin/mfa');
  }

  const { plainCodes, hashedCodes } = await generateBackupCodes(8);
  await c.env.DB.prepare('UPDATE users SET totp_backup_codes_json = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(hashedCodes), nowIso(), adminUser.id)
    .run();
  await logAuditFromContext(c, {
    category: 'mfa',
    action: 'admin.mfa.backup_codes_regenerated',
    severity: 'warning',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: 'Admin สร้างรหัสกู้คืนสำรอง MFA ชุดใหม่ 8 ชุด',
  });

  return c.html(
    <AdminMfaBackupCodesPage
      appName={appName}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      plainCodes={plainCodes}
      flash={{ type: 'success', message: 'สร้างรหัสกู้คืนสำรองชุดใหม่ 8 ชุดแล้ว (รหัสชุดเก่าถูกยกเลิกทั้งหมด)' }}
    />
  );
});

adminRoutes.post('/mfa/disable', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/mfa');
  }

  if (adminUser.totp_enabled !== 1) {
    setFlash(c, 'info', 'บัญชีผู้ดูแลระบบของคุณไม่ได้เปิดใช้งาน MFA อยู่แล้ว');
    return c.redirect('/manage-admin/mfa');
  }

  const currentPassword = String(body['current_password'] ?? '');
  const code = String(body['mfa_code'] ?? '').trim();

  if (!(await verifyPassword(currentPassword, adminUser.password_hash))) {
    setFlash(c, 'danger', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    return c.redirect('/manage-admin/mfa');
  }

  const secret = await decryptTotpSecret(c.env, adminUser.totp_secret_enc);
  const totpRes = await verifyTotpCode(secret, code, adminUser.totp_last_used_step || 0);
  const backupRes = totpRes.valid ? { valid: true } : await consumeBackupCode(adminUser.totp_backup_codes_json, code);

  if (!totpRes.valid && !backupRes.valid) {
    setFlash(c, 'danger', 'รหัส 6 หลักหรือรหัสกู้คืนไม่ถูกต้อง ไม่สามารถปิด MFA ได้');
    return c.redirect('/manage-admin/mfa');
  }

  await c.env.DB.prepare(
    `UPDATE users
     SET totp_enabled = 0, totp_secret_enc = '', totp_backup_codes_json = '[]', totp_last_used_step = 0, updated_at = ?
     WHERE id = ?`
  )
    .bind(nowIso(), adminUser.id)
    .run();

  await destroyOtherUserSessions(c.env, adminUser.id, adminSession.id);
  await logAuditFromContext(c, {
    category: 'mfa',
    action: 'admin.mfa.disabled',
    severity: 'warning',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: 'ปิดใช้งาน MFA ในหน้า Admin',
  });

  setFlash(c, 'info', 'ปิดใช้งาน MFA สำหรับบัญชีผู้ดูแลระบบของคุณแล้ว');
  return c.redirect('/manage-admin/mfa');
});

// Delete User (and R2 files)
adminRoutes.post('/users/:id/delete', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const targetId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/manage-admin/users/${targetId}/edit`);
  }

  if (targetId === adminUser.id) {
    setFlash(c, 'danger', 'ไม่สามารถลบบัญชีของตัวเองได้');
    return c.redirect('/manage-admin/users');
  }

  const targetUser = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(targetId)
    .first<UserRow>();
  if (!targetUser) {
    setFlash(c, 'danger', 'ไม่พบบัญชีผู้ใช้');
    return c.redirect('/manage-admin/users');
  }

  const atts = await c.env.DB.prepare('SELECT * FROM attachments WHERE user_id = ?')
    .bind(targetId)
    .all<AttachmentRow>();
  for (const att of atts.results) {
    await deleteNoteAttachment(c.env, att);
  }
  if (targetUser.avatar_r2_key) {
    await deleteUserAvatarObject(c.env, targetUser.avatar_r2_key);
  }

  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(targetId).run();
  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.user.deleted',
    severity: 'danger',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    targetAccountId: targetUser.account_id,
    detail: `ลบบัญชีผู้ใช้และไฟล์แนบ (${atts.results.length} ไฟล์) อย่างถาวร`,
  });
  setFlash(c, 'success', `ลบบัญชี "${targetUser.account_id}" และข้อมูลทั้งหมดเรียบร้อยแล้ว`);
  return c.redirect('/manage-admin/users');
});

// Notification Logs
adminRoutes.get('/logs', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const tz = c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;
  const rawStatus = c.req.query('status') || 'all';
  const statusFilter =
    rawStatus === 'sent' || rawStatus === 'failed' || rawStatus === 'skipped' ? rawStatus : 'all';

  const where = statusFilter === 'all' ? '' : 'WHERE l.status = ?';
  const stmt = c.env.DB.prepare(
    `SELECT l.*, u.account_id, u.full_name
     FROM notification_logs l
     LEFT JOIN users u ON u.id = l.user_id
     ${where}
     ORDER BY l.sent_at DESC
     LIMIT 100`
  );

  const logsRes =
    statusFilter === 'all'
      ? await stmt.all<NotificationLogRow>()
      : await stmt.bind(statusFilter).all<NotificationLogRow>();

  return c.html(
    <AdminLogsPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      logs={logsRes.results}
      statusFilter={statusFilter}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// System Audit Logs & Security Events
adminRoutes.get('/events', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const tz = c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;

  const rawCategory = (c.req.query('category') || 'all').trim();
  const category =
    rawCategory === 'auth' ||
    rawCategory === 'mfa' ||
    rawCategory === 'admin' ||
    rawCategory === 'storage' ||
    rawCategory === 'system'
      ? rawCategory
      : 'all';

  const rawSeverity = (c.req.query('severity') || 'all').trim();
  const severity =
    rawSeverity === 'info' || rawSeverity === 'warning' || rawSeverity === 'danger'
      ? rawSeverity
      : 'all';

  const q = (c.req.query('q') || '').trim();

  const where: string[] = [];
  const binds: unknown[] = [];

  if (category !== 'all') {
    where.push('category = ?');
    binds.push(category);
  }
  if (severity !== 'all') {
    where.push('severity = ?');
    binds.push(severity);
  }
  if (q) {
    where.push('(actor_account_id LIKE ? OR target_account_id LIKE ? OR action LIKE ? OR detail LIKE ? OR ip_address LIKE ?)');
    const p = `%${q}%`;
    binds.push(p, p, p, p, p);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [eventsRes, summaryRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM audit_events ${whereClause} ORDER BY created_at DESC LIMIT 150`
    )
      .bind(...binds)
      .all<AuditEventRow>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total24h,
         SUM(CASE WHEN severity IN ('warning', 'danger') THEN 1 ELSE 0 END) AS warnings24h,
         SUM(CASE WHEN action IN ('user.login.success', 'admin.login.success', 'mfa.verify.success', 'admin.mfa.success') THEN 1 ELSE 0 END) AS logins24h,
         SUM(CASE WHEN category = 'admin' THEN 1 ELSE 0 END) AS adminActions24h
       FROM audit_events
       WHERE created_at >= ?`
    )
      .bind(since24h)
      .first<{
        total24h: number;
        warnings24h: number;
        logins24h: number;
        adminActions24h: number;
      }>(),
  ]);

  return c.html(
    <AdminEventsPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      adminUser={adminUser}
      csrfToken={adminSession.csrf_token}
      events={eventsRes.results}
      summary={{
        total24h: summaryRow?.total24h ?? 0,
        warnings24h: summaryRow?.warnings24h ?? 0,
        logins24h: summaryRow?.logins24h ?? 0,
        adminActions24h: summaryRow?.adminActions24h ?? 0,
      }}
      filters={{ category, severity, q }}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

adminRoutes.get('/events.csv', async (c) => {
  const res = await c.env.DB.prepare(
    'SELECT created_at, severity, category, action, actor_account_id, target_account_id, detail, ip_address, user_agent FROM audit_events ORDER BY created_at DESC LIMIT 1000'
  ).all<Record<string, unknown>>();

  const csvCell = (val: unknown): string => {
    const raw = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const headers = [
    'created_at',
    'severity',
    'category',
    'action',
    'actor_account_id',
    'target_account_id',
    'detail',
    'ip_address',
    'user_agent',
  ];
  const lines = [headers.join(',')];
  for (const row of res.results) {
    lines.push(headers.map((h) => csvCell(row[h])).join(','));
  }

  return new Response('\uFEFF' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="notesaw-audit-events.csv"',
    },
  });
});

adminRoutes.post('/events/prune', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin/events');
  }

  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const result = await c.env.DB.prepare('DELETE FROM audit_events WHERE created_at < ?')
    .bind(cutoff)
    .run();

  await logAuditFromContext(c, {
    category: 'admin',
    action: 'admin.events.pruned',
    severity: 'info',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: `ล้าง Log เหตุการณ์ที่เก่ากว่า 30 วัน (${result.meta?.changes ?? 0} รายการ)`,
  });

  setFlash(c, 'success', `ล้าง Log เหตุการณ์ที่เก่ากว่า 30 วันเรียบร้อยแล้ว (${result.meta?.changes ?? 0} รายการ)`);
  return c.redirect('/manage-admin/events');
});

// Admin D1 Storage Cleanup Actions (keeps note text & avatars intact)
adminRoutes.post('/storage/users/:id/purge-attachments', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const targetId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin');
  }

  const targetUser = await c.env.DB.prepare('SELECT id, account_id FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: string; account_id: string }>();
  if (!targetUser) {
    setFlash(c, 'danger', 'ไม่พบบัญชีผู้ใช้');
    return c.redirect('/manage-admin');
  }

  const atts = await c.env.DB.prepare('SELECT * FROM attachments WHERE user_id = ?')
    .bind(targetId)
    .all<AttachmentRow>();

  let freedBytes = 0;
  for (const att of atts.results) {
    freedBytes += att.file_size || 0;
    await deleteNoteAttachment(c.env, att);
  }

  await logAuditFromContext(c, {
    category: 'storage',
    action: 'admin.storage.user_attachments_purged',
    severity: 'warning',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    targetAccountId: targetUser.account_id,
    detail: `ล้างไฟล์แนบในโน้ตทั้งหมด ${atts.results.length} ไฟล์ (คืนพื้นที่ ${(freedBytes / (1024 * 1024)).toFixed(2)} MB)`,
  });

  setFlash(
    c,
    'success',
    `ล้างไฟล์แนบในโน้ตของ "${targetUser.account_id}" เรียบร้อยแล้ว (${atts.results.length} ไฟล์ · คืนพื้นที่ ${(freedBytes / 1024).toFixed(1)} KB)`
  );
  return c.redirect('/manage-admin');
});

adminRoutes.post('/storage/purge-old-all', async (c) => {
  const adminUser = c.get('adminUser')!;
  const adminSession = c.get('adminSession')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(adminSession, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/manage-admin');
  }

  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const oldAtts = await c.env.DB.prepare('SELECT * FROM attachments WHERE created_at < ?')
    .bind(cutoff)
    .all<AttachmentRow>();

  let freedBytes = 0;
  for (const att of oldAtts.results) {
    freedBytes += att.file_size || 0;
    await deleteNoteAttachment(c.env, att);
  }

  // Also clean up any orphaned blobs in file_blobs not referenced by attachments or user avatars
  await c.env.DB.prepare(
    `DELETE FROM file_blobs
     WHERE storage_key NOT IN (SELECT r2_key FROM attachments)
       AND storage_key NOT IN (SELECT avatar_r2_key FROM users WHERE avatar_r2_key != '')`
  ).run();

  await logAuditFromContext(c, {
    category: 'storage',
    action: 'admin.storage.old_attachments_purged',
    severity: 'warning',
    actorUserId: adminUser.id,
    actorAccountId: adminUser.account_id,
    detail: `ล้างไฟล์แนบเก่ากว่า 90 วันทั้งระบบ ${oldAtts.results.length} ไฟล์ (คืนพื้นที่ ${(freedBytes / (1024 * 1024)).toFixed(2)} MB)`,
  });

  setFlash(
    c,
    'success',
    `ล้างไฟล์แนบเก่ากว่า 90 วันและไฟล์ตกค้างเรียบร้อยแล้ว (${oldAtts.results.length} ไฟล์ · คืนพื้นที่ ${(freedBytes / 1024).toFixed(1)} KB)`
  );
  return c.redirect('/manage-admin');
});
