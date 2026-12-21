import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { logAuditFromContext } from '../lib/audit';
import {
  checkLoginRateLimit,
  clearFailedLogin,
  clearMfaChallenge,
  createMfaChallenge,
  createSession,
  destroyOtherUserSessions,
  destroySession,
  ensureInitialAdmin,
  getClientIp,
  loadMfaChallenge,
  MAX_MFA_ATTEMPTS,
  recordFailedLogin,
  requireUserMiddleware,
  setFlash,
} from '../lib/auth';
import { hashPassword, timingSafeEqual, validatePasswordStrength, verifyPassword } from '../lib/crypto';
import { getOrCreateAnonCsrfToken, isSecureRequest, verifyAnonCsrfToken, verifySessionCsrfToken } from '../lib/csrf';
import { DEFAULT_TIMEZONE, nowIso } from '../lib/dates';
import { generateQrSvgDataUri } from '../lib/qrcode';
import { deleteUserAvatarObject, getStoredFileBlob, uploadUserAvatar } from '../lib/r2';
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
import { getOrCreateVapidKeys, isValidPushEndpoint, sendWebPushToUser } from '../lib/webpush';
import {
  ForceChangePasswordPage,
  LoginPage,
  ProfilePage,
  UserMfaBackupCodesPage,
  UserMfaSetupPage,
} from '../views/auth-pages';
import { MfaVerifyLoginPage } from '../views/mfa-pages';
import type { AppEnv, CategoryRow, NotificationLogRow, PushSubscriptionRow, UserRow } from '../types';

const USER_MFA_SETUP_COOKIE = 'notesaw_mfa_setup';

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/login', async (c) => {
  await ensureInitialAdmin(c.env);
  if (c.get('user')) {
    return c.redirect('/');
  }
  const csrfToken = getOrCreateAnonCsrfToken(c);
  return c.html(
    <LoginPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      csrfToken={csrfToken}
      flash={c.get('flash')}
    />
  );
});

