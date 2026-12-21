import type { FC } from 'hono/jsx';
import { auditCategoryLabelThai } from '../lib/audit';
import { formatThaiDateTime } from '../lib/dates';
import { formatFileSize, MAX_STORAGE_TOTAL_BYTES } from '../lib/r2';
import type { EffectiveEmailSettings } from '../lib/settings';
import { AdminLayout } from './admin-layout';
import { AvatarCircle, AvatarUploadCard, CsrfInput, FlashAlert } from './components';
import { BaseHtml } from './layout';
import { MfaBackupCodesContent, MfaManageCard, MfaSetupContent } from './mfa-pages';
import type { AuditEventRow, FlashMessage, NotificationLogRow, UserRow } from '../types';

export const AdminLoginPage: FC<{
  appName: string;
  csrfToken: string;
  flash: FlashMessage | null;
  accountIdValue?: string;
  error?: string;
}> = ({ appName, csrfToken, flash, accountIdValue = '', error }) => (
  <BaseHtml title="เข้าสู่ระบบผู้ดูแลระบบ" appName={appName} bodyClass="bg-dark">
    <div class="container py-5">
      <div class="row justify-content-center align-items-center" style="min-height: 82vh;">
        <div class="col-12 col-sm-10 col-md-7 col-lg-5 col-xl-4">
          <div class="text-center text-white mb-4">
            <div class="d-inline-flex align-items-center justify-content-center bg-warning text-dark rounded-4 mb-2" style="width: 60px; height: 60px;">
              <i class="bi bi-shield-lock-fill fs-2"></i>
            </div>
            <h1 class="h4 fw-bold mb-1">{appName} — Admin Portal</h1>
            <p class="text-secondary small mb-0">ส่วนจัดการระบบและบัญชีสมาชิก (แยกจากหน้าผู้ใช้ทั่วไป)</p>
          </div>

          <FlashAlert flash={flash} />

          <div class="card border-0 shadow rounded-4">
            <div class="card-body p-4">
              {error && (
                <div class="alert alert-danger py-2 small d-flex align-items-center gap-2">
                  <i class="bi bi-exclamation-triangle-fill"></i>
                  <span>{error}</span>
                </div>
              )}

              <form method="post" action="/manage-admin/login">
                <CsrfInput token={csrfToken} />

                <div class="mb-3">
                  <label for="account_id" class="form-label fw-medium">Admin Account ID</label>
                  <input
                    type="text"
                    class="form-control"
                    id="account_id"
                    name="account_id"
                    value={accountIdValue}
                    placeholder="admin"
                    autocomplete="username"
                    required
                    autofocus
                  />
                </div>

                <div class="mb-4">
                  <label for="password" class="form-label fw-medium">รหัสผ่าน</label>
                  <input
                    type="password"
                    class="form-control"
                    id="password"
                    name="password"
                    autocomplete="current-password"
                    required
                  />
                </div>

                <button type="submit" class="btn btn-dark w-100 fw-semibold py-2">
                  <i class="bi bi-shield-check me-1"></i>เข้าสู่ระบบผู้ดูแลระบบ
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  </BaseHtml>
);

