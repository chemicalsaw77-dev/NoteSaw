import { Hono } from 'hono';
import { logAuditFromContext } from '../lib/audit';
import { requireUserMiddleware, setFlash } from '../lib/auth';
import { verifySessionCsrfToken } from '../lib/csrf';
import { DEFAULT_TIMEZONE, getReminderBucket, localInputToUtcIso, nowIso } from '../lib/dates';
import {
  checkStorageQuotaForFiles,
  deleteAllNoteAttachments,
  deleteNoteAttachment,
  getStoredFileBlob,
  isImageContentType,
  MAX_ATTACHMENTS_PER_NOTE,
  uploadNoteAttachment,
  validateAttachmentFile,
} from '../lib/r2';
import {
  CategoriesPage,
  DashboardPage,
  NoteDetailPage,
  NoteFormPage,
  NotesListPage,
} from '../views/user-pages';
import type {
  AppEnv,
  AttachmentRow,
  CategoryRow,
  Env,
  NoteWithDetails,
  ReminderRepeat,
} from '../types';

export const notesRoutes = new Hono<AppEnv>();

notesRoutes.use('/', requireUserMiddleware);
notesRoutes.use('/notes', requireUserMiddleware);
notesRoutes.use('/notes/*', requireUserMiddleware);
notesRoutes.use('/categories', requireUserMiddleware);
notesRoutes.use('/categories/*', requireUserMiddleware);
notesRoutes.use('/attachments/*', requireUserMiddleware);
notesRoutes.use('/export.json', requireUserMiddleware);
notesRoutes.use('/export.csv', requireUserMiddleware);

async function getUserCategories(env: Env, userId: string): Promise<CategoryRow[]> {
  const res = await env.DB.prepare(
    `SELECT c.*,
      (SELECT COUNT(*) FROM notes n WHERE n.category_id = c.id AND n.user_id = c.user_id AND n.is_archived = 0) AS note_count
     FROM categories c
     WHERE c.user_id = ?
     ORDER BY c.name ASC`
  )
    .bind(userId)
    .all<CategoryRow>();
  return res.results;
}

async function getUserNote(env: Env, noteId: string, userId: string): Promise<NoteWithDetails | null> {
  const row = await env.DB.prepare(
    `SELECT n.*,
       c.name AS category_name,
       c.color AS category_color,
       (SELECT COUNT(*) FROM attachments a WHERE a.note_id = n.id) AS attachment_count
     FROM notes n
     LEFT JOIN categories c ON c.id = n.category_id AND c.user_id = n.user_id
     WHERE n.id = ? AND n.user_id = ?`
  )
    .bind(noteId, userId)
    .first<NoteWithDetails>();
  return row ?? null;
}

function parseRepeat(val: string): ReminderRepeat {
  if (val === 'hourly' || val === 'daily' || val === 'weekly' || val === 'monthly' || val === 'yearly') {
    return val;
  }
  return 'none';
}

function parseAdvanceHoursFromBody(body: Record<string, unknown>): number {
  if (body['reminder_advance_days'] !== undefined) {
    const days = Number(body['reminder_advance_days']);
    if (days === 1 || days === 3 || days === 7) return days * 24;
    return 0;
  }
  const n = Math.floor(Number(body['reminder_advance_hours'] ?? '0'));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, 720);
}

function parseHexColor(val: string, fallback = ''): string {
  const trimmed = val.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed;
  return fallback;
}

function extractReminderLocal(body: Record<string, unknown>): string {
  const datePart = String(body['reminder_date'] ?? '').trim();
  if (datePart) {
    const hourNum = Number(body['reminder_hour'] ?? '9');
    const minNum = Number(body['reminder_minute'] ?? '0');
    const safeHour = Number.isInteger(hourNum) && hourNum >= 0 && hourNum <= 23 ? hourNum : 9;
    const safeMin = Number.isInteger(minNum) && minNum >= 0 && minNum <= 59 ? minNum : 0;
    return `${datePart}T${String(safeHour).padStart(2, '0')}:${String(safeMin).padStart(2, '0')}`;
  }
  return String(body['reminder_at_local'] ?? '').trim();
}