authRoutes.post('/login', async (c) => {
  await ensureInitialAdmin(c.env);
  const body = await c.req.parseBody();
  const submittedCsrf = String(body['_csrf'] ?? '');
  const accountIdRaw = String(body['account_id'] ?? '').trim();
  const password = String(body['password'] ?? '');
  const appName = c.env.APP_NAME || 'NoteSaw';

  if (!verifyAnonCsrfToken(c, submittedCsrf)) {
    const newToken = getOrCreateAnonCsrfToken(c);
    return c.html(
      <LoginPage
        appName={appName}
        csrfToken={newToken}
        flash={null}
        accountIdValue={accountIdRaw}
        error="เซสชันหมดอายุ กรุณาลองเข้าสู่ระบบอีกครั้ง"
      />,
      400
    );
  }

  if (!accountIdRaw || !password) {
    const token = getOrCreateAnonCsrfToken(c);
    return c.html(
      <LoginPage
        appName={appName}
        csrfToken={token}
        flash={null}
        accountIdValue={accountIdRaw}
        error="กรุณากรอก Account ID และรหัสผ่าน"
      />,
      400
    );
  }

  if (accountIdRaw.includes('@')) {
    const token = getOrCreateAnonCsrfToken(c);
    return c.html(
      <LoginPage
        appName={appName}
        csrfToken={token}
        flash={null}
        accountIdValue={accountIdRaw}
        error="ระบบใช้ Account ID ในการเข้าสู่ระบบเท่านั้น ไม่สามารถใช้อีเมลได้"
      />,
      400
    );
  }

  const accountIdLower = accountIdRaw.toLowerCase();
  const ip = getClientIp(c);
  const rate = await checkLoginRateLimit(c.env, ip, accountIdLower);
  if (!rate.allowed) {
    await logAuditFromContext(c, {
      category: 'auth',
      action: 'user.login.locked',
      severity: 'danger',
      actorAccountId: accountIdRaw,
      detail: `ถูกบล็อกการเข้าสู่ระบบชั่วคราว (เหลือ ${rate.retryAfterMinutes} นาที)`,
    });
    const token = getOrCreateAnonCsrfToken(c);
    return c.html(
      <LoginPage
        appName={appName}
        csrfToken={token}
        flash={null}
        accountIdValue={accountIdRaw}
        error={`พยายามเข้าสู่ระบบผิดเกินกำหนด กรุณารออีก ${rate.retryAfterMinutes} นาที`}
      />,
      429
    );
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE account_id_lower = ?')
    .bind(accountIdLower)
    .first<UserRow>();

  if (!user || user.is_active !== 1) {
    await recordFailedLogin(c.env, ip, accountIdLower);
    await logAuditFromContext(c, {
      category: 'auth',
      action: 'user.login.failed',
      severity: 'warning',
      actorAccountId: accountIdRaw,
      detail: user ? 'บัญชีถูกระงับการใช้งาน' : 'ไม่พบ Account ID ในระบบ',
    });
    const token = getOrCreateAnonCsrfToken(c);
    return c.html(
      <LoginPage
        appName={appName}
        csrfToken={token}
        flash={null}
        accountIdValue={accountIdRaw}
        error="Account ID หรือรหัสผ่านไม่ถูกต้อง"
      />,
      401
    );
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    await recordFailedLogin(c.env, ip, accountIdLower);
    await logAuditFromContext(c, {
      category: 'auth',
      action: 'user.login.failed',
      severity: 'warning',
      actorUserId: user.id,
      actorAccountId: user.account_id,
      detail: 'รหัสผ่านไม่ถูกต้อง',
    });
    const token = getOrCreateAnonCsrfToken(c);
    return c.html(
      <LoginPage
        appName={appName}
        csrfToken={token}
        flash={null}
        accountIdValue={accountIdRaw}
        error="Account ID หรือรหัสผ่านไม่ถูกต้อง"
      />,
      401
    );
  }

  await clearFailedLogin(c.env, ip, accountIdLower);

  if (user.totp_enabled === 1 && user.totp_secret_enc) {
    await createMfaChallenge(c, user.id, 'user');
    return c.redirect('/login/mfa');
  }

  await createSession(c, user.id, 'user');
  await logAuditFromContext(c, {
    category: 'auth',
    action: 'user.login.success',
    severity: 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: 'เข้าสู่ระบบสำเร็จ',
  });

  if (user.must_change_password === 1) {
    return c.redirect('/force-change-password');
  }

  setFlash(c, 'success', `ยินดีต้อนรับคุณ ${user.full_name}`);
  return c.redirect('/');
});

authRoutes.get('/login/mfa', async (c) => {
  if (c.get('user')) return c.redirect('/');
  const loaded = await loadMfaChallenge(c, 'user');
  if (!loaded) {
    setFlash(c, 'warning', 'กรุณาเข้าสู่ระบบด้วย Account ID และรหัสผ่านก่อน');
    return c.redirect('/login');
  }
  return c.html(
    <MfaVerifyLoginPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      scope="user"
      accountId={loaded.user.account_id}
      csrfToken={loaded.challenge.csrf_token}
      flash={c.get('flash')}
    />
  );
});

authRoutes.post('/login/mfa', async (c) => {
  const loaded = await loadMfaChallenge(c, 'user');
  const appName = c.env.APP_NAME || 'NoteSaw';
  if (!loaded) {
    setFlash(c, 'warning', 'เซสชันยืนยันตัวตนหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    return c.redirect('/login');
  }

  const { challenge, user } = loaded;
  const body = await c.req.parseBody();
  if (!timingSafeEqual(String(body['_csrf'] ?? ''), challenge.csrf_token)) {
    setFlash(c, 'danger', 'คำขอไม่ถูกต้อง กรุณาลองใหม่');
    return c.redirect('/login/mfa');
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
    await recordFailedLogin(c.env, ip, user.account_id_lower);
    const nextAttempts = (challenge.attempts || 0) + 1;
    await logAuditFromContext(c, {
      category: 'mfa',
      action: nextAttempts >= MAX_MFA_ATTEMPTS ? 'mfa.verify.locked' : 'mfa.verify.failed',
      severity: nextAttempts >= MAX_MFA_ATTEMPTS ? 'danger' : 'warning',
      actorUserId: user.id,
      actorAccountId: user.account_id,
      detail: `กรอกรหัส MFA ฝั่งผู้ใช้ไม่ถูกต้อง (ครั้งที่ ${nextAttempts}/${MAX_MFA_ATTEMPTS})`,
    });
    if (nextAttempts >= MAX_MFA_ATTEMPTS) {
      await clearMfaChallenge(c, 'user');
      setFlash(c, 'danger', 'กรอกรหัส MFA ผิดเกินกำหนด บัญชีถูกล็อกชั่วคราว 15 นาที');
      return c.redirect('/login');
    }
    await c.env.DB.prepare('UPDATE mfa_challenges SET attempts = ? WHERE id = ?')
      .bind(nextAttempts, challenge.id)
      .run();
    return c.html(
      <MfaVerifyLoginPage
        appName={appName}
        scope="user"
        accountId={user.account_id}
        csrfToken={challenge.csrf_token}
        flash={null}
        error={`รหัส MFA ไม่ถูกต้อง (เหลือโอกาสอีก ${MAX_MFA_ATTEMPTS - nextAttempts} ครั้ง)`}
      />,
      401
    );
  }

  await clearMfaChallenge(c, 'user');
  await createSession(c, user.id, 'user');
  await logAuditFromContext(c, {
    category: 'mfa',
    action: usedBackupMsg ? 'mfa.verify.backup_used' : 'mfa.verify.success',
    severity: usedBackupMsg ? 'warning' : 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: usedBackupMsg || 'ยืนยันตัวตน 2 ขั้นตอน (Authenticator) สำเร็จ',
  });

  if (user.must_change_password === 1) {
    return c.redirect('/force-change-password');
  }

  if (usedBackupMsg) {
    setFlash(c, 'warning', usedBackupMsg);
  } else {
    setFlash(c, 'success', `ยินดีต้อนรับคุณ ${user.full_name}`);
  }
  return c.redirect('/');
});

authRoutes.post('/logout', async (c) => {
  const user = c.get('user');
  const session = c.get('session');
  const body = await c.req.parseBody();
  if (session && verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    await destroySession(c, 'user');
    if (user) {
      await logAuditFromContext(c, {
        category: 'auth',
        action: 'user.logout',
        severity: 'info',
        actorUserId: user.id,
        actorAccountId: user.account_id,
        detail: 'ออกจากระบบ',
      });
    }
  }
  setFlash(c, 'info', 'ออกจากระบบเรียบร้อยแล้ว');
  return c.redirect('/login');
});

authRoutes.get('/force-change-password', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  if (user.must_change_password !== 1) {
    return c.redirect('/');
  }
  return c.html(
    <ForceChangePasswordPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      flash={c.get('flash')}
    />
  );
});

authRoutes.post('/force-change-password', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const appName = c.env.APP_NAME || 'NoteSaw';
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'คำขอไม่ถูกต้อง กรุณาลองใหม่');
    return c.redirect('/force-change-password');
  }

  const currentPassword = String(body['current_password'] ?? '');
  const newPassword = String(body['new_password'] ?? '');
  const confirmPassword = String(body['confirm_password'] ?? '');

  const currentOk = await verifyPassword(currentPassword, user.password_hash);
  if (!currentOk) {
    return c.html(
      <ForceChangePasswordPage
        appName={appName}
        user={user}
        csrfToken={session.csrf_token}
        flash={null}
        error="รหัสผ่านปัจจุบันไม่ถูกต้อง"
      />,
      400
    );
  }

  const strengthErr = validatePasswordStrength(newPassword);
  if (strengthErr) {
    return c.html(
      <ForceChangePasswordPage
        appName={appName}
        user={user}
        csrfToken={session.csrf_token}
        flash={null}
        error={strengthErr}
      />,
      400
    );
  }

  if (newPassword !== confirmPassword) {
    return c.html(
      <ForceChangePasswordPage
        appName={appName}
        user={user}
        csrfToken={session.csrf_token}
        flash={null}
        error="รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน"
      />,
      400
    );
  }

  if (newPassword === currentPassword) {
    return c.html(
      <ForceChangePasswordPage
        appName={appName}
        user={user}
        csrfToken={session.csrf_token}
        flash={null}
        error="รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม"
      />,
      400
    );
  }

  const newHash = await hashPassword(newPassword);
  await c.env.DB.prepare(
    'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?'
  )
    .bind(newHash, nowIso(), user.id)
    .run();

  // Rotate current session and revoke all other active sessions for this user
  const freshSession = await createSession(c, user.id, 'user');
  await destroyOtherUserSessions(c.env, user.id, freshSession.id);
  await logAuditFromContext(c, {
    category: 'auth',
    action: 'user.password.force_changed',
    severity: 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: 'เปลี่ยนรหัสผ่านครั้งแรกหลังสร้างบัญชี',
  });

  setFlash(c, 'success', 'ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว ยินดีต้อนรับเข้าสู่ระบบ');
  return c.redirect('/');
});

