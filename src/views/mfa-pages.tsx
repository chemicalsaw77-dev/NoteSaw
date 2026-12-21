import type { FC } from 'hono/jsx';
import { CsrfInput, FlashAlert } from './components';
import { BaseHtml } from './layout';
import type { FlashMessage, UserRow } from '../types';

export const MfaVerifyLoginPage: FC<{
  appName: string;
  scope: 'user' | 'admin';
  accountId: string;
  csrfToken: string;
  flash: FlashMessage | null;
  error?: string;
}> = ({ appName, scope, accountId, csrfToken, flash, error }) => {
  const isAdmin = scope === 'admin';
  const postAction = isAdmin ? '/manage-admin/login/mfa' : '/login/mfa';
  const backLoginUrl = isAdmin ? '/manage-admin/login' : '/login';

  return (
    <BaseHtml
      title="ยืนยันตัวตน 2 ขั้นตอน (MFA)"
      appName={appName}
      bodyClass={isAdmin ? 'bg-dark' : ''}
    >
      <div class="container py-5">
        <div class="row justify-content-center align-items-center" style="min-height: 82vh;">
          <div class="col-12 col-sm-10 col-md-7 col-lg-5 col-xl-4">
            <div class={`text-center mb-4 ${isAdmin ? 'text-white' : ''}`}>
              <div
                class={`d-inline-flex align-items-center justify-content-center rounded-4 mb-2 ${
                  isAdmin ? 'bg-warning text-dark' : 'bg-primary text-white'
                }`}
                style="width: 60px; height: 60px;"
              >
                <i class="bi bi-shield-lock-fill fs-2"></i>
              </div>
              <h1 class="h4 fw-bold mb-1">ยืนยันตัวตน 2 ขั้นตอน (MFA)</h1>
              <p class={`small mb-0 ${isAdmin ? 'text-secondary' : 'text-muted'}`}>
                บัญชี: <code>{accountId}</code>
              </p>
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

                <form method="post" action={postAction}>
                  <CsrfInput token={csrfToken} />

                  <div class="mb-3">
                    <label for="mfa_code" class="form-label fw-semibold">
                      รหัส 6 หลักจากแอป Authenticator
                    </label>
                    <input
                      type="text"
                      class="form-control form-control-lg text-center fw-bold"
                      style="letter-spacing: 0.2em;"
                      id="mfa_code"
                      name="mfa_code"
                      placeholder="000000"
                      autocomplete="one-time-code"
                      maxlength={16}
                      required
                      autofocus
                    />
                    <div class="form-text">
                      เปิดแอป Google Authenticator / Microsoft Authenticator / iPhone Passwords แล้วกรอกรหัส 6 หลัก
                      (หรือกรอก <strong>รหัสกู้คืนสำรอง</strong> เช่น <code>ABCD-EFGH</code> หากไม่มีมือถือ)
                    </div>
                  </div>

                  <button
                    type="submit"
                    class={`btn ${isAdmin ? 'btn-dark' : 'btn-primary'} w-100 fw-semibold py-2`}
                  >
                    <i class="bi bi-shield-check me-1"></i>ยืนยันและเข้าสู่ระบบ
                  </button>
                </form>

                <div class="text-center mt-3">
                  <a href={backLoginUrl} class="small text-muted text-decoration-none">
                    <i class="bi bi-arrow-left me-1"></i>กลับหน้าเข้าสู่ระบบ
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </BaseHtml>
  );
};

