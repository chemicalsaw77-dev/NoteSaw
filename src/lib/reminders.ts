import { logAuditEvent } from './audit';
import { computeNextRecurrence, DEFAULT_TIMEZONE, formatThaiDateTime, nowIso, subtractHoursUtc } from './dates';
import { buildReminderEmailHtml, sendEmail } from './email';
import { getEffectiveEmailSettings } from './settings';
import { sendWebPushToUser } from './webpush';
import type { Env, NoteRow } from '../types';

interface DueNoteJoined extends NoteRow {
  user_email: string;
  user_full_name: string;
  user_timezone: string;
}

export interface ReminderRunSummary {
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
}

async function logNotification(
  env: Env,
  params: {
    noteId: string | null;
    userId: string;
    recipientEmail: string;
    reminderType: 'advance' | 'due' | 'test';
    scheduledFor: string;
    subject: string;
    status: 'sent' | 'failed' | 'skipped';
    provider: string;
    errorMessage?: string;
  }
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO notification_logs
      (id, note_id, user_id, recipient_email, reminder_type, scheduled_for, subject, status, provider, error_message, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      params.noteId,
      params.userId,
      params.recipientEmail,
      params.reminderType,
      params.scheduledFor,
      params.subject,
      params.status,
      params.provider,
      params.errorMessage || '',
      nowIso()
    )
    .run();
}

