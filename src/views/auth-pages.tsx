import type { FC } from 'hono/jsx';
import { formatThaiDateTime } from '../lib/dates';
import { AvatarUploadCard, CsrfInput, FlashAlert } from './components';
import { BaseHtml, UserLayout } from './layout';
import { MfaBackupCodesContent, MfaManageCard, MfaSetupContent } from './mfa-pages';
import type { CategoryRow, FlashMessage, NotificationLogRow, PushSubscriptionRow, UserRow } from '../types';

export const LoginPage: FC<{
  appName: string;
  csrfToken: string;
  flash: FlashMessage | null;
  accountIdValue?: string;
  error?: string;
}> = ({ appName, csrfToken, flash, accountIdValue = '', error }) => (
  <BaseHtml title="เข้าสู่ระบบ" appName={appName}>
    <div class="container py-5">
      <div class="row justify-content-center align-items-center" style="min-height: 82vh;">
        <div class="col-12 col-sm-10 col-md-7 col-lg-5 col-xl-4">
          <div class="text-center mb-4">
            <img src="/icon.svg" alt="" width="64" height="64" class="mb-2 shadow-sm rounded-4" />
            <h1 class="h3 fw-bold mb-1">{appName}</h1>
            <p class="text-muted mb-0">ระบบบันทึกโน้ตความจำส่วนตัวและแจ้งเตือนทางอีเมล</p>
          </div>

          <FlashAlert flash={flash} />

          <div class="card border-0 shadow-sm rounded-4">
            <div class="card-body p-4">
              <h2 class="h5 fw-semibold mb-3">เข้าสู่ระบบด้วย Account ID</h2>

              {error && (
                <div class="alert alert-danger py-2 small d-flex align-items-center gap-2">
                  <i class="bi bi-exclamation-triangle-fill"></i>
                  <span>{error}</span>
                </div>
              )}

              <form method="post" action="/login">
                <CsrfInput token={csrfToken} />

                <div class="mb-3">
                  <label for="account_id" class="form-label fw-medium">
                    Account ID
                  </label>
                  <div class="input-group">
                    <span class="input-group-text bg-light">
                      <i class="bi bi-person-badge"></i>
                    </span>
                    <input
                      type="text"
                      class="form-control"
                      id="account_id"
                      name="account_id"
                      value={accountIdValue}
                      placeholder="เช่น user01"
                      autocomplete="username"
                      required
                      autofocus
                    />
                  </div>
                  <div class="form-text">ใช้ Account ID ที่ผู้ดูแลระบบสร้างให้ (ไม่ใช้อีเมล)</div>
                </div>

                <div class="mb-4">
                  <label for="password" class="form-label fw-medium">
                    รหัสผ่าน
                  </label>
                  <div class="input-group">
                    <span class="input-group-text bg-light">
                      <i class="bi bi-lock"></i>
                    </span>
                    <input
                      type="password"
                      class="form-control"
                      id="password"
                      name="password"
                      autocomplete="current-password"
                      required
                    />
                  </div>
                </div>

                <button type="submit" class="btn btn-primary w-100 fw-semibold py-2">
                  <i class="bi bi-box-arrow-in-right me-1"></i> เข้าสู่ระบบ
                </button>
              </form>
            </div>
          </div>

          <p class="text-center text-muted small mt-3 mb-0">
            ระบบปิดการสมัครสมาชิกสาธารณะ หากยังไม่มี Account ID กรุณาติดต่อผู้ดูแลระบบ
          </p>
        </div>
      </div>
    </div>
  </BaseHtml>
);

