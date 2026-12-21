import type { FC } from 'hono/jsx';
import {
  advanceLabelThai,
  formatThaiDateTime,
  repeatLabelThai,
  utcIsoToLocalParts,
} from '../lib/dates';
import { formatFileSize, isImageContentType, MAX_ATTACHMENTS_PER_NOTE } from '../lib/r2';
import { COLOR_PRESETS, CsrfInput, ReminderBadges } from './components';
import { UserLayout } from './layout';
import type {
  AttachmentRow,
  CategoryRow,
  FlashMessage,
  NoteWithDetails,
  UserRow,
} from '../types';

export const DashboardPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  stats: { totalNotes: number; pinnedCount: number; dueTodayOrOverdue: number; upcoming7Count: number };
  overdueNotes: NoteWithDetails[];
  todayNotes: NoteWithDetails[];
  upcoming7Notes: NoteWithDetails[];
  pinnedNotes: NoteWithDetails[];
  flash: FlashMessage | null;
  timeZone: string;
}> = ({
  appName,
  user,
  csrfToken,
  categories,
  stats,
  overdueNotes,
  todayNotes,
  upcoming7Notes,
  pinnedNotes,
  flash,
  timeZone,
}) => {
  const renderReminderList = (items: NoteWithDetails[], emptyText: string) => {
    if (items.length === 0) {
      return <div class="p-3 text-muted small">{emptyText}</div>;
    }
    return (
      <div class="list-group list-group-flush">
        {items.map((note) => (
          <div key={note.id} class="list-group-item py-3">
            <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2">
              <div class="min-w-0">
                <a href={`/notes/${note.id}`} class="fw-semibold text-decoration-none text-dark d-block text-truncate">
                  {note.is_pinned === 1 && <i class="bi bi-pin-angle-fill text-warning me-1"></i>}
                  {note.title}
                </a>
                <div class="mt-1">
                  <ReminderBadges note={note} timeZone={timeZone} />
                </div>
              </div>
              <div class="d-flex gap-2 flex-shrink-0">
                <a href={`/notes/${note.id}`} class="btn btn-outline-secondary btn-sm">
                  เปิดดู
                </a>
                <form method="post" action={`/notes/${note.id}/toggle-reminder-done`}>
                  <CsrfInput token={csrfToken} />
                  <input type="hidden" name="redirect_to" value="/" />
                  <button type="submit" class="btn btn-success btn-sm">
                    <i class="bi bi-check2 me-1"></i>เสร็จแล้ว
                  </button>
                </form>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <UserLayout
      title="แดชบอร์ด"
      appName={appName}
      user={user}
      csrfToken={csrfToken}
      activeNav="dashboard"
      categories={categories}
      flash={flash}
    >
      <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 mb-4">
        <div>
          <h1 class="h4 fw-bold mb-1">สวัสดีคุณ {user.full_name}</h1>
          <p class="text-muted small mb-0">สรุปโน้ตและการแจ้งเตือนส่วนตัวของคุณ</p>
        </div>
        <a href="/notes/new" class="btn btn-primary">
          <i class="bi bi-plus-lg me-1"></i>สร้างโน้ตใหม่
        </a>
      </div>

      {!user.email.trim() && (
        <div class="alert alert-warning d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 shadow-sm">
          <div>
            <i class="bi bi-envelope-exclamation-fill me-2"></i>
            <strong>ยังไม่ได้ตั้งค่าอีเมลรับแจ้งเตือน:</strong> กรุณาระบุอีเมลในหน้าโปรไฟล์เพื่อให้ระบบส่งแจ้งเตือนเมื่อโน้ตถึงกำหนด
          </div>
          <a href="/profile" class="btn btn-warning btn-sm flex-shrink-0 fw-semibold">
            ไปตั้งค่าอีเมล
          </a>
        </div>
      )}

      {/* Summary Stats */}
      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card border-0 shadow-sm rounded-3 h-100">
            <div class="card-body">
              <div class="text-muted small">โน้ตที่ใช้งานอยู่</div>
              <div class="fs-3 fw-bold text-primary">{stats.totalNotes}</div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card border-0 shadow-sm rounded-3 h-100">
            <div class="card-body">
              <div class="text-muted small">เลยกำหนด / วันนี้</div>
              <div class={`fs-3 fw-bold ${stats.dueTodayOrOverdue > 0 ? 'text-danger' : 'text-success'}`}>
                {stats.dueTodayOrOverdue}
              </div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card border-0 shadow-sm rounded-3 h-100">
            <div class="card-body">
              <div class="text-muted small">ใกล้ถึงใน 7 วัน</div>
              <div class="fs-3 fw-bold text-info">{stats.upcoming7Count}</div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card border-0 shadow-sm rounded-3 h-100">
            <div class="card-body">
              <div class="text-muted small">ปักหมุดสำคัญ</div>
              <div class="fs-3 fw-bold text-warning">{stats.pinnedCount}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="row g-4">
        <div class="col-12 col-xl-7">
          {overdueNotes.length > 0 && (
            <div class="card border-0 shadow-sm rounded-3 mb-4 border-start border-4 border-danger">
              <div class="card-header bg-white py-3 fw-semibold text-danger d-flex align-items-center justify-content-between">
                <span>
                  <i class="bi bi-alarm-fill me-2"></i>เลยกำหนดแล้ว ({overdueNotes.length})
                </span>
              </div>
              {renderReminderList(overdueNotes, '')}
            </div>
          )}

          <div class="card border-0 shadow-sm rounded-3 mb-4">
            <div class="card-header bg-white py-3 fw-semibold d-flex align-items-center justify-content-between">
              <span>
                <i class="bi bi-calendar-check text-warning me-2"></i>แจ้งเตือนวันนี้ ({todayNotes.length})
              </span>
            </div>
            {renderReminderList(todayNotes, 'ไม่มีรายการแจ้งเตือนสำหรับวันนี้')}
          </div>

          <div class="card border-0 shadow-sm rounded-3">
            <div class="card-header bg-white py-3 fw-semibold d-flex align-items-center justify-content-between">
              <span>
                <i class="bi bi-calendar-week text-primary me-2"></i>ใกล้ถึงกำหนดใน 7 วันข้างหน้า ({upcoming7Notes.length})
              </span>
              <a href="/notes?view=reminders" class="small text-decoration-none">ดูทั้งหมด</a>
            </div>
            {renderReminderList(upcoming7Notes, 'ไม่มีรายการแจ้งเตือนในช่วง 7 วันข้างหน้า')}
          </div>
        </div>

        <div class="col-12 col-xl-5">
          <div class="card border-0 shadow-sm rounded-3">
            <div class="card-header bg-white py-3 fw-semibold d-flex align-items-center justify-content-between">
              <span>
                <i class="bi bi-pin-angle-fill text-warning me-2"></i>โน้ตที่ปักหมุดไว้
              </span>
              <a href="/notes" class="small text-decoration-none">ไปหน้าโน้ตทั้งหมด</a>
            </div>
            <div class="card-body">
              {pinnedNotes.length === 0 ? (
                <div class="text-muted small">
                  ยังไม่มีโน้ตที่ปักหมุด คุณสามารถกดปักหมุดโน้ตสำคัญเพื่อเข้าถึงได้เร็วจากหน้านี้
                </div>
              ) : (
                <div class="d-flex flex-column gap-3">
                  {pinnedNotes.map((note) => {
                    const accent = note.color_tag || note.category_color || '#0d6efd';
                    return (
                      <a
                        key={note.id}
                        href={`/notes/${note.id}`}
                        class="text-decoration-none text-dark card note-card"
                        style={`border-top-color: ${accent};`}
                      >
                        <div class="card-body p-3">
                          <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                            <h3 class="h6 fw-bold mb-0">{note.title}</h3>
                            {note.category_name && (
                              <span
                                class="badge rounded-pill fw-normal flex-shrink-0"
                                style={`background-color: ${note.category_color || '#6c757d'};`}
                              >
                                {note.category_name}
                              </span>
                            )}
                          </div>
                          {note.content && <p class="text-muted small note-excerpt mb-2">{note.content}</p>}
                          <ReminderBadges note={note} timeZone={timeZone} />
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </UserLayout>
  );
};

export const NotesListPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  notes: NoteWithDetails[];
  filters: {
    q: string;
    category: string;
    view: 'all' | 'pinned' | 'reminders' | 'archived';
  };
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, user, csrfToken, categories, notes, filters, flash, timeZone }) => {
  const headingMap = {
    all: 'โน้ตทั้งหมดของฉัน',
    pinned: 'โน้ตที่ปักหมุดไว้',
    reminders: 'โน้ตที่มีการแจ้งเตือน',
    archived: 'คลังเก็บโน้ต (Archive)',
  };

  const activeNav =
    filters.view === 'pinned'
      ? 'pinned'
      : filters.view === 'reminders'
        ? 'reminders'
        : filters.view === 'archived'
          ? 'archived'
          : 'notes';

  return (
    <UserLayout
      title={headingMap[filters.view]}
      appName={appName}
      user={user}
      csrfToken={csrfToken}
      activeNav={activeNav}
      categories={categories}
      activeCategoryId={filters.category || undefined}
      flash={flash}
    >
      <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 mb-3">
        <div>
          <h1 class="h4 fw-bold mb-0">{headingMap[filters.view]}</h1>
          <small class="text-muted">พบทั้งหมด {notes.length} รายการ</small>
        </div>
        <a href="/notes/new" class="btn btn-primary">
          <i class="bi bi-plus-lg me-1"></i>สร้างโน้ตใหม่
        </a>
      </div>

      {/* Search & Filter Form */}
      <div class="card border-0 shadow-sm rounded-3 mb-4">
        <div class="card-body p-3">
          <form method="get" action="/notes" class="row g-2 align-items-center">
            <input type="hidden" name="view" value={filters.view} />
            <div class="col-12 col-md-6">
              <div class="input-group">
                <span class="input-group-text bg-white">
                  <i class="bi bi-search text-muted"></i>
                </span>
                <input
                  type="search"
                  class="form-control"
                  name="q"
                  value={filters.q}
                  placeholder="ค้นหาหัวข้อหรือเนื้อหาโน้ต..."
                />
              </div>
            </div>
            <div class="col-12 col-sm-7 col-md-4">
              <select name="category" class="form-select">
                <option value="">ทุกหมวดหมู่</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id} selected={filters.category === cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div class="col-12 col-sm-5 col-md-2 d-flex gap-2">
              <button type="submit" class="btn btn-primary flex-grow-1">
                ค้นหา
              </button>
              {(filters.q || filters.category) && (
                <a href={`/notes${filters.view !== 'all' ? `?view=${filters.view}` : ''}`} class="btn btn-outline-secondary">
                  ล้าง
                </a>
              )}
            </div>
          </form>
        </div>
      </div>

      {notes.length === 0 ? (
        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-body py-5 text-center">
            <i class="bi bi-journal-x fs-1 text-muted d-block mb-2"></i>
            <h2 class="h6 fw-semibold">ไม่พบโน้ตในหมวดนี้</h2>
            <p class="text-muted small mb-3">เริ่มต้นบันทึกความจำและตั้งวันแจ้งเตือนทางอีเมลได้เลย</p>
            <a href="/notes/new" class="btn btn-primary btn-sm">
              <i class="bi bi-plus-lg me-1"></i>สร้างโน้ตแรกของคุณ
            </a>
          </div>
        </div>
      ) : (
        <div class="row row-cols-1 row-cols-md-2 row-cols-xl-3 g-3">
          {notes.map((note) => {
            const accent = note.color_tag || note.category_color || '#0d6efd';
            return (
              <div key={note.id} class="col">
                <div class="card note-card h-100 shadow-sm bg-white" style={`border-top-color: ${accent};`}>
                  <div class="card-body d-flex flex-column">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                      <a href={`/notes/${note.id}`} class="text-decoration-none text-dark flex-grow-1 min-w-0">
                        <h2 class="h6 fw-bold mb-0 text-break">
                          {note.is_pinned === 1 && (
                            <i class="bi bi-pin-angle-fill text-warning me-1" title="ปักหมุด"></i>
                          )}
                          {note.title}
                        </h2>
                      </a>
                      {note.category_name && (
                        <span
                          class="badge rounded-pill fw-normal flex-shrink-0"
                          style={`background-color: ${note.category_color || '#6c757d'};`}
                        >
                          {note.category_name}
                        </span>
                      )}
                    </div>

                    {note.content ? (
                      <p class="text-secondary small note-excerpt flex-grow-1 mb-3">{note.content}</p>
                    ) : (
                      <p class="text-muted fst-italic small flex-grow-1 mb-3">(ไม่มีรายละเอียดเพิ่มเติม)</p>
                    )}

                    <div class="mb-2">
                      <ReminderBadges note={note} timeZone={timeZone} />
                    </div>

                    <div class="d-flex justify-content-between align-items-center pt-2 border-top small text-muted">
                      <div class="d-flex align-items-center gap-2">
                        <span>{formatThaiDateTime(note.updated_at, timeZone)}</span>
                        {note.attachment_count > 0 && (
                          <span class="badge text-bg-light border text-dark">
                            <i class="bi bi-paperclip"></i> {note.attachment_count}
                          </span>
                        )}
                      </div>
                      <div class="d-flex gap-1">
                        <a href={`/notes/${note.id}`} class="btn btn-outline-primary btn-sm py-0 px-2">
                          ดู
                        </a>
                        <a href={`/notes/${note.id}/edit`} class="btn btn-outline-secondary btn-sm py-0 px-2">
                          แก้ไข
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </UserLayout>
  );
};

export const NoteDetailPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  note: NoteWithDetails;
  attachments: AttachmentRow[];
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, user, csrfToken, categories, note, attachments, flash, timeZone }) => {
  const accent = note.color_tag || note.category_color || '#0d6efd';

  return (
    <UserLayout
      title={note.title}
      appName={appName}
      user={user}
      csrfToken={csrfToken}
      activeNav={note.is_archived ? 'archived' : 'notes'}
      categories={categories}
      flash={flash}
    >
      <div class="mb-3">
        <a href={note.is_archived ? '/notes?view=archived' : '/notes'} class="text-decoration-none small text-muted">
          <i class="bi bi-arrow-left me-1"></i>กลับหน้ารายการโน้ต
        </a>
      </div>

      <div class="card border-0 shadow-sm rounded-3 mb-4" style={`border-top: 5px solid ${accent};`}>
        <div class="card-body p-4">
          <div class="d-flex flex-column flex-md-row justify-content-between align-items-md-start gap-3 mb-3">
            <div>
              <div class="d-flex flex-wrap align-items-center gap-2 mb-2">
                {note.is_pinned === 1 && (
                  <span class="badge text-bg-warning">
                    <i class="bi bi-pin-angle-fill me-1"></i>ปักหมุด
                  </span>
                )}
                {note.is_archived === 1 && (
                  <span class="badge text-bg-secondary">
                    <i class="bi bi-archive-fill me-1"></i>อยู่ในคลังเก็บ
                  </span>
                )}
                {note.category_name && (
                  <span class="badge rounded-pill" style={`background-color: ${note.category_color || '#6c757d'};`}>
                    {note.category_name}
                  </span>
                )}
              </div>
              <h1 class="h3 fw-bold mb-1">{note.title}</h1>
              <div class="small text-muted">
                สร้างเมื่อ: {formatThaiDateTime(note.created_at, timeZone)} · แก้ไขล่าสุด:{' '}
                {formatThaiDateTime(note.updated_at, timeZone)}
              </div>
            </div>

            <div class="d-flex flex-wrap gap-2">
              <a href={`/notes/${note.id}/edit`} class="btn btn-primary btn-sm">
                <i class="bi bi-pencil me-1"></i>แก้ไข
              </a>
              <form method="post" action={`/notes/${note.id}/toggle-pin`}>
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-outline-warning btn-sm text-dark">
                  <i class={`bi ${note.is_pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'} me-1`}></i>
                  {note.is_pinned ? 'เลิกปักหมุด' : 'ปักหมุด'}
                </button>
              </form>
              <form method="post" action={`/notes/${note.id}/toggle-archive`}>
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-outline-secondary btn-sm">
                  <i class="bi bi-archive me-1"></i>
                  {note.is_archived ? 'นำออกจากคลัง' : 'เก็บเข้าคลัง'}
                </button>
              </form>
              <form
                method="post"
                action={`/notes/${note.id}/delete`}
                data-confirm="ยืนยันลบโน้ตนี้พร้อมไฟล์แนบทั้งหมด? การลบไม่สามารถย้อนกลับได้"
              >
                <CsrfInput token={csrfToken} />
                <button type="submit" class="btn btn-outline-danger btn-sm">
                  <i class="bi bi-trash me-1"></i>ลบ
                </button>
              </form>
            </div>
          </div>

          {note.reminder_enabled === 1 && note.reminder_at && (
            <div class="alert alert-light border d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 mb-4">
              <div>
                <div class="fw-semibold small text-muted mb-1">
                  <i class="bi bi-bell-fill text-primary me-1"></i>การแจ้งเตือนทางอีเมล
                </div>
                <ReminderBadges note={note} timeZone={timeZone} />
                <div class="small text-muted mt-1">
                  {advanceLabelThai(note.reminder_advance_hours)} · {repeatLabelThai(note.reminder_repeat)}
                </div>
              </div>
              <form method="post" action={`/notes/${note.id}/toggle-reminder-done`}>
                <CsrfInput token={csrfToken} />
                <input type="hidden" name="redirect_to" value={`/notes/${note.id}`} />
                <button
                  type="submit"
                  class={`btn btn-sm ${note.reminder_completed ? 'btn-outline-secondary' : 'btn-success'}`}
                >
                  <i class={`bi ${note.reminder_completed ? 'bi-arrow-counterclockwise' : 'bi-check2-circle'} me-1`}></i>
                  {note.reminder_completed ? 'เปิดแจ้งเตือนอีกครั้ง' : 'ทำเสร็จแล้ว (หยุดแจ้งเตือน)'}
                </button>
              </form>
            </div>
          )}

          <div class="note-content-full border-top pt-3">
            {note.content ? note.content : <span class="text-muted fst-italic">(ไม่มีข้อความในโน้ตนี้)</span>}
          </div>
        </div>
      </div>

      {/* Attachments section */}
      <div class="card border-0 shadow-sm rounded-3">
        <div class="card-header bg-white py-3 fw-semibold d-flex justify-content-between align-items-center">
          <span>
            <i class="bi bi-paperclip text-primary me-2"></i>รูปภาพและไฟล์แนบ ({attachments.length}/{MAX_ATTACHMENTS_PER_NOTE})
          </span>
          <a href={`/notes/${note.id}/edit#attachments-section`} class="btn btn-outline-primary btn-sm">
            <i class="bi bi-upload me-1"></i>เพิ่มไฟล์แนบ
          </a>
        </div>
        <div class="card-body">
          {attachments.length === 0 ? (
            <div class="text-muted small">ยังไม่มีไฟล์แนบในโน้ตนี้</div>
          ) : (
            <div class="row row-cols-1 row-cols-sm-2 row-cols-lg-3 g-3">
              {attachments.map((att) => {
                const isImg = isImageContentType(att.content_type);
                return (
                  <div key={att.id} class="col">
                    <div class="card h-100 border rounded-3 overflow-hidden">
                      {isImg ? (
                        <a href={`/attachments/${att.id}`} target="_blank" rel="noopener noreferrer">
                          <img
                            src={`/attachments/${att.id}`}
                            alt={att.file_name}
                            class="attachment-thumb"
                            loading="lazy"
                          />
                        </a>
                      ) : (
                        <div class="p-4 text-center bg-light">
                          <i class="bi bi-file-earmark-text fs-1 text-primary"></i>
                        </div>
                      )}
                      <div class="card-body p-3 d-flex flex-column justify-content-between">
                        <div class="mb-2">
                          <div class="fw-medium small text-truncate" title={att.file_name}>
                            {att.file_name}
                          </div>
                          <div class="text-muted" style="font-size: 0.78rem;">
                            {formatFileSize(att.file_size)}
                          </div>
                        </div>
                        <div class="d-flex gap-2">
                          <a
                            href={`/attachments/${att.id}?download=1`}
                            class="btn btn-outline-primary btn-sm flex-grow-1"
                          >
                            <i class="bi bi-download me-1"></i>ดาวน์โหลด
                          </a>
                          <form
                            method="post"
                            action={`/attachments/${att.id}/delete`}
                            data-confirm="ยืนยันลบไฟล์แนบนี้?"
                          >
                            <CsrfInput token={csrfToken} />
                            <button type="submit" class="btn btn-outline-danger btn-sm" title="ลบไฟล์">
                              <i class="bi bi-trash"></i>
                            </button>
                          </form>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </UserLayout>
  );
};

export const NoteFormPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  note?: NoteWithDetails | null;
  attachments?: AttachmentRow[];
  flash: FlashMessage | null;
  timeZone: string;
}> = ({ appName, user, csrfToken, categories, note = null, attachments = [], flash, timeZone }) => {
  const isEdit = Boolean(note);
  const actionUrl = isEdit && note ? `/notes/${note.id}/edit` : '/notes/new';
  const reminderParts = utcIsoToLocalParts(note?.reminder_at ?? null, timeZone);
  const hours24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const minutes60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

  return (
    <UserLayout
      title={isEdit ? 'แก้ไขโน้ต' : 'สร้างโน้ตใหม่'}
      appName={appName}
      user={user}
      csrfToken={csrfToken}
      activeNav="notes"
      categories={categories}
      flash={flash}
    >
      <div class="mb-3">
        <a href={isEdit && note ? `/notes/${note.id}` : '/notes'} class="text-decoration-none small text-muted">
          <i class="bi bi-arrow-left me-1"></i>ย้อนกลับ
        </a>
      </div>

      <div class="card border-0 shadow-sm rounded-3">
        <div class="card-header bg-white py-3 fw-bold">
          <i class={`bi ${isEdit ? 'bi-pencil-square' : 'bi-plus-circle'} text-primary me-2`}></i>
          {isEdit ? 'แก้ไขโน้ต' : 'สร้างโน้ตความจำใหม่'}
        </div>
        <div class="card-body p-4">
          <form method="post" action={actionUrl} enctype="multipart/form-data">
            <CsrfInput token={csrfToken} />

            <div class="mb-3">
              <label for="title" class="form-label fw-semibold">
                หัวข้อโน้ต <span class="text-danger">*</span>
              </label>
              <input
                type="text"
                class="form-control form-control-lg"
                id="title"
                name="title"
                value={note?.title || ''}
                maxlength={200}
                placeholder="เช่น จ่ายค่าอินเทอร์เน็ต, ต่อประกันรถยนต์, นัดตรวจสุขภาพ..."
                required
              />
            </div>

            <div class="row g-3 mb-3">
              <div class="col-12 col-md-6">
                <label for="category_id" class="form-label fw-semibold">หมวดหมู่</label>
                <select id="category_id" name="category_id" class="form-select">
                  <option value="">— ไม่ระบุหมวดหมู่ —</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id} selected={note?.category_id === cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div class="col-12 col-md-6">
                <label for="color_tag" class="form-label fw-semibold">สีแถบการ์ด (ไม่บังคับ)</label>
                <select id="color_tag" name="color_tag" class="form-select">
                  <option value="">ใช้สีตามหมวดหมู่</option>
                  {COLOR_PRESETS.map((c) => (
                    <option key={c.hex} value={c.hex} selected={note?.color_tag === c.hex}>
                      {c.label} ({c.hex})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div class="mb-3">
              <label for="content" class="form-label fw-semibold">รายละเอียดโน้ต</label>
              <textarea
                class="form-control"
                id="content"
                name="content"
                rows={7}
                placeholder="พิมพ์รายละเอียด สิ่งที่ต้องจำ เลขที่บัญชี หรือรายการต่างๆ..."
              >
                {note?.content || ''}
              </textarea>
            </div>

            <div class="form-check form-switch mb-4">
              <input
                class="form-check-input"
                type="checkbox"
                role="switch"
                id="is_pinned"
                name="is_pinned"
                value="1"
                checked={note?.is_pinned === 1}
              />
              <label class="form-check-label fw-medium" for="is_pinned">
                <i class="bi bi-pin-angle-fill text-warning me-1"></i>ปักหมุดโน้ตนี้ไว้ด้านบนสุด
              </label>
            </div>

            {/* Reminder Settings Box */}
            <div class="card bg-light border rounded-3 mb-4">
              <div class="card-body">
                <div class="form-check form-switch mb-3">
                  <input
                    class="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="reminder_enabled"
                    name="reminder_enabled"
                    value="1"
                    checked={note?.reminder_enabled === 1}
                  />
                  <label class="form-check-label fw-bold" for="reminder_enabled">
                    <i class="bi bi-bell-fill text-primary me-1"></i>เปิดการแจ้งเตือนวันผ่านทางอีเมล
                  </label>
                </div>

                {!user.email.trim() && (
                  <div class="alert alert-warning py-2 small mb-3">
                    หมายเหตุ: คุณยังไม่ได้ระบุอีเมลในหน้า <a href="/profile">โปรไฟล์</a> ระบบจะยังไม่สามารถส่งอีเมลให้คุณได้จนกว่าจะตั้งค่าอีเมล
                  </div>
                )}

                <div class="row g-3">
                  <div class="col-12 col-md-6">
                    <label for="reminder_date" class="form-label fw-medium">
                      วันที่แจ้งเตือน
                    </label>
                    <input
                      type="date"
                      class="form-control"
                      id="reminder_date"
                      name="reminder_date"
                      value={reminderParts.date}
                    />
                  </div>
                  <div class="col-12 col-md-6">
                    <label for="reminder_hour" class="form-label fw-medium">
                      เวลาแจ้งเตือน (24 ชั่วโมง · เวลาไทย)
                    </label>
                    <div class="input-group">
                      <select id="reminder_hour" name="reminder_hour" class="form-select" aria-label="ชั่วโมง">
                        {hours24.map((h) => (
                          <option key={h} value={h} selected={reminderParts.hour === h}>
                            {h}
                          </option>
                        ))}
                      </select>
                      <span class="input-group-text fw-bold">:</span>
                      <select id="reminder_minute" name="reminder_minute" class="form-select" aria-label="นาที">
                        {minutes60.map((m) => (
                          <option key={m} value={m} selected={reminderParts.minute === m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      <span class="input-group-text">น.</span>
                    </div>
                    <div class="form-text">ระบบ 24 ชั่วโมง (00:00 – 23:59 น.)</div>
                  </div>
                  <div class="col-12 col-md-6">
                    <label for="reminder_advance_days" class="form-label fw-medium">แจ้งเตือนล่วงหน้า</label>
                    <select id="reminder_advance_days" name="reminder_advance_days" class="form-select">
                      <option value="0" selected={Math.round((note?.reminder_advance_hours ?? 0) / 24) === 0}>
                        แจ้งวันจริงเท่านั้น
                      </option>
                      <option value="1" selected={Math.round((note?.reminder_advance_hours ?? 0) / 24) === 1}>
                        ล่วงหน้า 1 วัน (+วันจริง)
                      </option>
                      <option value="3" selected={Math.round((note?.reminder_advance_hours ?? 0) / 24) === 3}>
                        ล่วงหน้า 3 วัน (+วันจริง)
                      </option>
                      <option value="7" selected={Math.round((note?.reminder_advance_hours ?? 0) / 24) === 7}>
                        ล่วงหน้า 7 วัน (+วันจริง)
                      </option>
                    </select>
                  </div>
                  <div class="col-12 col-md-6">
                    <label for="reminder_repeat" class="form-label fw-medium">การแจ้งเตือนซ้ำ</label>
                    <select id="reminder_repeat" name="reminder_repeat" class="form-select">
                      <option value="none" selected={(note?.reminder_repeat ?? 'none') === 'none'}>
                        ครั้งเดียว (ไม่ซ้ำ)
                      </option>
                      <option value="hourly" selected={note?.reminder_repeat === 'hourly'}>
                        ซ้ำทุกชั่วโมง
                      </option>
                      <option value="daily" selected={note?.reminder_repeat === 'daily'}>
                        ซ้ำทุกวัน
                      </option>
                      <option value="weekly" selected={note?.reminder_repeat === 'weekly'}>
                        ซ้ำทุกสัปดาห์
                      </option>
                      <option value="monthly" selected={note?.reminder_repeat === 'monthly'}>
                        ซ้ำทุกเดือน
                      </option>
                      <option value="yearly" selected={note?.reminder_repeat === 'yearly'}>
                        ซ้ำทุกปี (เช่น วันเกิด / ต่อประกัน)
                      </option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* D1 File Attachments Box */}
            <div id="attachments-section" class="card border rounded-3 mb-4">
              <div class="card-body">
                <label for="attachments" class="form-label fw-semibold">
                  <i class="bi bi-paperclip text-primary me-1"></i>แนบรูปภาพหรือไฟล์เอกสาร (เก็บใน D1 ฟรี 100%)
                </label>
                <input
                  type="file"
                  class="form-control"
                  id="attachments"
                  name="attachments"
                  multiple
                  accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.md,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
                  data-note-images-compress="1"
                  data-note-images-status="noteAttachmentsCompressStatus"
                />
                <div id="noteAttachmentsCompressStatus" class="form-text">
                  แนบได้สูงสุด {MAX_ATTACHMENTS_PER_NOTE} ไฟล์ต่อโน้ต (รูปภาพจะถูกบีบอัดเป็น <code>.webp</code> คุณภาพสูงอัตโนมัติให้เล็กกว่า 1 MB และไม่ใหญ่กว่าต้นฉบับ · ไฟล์เอกสาร PDF/Office/TXT/CSV/ZIP ขนาดไม่เกิน 1 MB/ไฟล์)
                </div>

                {attachments.length > 0 && (
                  <div class="mt-3">
                    <div class="small fw-semibold mb-2">ไฟล์ที่แนบไว้แล้ว ({attachments.length}):</div>
                    <ul class="list-group list-group-flush border rounded">
                      {attachments.map((att) => (
                        <li
                          key={att.id}
                          class="list-group-item d-flex justify-content-between align-items-center small py-2"
                        >
                          <a href={`/attachments/${att.id}`} target="_blank" rel="noopener noreferrer" class="text-truncate">
                            <i class="bi bi-file-earmark me-1"></i>
                            {att.file_name}
                          </a>
                          <span class="text-muted flex-shrink-0 ms-2">{formatFileSize(att.file_size)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div class="d-flex flex-wrap gap-2">
              <button type="submit" class="btn btn-primary px-4 fw-semibold">
                <i class="bi bi-save me-1"></i>{isEdit ? 'บันทึกการแก้ไข' : 'บันทึกโน้ต'}
              </button>
              <a href={isEdit && note ? `/notes/${note.id}` : '/notes'} class="btn btn-outline-secondary">
                ยกเลิก
              </a>
            </div>
          </form>
        </div>
      </div>
    </UserLayout>
  );
};

export const CategoriesPage: FC<{
  appName: string;
  user: UserRow;
  csrfToken: string;
  categories: CategoryRow[];
  flash: FlashMessage | null;
}> = ({ appName, user, csrfToken, categories, flash }) => (
  <UserLayout
    title="จัดการหมวดหมู่"
    appName={appName}
    user={user}
    csrfToken={csrfToken}
    activeNav="categories"
    categories={categories}
    flash={flash}
  >
    <div class="mb-4">
      <h1 class="h4 fw-bold mb-1">จัดการหมวดหมู่โน้ต</h1>
      <p class="text-muted small mb-0">สร้างหมวดหมู่พร้อมสีป้ายเพื่อจัดระเบียบโน้ตส่วนตัวของคุณ</p>
    </div>

    <div class="row g-4">
      <div class="col-12 col-lg-5">
        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-header bg-white py-3 fw-semibold">
            <i class="bi bi-plus-circle text-primary me-2"></i>เพิ่มหมวดหมู่ใหม่
          </div>
          <div class="card-body">
            <form method="post" action="/categories">
              <CsrfInput token={csrfToken} />
              <div class="mb-3">
                <label for="name" class="form-label fw-medium">ชื่อหมวดหมู่</label>
                <input
                  type="text"
                  class="form-control"
                  id="name"
                  name="name"
                  maxlength={60}
                  placeholder="เช่น การเงิน, งาน, สุขภาพ, ครอบครัว"
                  required
                />
              </div>
              <div class="mb-3">
                <label for="color" class="form-label fw-medium">สีป้าย</label>
                <select id="color" name="color" class="form-select">
                  {COLOR_PRESETS.map((c) => (
                    <option key={c.hex} value={c.hex}>
                      {c.label} ({c.hex})
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" class="btn btn-primary w-100">
                <i class="bi bi-plus-lg me-1"></i>เพิ่มหมวดหมู่
              </button>
            </form>
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-7">
        <div class="card border-0 shadow-sm rounded-3">
          <div class="card-header bg-white py-3 fw-semibold">
            <i class="bi bi-tags text-primary me-2"></i>หมวดหมู่ทั้งหมด ({categories.length})
          </div>
          <div class="card-body p-0">
            {categories.length === 0 ? (
              <div class="p-4 text-center text-muted small">ยังไม่มีหมวดหมู่</div>
            ) : (
              <div class="list-group list-group-flush">
                {categories.map((cat) => (
                  <div key={cat.id} class="list-group-item py-3">
                    <div class="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2">
                      <form method="post" action={`/categories/${cat.id}/edit`} class="d-flex flex-wrap gap-2 align-items-center flex-grow-1">
                        <CsrfInput token={csrfToken} />
                        <span class="ns-color-dot" style={`background-color: ${cat.color};`}></span>
                        <input
                          type="text"
                          name="name"
                          value={cat.name}
                          class="form-control form-control-sm"
                          style="max-width: 180px;"
                          maxlength={60}
                          required
                        />
                        <select name="color" class="form-select form-select-sm" style="max-width: 130px;">
                          {COLOR_PRESETS.map((c) => (
                            <option key={c.hex} value={c.hex} selected={cat.color === c.hex}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <button type="submit" class="btn btn-outline-primary btn-sm">
                          บันทึก
                        </button>
                      </form>

                      <div class="d-flex align-items-center gap-2">
                        <span class="badge text-bg-light border text-dark">
                          {cat.note_count ?? 0} โน้ต
                        </span>
                        <form
                          method="post"
                          action={`/categories/${cat.id}/delete`}
                          data-confirm="ยืนยันลบหมวดหมู่นี้? (โน้ตภายในจะไม่ถูกลบ)"
                        >
                          <CsrfInput token={csrfToken} />
                          <button type="submit" class="btn btn-outline-danger btn-sm" title="ลบหมวดหมู่">
                            <i class="bi bi-trash"></i>
                          </button>
                        </form>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  </UserLayout>
);