function extractFiles(raw: unknown): File[] {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter((item): item is File => item instanceof File && item.name !== '' && item.size > 0);
}

// Dashboard
notesRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;

  const [categories, activeNotesRes] = await Promise.all([
    getUserCategories(c.env, user.id),
    c.env.DB.prepare(
      `SELECT n.*,
         c.name AS category_name,
         c.color AS category_color,
         (SELECT COUNT(*) FROM attachments a WHERE a.note_id = n.id) AS attachment_count
       FROM notes n
       LEFT JOIN categories c ON c.id = n.category_id AND c.user_id = n.user_id
       WHERE n.user_id = ? AND n.is_archived = 0
       ORDER BY n.is_pinned DESC, n.reminder_at ASC, n.updated_at DESC`
    )
      .bind(user.id)
      .all<NoteWithDetails>(),
  ]);

  const now = new Date();
  const overdueNotes: NoteWithDetails[] = [];
  const todayNotes: NoteWithDetails[] = [];
  const upcoming7Notes: NoteWithDetails[] = [];
  const pinnedNotes: NoteWithDetails[] = [];

  for (const note of activeNotesRes.results) {
    if (note.is_pinned === 1) {
      pinnedNotes.push(note);
    }
    const bucket = getReminderBucket(note, now, tz);
    if (bucket === 'overdue') overdueNotes.push(note);
    else if (bucket === 'today') todayNotes.push(note);
    else if (bucket === 'upcoming7') upcoming7Notes.push(note);
  }

  return c.html(
    <DashboardPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      categories={categories}
      stats={{
        totalNotes: activeNotesRes.results.length,
        pinnedCount: pinnedNotes.length,
        dueTodayOrOverdue: overdueNotes.length + todayNotes.length,
        upcoming7Count: upcoming7Notes.length,
      }}
      overdueNotes={overdueNotes}
      todayNotes={todayNotes}
      upcoming7Notes={upcoming7Notes}
      pinnedNotes={pinnedNotes.slice(0, 8)}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// Notes List + Search + Filter
notesRoutes.get('/notes', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;

  const q = (c.req.query('q') || '').trim();
  const category = (c.req.query('category') || '').trim();
  const rawView = c.req.query('view') || 'all';
  const view =
    rawView === 'pinned' || rawView === 'reminders' || rawView === 'archived' ? rawView : 'all';

  const where: string[] = ['n.user_id = ?'];
  const binds: unknown[] = [user.id];

  if (view === 'archived') {
    where.push('n.is_archived = 1');
  } else {
    where.push('n.is_archived = 0');
  }

  if (view === 'pinned') {
    where.push('n.is_pinned = 1');
  } else if (view === 'reminders') {
    where.push('n.reminder_enabled = 1 AND n.reminder_at IS NOT NULL');
  }

  if (category) {
    where.push('n.category_id = ?');
    binds.push(category);
  }

  if (q) {
    where.push('(n.title LIKE ? OR n.content LIKE ?)');
    const pattern = `%${q}%`;
    binds.push(pattern, pattern);
  }

  const orderBy =
    view === 'reminders'
      ? 'n.reminder_completed ASC, n.reminder_at ASC'
      : 'n.is_pinned DESC, n.updated_at DESC';

  const sql = `SELECT n.*,
      c.name AS category_name,
      c.color AS category_color,
      (SELECT COUNT(*) FROM attachments a WHERE a.note_id = n.id) AS attachment_count
    FROM notes n
    LEFT JOIN categories c ON c.id = n.category_id AND c.user_id = n.user_id
    WHERE ${where.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT 200`;

  const [categories, notesRes] = await Promise.all([
    getUserCategories(c.env, user.id),
    c.env.DB.prepare(sql)
      .bind(...binds)
      .all<NoteWithDetails>(),
  ]);

  return c.html(
    <NotesListPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      categories={categories}
      notes={notesRes.results}
      filters={{ q, category, view }}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// New Note Form
notesRoutes.get('/notes/new', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;
  const categories = await getUserCategories(c.env, user.id);

  return c.html(
    <NoteFormPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      categories={categories}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// Create Note
notesRoutes.post('/notes/new', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;
  const body = await c.req.parseBody({ all: true });

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/notes/new');
  }

  const title = String(body['title'] ?? '').trim();
  const content = String(body['content'] ?? '').trim();
  const categoryIdRaw = String(body['category_id'] ?? '').trim();
  const colorTag = parseHexColor(String(body['color_tag'] ?? ''));
  const isPinned = body['is_pinned'] ? 1 : 0;
  const reminderEnabled = body['reminder_enabled'] ? 1 : 0;
  const reminderLocal = extractReminderLocal(body);
  const reminderAdvanceHours = parseAdvanceHoursFromBody(body);
  const reminderRepeat = parseRepeat(String(body['reminder_repeat'] ?? 'none'));

  if (!title || title.length > 200) {
    setFlash(c, 'danger', 'กรุณากรอกหัวข้อโน้ต (ไม่เกิน 200 ตัวอักษร)');
    return c.redirect('/notes/new');
  }

  let categoryId: string | null = null;
  if (categoryIdRaw) {
    const ownedCat = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
      .bind(categoryIdRaw, user.id)
      .first<{ id: string }>();
    if (ownedCat) categoryId = ownedCat.id;
  }

  let reminderAt: string | null = null;
  if (reminderEnabled) {
    reminderAt = localInputToUtcIso(reminderLocal, tz);
    if (!reminderAt) {
      setFlash(c, 'danger', 'เมื่อเปิดการแจ้งเตือน กรุณาระบุวันและเวลาแจ้งเตือนให้ถูกต้อง');
      return c.redirect('/notes/new');
    }
  }

  const files = extractFiles(body['attachments']);
  if (files.length > MAX_ATTACHMENTS_PER_NOTE) {
    setFlash(c, 'danger', `แนบไฟล์ได้สูงสุด ${MAX_ATTACHMENTS_PER_NOTE} ไฟล์ต่อโน้ต`);
    return c.redirect('/notes/new');
  }
  for (const file of files) {
    const fileErr = validateAttachmentFile(file);
    if (fileErr) {
      setFlash(c, 'danger', fileErr);
      return c.redirect('/notes/new');
    }
  }
  if (files.length > 0) {
    const quota = await checkStorageQuotaForFiles(c.env, files);
    if (!quota.allowed) {
      await logAuditFromContext(c, {
        category: 'storage',
        action: 'storage.quota_blocked',
        severity: 'warning',
        actorUserId: user.id,
        actorAccountId: user.account_id,
        detail: `อัปโหลดถูกบล็อกเนื่องจากเกินเพดานพื้นที่ D1 250 MB (${files.length} ไฟล์)`,
      });
      setFlash(c, 'danger', quota.error || 'พื้นที่จัดเก็บไฟล์เต็มเพดาน 250 MB แล้ว');
      return c.redirect('/notes/new');
    }
  }

  const noteId = crypto.randomUUID();
  const now = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO notes
      (id, user_id, category_id, title, content, color_tag, is_pinned, is_archived,
       reminder_at, reminder_advance_hours, reminder_repeat, reminder_enabled, reminder_completed,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?, ?)`
  )
    .bind(
      noteId,
      user.id,
      categoryId,
      title,
      content,
      colorTag,
      isPinned,
      reminderAt,
      reminderAdvanceHours,
      reminderRepeat,
      reminderEnabled,
      now,
      now
    )
    .run();

  for (const file of files) {
    await uploadNoteAttachment(c.env, user.id, noteId, file);
  }

  setFlash(c, 'success', 'บันทึกโน้ตใหม่เรียบร้อยแล้ว');
  return c.redirect(`/notes/${noteId}`);
});

// Note Detail
notesRoutes.get('/notes/:id', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;
  const noteId = c.req.param('id');

  const note = await getUserNote(c.env, noteId, user.id);
  if (!note) {
    setFlash(c, 'danger', 'ไม่พบโน้ตที่ต้องการ');
    return c.redirect('/notes');
  }

  const [categories, attRes] = await Promise.all([
    getUserCategories(c.env, user.id),
    c.env.DB.prepare('SELECT * FROM attachments WHERE note_id = ? AND user_id = ? ORDER BY created_at ASC')
      .bind(note.id, user.id)
      .all<AttachmentRow>(),
  ]);

  return c.html(
    <NoteDetailPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      categories={categories}
      note={note}
      attachments={attRes.results}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// Edit Note Form
notesRoutes.get('/notes/:id/edit', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;
  const noteId = c.req.param('id');

  const note = await getUserNote(c.env, noteId, user.id);
  if (!note) {
    setFlash(c, 'danger', 'ไม่พบโน้ตที่ต้องการแก้ไข');
    return c.redirect('/notes');
  }

  const [categories, attRes] = await Promise.all([
    getUserCategories(c.env, user.id),
    c.env.DB.prepare('SELECT * FROM attachments WHERE note_id = ? AND user_id = ? ORDER BY created_at ASC')
      .bind(note.id, user.id)
      .all<AttachmentRow>(),
  ]);

  return c.html(
    <NoteFormPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      categories={categories}
      note={note}
      attachments={attRes.results}
      flash={c.get('flash')}
      timeZone={tz}
    />
  );
});

// Update Note
notesRoutes.post('/notes/:id/edit', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const tz = user.timezone || c.env.APP_TIMEZONE || DEFAULT_TIMEZONE;
  const noteId = c.req.param('id');

  const existing = await getUserNote(c.env, noteId, user.id);
  if (!existing) {
    setFlash(c, 'danger', 'ไม่พบโน้ตที่ต้องการแก้ไข');
    return c.redirect('/notes');
  }

  const body = await c.req.parseBody({ all: true });
  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/notes/${noteId}/edit`);
  }

  const title = String(body['title'] ?? '').trim();
  const content = String(body['content'] ?? '').trim();
  const categoryIdRaw = String(body['category_id'] ?? '').trim();
  const colorTag = parseHexColor(String(body['color_tag'] ?? ''));
  const isPinned = body['is_pinned'] ? 1 : 0;
  const reminderEnabled = body['reminder_enabled'] ? 1 : 0;
  const reminderLocal = extractReminderLocal(body);
  const reminderAdvanceHours = parseAdvanceHoursFromBody(body);
  const reminderRepeat = parseRepeat(String(body['reminder_repeat'] ?? 'none'));

  if (!title || title.length > 200) {
    setFlash(c, 'danger', 'กรุณากรอกหัวข้อโน้ต (ไม่เกิน 200 ตัวอักษร)');
    return c.redirect(`/notes/${noteId}/edit`);
  }

  let categoryId: string | null = null;
  if (categoryIdRaw) {
    const ownedCat = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
      .bind(categoryIdRaw, user.id)
      .first<{ id: string }>();
    if (ownedCat) categoryId = ownedCat.id;
  }

  let reminderAt: string | null = null;
  if (reminderEnabled) {
    reminderAt = localInputToUtcIso(reminderLocal, tz);
    if (!reminderAt) {
      setFlash(c, 'danger', 'เมื่อเปิดการแจ้งเตือน กรุณาระบุวันและเวลาแจ้งเตือนให้ถูกต้อง');
      return c.redirect(`/notes/${noteId}/edit`);
    }
  }

  const files = extractFiles(body['attachments']);
  if (files.length > 0) {
    const currentCount = existing.attachment_count || 0;
    if (currentCount + files.length > MAX_ATTACHMENTS_PER_NOTE) {
      setFlash(c, 'danger', `ไฟล์แนบรวมกันต้องไม่เกิน ${MAX_ATTACHMENTS_PER_NOTE} ไฟล์ต่อโน้ต`);
      return c.redirect(`/notes/${noteId}/edit`);
    }
    for (const file of files) {
      const fileErr = validateAttachmentFile(file);
      if (fileErr) {
        setFlash(c, 'danger', fileErr);
        return c.redirect(`/notes/${noteId}/edit`);
      }
    }
    const quota = await checkStorageQuotaForFiles(c.env, files);
    if (!quota.allowed) {
      await logAuditFromContext(c, {
        category: 'storage',
        action: 'storage.quota_blocked',
        severity: 'warning',
        actorUserId: user.id,
        actorAccountId: user.account_id,
        detail: `อัปโหลดถูกบล็อกเนื่องจากเกินเพดานพื้นที่ D1 250 MB (${files.length} ไฟล์)`,
      });
      setFlash(c, 'danger', quota.error || 'พื้นที่จัดเก็บไฟล์เต็มเพดาน 250 MB แล้ว');
      return c.redirect(`/notes/${noteId}/edit`);
    }
  }

  // If reminder schedule changed, reset notification markers and completed state
  const scheduleChanged =
    reminderAt !== existing.reminder_at ||
    reminderAdvanceHours !== existing.reminder_advance_hours ||
    reminderEnabled !== existing.reminder_enabled;

  await c.env.DB.prepare(
    `UPDATE notes
     SET category_id = ?, title = ?, content = ?, color_tag = ?, is_pinned = ?,
         reminder_at = ?, reminder_advance_hours = ?, reminder_repeat = ?, reminder_enabled = ?,
         reminder_completed = ?, last_advance_notified_for = ?, last_due_notified_for = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      categoryId,
      title,
      content,
      colorTag,
      isPinned,
      reminderAt,
      reminderAdvanceHours,
      reminderRepeat,
      reminderEnabled,
      scheduleChanged ? 0 : existing.reminder_completed,
      scheduleChanged ? null : existing.last_advance_notified_for,
      scheduleChanged ? null : existing.last_due_notified_for,
      nowIso(),
      noteId,
      user.id
    )
    .run();

  for (const file of files) {
    await uploadNoteAttachment(c.env, user.id, noteId, file);
  }

  setFlash(c, 'success', 'บันทึกการแก้ไขโน้ตแล้ว');
  return c.redirect(`/notes/${noteId}`);
});

// Toggle Pin
notesRoutes.post('/notes/:id/toggle-pin', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const noteId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/notes/${noteId}`);
  }

  const note = await getUserNote(c.env, noteId, user.id);
  if (note) {
    const nextPinned = note.is_pinned === 1 ? 0 : 1;
    await c.env.DB.prepare('UPDATE notes SET is_pinned = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .bind(nextPinned, nowIso(), noteId, user.id)
      .run();
    setFlash(c, 'success', nextPinned ? 'ปักหมุดโน้ตแล้ว' : 'ยกเลิกการปักหมุดแล้ว');
  }
  return c.redirect(`/notes/${noteId}`);
});

// Toggle Archive
notesRoutes.post('/notes/:id/toggle-archive', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const noteId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/notes/${noteId}`);
  }

  const note = await getUserNote(c.env, noteId, user.id);
  if (note) {
    const nextArchived = note.is_archived === 1 ? 0 : 1;
    await c.env.DB.prepare('UPDATE notes SET is_archived = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .bind(nextArchived, nowIso(), noteId, user.id)
      .run();
    setFlash(c, 'success', nextArchived ? 'เก็บโน้ตเข้าคลังแล้ว' : 'นำโน้ตออกจากคลังแล้ว');
  }
  return c.redirect(`/notes/${noteId}`);
});

// Toggle Reminder Done
notesRoutes.post('/notes/:id/toggle-reminder-done', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const noteId = c.req.param('id');
  const body = await c.req.parseBody();
  const redirectTo = String(body['redirect_to'] ?? `/notes/${noteId}`);
  const safeRedirect = /^\/(?!\/|\\)[^\r\n]*$/.test(redirectTo) ? redirectTo : `/notes/${noteId}`;

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(safeRedirect);
  }

  const note = await getUserNote(c.env, noteId, user.id);
  if (note) {
    const nextDone = note.reminder_completed === 1 ? 0 : 1;
    await c.env.DB.prepare(
      'UPDATE notes SET reminder_completed = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    )
      .bind(nextDone, nowIso(), noteId, user.id)
      .run();
    setFlash(c, 'success', nextDone ? 'ทำเครื่องหมายเสร็จแล้วและหยุดแจ้งเตือน' : 'เปิดการแจ้งเตือนอีกครั้งแล้ว');
  }
  return c.redirect(safeRedirect);
});

// Delete Note (+ R2 attachments)
notesRoutes.post('/notes/:id/delete', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const noteId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/notes/${noteId}`);
  }

  const note = await getUserNote(c.env, noteId, user.id);
  if (note) {
    await deleteAllNoteAttachments(c.env, note.id, user.id);
    await c.env.DB.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?')
      .bind(note.id, user.id)
      .run();
    setFlash(c, 'success', 'ลบโน้ตเรียบร้อยแล้ว');
  }
  return c.redirect('/notes');
});