export async function processDueReminders(env: Env): Promise<ReminderRunSummary> {
  const now = new Date();
  const nowStr = now.toISOString();

  // Clean up expired sessions, expired MFA challenges, stale login rate-limit records, and >90-day audit events
  const staleCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const auditPruneCutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowStr).run();
  await env.DB.prepare('DELETE FROM mfa_challenges WHERE expires_at < ?').bind(nowStr).run();
  await env.DB.prepare('DELETE FROM login_attempts WHERE updated_at < ?').bind(staleCutoff).run();
  try {
    await env.DB.prepare('DELETE FROM audit_events WHERE created_at < ?').bind(auditPruneCutoff).run();
  } catch {
    // ignore if migration 0006 not applied yet
  }

  // Only scan notes whose due date is within the next 8 days (max advance notice is 7 days)
  // This uses idx_notes_reminder as a tight range scan instead of reading far-future notes
  const lookaheadCutoff = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000).toISOString();

  const rows = await env.DB.prepare(
    `SELECT n.*, u.email AS user_email, u.full_name AS user_full_name, u.timezone AS user_timezone
     FROM notes n
     INNER JOIN users u ON u.id = n.user_id
     WHERE n.reminder_enabled = 1
       AND n.reminder_completed = 0
       AND n.is_archived = 0
       AND n.reminder_at IS NOT NULL
       AND n.reminder_at <= ?
       AND u.is_active = 1
     LIMIT 100`
  )
    .bind(lookaheadCutoff)
    .all<DueNoteJoined>();

  const summary: ReminderRunSummary = {
    checked: rows.results.length,
    sent: 0,
    failed: 0,
    skipped: 0,
  };

  const emailSettings = await getEffectiveEmailSettings(env);
  const appName = emailSettings.displayName || env.APP_NAME || 'NoteSaw';
  const appUrl = emailSettings.appUrl || env.APP_URL || 'http://localhost:8787';

  for (const note of rows.results) {
    if (!note.reminder_at) continue;
    const dueDate = new Date(note.reminder_at);
    if (Number.isNaN(dueDate.getTime())) continue;

    const tz = note.user_timezone || env.APP_TIMEZONE || DEFAULT_TIMEZONE;
    const dueFormatted = formatThaiDateTime(note.reminder_at, tz);

    const isDueNow = now.getTime() >= dueDate.getTime();
    const advanceHours = note.reminder_advance_hours || 0;
    const advanceDate = advanceHours > 0 ? subtractHoursUtc(note.reminder_at, advanceHours) : null;
    const isAdvanceDue =
      advanceDate !== null &&
      now.getTime() >= advanceDate.getTime() &&
      now.getTime() < dueDate.getTime();

    // 1) Advance reminder
    if (isAdvanceDue && note.last_advance_notified_for !== note.reminder_at) {
      const advanceText =
        advanceHours >= 24 && advanceHours % 24 === 0
          ? `${advanceHours / 24} วัน`
          : `${advanceHours} ชั่วโมง`;

      // Always send Web Push if user has subscribed devices
      const pushRes = await sendWebPushToUser(env, note.user_id, {
        title: `[แจ้งล่วงหน้า ${advanceText}] ${note.title}`,
        body: `ครบกำหนด ${dueFormatted}${note.content ? ' — ' + note.content.slice(0, 100) : ''}`,
        url: `/notes/${note.id}`,
        tag: `note-adv-${note.id}`,
      });

      if (!note.user_email.trim()) {
        await logNotification(env, {
          noteId: note.id,
          userId: note.user_id,
          recipientEmail: pushRes.sent > 0 ? `(Web Push ${pushRes.sent} เครื่อง)` : '(ไม่มีอีเมล)',
          reminderType: 'advance',
          scheduledFor: note.reminder_at,
          subject: `[แจ้งล่วงหน้า] ${note.title}`,
          status: pushRes.sent > 0 ? 'sent' : 'skipped',
          provider: pushRes.sent > 0 ? 'webpush' : emailSettings.provider,
          errorMessage: pushRes.sent > 0 ? '' : 'ผู้ใช้ยังไม่ได้ตั้งค่าอีเมลหรือ Web Push',
        });
        await env.DB.prepare('UPDATE notes SET last_advance_notified_for = ? WHERE id = ?')
          .bind(note.reminder_at, note.id)
          .run();
        if (pushRes.sent > 0) summary.sent++;
        else summary.skipped++;
        continue;
      }

      const emailData = buildReminderEmailHtml({
        appName,
        appUrl,
        userName: note.user_full_name,
        noteId: note.id,
        noteTitle: note.title,
        noteContent: note.content,
        dueDateFormatted: dueFormatted,
        reminderType: 'advance',
        advanceHours,
      });

      const result = await sendEmail(
        env,
        {
          to: note.user_email.trim(),
          toName: note.user_full_name,
          subject: emailData.subject,
          html: emailData.html,
          text: emailData.text,
        },
        emailSettings
      );

      await logNotification(env, {
        noteId: note.id,
        userId: note.user_id,
        recipientEmail: note.user_email.trim(),
        reminderType: 'advance',
        scheduledFor: note.reminder_at,
        subject: emailData.subject,
        status: result.ok ? 'sent' : 'failed',
        provider: pushRes.sent > 0 ? `${result.provider}+push` : result.provider,
        errorMessage: result.error,
      });

      if (result.ok || pushRes.sent > 0) {
        await env.DB.prepare('UPDATE notes SET last_advance_notified_for = ? WHERE id = ?')
          .bind(note.reminder_at, note.id)
          .run();
        summary.sent++;
      } else {
        summary.failed++;
      }
      continue;
    }

    // 2) Due reminder
    if (isDueNow && note.last_due_notified_for !== note.reminder_at) {
      // Always send Web Push if user has subscribed devices
      const pushRes = await sendWebPushToUser(env, note.user_id, {
        title: `[ถึงกำหนด] ${note.title}`,
        body: `กำหนด ${dueFormatted}${note.content ? ' — ' + note.content.slice(0, 100) : ''}`,
        url: `/notes/${note.id}`,
        tag: `note-due-${note.id}`,
      });

      if (!note.user_email.trim()) {
        await logNotification(env, {
          noteId: note.id,
          userId: note.user_id,
          recipientEmail: pushRes.sent > 0 ? `(Web Push ${pushRes.sent} เครื่อง)` : '(ไม่มีอีเมล)',
          reminderType: 'due',
          scheduledFor: note.reminder_at,
          subject: `[ถึงกำหนด] ${note.title}`,
          status: pushRes.sent > 0 ? 'sent' : 'skipped',
          provider: pushRes.sent > 0 ? 'webpush' : emailSettings.provider,
          errorMessage: pushRes.sent > 0 ? '' : 'ผู้ใช้ยังไม่ได้ตั้งค่าอีเมลหรือ Web Push',
        });
        if (note.reminder_repeat !== 'none') {
          let nextAt: string | null = null;
          if (note.reminder_repeat === 'hourly') {
            const diffMs = Math.max(0, now.getTime() - dueDate.getTime());
            const steps = Math.floor(diffMs / (60 * 60 * 1000)) + 1;
            nextAt = new Date(dueDate.getTime() + steps * 60 * 60 * 1000).toISOString();
          } else {
            nextAt = computeNextRecurrence(note.reminder_at, note.reminder_repeat, tz);
            let guard = 0;
            while (nextAt && new Date(nextAt).getTime() <= now.getTime() && guard < 366) {
              nextAt = computeNextRecurrence(nextAt, note.reminder_repeat, tz);
              guard++;
            }
          }
          await env.DB.prepare(
            `UPDATE notes
             SET reminder_at = ?, last_advance_notified_for = NULL, last_due_notified_for = NULL, updated_at = ?
             WHERE id = ?`
          )
            .bind(nextAt, nowStr, note.id)
            .run();
        } else {
          await env.DB.prepare('UPDATE notes SET last_due_notified_for = ? WHERE id = ?')
            .bind(note.reminder_at, note.id)
            .run();
        }
        if (pushRes.sent > 0) summary.sent++;
        else summary.skipped++;
        continue;
      }

      const emailData = buildReminderEmailHtml({
        appName,
        appUrl,
        userName: note.user_full_name,
        noteId: note.id,
        noteTitle: note.title,
        noteContent: note.content,
        dueDateFormatted: dueFormatted,
        reminderType: 'due',
        advanceHours,
      });

      const result = await sendEmail(
        env,
        {
          to: note.user_email.trim(),
          toName: note.user_full_name,
          subject: emailData.subject,
          html: emailData.html,
          text: emailData.text,
        },
        emailSettings
      );

      await logNotification(env, {
        noteId: note.id,
        userId: note.user_id,
        recipientEmail: note.user_email.trim(),
        reminderType: 'due',
        scheduledFor: note.reminder_at,
        subject: emailData.subject,
        status: result.ok ? 'sent' : 'failed',
        provider: pushRes.sent > 0 ? `${result.provider}+push` : result.provider,
        errorMessage: result.error,
      });

      if (result.ok || pushRes.sent > 0) {
        if (note.reminder_repeat !== 'none') {
          // Advance recurring reminder to next future occurrence
          let nextAt: string | null = null;
          if (note.reminder_repeat === 'hourly') {
            const diffMs = Math.max(0, now.getTime() - dueDate.getTime());
            const steps = Math.floor(diffMs / (60 * 60 * 1000)) + 1;
            nextAt = new Date(dueDate.getTime() + steps * 60 * 60 * 1000).toISOString();
          } else {
            nextAt = computeNextRecurrence(note.reminder_at, note.reminder_repeat, tz);
            let guard = 0;
            while (nextAt && new Date(nextAt).getTime() <= now.getTime() && guard < 366) {
              nextAt = computeNextRecurrence(nextAt, note.reminder_repeat, tz);
              guard++;
            }
          }
          await env.DB.prepare(
            `UPDATE notes
             SET reminder_at = ?, last_advance_notified_for = NULL, last_due_notified_for = NULL, updated_at = ?
             WHERE id = ?`
          )
            .bind(nextAt, nowStr, note.id)
            .run();
        } else {
          await env.DB.prepare('UPDATE notes SET last_due_notified_for = ? WHERE id = ?')
            .bind(note.reminder_at, note.id)
            .run();
        }
        summary.sent++;
      } else {
        summary.failed++;
      }
    }
  }

  if (summary.sent > 0 || summary.failed > 0 || summary.skipped > 0) {
    await logAuditEvent(env, {
      category: 'system',
      action: 'cron.reminders.run',
      severity: summary.failed > 0 ? 'warning' : 'info',
      actorAccountId: 'system:cron',
      detail: `ตรวจ ${summary.checked} รายการ · ส่งสำเร็จ ${summary.sent} · ล้มเหลว ${summary.failed} · ข้าม ${summary.skipped}`,
    });
  }

  return summary;
}