export const ForceChangePasswordPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  flash: FlashMessage | null;
  error?: string;
}> = ({ appName, user, csrfToken, flash, error }) => (
  <BaseHtml title="ตั้งรหัสผ่านใหม่" appName={appName}>
    <div class="container py-5">
      <div class="row justify-content-center">
        <div class="col-12 col-sm-10 col-md-7 col-lg-5">
          <div class="card border-0 shadow-sm rounded-4">
            <div class="card-body p-4">
              <div class="d-flex align-items-center gap-2 text-warning mb-2">
                <i class="bi bi-shield-lock-fill fs-4"></i>
                <h1 class="h5 fw-bold text-dark mb-0">กรุณาตั้งรหัสผ่านใหม่ก่อนเริ่มใช้งาน</h1>
              </div>
              <p class="text-muted small mb-3">
                สวัสดีคุณ <strong>{user.full_name}</strong> (Account ID: <code>{user.account_id}</code>)
                เพื่อความปลอดภัย ระบบกำหนดให้คุณเปลี่ยนรหัสผ่านเริ่มต้นก่อนเข้าใช้งาน
              </p>

              <FlashAlert flash={flash} />
              {error && <div class="alert alert-danger py-2 small">{error}</div>}

              <form method="post" action="/force-change-password">
                <CsrfInput token={csrfToken} />

                <div class="mb-3">
                  <label for="current_password" class="form-label fw-medium">
                    รหัสผ่านปัจจุบัน (ที่ได้รับจากผู้ดูแลระบบ)
                  </label>
                  <input
                    type="password"
                    class="form-control"
                    id="current_password"
                    name="current_password"
                    required
                  />
                </div>

                <div class="mb-3">
                  <label for="new_password" class="form-label fw-medium">
                    รหัสผ่านใหม่
                  </label>
                  <input
                    type="password"
                    class="form-control"
                    id="new_password"
                    name="new_password"
                    minlength={8}
                    required
                  />
                  <div class="form-text">อย่างน้อย 8 ตัวอักษร ต้องมีทั้งตัวอักษรภาษาอังกฤษและตัวเลข</div>
                </div>

                <div class="mb-4">
                  <label for="confirm_password" class="form-label fw-medium">
                    ยืนยันรหัสผ่านใหม่
                  </label>
                  <input
                    type="password"
                    class="form-control"
                    id="confirm_password"
                    name="confirm_password"
                    minlength={8}
                    required
                  />
                </div>

                <div class="d-flex gap-2">
                  <button type="submit" class="btn btn-primary flex-grow-1 fw-semibold">
                    บันทึกรหัสผ่านใหม่
                  </button>
                </div>
              </form>

              <form method="post" action="/logout" class="mt-3 text-center">
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-link btn-sm text-muted text-decoration-none">
                  ออกจากระบบ
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  </BaseHtml>
);