// Serve R2 Attachment (Private - Owner Only)
notesRoutes.get('/attachments/:id', async (c) => {
  const user = c.get('user')!;
  const attId = c.req.param('id');
  const forceDownload = c.req.query('download') === '1';

  const att = await c.env.DB.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
    .bind(attId, user.id)
    .first<AttachmentRow>();

  if (!att) {
    return c.text('ไม่พบไฟล์แนบ', 404);
  }

  const blobData = await getStoredFileBlob(c.env, att.r2_key);
  if (!blobData) {
    return c.text('ไม่พบไฟล์ในฐานข้อมูล', 404);
  }

  const headers = new Headers();
  headers.set('Content-Type', att.content_type || 'application/octet-stream');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  headers.set('Cache-Control', 'private, max-age=3600');

  const dispositionType = !forceDownload && isImageContentType(att.content_type) ? 'inline' : 'attachment';
  const encodedName = encodeURIComponent(att.file_name);
  headers.set('Content-Disposition', `${dispositionType}; filename*=UTF-8''${encodedName}`);

  return new Response(blobData, { headers });
});

// Delete Attachment
notesRoutes.post('/attachments/:id/delete', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const attId = c.req.param('id');
  const body = await c.req.parseBody();

  const att = await c.env.DB.prepare('SELECT * FROM attachments WHERE id = ? AND user_id = ?')
    .bind(attId, user.id)
    .first<AttachmentRow>();

  if (!att) {
    setFlash(c, 'danger', 'ไม่พบไฟล์แนบ');
    return c.redirect('/notes');
  }

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect(`/notes/${att.note_id}`);
  }

  await deleteNoteAttachment(c.env, att);
  setFlash(c, 'success', 'ลบไฟล์แนบเรียบร้อยแล้ว');
  return c.redirect(`/notes/${att.note_id}`);
});