export const AdminDashboardPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  stats: {
    totalUsers: number;
    activeUsers: number;
    totalNotes: number;
    activeReminders: number;
    attachmentCount: number;
    attachmentBytes: number;
    emailsSent: number;
    emailsFailed: number;
  };
  userStorage: {
    id: string;
    account_id: string;
    full_name: string;
    avatar_r2_key: string;
    updated_at: string;
    attachment_count: number;
    attachment_bytes: number;
    file_count: number;
    total_bytes: number;
  }[];
  emailConfig: {
    provider: string;
    displayName: string;
    from: string;
    appUrl: string;
    hasCredential: boolean;
  };
  flash: FlashMessage | null;
}> = ({ appName, adminUser, csrfToken, stats, userStorage, emailConfig, flash }) => (
  <AdminLayout
    title="ภาพรวมระบบ"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="dashboard"
    flash={flash}
  >
    <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 mb-4">
      <div>
        <h1 class="h4 fw-bold mb-1">ภาพรวมระบบผู้ดูแล (Admin Portal)</h1>
        <p class="text-muted small mb-0">
          จัดการบัญชีผู้ใช้และตรวจสอบการทำงานของระบบแจ้งเตือน (เนื้อหาโน้ตของผู้ใช้ถูกเก็บเป็นความลับส่วนตัว)
        </p>
      </div>
      <a href="/manage-admin/users/new" class="btn btn-primary">
        <i class="bi bi-person-plus-fill me-1"></i>สร้างสมาชิกใหม่
      </a>
    </div>

    <div class="row g-3 mb-4">
      <div class="col-6 col-xl-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body">
            <div class="text-muted small">สมาชิกทั้งหมด / ใช้งานอยู่</div>
            <div class="fs-3 fw-bold text-primary">
              {stats.activeUsers} <span class="fs-6 text-muted fw-normal">/ {stats.totalUsers} บัญชี</span>
            </div>
            <div class="small text-muted">ออกแบบรองรับทีมไม่เกิน 10 คน</div>
          </div>
        </div>
      </div>
      <div class="col-6 col-xl-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body">
            <div class="text-muted small">โน้ตทั้งหมด / มีแจ้งเตือน</div>
            <div class="fs-3 fw-bold text-dark">
              {stats.totalNotes} <span class="fs-6 text-muted fw-normal">/ {stats.activeReminders}</span>
            </div>
            <div class="small text-muted">แสดงเฉพาะยอดรวม (ไม่เปิดดูเนื้อหา)</div>
          </div>
        </div>
      </div>
      <div class="col-6 col-xl-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body">
            <div class="text-muted small">ไฟล์แนบ &amp; รูปบน D1 (ฟรี 100%)</div>
            <div class="fs-3 fw-bold text-info">{stats.attachmentCount} ไฟล์</div>
            {(() => {
              const pct = Math.min(100, Math.round((stats.attachmentBytes / MAX_STORAGE_TOTAL_BYTES) * 1000) / 10);
              const remaining = Math.max(0, MAX_STORAGE_TOTAL_BYTES - stats.attachmentBytes);
              const barColor = pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-warning' : 'bg-info';
              return (
                <>
                  <div class="small text-muted mb-1">
                    ใช้ไป {formatFileSize(stats.attachmentBytes)} / 250 MB ({pct}%)
                  </div>
                  <div class="progress mb-1" style="height: 6px;">
                    <div
                      class={`progress-bar ${barColor}`}
                      role="progressbar"
                      style={`width: ${Math.max(pct, stats.attachmentBytes > 0 ? 2 : 0)}%;`}
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    ></div>
                  </div>
                  <div class="text-muted" style="font-size: 0.78rem;">
                    คงเหลือ {formatFileSize(remaining)} (แบ่ง 250/250 MB จาก D1 500 MB)
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      </div>
      <div class="col-6 col-xl-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body">
            <div class="text-muted small">อีเมลแจ้งเตือน (สำเร็จ / ล้มเหลว)</div>
            <div class="fs-3 fw-bold">
              <span class="text-success">{stats.emailsSent}</span>
              <span class="text-muted fs-6"> / </span>
              <span class="text-danger">{stats.emailsFailed}</span>
            </div>
            <div class="small text-muted">
              <a href="/manage-admin/logs" class="text-decoration-none">ดูประวัติทั้งหมด</a>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="row g-4">
      <div class="col-12 col-lg-6">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-header bg-white py-3 fw-semibold">
            <i class="bi bi-envelope-at text-primary me-2"></i>สถานะระบบส่งอีเมลแจ้งเตือน
          </div>
          <div class="card-body">
            <dl class="row mb-3 small">
              <dt class="col-sm-4 text-muted">ผู้ให้บริการ (Provider)</dt>
              <dd class="col-sm-8">
                <span class="badge text-bg-dark">{emailConfig.provider}</span>
              </dd>
              <dt class="col-sm-4 text-muted">สถานะการเชื่อมต่อ</dt>
              <dd class="col-sm-8">
                {emailConfig.provider === 'console' ? (
                  <span class="badge text-bg-warning">โหมดพัฒนา (แสดงใน Console)</span>
                ) : emailConfig.hasCredential ? (
                  <span class="badge text-bg-success">ตั้งค่าพร้อมใช้งานแล้ว</span>
                ) : emailConfig.provider === 'gmail' || emailConfig.provider === 'smtp' ? (
                  <span class="badge text-bg-danger">ยังไม่ได้ตั้งค่า GMAIL_USER / GMAIL_APP_PASSWORD</span>
                ) : (
                  <span class="badge text-bg-danger">ยังไม่ได้ตั้งค่า EMAIL_API_KEY</span>
                )}
              </dd>
              <dt class="col-sm-4 text-muted">ชื่อผู้ส่ง (Display Name)</dt>
              <dd class="col-sm-8"><strong>{emailConfig.displayName}</strong></dd>
              <dt class="col-sm-4 text-muted">อีเมลผู้ส่ง (From)</dt>
              <dd class="col-sm-8"><code>{emailConfig.from}</code></dd>
              <dt class="col-sm-4 text-muted">URL เว็บไซต์</dt>
              <dd class="col-sm-8"><code>{emailConfig.appUrl}</code></dd>
              <dt class="col-sm-4 text-muted">Cron อัตโนมัติ</dt>
              <dd class="col-sm-8">Cloudflare Cron Trigger ทุก 15 นาที (<code>*/15 * * * *</code>)</dd>
            </dl>

            <div class="d-flex flex-wrap gap-2">
              <a href="/manage-admin/settings" class="btn btn-primary btn-sm">
                <i class="bi bi-gear-fill me-1"></i>ตั้งค่าอีเมล / App Password
              </a>
              <form method="post" action="/manage-admin/run-reminders" class="mb-0">
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-outline-primary btn-sm">
                  <i class="bi bi-play-circle me-1"></i>รันตรวจสอบแจ้งเตือนเดี๋ยวนี้
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-6">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-header bg-white py-3 fw-semibold">
            <i class="bi bi-send-check text-primary me-2"></i>ทดสอบการส่งอีเมล
          </div>
          <div class="card-body">
            <p class="small text-muted">
              ส่งอีเมลทดสอบเพื่อตรวจสอบว่าผู้ให้บริการอีเมล (Gmail App Password / Resend / Brevo) ทำงานถูกต้อง
            </p>
            <form method="post" action="/manage-admin/test-email">
              <CsrfInput token={csrfToken} />
              <div class="mb-3">
                <label for="test_email" class="form-label fw-medium">อีเมลปลายทางสำหรับทดสอบ</label>
                <input
                  type="email"
                  class="form-control"
                  id="test_email"
                  name="test_email"
                  value={adminUser.email}
                  placeholder="your-email@example.com"
                  required
                />
              </div>
              <button type="submit" class="btn btn-primary btn-sm">
                <i class="bi bi-send me-1"></i>ส่งอีเมลทดสอบ
              </button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-12">
        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-header bg-white py-3 fw-semibold d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2">
            <span>
              <i class="bi bi-hdd-stack-fill text-info me-2"></i>การใช้พื้นที่ไฟล์บน D1 แยกตามสมาชิก (เพดาน 250 MB / ฟรี 100%)
            </span>
            <div class="d-flex flex-wrap align-items-center gap-2">
              <span class="badge text-bg-light border text-dark">
                รวม {stats.attachmentCount} ไฟล์ · {formatFileSize(stats.attachmentBytes)} / 250 MB
              </span>
              <form
                method="post"
                action="/manage-admin/storage/purge-old-all"
                class="mb-0"
                data-confirm="ยืนยันล้างไฟล์แนบในโน้ตที่เก่ากว่า 90 วันทั้งระบบ? (ข้อความโน้ตและรูปโปรไฟล์จะไม่ถูกลบ)"
              >
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-outline-danger btn-sm py-0 px-2">
                  <i class="bi bi-trash3 me-1"></i>ล้างไฟล์เก่า &gt; 90 วันทั้งระบบ
                </button>
              </form>
            </div>
          </div>
          <div class="card-body p-0">
            <div class="table-responsive">
              <table class="table table-hover align-middle mb-0 small">
                <thead class="table-light">
                  <tr>
                    <th>Account ID</th>
                    <th>ชื่อที่แสดง</th>
                    <th>จำนวนไฟล์</th>
                    <th>พื้นที่ใช้งาน</th>
                    <th style="min-width: 160px;">สัดส่วนจากเพดาน 250 MB</th>
                    <th class="text-end">จัดการพื้นที่</th>
                  </tr>
                </thead>
                <tbody>
                  {userStorage.map((u) => {
                    const pct = Math.min(100, Math.round((u.total_bytes / MAX_STORAGE_TOTAL_BYTES) * 1000) / 10);
                    return (
                      <tr key={u.id}>
                        <td><code>{u.account_id}</code></td>
                        <td>
                          <div class="d-flex align-items-center gap-2">
                            <AvatarCircle
                              src={
                                u.avatar_r2_key
                                  ? `/manage-admin/users/${u.id}/avatar?v=${encodeURIComponent(u.updated_at)}`
                                  : null
                              }
                              name={u.full_name}
                              size={30}
                            />
                            <span>{u.full_name}</span>
                          </div>
                        </td>
                        <td>
                          {u.file_count} ไฟล์
                          {u.attachment_count > 0 && (
                            <span class="text-muted"> (แนบ {u.attachment_count})</span>
                          )}
                        </td>
                        <td class="fw-medium">{formatFileSize(u.total_bytes)}</td>
                        <td>
                          <div class="d-flex align-items-center gap-2">
                            <div class="progress flex-grow-1" style="height: 6px;">
                              <div
                                class="progress-bar bg-info"
                                role="progressbar"
                                style={`width: ${Math.max(pct, u.total_bytes > 0 ? 2 : 0)}%;`}
                              ></div>
                            </div>
                            <span class="text-muted text-nowrap" style="min-width: 42px;">{pct}%</span>
                          </div>
                        </td>
                        <td class="text-end text-nowrap">
                          {u.attachment_count > 0 ? (
                            <form
                              method="post"
                              action={`/manage-admin/storage/users/${u.id}/purge-attachments`}
                              class="mb-0 d-inline"
                              data-confirm={`ยืนยันล้างไฟล์แนบในโน้ตทั้งหมดของบัญชี ${u.account_id} (${u.attachment_count} ไฟล์ / ${formatFileSize(u.attachment_bytes)})? ข้อความโน้ตและรูปโปรไฟล์จะยังคงอยู่ แต่ไฟล์แนบไม่สามารถกู้คืนได้`}
                            >
                              <CsrfInput token={csrfToken} />
                              <button type="submit" class="btn btn-outline-danger btn-sm py-0 px-2">
                                <i class="bi bi-trash me-1"></i>ล้างไฟล์แนบ ({u.attachment_count})
                              </button>
                            </form>
                          ) : (
                            <span class="text-muted small">ไม่มีไฟล์แนบ</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  </AdminLayout>
);

export const AdminUsersListPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  users: (UserRow & { note_count: number; r2_file_count: number; r2_bytes: number })[];
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, adminUser, csrfToken, users, flash, timeZone }) => (
  <AdminLayout
    title="จัดการสมาชิก"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="users"
    flash={flash}
  >
    <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 mb-4">
      <div>
        <h1 class="h4 fw-bold mb-0">จัดการบัญชีสมาชิก (Account ID)</h1>
        <small class="text-muted">มีบัญชีทั้งหมด {users.length} บัญชี (สร้างโดยผู้ดูแลระบบเท่านั้น)</small>
      </div>
      <a href="/manage-admin/users/new" class="btn btn-primary">
        <i class="bi bi-person-plus-fill me-1"></i>สร้างสมาชิกใหม่
      </a>
    </div>

    <div class="card border-0 shadow-sm rounded-3">
      <div class="card-body p-0">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Account ID</th>
                <th>ชื่อที่แสดง</th>
                <th>อีเมลแจ้งเตือน</th>
                <th>สิทธิ์</th>
                <th>สถานะ</th>
                <th>จำนวนโน้ต</th>
                <th>พื้นที่ไฟล์ (D1)</th>
                <th>เข้าสู่ระบบล่าสุด</th>
                <th class="text-end">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td class="fw-semibold">
                    <code>{u.account_id}</code>
                  </td>
                  <td>
                    <div class="d-flex align-items-center gap-2">
                      <AvatarCircle
                        src={
                          u.avatar_r2_key
                            ? `/manage-admin/users/${u.id}/avatar?v=${encodeURIComponent(u.updated_at)}`
                            : null
                        }
                        name={u.full_name}
                        size={30}
                      />
                      <span>{u.full_name}</span>
                    </div>
                  </td>
                  <td class="small">
                    {u.email ? u.email : <span class="text-muted fst-italic">ยังไม่ระบุ</span>}
                  </td>
                  <td>
                    {u.is_admin === 1 ? (
                      <span class="badge text-bg-dark">Admin</span>
                    ) : (
                      <span class="badge text-bg-light border text-dark">User</span>
                    )}
                  </td>
                  <td>
                    <div class="d-flex flex-wrap gap-1">
                      {u.is_active === 1 ? (
                        <span class="badge text-bg-success">ใช้งานอยู่</span>
                      ) : (
                        <span class="badge text-bg-danger">ระงับแล้ว</span>
                      )}
                      {u.must_change_password === 1 && (
                        <span class="badge text-bg-warning">รอเปลี่ยนรหัส</span>
                      )}
                      {u.totp_enabled === 1 && (
                        <span class="badge text-bg-primary">
                          <i class="bi bi-shield-lock-fill me-1"></i>MFA
                        </span>
                      )}
                    </div>
                  </td>
                  <td>{u.note_count}</td>
                  <td class="small text-nowrap">
                    {u.r2_file_count > 0 ? (
                      <span>
                        <strong>{formatFileSize(u.r2_bytes)}</strong>{' '}
                        <span class="text-muted">({u.r2_file_count} ไฟล์)</span>
                      </span>
                    ) : (
                      <span class="text-muted">0 B</span>
                    )}
                  </td>
                  <td class="small text-muted text-nowrap">
                    {u.last_login_at ? formatThaiDateTime(u.last_login_at, timeZone) : 'ยังไม่เคยเข้าใช้'}
                  </td>
                  <td class="text-end text-nowrap">
                    <a href={`/manage-admin/users/${u.id}/edit`} class="btn btn-outline-primary btn-sm">
                      <i class="bi bi-pencil-square me-1"></i>แก้ไข / รีเซ็ตรหัส
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </AdminLayout>
);

export const AdminUserCreatePage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  flash: FlashMessage | null;
}> = ({ appName, adminUser, csrfToken, flash }) => (
  <AdminLayout
    title="สร้างสมาชิกใหม่"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="users"
    flash={flash}
  >
    <div class="mb-3">
      <a href="/manage-admin/users" class="text-decoration-none small text-muted">
        <i class="bi bi-arrow-left me-1"></i>กลับหน้ารายชื่อสมาชิก
      </a>
    </div>

    <div class="card border-0 shadow-sm rounded-3" style="max-width: 680px;">
      <div class="card-header bg-white py-3 fw-bold">
        <i class="bi bi-person-plus-fill text-primary me-2"></i>สร้างบัญชีสมาชิกใหม่
      </div>
      <div class="card-body p-4">
        <form method="post" action="/manage-admin/users/new">
          <CsrfInput token={csrfToken} />

          <div class="mb-3">
            <label for="account_id" class="form-label fw-semibold">
              Account ID (ใช้เข้าสู่ระบบ) <span class="text-danger">*</span>
            </label>
            <input
              type="text"
              class="form-control"
              id="account_id"
              name="account_id"
              placeholder="เช่น emp001, saw02"
              pattern="[A-Za-z0-9._-]{3,32}"
              required
            />
            <div class="form-text">
              ความยาว 3–32 ตัวอักษร (ภาษาอังกฤษ ตัวเลข จุด ขีดล่าง ขีดกลาง) <strong>ห้ามใส่อีเมล</strong>
            </div>
          </div>

          <div class="mb-3">
            <label for="full_name" class="form-label fw-semibold">
              ชื่อที่แสดง <span class="text-danger">*</span>
            </label>
            <input type="text" class="form-control" id="full_name" name="full_name" maxlength={100} required />
          </div>

          <div class="mb-3">
            <label for="email" class="form-label fw-semibold">
              อีเมลสำหรับรับแจ้งเตือน (ไม่บังคับ)
            </label>
            <input type="email" class="form-control" id="email" name="email" placeholder="user@example.com" />
            <div class="form-text">ใช้รับอีเมลแจ้งเตือนเท่านั้น ผู้ใช้สามารถมาแก้ไขเองได้ในหน้าโปรไฟล์</div>
          </div>

          <div class="mb-3">
            <label for="password" class="form-label fw-semibold">
              รหัสผ่านเริ่มต้น <span class="text-danger">*</span>
            </label>
            <input type="password" class="form-control" id="password" name="password" minlength={8} required />
            <div class="form-text">อย่างน้อย 8 ตัวอักษร ต้องมีทั้งตัวอักษรภาษาอังกฤษและตัวเลข</div>
          </div>

          <div class="row g-3 mb-4">
            <div class="col-12 col-sm-6">
              <label for="is_admin" class="form-label fw-semibold">สิทธิ์การใช้งาน</label>
              <select id="is_admin" name="is_admin" class="form-select">
                <option value="0" selected>สมาชิกทั่วไป (User)</option>
                <option value="1">ผู้ดูแลระบบ (Admin)</option>
              </select>
            </div>
            <div class="col-12 col-sm-6 d-flex align-items-end">
              <div class="form-check form-switch mb-2">
                <input
                  class="form-check-input"
                  type="checkbox"
                  role="switch"
                  id="must_change_password"
                  name="must_change_password"
                  value="1"
                  checked
                />
                <label class="form-check-label fw-medium" for="must_change_password">
                  บังคับเปลี่ยนรหัสผ่านเมื่อ Login ครั้งแรก
                </label>
              </div>
            </div>
          </div>

          <div class="d-flex gap-2">
            <button type="submit" class="btn btn-primary px-4">
              <i class="bi bi-check-lg me-1"></i>สร้างบัญชีผู้ใช้
            </button>
            <a href="/manage-admin/users" class="btn btn-outline-secondary">ยกเลิก</a>
          </div>
        </form>
      </div>
    </div>
  </AdminLayout>
);

export const AdminUserEditPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  targetUser: UserRow;
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, adminUser, csrfToken, targetUser, flash, timeZone }) => (
  <AdminLayout
    title={`แก้ไขบัญชี ${targetUser.account_id}`}
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="users"
    flash={flash}
  >
    <div class="mb-3">
      <a href="/manage-admin/users" class="text-decoration-none small text-muted">
        <i class="bi bi-arrow-left me-1"></i>กลับหน้ารายชื่อสมาชิก
      </a>
    </div>

    <div class="row g-4">
      <div class="col-12 col-lg-7">
        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-header bg-white py-3 fw-bold">
            <i class="bi bi-person-gear text-primary me-2"></i>แก้ไขข้อมูลบัญชี: <code>{targetUser.account_id}</code>
          </div>
          <div class="card-body p-4">
            <form method="post" action={`/manage-admin/users/${targetUser.id}/edit`}>
              <CsrfInput token={csrfToken} />

              <div class="mb-3">
                <label class="form-label fw-semibold">Account ID</label>
                <input type="text" class="form-control bg-light" value={targetUser.account_id} readonly />
              </div>

              <div class="mb-3">
                <label for="full_name" class="form-label fw-semibold">ชื่อที่แสดง</label>
                <input
                  type="text"
                  class="form-control"
                  id="full_name"
                  name="full_name"
                  value={targetUser.full_name}
                  maxlength={100}
                  required
                />
              </div>

              <div class="mb-3">
                <label for="email" class="form-label fw-semibold">อีเมลรับแจ้งเตือน</label>
                <input
                  type="email"
                  class="form-control"
                  id="email"
                  name="email"
                  value={targetUser.email}
                />
              </div>

              <div class="row g-3 mb-4">
                <div class="col-12 col-sm-6">
                  <label for="is_admin" class="form-label fw-semibold">สิทธิ์การใช้งาน</label>
                  <select id="is_admin" name="is_admin" class="form-select">
                    <option value="0" selected={targetUser.is_admin === 0}>สมาชิกทั่วไป (User)</option>
                    <option value="1" selected={targetUser.is_admin === 1}>ผู้ดูแลระบบ (Admin)</option>
                  </select>
                </div>
                <div class="col-12 col-sm-6">
                  <label for="is_active" class="form-label fw-semibold">สถานะบัญชี</label>
                  <select id="is_active" name="is_active" class="form-select">
                    <option value="1" selected={targetUser.is_active === 1}>เปิดใช้งานปกติ</option>
                    <option value="0" selected={targetUser.is_active === 0}>ระงับการใช้งาน</option>
                  </select>
                </div>
              </div>

              <div class="small text-muted mb-3">
                สร้างเมื่อ: {formatThaiDateTime(targetUser.created_at, timeZone)} · เข้าสู่ระบบล่าสุด:{' '}
                {targetUser.last_login_at ? formatThaiDateTime(targetUser.last_login_at, timeZone) : 'ยังไม่เคยเข้าใช้'}
              </div>

              <button type="submit" class="btn btn-primary">
                <i class="bi bi-save me-1"></i>บันทึกการเปลี่ยนแปลง
              </button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-5">
        <div class="card border-0 shadow-sm rounded-3 mb-4">
          <div class="card-header bg-white py-3 fw-bold">
            <i class="bi bi-key-fill text-warning me-2"></i>รีเซ็ตรหัสผ่านใหม่
          </div>
          <div class="card-body p-4">
            <form method="post" action={`/manage-admin/users/${targetUser.id}/reset-password`}>
              <CsrfInput token={csrfToken} />
              <div class="mb-3">
                <label for="new_password" class="form-label fw-semibold">รหัสผ่านชั่วคราวใหม่</label>
                <input
                  type="password"
                  class="form-control"
                  id="new_password"
                  name="new_password"
                  minlength={8}
                  required
                />
                <div class="form-text">อย่างน้อย 8 ตัวอักษร (ภาษาอังกฤษ + ตัวเลข)</div>
              </div>
              <div class="form-check form-switch mb-3">
                <input
                  class="form-check-input"
                  type="checkbox"
                  role="switch"
                  id="force_change"
                  name="must_change_password"
                  value="1"
                  checked
                />
                <label class="form-check-label small" for="force_change">
                  บังคับเปลี่ยนรหัสผ่านเมื่อผู้ใช้ Login ครั้งถัดไป
                </label>
              </div>
              <button type="submit" class="btn btn-warning fw-semibold w-100">
                <i class="bi bi-arrow-clockwise me-1"></i>รีเซ็ตรหัสผ่านและบังคับออกจากระบบเดิม
              </button>
            </form>
          </div>
        </div>

        {targetUser.totp_enabled === 1 && (
          <div class="card border border-warning-subtle shadow-sm rounded-3 mb-4">
            <div class="card-header bg-warning bg-opacity-10 text-dark py-3 fw-bold">
              <i class="bi bi-shield-exclamation text-warning me-2"></i>รีเซ็ต MFA ของผู้ใช้นี้
            </div>
            <div class="card-body p-4">
              <p class="small text-muted mb-3">
                ใช้กรณีผู้ใช้ทำมือถือหายหรือเข้าแอป Authenticator ไม่ได้ ระบบจะปิด MFA ของบัญชี{' '}
                <code>{targetUser.account_id}</code> และออกจากระบบเดิมทั้งหมด เพื่อให้เข้าสู่ระบบและตั้งค่า MFA ใหม่ได้
              </p>
              <form
                method="post"
                action={`/manage-admin/users/${targetUser.id}/reset-mfa`}
                data-confirm={`ยืนยันรีเซ็ต (ปิด) MFA ของบัญชี ${targetUser.account_id}?`}
              >
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-outline-warning text-dark w-100 fw-semibold">
                  <i class="bi bi-shield-slash me-1"></i>รีเซ็ต MFA สำหรับบัญชีนี้
                </button>
              </form>
            </div>
          </div>
        )}

        {targetUser.id !== adminUser.id && (
          <div class="card border border-danger-subtle shadow-sm rounded-3">
            <div class="card-header bg-danger bg-opacity-10 text-danger py-3 fw-bold">
              <i class="bi bi-exclamation-octagon me-2"></i>ลบบัญชีผู้ใช้
            </div>
            <div class="card-body p-4">
              <p class="small text-muted mb-3">
                การลบบัญชีจะลบโน้ต หมวดหมู่ และไฟล์แนบทั้งหมดของผู้ใช้นี้อย่างถาวร ไม่สามารถกู้คืนได้
              </p>
              <form
                method="post"
                action={`/manage-admin/users/${targetUser.id}/delete`}
                data-confirm={`ยืนยันลบบัญชี ${targetUser.account_id} พร้อมข้อมูลทั้งหมดอย่างถาวร?`}
              >
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-outline-danger w-100">
                  <i class="bi bi-trash me-1"></i>ลบบัญชีนี้อย่างถาวร
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  </AdminLayout>
);

export const AdminEmailSettingsPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  settings: EffectiveEmailSettings;
  flash: FlashMessage | null;
}> = ({ appName, adminUser, csrfToken, settings, flash }) => (
  <AdminLayout
    title="ตั้งค่าอีเมลแจ้งเตือน"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="settings"
    flash={flash}
  >
    <div class="mb-4">
      <h1 class="h4 fw-bold mb-1">ตั้งค่าอีเมลแจ้งเตือน (Google App Password)</h1>
      <p class="text-muted small mb-0">
        กำหนดชื่อผู้ส่ง (Display Name), บัญชี Gmail และรหัส App Password สำหรับส่งอีเมลแจ้งเตือน (รหัสผ่านถูกเข้ารหัส AES-GCM ก่อนจัดเก็บในฐานข้อมูล)
      </p>
    </div>

    {settings.isUsingWeakEncryptionKey && (
      <div class="alert alert-warning d-flex align-items-center gap-2 shadow-sm mb-4">
        <i class="bi bi-shield-exclamation fs-5"></i>
        <div class="small">
          <strong>คำแนะนำความปลอดภัยก่อนขึ้นใช้งานจริง (Production):</strong> ขณะนี้ยังไม่ได้ตั้งค่า{' '}
          <code>SESSION_SECRET</code> แบบสุ่มความยาวอย่างน้อย 24 ตัวอักษร แนะนำให้ตั้งด้วย{' '}
          <code>npx wrangler secret put SESSION_SECRET</code> ก่อนบันทึก App Password บน Cloudflare จริง
        </div>
      </div>
    )}

    <div class="row g-4">
      <div class="col-12 col-lg-7">
        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-header bg-white py-3 fw-bold">
            <i class="bi bi-envelope-at-fill text-primary me-2"></i>การตั้งค่าผู้ส่งอีเมล
          </div>
          <div class="card-body p-4">
            <form method="post" action="/manage-admin/settings">
              <CsrfInput token={csrfToken} />

              <div class="mb-3">
                <label for="email_provider" class="form-label fw-semibold">ช่องทางการส่งอีเมล</label>
                <select id="email_provider" name="email_provider" class="form-select">
                  <option value="gmail" selected={settings.provider === 'gmail'}>
                    Google / Gmail (ใช้ App Password 16 หลัก — แนะนำ)
                  </option>
                  <option value="console" selected={settings.provider === 'console'}>
                    โหมดพัฒนา (แสดงใน Console ไม่ส่งเมลจริง)
                  </option>
                  <option value="resend" selected={settings.provider === 'resend'}>
                    Resend API
                  </option>
                  <option value="brevo" selected={settings.provider === 'brevo'}>
                    Brevo API
                  </option>
                </select>
              </div>

              <div class="mb-3">
                <label for="email_display_name" class="form-label fw-semibold">
                  ชื่อผู้ส่งที่แสดงในกล่องอีเมล (Display Name) <span class="text-danger">*</span>
                </label>
                <input
                  type="text"
                  class="form-control"
                  id="email_display_name"
                  name="email_display_name"
                  value={settings.displayName}
                  maxlength={80}
                  placeholder="เช่น NoteSaw แจ้งเตือน, ทีมงานส่วนตัว"
                  required
                />
                <div class="form-text">
                  ชื่อนี้จะแสดงเป็นผู้ส่งในกล่องข้อความของผู้รับ (รองรับทั้งภาษาไทยและภาษาอังกฤษ)
                </div>
              </div>

              <hr class="my-4" />
              <h2 class="h6 fw-bold text-primary mb-3">
                <i class="bi bi-google me-1"></i>ตั้งค่าบัญชี Google / Gmail (SMTP Port 465 TLS)
              </h2>

              <div class="mb-3">
                <label for="gmail_user" class="form-label fw-semibold">อีเมล Gmail ที่ใช้ส่ง</label>
                <input
                  type="email"
                  class="form-control"
                  id="gmail_user"
                  name="gmail_user"
                  value={settings.gmailUser}
                  placeholder="your-email@gmail.com"
                />
              </div>

              <div class="mb-3">
                <label for="gmail_app_password" class="form-label fw-semibold d-flex justify-content-between">
                  <span>Google App Password (16 หลัก)</span>
                  {settings.hasGmailAppPassword ? (
                    <span class="badge text-bg-success">บันทึกไว้แล้ว</span>
                  ) : (
                    <span class="badge text-bg-warning">ยังไม่ได้ตั้งค่า</span>
                  )}
                </label>
                <input
                  type="password"
                  class="form-control"
                  id="gmail_app_password"
                  name="gmail_app_password"
                  autocomplete="new-password"
                  placeholder={
                    settings.hasGmailAppPassword
                      ? '•••••••• •••• •••• (เว้นว่างไว้หากไม่ต้องการเปลี่ยน)'
                      : 'กรอกรหัส App Password 16 หลัก (มีหรือไม่มีช่องว่างก็ได้)'
                  }
                />
                <div class="form-text">
                  ใส่ได้ทั้งแบบติดกันหรือมีเว้นวรรค เช่น <code>abcd efgh ijkl mnop</code> ระบบจะตัดช่องว่างและเข้ารหัสให้โดยอัตโนมัติ
                </div>
                {settings.hasGmailAppPassword && (
                  <div class="form-check mt-2">
                    <input
                      class="form-check-input"
                      type="checkbox"
                      id="clear_gmail_app_password"
                      name="clear_gmail_app_password"
                      value="1"
                    />
                    <label class="form-check-label small text-danger" for="clear_gmail_app_password">
                      ลบรหัส App Password ที่บันทึกไว้
                    </label>
                  </div>
                )}
              </div>

              <hr class="my-4" />
              <div class="mb-3">
                <label for="app_url" class="form-label fw-semibold">URL เว็บไซต์ (สำหรับปุ่มเปิดดูโน้ตในอีเมล)</label>
                <input
                  type="url"
                  class="form-control"
                  id="app_url"
                  name="app_url"
                  value={settings.appUrl}
                  placeholder="https://notes.yourdomain.com"
                />
              </div>

              <details class="mb-4">
                <summary class="small text-muted fw-semibold" style="cursor: pointer;">
                  ตัวเลือกเพิ่มเติม (เฉพาะกรณีใช้ Resend หรือ Brevo API แทน Gmail)
                </summary>
                <div class="pt-3 ps-2 border-start mt-2">
                  <div class="mb-3">
                    <label for="email_from" class="form-label small fw-semibold">อีเมลผู้ส่ง (Resend / Brevo)</label>
                    <input
                      type="text"
                      class="form-control form-control-sm"
                      id="email_from"
                      name="email_from"
                      value={settings.emailFrom}
                      placeholder="noreply@yourdomain.com"
                    />
                  </div>
                  <div class="mb-2">
                    <label for="email_api_key" class="form-label small fw-semibold">
                      API Key {settings.hasEmailApiKey && <span class="badge text-bg-success ms-1">บันทึกไว้แล้ว</span>}
                    </label>
                    <input
                      type="password"
                      class="form-control form-control-sm"
                      id="email_api_key"
                      name="email_api_key"
                      autocomplete="new-password"
                      placeholder={settings.hasEmailApiKey ? 'เว้นว่างหากไม่ต้องการเปลี่ยน' : 're_xxxx หรือ xkeysib-xxxx'}
                    />
                  </div>
                </div>
              </details>

              <button type="submit" class="btn btn-primary px-4 fw-semibold">
                <i class="bi bi-save me-1"></i>บันทึกการตั้งค่าอีเมล
              </button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-5">
        <div class="card border-0 shadow-sm rounded-3 mb-4">
          <div class="card-header bg-white py-3 fw-bold">
            <i class="bi bi-send-check text-primary me-2"></i>ทดสอบส่งอีเมลทันที
          </div>
          <div class="card-body p-4">
            <p class="small text-muted mb-3">
              หลังกดบันทึกการตั้งค่าด้านซ้าย ลองส่งอีเมลทดสอบเพื่อตรวจเช็กว่า Display Name และ App Password ใช้งานได้จริง
            </p>
            <form method="post" action="/manage-admin/test-email">
              <CsrfInput token={csrfToken} />
              <input type="hidden" name="redirect_to" value="/manage-admin/settings" />
              <div class="mb-3">
                <label for="test_email" class="form-label fw-medium">อีเมลปลายทางสำหรับทดสอบ</label>
                <input
                  type="email"
                  class="form-control"
                  id="test_email"
                  name="test_email"
                  value={adminUser.email || settings.gmailUser}
                  placeholder="your-email@example.com"
                  required
                />
              </div>
              <button type="submit" class="btn btn-success w-100 fw-semibold">
                <i class="bi bi-send me-1"></i>ส่งอีเมลทดสอบตอนนี้
              </button>
            </form>
          </div>
        </div>

        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-header bg-white py-3 fw-bold">
            <i class="bi bi-question-circle text-info me-2"></i>วิธีสร้าง Google App Password
          </div>
          <div class="card-body p-4 small text-secondary">
            <ol class="ps-3 mb-2">
              <li class="mb-2">
                เข้าบัญชี Google ที่ต้องการใช้ส่งเมล แล้วเปิดใช้งาน <strong>การยืนยันแบบ 2 ขั้นตอน (2-Step Verification)</strong>
              </li>
              <li class="mb-2">
                ไปที่{' '}
                <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">
                  myaccount.google.com/apppasswords
                </a>
              </li>
              <li class="mb-2">
                ตั้งชื่อแอป เช่น <code>NoteSaw</code> แล้วกด <strong>Create</strong>
              </li>
              <li>
                คัดลอกรหัสผ่าน <strong>16 หลัก</strong> มาวางในช่อง Google App Password แล้วกดบันทึก
              </li>
            </ol>
            <div class="alert alert-light border mb-0 py-2">
              <i class="bi bi-shield-lock me-1 text-primary"></i>
              รหัสผ่านจะไม่ถูกแสดงกลับมาในหน้าเว็บอีกหลังบันทึก และจะถูกเข้ารหัสก่อนจัดเก็บใน D1
            </div>
          </div>
        </div>
      </div>
    </div>
  </AdminLayout>
);

export const AdminMfaPage: FC<{
  appName: string;
  adminUser: UserRow;
  backupCodeCount: number;
  csrfToken: string;
  flash: FlashMessage | null;
}> = ({ appName, adminUser, backupCodeCount, csrfToken, flash }) => (
  <AdminLayout
    title="โปรไฟล์ & MFA ของฉัน"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="mfa"
    flash={flash}
  >
    <div class="mb-4">
      <h1 class="h4 fw-bold mb-1">โปรไฟล์และความปลอดภัยผู้ดูแลระบบ (MFA)</h1>
      <p class="text-muted small mb-0">
        จัดการรูปโปรไฟล์และการยืนยันตัวตน 2 ขั้นตอนสำหรับบัญชี <code>{adminUser.account_id}</code> (ใช้ร่วมกันทั้งหน้า Admin และหน้าผู้ใช้)
      </p>
    </div>
    <div class="d-flex flex-column gap-4">
      <AvatarUploadCard
        user={adminUser}
        avatarSrc={
          adminUser.avatar_r2_key
            ? `/manage-admin/avatar?v=${encodeURIComponent(adminUser.updated_at)}`
            : null
        }
        uploadAction="/manage-admin/avatar"
        deleteAction="/manage-admin/avatar/delete"
        csrfToken={csrfToken}
      />
      <MfaManageCard
        user={adminUser}
        backupCodeCount={backupCodeCount}
        csrfToken={csrfToken}
        basePath="/manage-admin/mfa"
      />
    </div>
  </AdminLayout>
);

export const AdminMfaSetupPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  qrDataUri: string;
  formattedSecret: string;
  flash: FlashMessage | null;
  error?: string;
}> = ({ appName, adminUser, csrfToken, qrDataUri, formattedSecret, flash, error }) => (
  <AdminLayout
    title="ตั้งค่า MFA"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="mfa"
    flash={flash}
  >
    <div class="mb-3">
      <a href="/manage-admin/mfa" class="text-decoration-none small text-muted">
        <i class="bi bi-arrow-left me-1"></i>กลับหน้าความปลอดภัย (MFA)
      </a>
    </div>
    <MfaSetupContent
      qrDataUri={qrDataUri}
      formattedSecret={formattedSecret}
      csrfToken={csrfToken}
      postAction="/manage-admin/mfa/setup"
      backUrl="/manage-admin/mfa"
      error={error}
    />
  </AdminLayout>
);

export const AdminMfaBackupCodesPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  plainCodes: string[];
  flash: FlashMessage | null;
}> = ({ appName, adminUser, csrfToken, plainCodes, flash }) => (
  <AdminLayout
    title="รหัสกู้คืนสำรอง MFA"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="mfa"
    flash={flash}
  >
    <MfaBackupCodesContent plainCodes={plainCodes} backUrl="/manage-admin/mfa" />
  </AdminLayout>
);

export const AdminLogsPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  logs: NotificationLogRow[];
  statusFilter: string;
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, adminUser, csrfToken, logs, statusFilter, flash, timeZone }) => (
  <AdminLayout
    title="ประวัติการส่งอีเมล"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="logs"
    flash={flash}
  >
    <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 mb-4">
      <div>
        <h1 class="h4 fw-bold mb-0">ประวัติการส่งอีเมลแจ้งเตือน</h1>
        <small class="text-muted">แสดงล่าสุด 100 รายการ</small>
      </div>
      <div class="d-flex gap-2">
        <a
          href="/manage-admin/logs"
          class={`btn btn-sm ${statusFilter === 'all' ? 'btn-dark' : 'btn-outline-secondary'}`}
        >
          ทั้งหมด
        </a>
        <a
          href="/manage-admin/logs?status=sent"
          class={`btn btn-sm ${statusFilter === 'sent' ? 'btn-success' : 'btn-outline-success'}`}
        >
          ส่งแล้ว
        </a>
        <a
          href="/manage-admin/logs?status=failed"
          class={`btn btn-sm ${statusFilter === 'failed' ? 'btn-danger' : 'btn-outline-danger'}`}
        >
          ล้มเหลว
        </a>
        <a
          href="/manage-admin/logs?status=skipped"
          class={`btn btn-sm ${statusFilter === 'skipped' ? 'btn-secondary' : 'btn-outline-secondary'}`}
        >
          ข้าม
        </a>
      </div>
    </div>

    <div class="card border-0 shadow-sm rounded-3">
      <div class="card-body p-0">
        {logs.length === 0 ? (
          <div class="p-4 text-center text-muted">ยังไม่มีประวัติการส่งอีเมล</div>
        ) : (
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>เวลาส่ง</th>
                  <th>Account ID</th>
                  <th>อีเมลปลายทาง</th>
                  <th>ประเภท</th>
                  <th>หัวข้ออีเมล</th>
                  <th>Provider</th>
                  <th>สถานะ</th>
                  <th>หมายเหตุ / Error</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td class="text-nowrap">{formatThaiDateTime(log.sent_at, timeZone)}</td>
                    <td><code>{log.account_id || '-'}</code></td>
                    <td>{log.recipient_email}</td>
                    <td>
                      {log.reminder_type === 'advance'
                        ? 'ล่วงหน้า'
                        : log.reminder_type === 'test'
                          ? 'ทดสอบ'
                          : 'ถึงกำหนด'}
                    </td>
                    <td>{log.subject}</td>
                    <td><span class="badge text-bg-light border text-dark">{log.provider}</span></td>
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
                        {log.status === 'sent' ? 'ส่งแล้ว' : log.status === 'failed' ? 'ล้มเหลว' : 'ข้าม'}
                      </span>
                    </td>
                    <td class="text-danger" style="max-width: 240px;">
                      {log.error_message || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  </AdminLayout>
);

export const AdminEventsPage: FC<{
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  events: AuditEventRow[];
  summary: { total24h: number; warnings24h: number; logins24h: number; adminActions24h: number };
  filters: { category: string; severity: string; q: string };
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, adminUser, csrfToken, events, summary, filters, flash, timeZone }) => (
  <AdminLayout
    title="Log & Event ระบบ"
    appName={appName}
    adminUser={adminUser}
    csrfToken={csrfToken}
    activeNav="events"
    flash={flash}
  >
    <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 mb-4">
      <div>
        <h1 class="h4 fw-bold mb-1">Log &amp; Security Events ระบบ</h1>
        <p class="text-muted small mb-0">
          บันทึกประวัติการเข้าสู่ระบบ, MFA, การจัดการของ Admin, พื้นที่ R2 และ Cron อัตโนมัติ (เก็บย้อนหลัง 90 วัน · ไม่บันทึกเนื้อหาโน้ตหรือรหัสผ่าน)
        </p>
      </div>
      <div class="d-flex flex-wrap gap-2">
        <a href="/manage-admin/events.csv" class="btn btn-outline-secondary btn-sm">
          <i class="bi bi-filetype-csv me-1"></i>Export CSV
        </a>
        <form
          method="post"
          action="/manage-admin/events/prune"
          class="mb-0"
          data-confirm="ยืนยันลบ Log เหตุการณ์ที่เก่ากว่า 30 วันทั้งหมด?"
        >
          <CsrfInput token={csrfToken} />
          <button type="submit" class="btn btn-outline-danger btn-sm">
            <i class="bi bi-trash me-1"></i>ล้าง Log เก่ากว่า 30 วัน
          </button>
        </form>
      </div>
    </div>

    {/* 24h KPI Summary */}
    <div class="row g-3 mb-4">
      <div class="col-6 col-md-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body py-3">
            <div class="text-muted small">Event ใน 24 ชม.</div>
            <div class="fs-4 fw-bold text-dark">{summary.total24h}</div>
          </div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body py-3">
            <div class="text-muted small">แจ้งเตือน / ผิดพลาด (24 ชม.)</div>
            <div class={`fs-4 fw-bold ${summary.warnings24h > 0 ? 'text-danger' : 'text-success'}`}>
              {summary.warnings24h}
            </div>
          </div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body py-3">
            <div class="text-muted small">Login สำเร็จ (24 ชม.)</div>
            <div class="fs-4 fw-bold text-primary">{summary.logins24h}</div>
          </div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="card border-0 shadow-sm rounded-3 h-100">
          <div class="card-body py-3">
            <div class="text-muted small">คำสั่ง Admin (24 ชม.)</div>
            <div class="fs-4 fw-bold text-info">{summary.adminActions24h}</div>
          </div>
        </div>
      </div>
    </div>

    {/* Filters */}
    <div class="card border-0 shadow-sm rounded-3 mb-4">
      <div class="card-body p-3">
        <form method="get" action="/manage-admin/events" class="row g-2 align-items-center">
          <div class="col-12 col-md-4">
            <input
              type="search"
              name="q"
              value={filters.q}
              class="form-control form-control-sm"
              placeholder="ค้นหา Account ID, Action, รายละเอียด หรือ IP..."
            />
          </div>
          <div class="col-6 col-md-3">
            <select name="category" class="form-select form-select-sm">
              <option value="all" selected={filters.category === 'all'}>ทุกหมวดหมู่</option>
              <option value="auth" selected={filters.category === 'auth'}>เข้าสู่ระบบ (auth)</option>
              <option value="mfa" selected={filters.category === 'mfa'}>MFA (mfa)</option>
              <option value="admin" selected={filters.category === 'admin'}>ผู้ดูแลระบบ (admin)</option>
              <option value="storage" selected={filters.category === 'storage'}>พื้นที่/ไฟล์ (storage)</option>
              <option value="system" selected={filters.category === 'system'}>ระบบ/Cron (system)</option>
            </select>
          </div>
          <div class="col-6 col-md-3">
            <select name="severity" class="form-select form-select-sm">
              <option value="all" selected={filters.severity === 'all'}>ทุกระดับความสำคัญ</option>
              <option value="info" selected={filters.severity === 'info'}>ปกติ (info)</option>
              <option value="warning" selected={filters.severity === 'warning'}>แจ้งเตือน (warning)</option>
              <option value="danger" selected={filters.severity === 'danger'}>สำคัญ/ผิดพลาด (danger)</option>
            </select>
          </div>
          <div class="col-12 col-md-2 d-flex gap-2">
            <button type="submit" class="btn btn-dark btn-sm flex-grow-1">กรอง</button>
            {(filters.q || filters.category !== 'all' || filters.severity !== 'all') && (
              <a href="/manage-admin/events" class="btn btn-outline-secondary btn-sm">ล้าง</a>
            )}
          </div>
        </form>
      </div>
    </div>

    {/* Events Table */}
    <div class="card border-0 shadow-sm rounded-3">
      <div class="card-header bg-white py-2 px-3 small text-muted">
        แสดงล่าสุด {events.length} รายการ (สูงสุด 150 รายการ)
      </div>
      <div class="card-body p-0">
        {events.length === 0 ? (
          <div class="p-4 text-center text-muted">ยังไม่มีบันทึกเหตุการณ์ตามเงื่อนไขที่เลือก</div>
        ) : (
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>เวลา</th>
                  <th>ระดับ</th>
                  <th>หมวด / Event</th>
                  <th>ผู้ทำรายการ</th>
                  <th>รายละเอียด</th>
                  <th>IP / อุปกรณ์</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => {
                  const sevClass =
                    ev.severity === 'danger'
                      ? 'text-bg-danger'
                      : ev.severity === 'warning'
                        ? 'text-bg-warning'
                        : 'text-bg-primary';
                  const sevLabel =
                    ev.severity === 'danger'
                      ? 'สำคัญ'
                      : ev.severity === 'warning'
                        ? 'เตือน'
                        : 'ปกติ';
                  return (
                    <tr key={ev.id}>
                      <td class="text-nowrap">{formatThaiDateTime(ev.created_at, timeZone)}</td>
                      <td>
                        <span class={`badge ${sevClass}`}>{sevLabel}</span>
                      </td>
                      <td class="text-nowrap">
                        <span class="badge text-bg-light border text-dark me-1">
                          {auditCategoryLabelThai(ev.category)}
                        </span>
                        <code class="small">{ev.action}</code>
                      </td>
                      <td class="text-nowrap">
                        <code>{ev.actor_account_id || '-'}</code>
                        {ev.target_account_id && (
                          <span class="text-muted">
                            {' '}→ <code>{ev.target_account_id}</code>
                          </span>
                        )}
                      </td>
                      <td style="max-width: 300px;">{ev.detail || '-'}</td>
                      <td class="text-muted" style="max-width: 180px;">
                        <div class="text-nowrap"><code>{ev.ip_address || '-'}</code></div>
                        {ev.user_agent && (
                          <div class="text-truncate" style="font-size: 0.72rem;" title={ev.user_agent}>
                            {ev.user_agent}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  </AdminLayout>
);
