import type { FC } from 'hono/jsx';
import { advanceLabelThai, formatThaiDateTime, getReminderBucket, repeatLabelThai } from '../lib/dates';
import { formatFileSize } from '../lib/r2';
import type { FlashMessage, NoteRow, UserRow } from '../types';

export const COLOR_PRESETS = [
  { hex: '#0d6efd', label: 'น้ำเงิน' },
  { hex: '#198754', label: 'เขียว' },
  { hex: '#dc3545', label: 'แดง' },
  { hex: '#fd7e14', label: 'ส้ม' },
  { hex: '#ffc107', label: 'เหลือง' },
  { hex: '#6f42c1', label: 'ม่วง' },
  { hex: '#20c997', label: 'เขียวมิ้นต์' },
  { hex: '#6c757d', label: 'เทา' },
] as const;

export const CsrfInput: FC<{ token: string }> = ({ token }) => (
  <input type="hidden" name="_csrf" value={token} />
);

export const FlashAlert: FC<{ flash: FlashMessage | null }> = ({ flash }) => {
  if (!flash) return null;
  const iconMap: Record<FlashMessage['type'], string> = {
    success: 'bi-check-circle-fill',
    danger: 'bi-exclamation-triangle-fill',
    warning: 'bi-exclamation-circle-fill',
    info: 'bi-info-circle-fill',
  };
  return (
    <div class={`alert alert-${flash.type} alert-dismissible fade show d-flex align-items-center gap-2 shadow-sm`} role="alert">
      <i class={`bi ${iconMap[flash.type]}`}></i>
      <div class="flex-grow-1">{flash.message}</div>
      <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="ปิด"></button>
    </div>
  );
};

export const ReminderBadges: FC<{
  note: Pick<
    NoteRow,
    'reminder_enabled' | 'reminder_at' | 'reminder_completed' | 'reminder_repeat' | 'reminder_advance_hours'
  >;
  timeZone?: string;
}> = ({ note, timeZone = 'Asia/Bangkok' }) => {
  if (!note.reminder_enabled || !note.reminder_at) return null;

  const bucket = getReminderBucket(note, new Date(), timeZone);
  const formatted = formatThaiDateTime(note.reminder_at, timeZone);

  let badgeClass = 'text-bg-secondary';
  let statusText = formatted;
  let icon = 'bi-bell-fill';

  if (bucket === 'done') {
    badgeClass = 'text-bg-success';
    icon = 'bi-check-circle-fill';
    statusText = `เสร็จแล้ว (${formatted})`;
  } else if (bucket === 'overdue') {
    badgeClass = 'text-bg-danger';
    icon = 'bi-alarm-fill';
    statusText = `เลยกำหนด: ${formatted}`;
  } else if (bucket === 'today') {
    badgeClass = 'text-bg-warning';
    icon = 'bi-bell-fill';
    statusText = `วันนี้: ${formatted}`;
  } else if (bucket === 'upcoming7') {
    badgeClass = 'text-bg-primary';
    icon = 'bi-calendar-event';
  } else {
    badgeClass = 'text-bg-light border text-dark';
    icon = 'bi-calendar';
  }

  return (
    <div class="d-flex flex-wrap gap-1 align-items-center">
      <span class={`badge ${badgeClass} fw-normal`}>
        <i class={`bi ${icon} me-1`}></i>
        {statusText}
      </span>
      {note.reminder_advance_hours > 0 && !note.reminder_completed && (
        <span class="badge text-bg-info bg-opacity-25 text-dark fw-normal">
          {advanceLabelThai(note.reminder_advance_hours)}
        </span>
      )}
      {note.reminder_repeat !== 'none' && (
        <span class="badge text-bg-secondary bg-opacity-25 text-dark fw-normal">
          <i class="bi bi-arrow-repeat me-1"></i>
          {repeatLabelThai(note.reminder_repeat)}
        </span>
      )}
    </div>
  );
};

export const AvatarCircle: FC<{
  src: string | null;
  name: string;
  size?: number;
}> = ({ src, name, size = 32 }) => {
  const initial = (name.trim().charAt(0) || 'U').toUpperCase();
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        class="ns-avatar"
        style={`width: ${size}px; height: ${size}px;`}
      />
    );
  }
  return (
    <span
      class="ns-avatar-fallback"
      style={`width: ${size}px; height: ${size}px; font-size: ${Math.max(12, Math.round(size * 0.42))}px;`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
};

export const AvatarUploadCard: FC<{
  user: UserRow;
  avatarSrc: string | null;
  uploadAction: string;
  deleteAction: string;
  csrfToken: string;
}> = ({ user, avatarSrc, uploadAction, deleteAction, csrfToken }) => (
  <div class="card border-0 shadow-sm rounded-3">
    <div class="card-header bg-white py-3 fw-semibold d-flex justify-content-between align-items-center">
      <span>
        <i class="bi bi-person-circle text-primary me-2"></i>รูปโปรไฟล์
      </span>
      {user.avatar_r2_key && user.avatar_size > 0 && (
        <span class="badge text-bg-light border text-dark fw-normal">
          ขนาดไฟล์: {formatFileSize(user.avatar_size)}
        </span>
      )}
    </div>
    <div class="card-body">
      <div class="d-flex flex-column flex-sm-row align-items-center gap-4">
        <div class="text-center flex-shrink-0">
          {avatarSrc ? (
            <img
              id="avatarPreviewImg"
              src={avatarSrc}
              alt={user.full_name}
              width={96}
              height={96}
              class="ns-avatar shadow-sm"
              style="width: 96px; height: 96px;"
            />
          ) : (
            <>
              <img
                id="avatarPreviewImg"
                src=""
                alt={user.full_name}
                width={96}
                height={96}
                class="ns-avatar shadow-sm d-none"
                style="width: 96px; height: 96px;"
              />
              <div class="mt-1">
                <AvatarCircle src={null} name={user.full_name} size={96} />
              </div>
            </>
          )}
        </div>

        <div class="flex-grow-1 w-100">
          <form method="post" action={uploadAction} enctype="multipart/form-data">
            <CsrfInput token={csrfToken} />
            <div class="mb-2">
              <label for="avatar_file" class="form-label fw-medium small">
                เลือกรูปโปรไฟล์ใหม่ (ระบบจะย่อเป็น 192×192px และบีบอัด WebP อัตโนมัติให้เล็กที่สุด)
              </label>
              <input
                type="file"
                class="form-control form-control-sm"
                id="avatar_file"
                name="avatar"
                accept="image/jpeg,image/png,image/webp,image/gif"
                data-avatar-compress="1"
                data-avatar-status="avatarCompressStatus"
                data-avatar-preview="avatarPreviewImg"
                required
              />
              <div id="avatarCompressStatus" class="form-text">
                รองรับ JPG, PNG, WebP, GIF — บีบอัดอัตโนมัติเหลือ ~5–25 KB เพื่อประหยัดพื้นที่ D1 ฟรี 100%
              </div>
            </div>
            <div class="d-flex flex-wrap gap-2 mt-3">
              <button type="submit" class="btn btn-primary btn-sm">
                <i class="bi bi-upload me-1"></i>บันทึกรูปโปรไฟล์
              </button>
            </div>
          </form>

          {user.avatar_r2_key && (
            <form
              method="post"
              action={deleteAction}
              class="mt-2"
              data-confirm="ยืนยันลบรูปโปรไฟล์นี้?"
            >
              <CsrfInput token={csrfToken} />
              <button type="submit" class="btn btn-outline-danger btn-sm">
                <i class="bi bi-trash me-1"></i>ลบรูปโปรไฟล์
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  </div>
);