// Categories Management
notesRoutes.get('/categories', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const categories = await getUserCategories(c.env, user.id);

  return c.html(
    <CategoriesPage
      appName={c.env.APP_NAME || 'NoteSaw'}
      user={user}
      csrfToken={session.csrf_token}
      categories={categories}
      flash={c.get('flash')}
    />
  );
});

notesRoutes.post('/categories', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/categories');
  }

  const name = String(body['name'] ?? '').trim();
  const color = parseHexColor(String(body['color'] ?? ''), '#0d6efd');

  if (!name || name.length > 60) {
    setFlash(c, 'danger', 'กรุณากรอกชื่อหมวดหมู่ (ไม่เกิน 60 ตัวอักษร)');
    return c.redirect('/categories');
  }

  try {
    await c.env.DB.prepare(
      'INSERT INTO categories (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(crypto.randomUUID(), user.id, name, color, nowIso())
      .run();
    setFlash(c, 'success', `เพิ่มหมวดหมู่ "${name}" เรียบร้อยแล้ว`);
  } catch {
    setFlash(c, 'danger', `หมวดหมู่ "${name}" มีอยู่แล้ว`);
  }

  return c.redirect('/categories');
});

notesRoutes.post('/categories/:id/edit', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const catId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/categories');
  }

  const name = String(body['name'] ?? '').trim();
  const color = parseHexColor(String(body['color'] ?? ''), '#0d6efd');
  if (!name || name.length > 60) {
    setFlash(c, 'danger', 'ชื่อหมวดหมู่ไม่ถูกต้อง');
    return c.redirect('/categories');
  }

  try {
    await c.env.DB.prepare('UPDATE categories SET name = ?, color = ? WHERE id = ? AND user_id = ?')
      .bind(name, color, catId, user.id)
      .run();
    setFlash(c, 'success', 'อัปเดตหมวดหมู่แล้ว');
  } catch {
    setFlash(c, 'danger', 'ชื่อหมวดหมู่ซ้ำกับที่มีอยู่');
  }

  return c.redirect('/categories');
});