authRoutes.get('/profile', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;

  const [catRes, logRes, pushRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM notes n WHERE n.category_id = c.id AND n.user_id = c.user_id AND n.is_archived = 0) AS note_count
       FROM categories c WHERE c.user_id = ? ORDER BY c.name ASC`
    )
      .bind(user.id)
      .all<CategoryRow>(),
    c.env.DB.prepare(
      'SELECT * FROM notification_logs WHERE user_id = ? ORDER BY sent_at DESC LIMIT 20'
    )
      .bind(user.id)
      .all<NotificationLogRow>(),
    c.env.DB.prepare(
      'SELECT * FROM push_subscriptions WHERE user_id = ? ORDER BY updated_at DESC'
    )
      .bind(user.id)
      .all<PushSubscriptionRow>(),
  ]);

  return c.html(
    <ProfilePage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      categories={catRes.results}
      logs={logRes.results}
      pushSubscriptions={pushRes.results}
      backupCodeCount={countBackupCodes(user.totp_backup_codes_json)}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

authRoutes.post('/profile', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  const fullName = String(body['full_name'] ?? '').trim();
  const email = String(body['email'] ?? '').trim();

  if (!fullName || fullName.length > 100) {
    setFlash(c, 'danger', 'กรุณากรอกชื่อที่แสดง (ไม่เกิน 100 ตัวอักษร)');
    return c.redirect('/profile');
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFlash(c, 'danger', 'รูปแบบอีเมลไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  await c.env.DB.prepare('UPDATE users SET full_name = ?, email = ?, updated_at = ? WHERE id = ?')
    .bind(fullName, email, nowIso(), user.id)
    .run();

  setFlash(c, 'success', 'บันทึกข้อมูลโปรไฟล์และอีเมลแจ้งเตือนแล้ว');
  return c.redirect('/profile');
});

authRoutes.get('/avatar', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  if (!user.avatar_r2_key) {
    return c.text('Not Found', 404);
  }
  const blobData = await getStoredFileBlob(c.env, user.avatar_r2_key);
  if (!blobData) {
    return c.text('Not Found', 404);
  }
  return new Response(blobData, {
    headers: {
      'Content-Type': user.avatar_content_type || 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

authRoutes.post('/profile/avatar', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  const rawFile = body['avatar'];
  if (!(rawFile instanceof File)) {
    setFlash(c, 'danger', 'กรุณาเลือกไฟล์รูปภาพ');
    return c.redirect('/profile');
  }

  const uploaded = await uploadUserAvatar(c.env, user.id, user.avatar_r2_key || '', rawFile);
  if (!uploaded.ok) {
    setFlash(c, 'danger', uploaded.error);
    return c.redirect('/profile');
  }

  await c.env.DB.prepare(
    'UPDATE users SET avatar_r2_key = ?, avatar_content_type = ?, avatar_size = ?, updated_at = ? WHERE id = ?'
  )
    .bind(uploaded.r2Key, uploaded.contentType, uploaded.size, nowIso(), user.id)
    .run();

  await logAuditFromContext(c, {
    category: 'storage',
    action: 'avatar.updated',
    severity: 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: `อัปเดตรูปโปรไฟล์ (${(uploaded.size / 1024).toFixed(1)} KB)`,
  });

  setFlash(c, 'success', `อัปเดตรูปโปรไฟล์เรียบร้อยแล้ว (ขนาด ${(uploaded.size / 1024).toFixed(1)} KB)`);
  return c.redirect('/profile');
});

authRoutes.post('/profile/avatar/delete', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  if (user.avatar_r2_key) {
    await deleteUserAvatarObject(c.env, user.avatar_r2_key);
    await c.env.DB.prepare(
      "UPDATE users SET avatar_r2_key = '', avatar_content_type = '', avatar_size = 0, updated_at = ? WHERE id = ?"
    )
      .bind(nowIso(), user.id)
      .run();
    await logAuditFromContext(c, {
      category: 'storage',
      action: 'avatar.deleted',
      severity: 'info',
      actorUserId: user.id,
      actorAccountId: user.account_id,
      detail: 'ลบรูปโปรไฟล์',
    });
  }

  setFlash(c, 'info', 'ลบรูปโปรไฟล์เรียบร้อยแล้ว');
  return c.redirect('/profile');
});

authRoutes.post('/profile/password', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  const currentPassword = String(body['current_password'] ?? '');
  const newPassword = String(body['new_password'] ?? '');
  const confirmPassword = String(body['confirm_password'] ?? '');

  if (!(await verifyPassword(currentPassword, user.password_hash))) {
    setFlash(c, 'danger', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  const strengthErr = validatePasswordStrength(newPassword);
  if (strengthErr) {
    setFlash(c, 'danger', strengthErr);
    return c.redirect('/profile');
  }

  if (newPassword !== confirmPassword) {
    setFlash(c, 'danger', 'รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน');
    return c.redirect('/profile');
  }

  const newHash = await hashPassword(newPassword);
  await c.env.DB.prepare(
    'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?'
  )
    .bind(newHash, nowIso(), user.id)
    .run();

  // Rotate current session and revoke all other active sessions for this user
  const freshSession = await createSession(c, user.id, 'user');
  await destroyOtherUserSessions(c.env, user.id, freshSession.id);
  await logAuditFromContext(c, {
    category: 'auth',
    action: 'user.password.changed',
    severity: 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: 'เปลี่ยนรหัสผ่านในหน้าโปรไฟล์',
  });

  setFlash(c, 'success', 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
  return c.redirect('/profile');
});

// User MFA Setup
authRoutes.get('/profile/mfa/setup', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const appName = c.env.APP_NAME || 'NoteSaw';

  if (user.totp_enabled === 1) {
    setFlash(c, 'info', 'บัญชีของคุณเปิดใช้งาน MFA อยู่แล้ว');
    return c.redirect('/profile');
  }

  let secret = '';
  const existingCookie = getCookie(c, USER_MFA_SETUP_COOKIE);
  if (existingCookie) {
    const decoded = await decryptTotpSecret(c.env, existingCookie);
    if (decoded.startsWith(`${user.id}:`)) {
      secret = decoded.slice(user.id.length + 1);
    }
  }
  if (!secret) {
    secret = generateTotpSecret();
    const enc = await encryptTotpSecret(c.env, `${user.id}:${secret}`);
    setCookie(c, USER_MFA_SETUP_COOKIE, enc, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isSecureRequest(c),
      path: '/profile/mfa',
      maxAge: 600,
    });
  }

  const catRes = await c.env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM notes n WHERE n.category_id = c.id AND n.user_id = c.user_id AND n.is_archived = 0) AS note_count
     FROM categories c WHERE c.user_id = ? ORDER BY c.name ASC`
  )
    .bind(user.id)
    .all<CategoryRow>();

  const uri = buildOtpAuthUri({ issuer: appName, accountId: user.account_id, secretBase32: secret });
  const qrDataUri = generateQrSvgDataUri(uri);

  return c.html(
    <UserMfaSetupPage
      appName={appName}
      user={user}
      csrfToken={session.csrf_token}
      categories={catRes.results}
      qrDataUri={qrDataUri}
      formattedSecret={formatSecretForDisplay(secret)}
      flash={c.get('flash')}
    />
  );
});