export const MfaManageCard: FC<{
  user: UserRow;
  backupCodeCount: number;
  csrfToken: string;
  basePath: '/profile/mfa' | '/manage-admin/mfa';
}> = ({ user, backupCodeCount, csrfToken, basePath }) => (
  <div class="card border-0 shadow-sm rounded-3">
    <div class="card-header bg-white py-3 fw-semibold d-flex justify-content-between align-items-center">
      <span>
        <i class="bi bi-shield-lock-fill text-primary me-2"></i>การยืนยันตัวตน 2 ขั้นตอน (MFA / Authenticator)
      </span>
      {user.totp_enabled === 1 ? (
        <span class="badge text-bg-success">
          <i class="bi bi-check-circle-fill me-1"></i>เปิดใช้งานแล้ว
        </span>
      ) : (
        <span class="badge text-bg-secondary">ยังไม่เปิดใช้งาน</span>
      )}
    </div>
    <div class="card-body">
      {user.totp_enabled !== 1 ? (
        <div>
          <p class="small text-muted mb-3">
            เพิ่มความปลอดภัยอีกชั้นให้บัญชีของคุณด้วยรหัส 6 หลักจากแอป <strong>Google Authenticator</strong>,{' '}
            <strong>Microsoft Authenticator</strong> หรือ <strong>iPhone/iPad Passwords</strong> พร้อมรหัสกู้คืนสำรอง 8 ชุด
          </p>
          <a href={`${basePath}/setup`} class="btn btn-primary">
            <i class="bi bi-qr-code-scan me-1"></i>ตั้งค่าเปิดใช้งาน MFA
          </a>
        </div>
      ) : (
        <div class="row g-4">
          <div class="col-12 col-md-6">
            <div class="p-3 bg-light rounded-3 border h-100">
              <div class="fw-semibold mb-1">
                <i class="bi bi-key-fill text-warning me-1"></i>รหัสกู้คืนสำรอง (Backup Codes)
              </div>
              <p class="small text-muted mb-3">
                คงเหลือ <strong>{backupCodeCount} ชุด</strong> (ใช้ได้ครั้งเดียวต่อชุด กรณีไม่มีมือถือหรือเปลี่ยนเครื่องใหม่)
              </p>
              <form
                method="post"
                action={`${basePath}/regenerate-codes`}
                data-confirm="ยืนยันสร้างรหัสกู้คืนสำรองชุดใหม่ 8 ชุด? (รหัสสำรองชุดเก่าจะถูกยกเลิกทั้งหมด)"
              >
                <CsrfInput token={csrfToken} />
                <div class="mb-2">
                  <label class="form-label small fw-medium">ยืนยันรหัสผ่านปัจจุบัน</label>
                  <input type="password" name="current_password" class="form-control form-control-sm" required />
                </div>
                <button type="submit" class="btn btn-outline-primary btn-sm">
                  <i class="bi bi-arrow-repeat me-1"></i>สร้างรหัสกู้คืนชุดใหม่ (8 ชุด)
                </button>
              </form>
            </div>
          </div>

          <div class="col-12 col-md-6">
            <div class="p-3 bg-danger bg-opacity-10 rounded-3 border border-danger-subtle h-100">
              <div class="fw-semibold text-danger mb-1">
                <i class="bi bi-shield-x me-1"></i>ปิดใช้งาน MFA
              </div>
              <p class="small text-muted mb-3">
                ต้องกรอกรหัสผ่านปัจจุบันและรหัส 6 หลัก (หรือรหัสกู้คืน) เพื่อยืนยันการปิด MFA
              </p>
              <form
                method="post"
                action={`${basePath}/disable`}
                data-confirm="ยืนยันปิดการยืนยันตัวตน 2 ขั้นตอน (MFA) สำหรับบัญชีนี้?"
              >
                <CsrfInput token={csrfToken} />
                <div class="mb-2">
                  <label class="form-label small fw-medium">รหัสผ่านปัจจุบัน</label>
                  <input type="password" name="current_password" class="form-control form-control-sm" required />
                </div>
                <div class="mb-2">
                  <label class="form-label small fw-medium">รหัส 6 หลักจาก Authenticator (หรือรหัสกู้คืน)</label>
                  <input
                    type="text"
                    name="mfa_code"
                    class="form-control form-control-sm"
                    placeholder="000000 หรือ ABCD-EFGH"
                    required
                  />
                </div>
                <button type="submit" class="btn btn-outline-danger btn-sm">
                  <i class="bi bi-shield-slash me-1"></i>ยืนยันปิดใช้งาน MFA
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  </div>
);

export const MfaSetupContent: FC<{
  qrDataUri: string;
  formattedSecret: string;
  csrfToken: string;
  postAction: string;
  backUrl: string;
  error?: string;
}> = ({ qrDataUri, formattedSecret, csrfToken, postAction, backUrl, error }) => (
  <div class="card border-0 shadow-sm rounded-3" style="max-width: 720px;">
    <div class="card-header bg-white py-3 fw-bold">
      <i class="bi bi-qr-code-scan text-primary me-2"></i>ตั้งค่าแอป Authenticator (MFA)
    </div>
    <div class="card-body p-4">
      {error && (
        <div class="alert alert-danger py-2 small d-flex align-items-center gap-2">
          <i class="bi bi-exclamation-triangle-fill"></i>
          <span>{error}</span>
        </div>
      )}

      <div class="row g-4 align-items-center mb-4">
        <div class="col-12 col-sm-auto text-center">
          <div class="p-2 bg-white border rounded-3 d-inline-block shadow-sm">
            <img src={qrDataUri} alt="QR Code สำหรับตั้งค่า Authenticator" width="220" height="220" />
          </div>
        </div>
        <div class="col-12 col-sm">
          <h2 class="h6 fw-bold mb-2">ขั้นตอนที่ 1: สแกน QR Code</h2>
          <ol class="small text-secondary ps-3 mb-3">
            <li class="mb-1">
              เปิดแอป <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong> หรือ{' '}
              <strong>iPhone Passwords</strong>
            </li>
            <li class="mb-1">เลือกเพิ่มบัญชีใหม่ (+) → <strong>สแกน QR Code</strong> ด้านซ้าย</li>
            <li>หากไม่สะดวกสแกน สามารถพิมพ์คีย์ด้านล่างด้วยตัวเอง (แบบ Time-based / TOTP):</li>
          </ol>
          <div class="p-2 bg-light border rounded font-monospace small user-select-all text-break">
            {formattedSecret}
          </div>
        </div>
      </div>

      <hr class="my-3" />
      <h2 class="h6 fw-bold mb-2">ขั้นตอนที่ 2: กรอกรหัส 6 หลักเพื่อยืนยัน</h2>
      <form method="post" action={postAction}>
        <CsrfInput token={csrfToken} />
        <div class="row g-2 align-items-end">
          <div class="col-12 col-sm-6">
            <label for="totp_code" class="form-label small fw-medium">รหัส 6 หลักที่แสดงในแอป</label>
            <input
              type="text"
              class="form-control form-control-lg text-center fw-bold"
              style="letter-spacing: 0.25em;"
              id="totp_code"
              name="totp_code"
              placeholder="000000"
              inputmode="numeric"
              pattern="[0-9]{6}"
              maxlength={6}
              required
              autofocus
            />
          </div>
          <div class="col-12 col-sm-6 d-flex gap-2">
            <button type="submit" class="btn btn-primary btn-lg flex-grow-1 fs-6 fw-semibold">
              <i class="bi bi-shield-check me-1"></i>เปิดใช้งาน MFA
            </button>
            <a href={backUrl} class="btn btn-outline-secondary btn-lg fs-6">
              ยกเลิก
            </a>
          </div>
        </div>
      </form>
    </div>
  </div>
);

export const MfaBackupCodesContent: FC<{
  plainCodes: string[];
  backUrl: string;
}> = ({ plainCodes, backUrl }) => (
  <div class="card border-0 shadow-sm rounded-3" style="max-width: 680px;">
    <div class="card-header bg-success text-white py-3 fw-bold">
      <i class="bi bi-shield-fill-check me-2"></i>เก็บรหัสกู้คืนสำรอง (Backup Recovery Codes)
    </div>
    <div class="card-body p-4">
      <div class="alert alert-warning small">
        <i class="bi bi-exclamation-triangle-fill me-1"></i>
        <strong>สำคัญมาก:</strong> รหัสสำรองทั้ง 8 ชุดนี้จะแสดงให้เห็น<strong>เพียงครั้งเดียวเท่านั้น</strong>{' '}
        กรุณาจดบันทึกหรือเก็บไว้ในที่ปลอดภัย ใช้สำหรับเข้าสู่ระบบกรณีเปลี่ยนมือถือหรือเข้าแอป Authenticator ไม่ได้ (แต่ละชุดใช้ได้ 1 ครั้ง)
      </div>

      <div class="row row-cols-2 g-2 mb-4">
        {plainCodes.map((code) => (
          <div key={code} class="col">
            <div class="p-2 bg-light border rounded text-center font-monospace fw-bold fs-6 user-select-all">
              {code}
            </div>
          </div>
        ))}
      </div>

      <div class="d-flex flex-wrap gap-2">
        <a href={backUrl} class="btn btn-primary fw-semibold">
          <i class="bi bi-check2 me-1"></i>ฉันบันทึกรหัสไว้เรียบร้อยแล้ว
        </a>
      </div>
    </div>
  </div>
);