notesRoutes.post('/categories/:id/delete', async (c) => {
  const user = c.get('user')!;
  const session = c.get('session')!;
  const catId = c.req.param('id');
  const body = await c.req.parseBody();

  if (!verifySessionCsrfToken(session, String(body['_csrf'] ?? ''))) {
    setFlash(c, 'danger', 'CSRF token ไม่ถูกต้อง');
    return c.redirect('/categories');
  }

  await c.env.DB.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?')
    .bind(catId, user.id)
    .run();
  setFlash(c, 'success', 'ลบหมวดหมู่แล้ว');
  return c.redirect('/categories');
});

// Backup Export (JSON / CSV)
notesRoutes.get('/export.json', async (c) => {
  const user = c.get('user')!;
  const [notesRes, categories] = await Promise.all([
    c.env.DB.prepare(
      `SELECT n.*, c.name AS category_name
       FROM notes n
       LEFT JOIN categories c ON c.id = n.category_id AND c.user_id = n.user_id
       WHERE n.user_id = ?
       ORDER BY n.updated_at DESC`
    )
      .bind(user.id)
      .all(),
    getUserCategories(c.env, user.id),
  ]);

  const payload = {
    exported_at: nowIso(),
    account_id: user.account_id,
    categories,
    notes: notesRes.results,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="notesaw-${user.account_id}.json"`,
    },
  });
});

notesRoutes.get('/export.csv', async (c) => {
  const user = c.get('user')!;
  const notesRes = await c.env.DB.prepare(
    `SELECT n.title, n.content, c.name AS category_name, n.is_pinned, n.is_archived,
            n.reminder_enabled, n.reminder_at, CAST(n.reminder_advance_hours / 24 AS INTEGER) AS reminder_advance_days, n.reminder_repeat,
            n.created_at, n.updated_at
     FROM notes n
     LEFT JOIN categories c ON c.id = n.category_id AND c.user_id = n.user_id
     WHERE n.user_id = ?
     ORDER BY n.updated_at DESC`
  )
    .bind(user.id)
    .all<Record<string, unknown>>();

  const csvCell = (val: unknown): string => {
    const raw = String(val ?? '');
    // Prevent CSV Formula Injection when opened in Excel / Google Sheets
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const headers = [
    'title',
    'content',
    'category_name',
    'is_pinned',
    'is_archived',
    'reminder_enabled',
    'reminder_at',
    'reminder_advance_days',
    'reminder_repeat',
    'created_at',
    'updated_at',
  ];

  const lines = [headers.join(',')];
  for (const row of notesRes.results) {
    lines.push(headers.map((h) => csvCell(row[h])).join(','));
  }

  // UTF-8 BOM so Excel opens Thai text cleanly
  const csv = '\uFEFF' + lines.join('\r\n');
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="notesaw-${user.account_id}.csv"`,
    },
  });
});