authRoutes.post('/profile/mfa/setup', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const appName = c.env.APP_NAME || 'NoteSaw';
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile/mfa/setup');
  }

  if (user.totp_enabled === 1) {
    setFlash(c, 'info', 'บัญชีของคุณเปิดใช้งาน MFA อยู่แล้ว');
    return c.redirect('/profile');
  }

  const setupCookie = getCookie(c, USER_MFA_SETUP_COOKIE);
  const decoded = setupCookie ? await decryptTotpSecret(c.env, setupCookie) : '';
  if (!decoded.startsWith(`${user.id}:`)) {
    setFlash(c, 'warning', 'รหัสตั้งค่า MFA หมดอายุ กรุณาสแกน QR Code ใหม่');
    return c.redirect('/profile/mfa/setup');
  }

  const secret = decoded.slice(user.id.length + 1);
  const code = String(body['totp_code'] ?? '').trim();
  const check = await verifyTotpCode(secret, code, 0);

  const catRes = await c.env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM notes n WHERE n.category_id = c.id AND n.user_id = c.user_id AND n.is_archived = 0) AS note_count
     FROM categories c WHERE c.user_id = ? ORDER BY c.name ASC`
  )
    .bind(user.id)
    .all<CategoryRow>();

  if (!check.valid) {
    const uri = buildOtpAuthUri({ issuer: appName, accountId: user.account_id, secretBase32: secret });
    return c.html(
      <UserMfaSetupPage
        appName={appName}
        user={user}
        csrfToken={session.csrf_token}
        categories={catRes.results}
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
    .bind(encryptedSecret, JSON.stringify(hashedCodes), check.matchedStep, nowIso(), user.id)
    .run();

  deleteCookie(c, USER_MFA_SETUP_COOKIE, { path: '/profile/mfa' });
  await destroyOtherUserSessions(c.env, user.id, session.id);
  await logAuditFromContext(c, {
    category: 'mfa',
    action: 'mfa.enabled',
    severity: 'info',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: 'เปิดใช้งาน MFA (Authenticator) ในหน้าโปรไฟล์',
  });

  return c.html(
    <UserMfaBackupCodesPage
      appName={appName}
      user={{ ...user, totp_enabled: 1 }}
      csrfToken={session.csrf_token}
      categories={catRes.results}
      plainCodes={plainCodes}
      flash={{ type: 'success', message: 'เปิดใช้งาน MFA เรียบร้อยแล้ว กรุณาเก็บรหัสกู้คืนสำรองด้านล่างไว้ในที่ปลอดภัย' }}
    />
  );
});

authRoutes.post('/profile/mfa/regenerate-codes', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const appName = c.env.APP_NAME || 'NoteSaw';
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  if (user.totp_enabled !== 1) {
    setFlash(c, 'warning', 'กรุณาเปิดใช้งาน MFA ก่อน');
    return c.redirect('/profile');
  }

  const currentPassword = String(body['current_password'] ?? '');
  if (!(await verifyPassword(currentPassword, user.password_hash))) {
    setFlash(c, 'danger', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  const { plainCodes, hashedCodes } = await generateBackupCodes(8);
  await c.env.DB.prepare('UPDATE users SET totp_backup_codes_json = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(hashedCodes), nowIso(), user.id)
    .run();
  await logAuditFromContext(c, {
    category: 'mfa',
    action: 'mfa.backup_codes.regenerated',
    severity: 'warning',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: 'สร้างรหัสกู้คืนสำรอง MFA ชุดใหม่ 8 ชุด',
  });

  const catRes = await c.env.DB.prepare(
    `SELECT c.*, (SELECT COUNT(*) FROM notes n WHERE n.category_id = c.id AND n.user_id = c.user_id AND n.is_archived = 0) AS note_count
     FROM categories c WHERE c.user_id = ? ORDER BY c.name ASC`
  )
    .bind(user.id)
    .all<CategoryRow>();

  return c.html(
    <UserMfaBackupCodesPage
      appName={appName}
      user={user}
      csrfToken={session.csrf_token}
      categories={catRes.results}
      plainCodes={plainCodes}
      flash={{ type: 'success', message: 'สร้างรหัสกู้คืนสำรองชุดใหม่ 8 ชุดแล้ว (รหัสชุดเก่าถูกยกเลิกทั้งหมด)' }}
    />
  );
});

authRoutes.post('/profile/mfa/disable', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  if (user.totp_enabled !== 1) {
    setFlash(c, 'info', 'บัญชีของคุณไม่ได้เปิดใช้งาน MFA อยู่แล้ว');
    return c.redirect('/profile');
  }

  const currentPassword = String(body['current_password'] ?? '');
  const code = String(body['mfa_code'] ?? '').trim();

  if (!(await verifyPassword(currentPassword, user.password_hash))) {
    setFlash(c, 'danger', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  const secret = await decryptTotpSecret(c.env, user.totp_secret_enc);
  const totpRes = await verifyTotpCode(secret, code, user.totp_last_used_step || 0);
  const backupRes = totpRes.valid ? { valid: true } : await consumeBackupCode(user.totp_backup_codes_json, code);

  if (!totpRes.valid && !backupRes.valid) {
    setFlash(c, 'danger', 'รหัส 6 หลักหรือรหัสกู้คืนไม่ถูกต้อง ไม่สามารถปิด MFA ได้');
    return c.redirect('/profile');
  }

  await c.env.DB.prepare(
    `UPDATE users
     SET totp_enabled = 0, totp_secret_enc = '', totp_backup_codes_json = '[]', totp_last_used_step = 0, updated_at = ?
     WHERE id = ?`
  )
    .bind(nowIso(), user.id)
    .run();

  await destroyOtherUserSessions(c.env, user.id, session.id);
  await logAuditFromContext(c, {
    category: 'mfa',
    action: 'mfa.disabled',
    severity: 'warning',
    actorUserId: user.id,
    actorAccountId: user.account_id,
    detail: 'ปิดใช้งาน MFA ในหน้าโปรไฟล์',
  });

  setFlash(c, 'info', 'ปิดใช้งาน MFA สำหรับบัญชีของคุณแล้ว');
  return c.redirect('/profile');
});

// Web Push Notification Endpoints
authRoutes.get('/push/public-key', requireUserMiddleware, async (c) => {
  const vapid = await getOrCreateVapidKeys(c.env);
  return c.json({ publicKey: vapid.publicKeyB64Url });
});

authRoutes.post('/push/subscribe', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const csrfHeader = c.req.header('X-CSRF-Token');
  if (!verifySessionCsrfToken(session, csrfHeader)) {
    return c.text('Invalid CSRF token', 403);
  }

  let body: { endpoint?: string; keys?: { p256dh?: string; auth?: string }; device_label?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.text('Invalid JSON', 400);
  }

  const endpoint = String(body.endpoint || '').trim();
  const p256dh = String(body.keys?.p256dh || '').trim();
  const auth = String(body.keys?.auth || '').trim();
  const deviceLabel = String(body.device_label || 'Web Browser').trim().slice(0, 60);

  if (!isValidPushEndpoint(endpoint) || p256dh.length < 40 || auth.length < 16) {
    return c.text('ข้อมูล Push Subscription ไม่ถูกต้อง', 400);
  }

  const now = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, device_label, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       device_label = excluded.device_label,
       updated_at = excluded.updated_at`
  )
    .bind(crypto.randomUUID(), user.id, endpoint, p256dh, auth, deviceLabel, now, now)
    .run();

  return c.json({ ok: true });
});