export async function sendTestEmail(env: Env, userId: string, toEmail: string, userName: string): Promise<{ ok: boolean; error?: string }> {
  const emailSettings = await getEffectiveEmailSettings(env);
  const appName = emailSettings.displayName || env.APP_NAME || 'NoteSaw';
  const appUrl = emailSettings.appUrl || env.APP_URL || 'http://localhost:8787';
  const nowStr = nowIso();
  const dueFormatted = formatThaiDateTime(nowStr, env.APP_TIMEZONE || DEFAULT_TIMEZONE);

  const emailData = buildReminderEmailHtml({
    appName,
    appUrl,
    userName,
    noteId: '',
    noteTitle: 'ทดสอบการส่งอีเมลแจ้งเตือนจากระบบ NoteSaw',
    noteContent: 'หากคุณได้รับอีเมลฉบับนี้ แสดงว่าการตั้งค่าระบบส่งอีเมลแจ้งเตือนทำงานเรียบร้อยแล้ว',
    dueDateFormatted: dueFormatted,
    reminderType: 'test',
    advanceHours: 0,
  });

  const result = await sendEmail(
    env,
    {
      to: toEmail,
      toName: userName,
      subject: emailData.subject,
      html: emailData.html,
      text: emailData.text,
    },
    emailSettings
  );

  await logNotification(env, {
    noteId: null,
    userId,
    recipientEmail: toEmail,
    reminderType: 'test',
    scheduledFor: nowStr,
    subject: emailData.subject,
    status: result.ok ? 'sent' : 'failed',
    provider: result.provider,
    errorMessage: result.error,
  });

  return { ok: result.ok, error: result.error };
}