export const ProfilePage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  logs: NotificationLogRow[];
  pushSubscriptions: PushSubscriptionRow[];
  backupCodeCount: number;
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, user, csrfToken, categories, logs, pushSubscriptions, backupCodeCount, flash, timeZone }) => (
  <UserLayout
    title="โปรไฟล์และการแจ้งเตือน"
    appName={appName}
    user={user}
    csrfToken={csrfToken}
    activeNav="profile"
    categories={categories}
    flash={flash}
  >
    <div class="d-flex justify-content-between align-items-center mb-3">
      <div>
        <h1 class="h4 fw-bold mb-0">โปรไฟล์และการตั้งค่าแจ้งเตือน</h1>
        <p class="text-muted small mb-0">จัดการชื่อที่แสดง อีเมลรับแจ้งเตือน และรหัสผ่านของคุณ</p>
      </div>
    </div>

    <div class="row g-4">
      <div class="col-12">
        <AvatarUploadCard
          user={user}
          avatarSrc={user.avatar_r2_key ? `/avatar?v=${encodeURIComponent(user.updated_at)}` : null}
          uploadAction="/profile/avatar"
          deleteAction="/profile/avatar/delete"
          csrfToken={csrfToken}
        />
      </div>

      <div class="col-12 col-lg-6">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-header bg-white py-3 fw-semibold">
            <i class="bi bi-person-vcard text-primary me-2"></i>ข้อมูลบัญชีและอีเมลแจ้งเตือน
          </div>
          <div class="card-body">
            <form method="post" action="/profile">
              <CsrfInput token={csrfToken} />
              <div class="mb-3">
                <label class="form-label fw-medium">Account ID (ใช้เข้าสู่ระบบ)</label>
                <input type="text" class="form-control bg-light" value={user.account_id} readonly />
                <div class="form-text">Account ID กำหนดโดยผู้ดูแลระบบ ไม่สามารถเปลี่ยนเองได้</div>
              </div>

              <div class="mb-3">
                <label for="full_name" class="form-label fw-medium">ชื่อที่แสดง</label>
                <input
                  type="text"
                  class="form-control"
                  id="full_name"
                  name="full_name"
                  value={user.full_name}
                  maxlength={100}
                  required
                />
              </div>

              <div class="mb-3">
                <label for="email" class="form-label fw-medium">อีเมลสำหรับรับแจ้งเตือน</label>
                <input
                  type="email"
                  class="form-control"
                  id="email"
                  name="email"
                  value={user.email}
                  placeholder="name@example.com"
                />
                <div class="form-text">
                  ใช้สำหรับส่งอีเมลแจ้งเตือนวันครบกำหนดเท่านั้น <strong>ไม่ได้ใช้ในการ Login</strong>
                </div>
              </div>

              <button type="submit" class="btn btn-primary">
                <i class="bi bi-save me-1"></i>บันทึกข้อมูล
              </button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-6">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-header bg-white py-3 fw-semibold">
            <i class="bi bi-key text-primary me-2"></i>เปลี่ยนรหัสผ่าน
          </div>
          <div class="card-body">
            <form method="post" action="/profile/password">
              <CsrfInput token={csrfToken} />
              <div class="mb-3">
                <label for="current_password" class="form-label fw-medium">รหัสผ่านปัจจุบัน</label>
                <input
                  type="password"
                  class="form-control"
                  id="current_password"
                  name="current_password"
                  required
                />
              </div>
              <div class="mb-3">
                <label for="new_password" class="form-label fw-medium">รหัสผ่านใหม่</label>
                <input
                  type="password"
                  class="form-control"
                  id="new_password"
                  name="new_password"
                  minlength={8}
                  required
                />
                <div class="form-text">อย่างน้อย 8 ตัวอักษร ต้องมีทั้งตัวอักษรภาษาอังกฤษและตัวเลข</div>
              </div>
              <div class="mb-3">
                <label for="confirm_password" class="form-label fw-medium">ยืนยันรหัสผ่านใหม่</label>
                <input
                  type="password"
                  class="form-control"
                  id="confirm_password"
                  name="confirm_password"
                  minlength={8}
                  required
                />
              </div>
              <button type="submit" class="btn btn-outline-primary">
                <i class="bi bi-shield-check me-1"></i>อัปเดตรหัสผ่าน
              </button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-12">
        <div class="card border-0 shadow-sm rounded-3" id="webPushBox" data-csrf={csrfToken}>
          <div class="card-header bg-white py-3 fw-semibold d-flex justify-content-between align-items-center">
            <span>
              <i class="bi bi-bell-fill text-primary me-2"></i>การแจ้งเตือนเด้งหน้าจอ (Web Push — มือถือ / คอมพิวเตอร์)
            </span>
            <span class="badge text-bg-light border text-dark fw-normal">
              ลงทะเบียนแล้ว {pushSubscriptions.length} เครื่อง
            </span>
          </div>
          <div class="card-body">
            <div id="webPushStatus" class="alert alert-light border py-2 small mb-3">
              กำลังตรวจสอบสถานะการแจ้งเตือนของเบราว์เซอร์นี้...
            </div>

            <div class="d-flex flex-wrap gap-2 mb-3">
              <button type="button" id="webPushEnableBtn" class="btn btn-primary btn-sm">
                <i class="bi bi-bell-fill me-1"></i>เปิดรับแจ้งเตือนบนเครื่องนี้
              </button>
              <button type="button" id="webPushDisableBtn" class="btn btn-outline-secondary btn-sm d-none">
                <i class="bi bi-bell-slash me-1"></i>ปิดแจ้งเตือนเครื่องนี้
              </button>
              {pushSubscriptions.length > 0 && (
                <form method="post" action="/push/test" class="mb-0">
                  <CsrfInput token={csrfToken} />
                  <button type="submit" class="btn btn-success btn-sm">
                    <i class="bi bi-send me-1"></i>ส่งแจ้งเตือนทดสอบเด้งหน้าจอ
                  </button>
                </form>
              )}
            </div>

            {pushSubscriptions.length > 0 && (
              <div class="mt-3">
                <div class="small fw-semibold text-muted mb-2">อุปกรณ์ที่เปิดรับ Web Push อยู่:</div>
                <ul class="list-group list-group-flush border rounded">
                  {pushSubscriptions.map((sub) => (
                    <li
                      key={sub.id}
                      class="list-group-item d-flex justify-content-between align-items-center py-2 small"
                    >
                      <div>
                        <i class="bi bi-phone me-1 text-primary"></i>
                        <strong>{sub.device_label || 'Web Browser'}</strong>
                        <span class="text-muted ms-2">
                          (อัปเดตเมื่อ {formatThaiDateTime(sub.updated_at, timeZone)})
                        </span>
                      </div>
                      <form
                        method="post"
                        action={`/push/subscriptions/${sub.id}/delete`}
                        class="mb-0"
                        data-confirm="ยืนยันลบอุปกรณ์นี้ออกจากการรับแจ้งเตือน Web Push?"
                      >
                        <CsrfInput token={csrfToken} />
                        <button type="submit" class="btn btn-outline-danger btn-sm py-0 px-2">
                          ลบ
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div class="form-text mt-2">
              ฟรี 100% ทำงานคู่กับการแจ้งเตือนอีเมล · รองรับ Windows, macOS, Android และ iPhone/iPad (บน iPhone/iPad ต้องกด Share → Add to Home Screen ก่อน)
            </div>
          </div>
        </div>
      </div>

      <div class="col-12">
        <MfaManageCard
          user={user}
          backupCodeCount={backupCodeCount}
          csrfToken={csrfToken}
          basePath="/profile/mfa"
        />
      </div>

      <div class="col-12">
        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-header bg-white py-3 fw-semibold">
            <i class="bi bi-envelope-check text-primary me-2"></i>ประวัติการแจ้งเตือนทางอีเมลล่าสุดของฉัน
          </div>
          <div class="card-body p-0">
            {logs.length === 0 ? (
              <div class="p-4 text-center text-muted">ยังไม่มีประวัติการส่งอีเมลแจ้งเตือน</div>
            ) : (
              <div class="table-responsive">
                <table class="table table-hover align-middle mb-0 small">
                  <thead class="table-light">
                    <tr>
                      <th>เวลาส่ง</th>
                      <th>หัวข้อ</th>
                      <th>อีเมลปลายทาง</th>
                      <th>ประเภท</th>
                      <th>สถานะ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => (
                      <tr key={log.id}>
                        <td class="text-nowrap">{formatThaiDateTime(log.sent_at, timeZone)}</td>
                        <td>{log.subject}</td>
                        <td>{log.recipient_email}</td>
                        <td>
                          {log.reminder_type === 'advance'
                            ? 'ล่วงหน้า'
                            : log.reminder_type === 'test'
                              ? 'ทดสอบ'
                              : 'ถึงกำหนด'}
                        </td>
                        <td>
                          <span
                            class={`badge ${
                              log.status === 'sent'
                                ? 'text-bg-success'
                                : log.status === 'failed'
                                  ? 'text-bg-danger'
                                  : 'text-bg-secondary'
                            }`}
                          >
                            {log.status === 'sent' ? 'ส่งแล้ว' : log.status === 'failed' ? 'ไม่สำเร็จ' : 'ข้าม'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  </UserLayout>
);

export const UserMfaSetupPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  qrDataUri: string;
  formattedSecret: string;
  flash: FlashMessage | null;
  error?: string;
}> = ({ appName, user, csrfToken, categories, qrDataUri, formattedSecret, flash, error }) => (
  <UserLayout
    title="ตั้งค่า MFA"
    appName={appName}
    user={user}
    csrfToken={csrfToken}
    activeNav="profile"
    categories={categories}
    flash={flash}
  >
    <div class="mb-3">
      <a href="/profile" class="text-decoration-none small text-muted">
        <i class="bi bi-arrow-left me-1"></i>กลับหน้าโปรไฟล์
      </a>
    </div>
    <MfaSetupContent
      qrDataUri={qrDataUri}
      formattedSecret={formattedSecret}
      csrfToken={csrfToken}
      postAction="/profile/mfa/setup"
      backUrl="/profile"
      error={error}
    />
  </UserLayout>
);

export const UserMfaBackupCodesPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  plainCodes: string[];
  flash: FlashMessage | null;
}> = ({ appName, user, csrfToken, categories, plainCodes, flash }) => (
  <UserLayout
    title="รหัสกู้คืนสำรอง MFA"
    appName={appName}
    user={user}
    csrfToken={csrfToken}
    activeNav="profile"
    categories={categories}
    flash={flash}
  >
    <MfaBackupCodesContent plainCodes={plainCodes} backUrl="/profile" />
  </UserLayout>
);