authRoutes.post('/push/unsubscribe', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const csrfHeader = c.req.header('X-CSRF-Token');
  if (!verifySessionCsrfToken(session, csrfHeader)) {
    return c.text('Invalid CSRF token', 403);
  }

  let body: { endpoint?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.text('Invalid JSON', 400);
  }

  const endpoint = String(body.endpoint || '').trim();
  if (endpoint) {
    await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?')
      .bind(endpoint, user.id)
      .run();
  }
  return c.json({ ok: true });
});

authRoutes.post('/push/subscriptions/:id/delete', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const subId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ? AND user_id = ?')
    .bind(subId, user.id)
    .run();
  setFlash(c, 'info', 'ลบอุปกรณ์รับแจ้งเตือน Web Push แล้ว');
  return c.redirect('/profile');
});

authRoutes.post('/push/test', requireUserMiddleware, async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/profile');
  }

  const res = await sendWebPushToUser(c.env, user.id, {
    title: `${c.env.APP_NAME || 'NoteSaw'} — ทดสอบ Web Push`,
    body: `สวัสดีคุณ ${user.full_name}! ระบบแจ้งเตือนเด้งหน้าจอพร้อมใช้งานแล้ว`,
    url: '/',
    tag: 'notesaw-test',
  });

  if (res.sent > 0) {
    setFlash(c, 'success', `ส่งแจ้งเตือน Web Push ทดสอบสำเร็จไปยัง ${res.sent} เครื่อง`);
  } else {
    setFlash(
      c,
      'warning',
      `ไม่สามารถส่ง Web Push ได้ (ล้มเหลว ${res.failed}, ลบอุปกรณ์หมดอายุ ${res.removed}) กรุณากดเปิดรับแจ้งเตือนบนเครื่องนี้อีกครั้ง`
    );
  }
  return c.redirect('/profile');
});
