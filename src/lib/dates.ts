import type { NoteRow, ReminderRepeat } from '../types';

export const DEFAULT_TIMEZONE = 'Asia/Bangkok';
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

export function nowIso(): string {
  return new Date().toISOString();
}

function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
  if (timeZone === 'Asia/Bangkok') {
    return 420;
  }
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== 'literal') {
        map[p.type] = Number(p.value);
      }
    }
    const asUtc = Date.UTC(map.year, map.month - 1, map.day, map.hour, map.minute, map.second);
    return Math.round((asUtc - date.getTime()) / 60000);
  } catch {
    return 420;
  }
}

/**
 * Convert HTML <input type="datetime-local"> string ("YYYY-MM-DDTHH:mm")
 * interpreted in the given timezone to a UTC ISO string.
 */
export function localInputToUtcIso(localValue: string, timeZone = DEFAULT_TIMEZONE): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || '0');

  const approxUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  const offsetMinutes = getTimeZoneOffsetMinutes(approxUtc, timeZone);
  const actualUtcMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60000;
  const result = new Date(actualUtcMs);
  return Number.isNaN(result.getTime()) ? null : result.toISOString();
}

/**
 * Convert a UTC ISO string to "YYYY-MM-DDTHH:mm" in the given timezone
 * for populating HTML <input type="datetime-local">.
 */
export function utcIsoToLocalInput(utcIso: string | null, timeZone = DEFAULT_TIMEZONE): string {
  if (!utcIso) return '';
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return '';

  const offsetMinutes = getTimeZoneOffsetMinutes(date, timeZone);
  const local = new Date(date.getTime() + offsetMinutes * 60000);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, '0');
  const d = String(local.getUTCDate()).padStart(2, '0');
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function utcIsoToLocalParts(
  utcIso: string | null,
  timeZone = DEFAULT_TIMEZONE
): { date: string; hour: string; minute: string } {
  const full = utcIsoToLocalInput(utcIso, timeZone);
  if (!full || !full.includes('T')) {
    return { date: '', hour: '09', minute: '00' };
  }
  const [datePart, timePart] = full.split('T');
  const [hour = '09', minute = '00'] = timePart.split(':');
  return { date: datePart, hour, minute };
}

export function formatThaiDateTime(utcIso: string | null, timeZone = DEFAULT_TIMEZONE): string {
  if (!utcIso) return '-';
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return '-';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date) + ' น.';
  } catch {
    return new Date(date.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatThaiDate(utcIso: string | null, timeZone = DEFAULT_TIMEZONE): string {
  if (!utcIso) return '-';
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return '-';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return utcIso.slice(0, 10);
  }
}

export function subtractHoursUtc(utcIso: string, hours: number): Date {
  const date = new Date(utcIso);
  return new Date(date.getTime() - hours * 60 * 60 * 1000);
}

/**
 * Compute next recurrence timestamp preserving local wall-clock time.
 */
export function computeNextRecurrence(
  currentUtcIso: string,
  repeat: ReminderRepeat,
  timeZone = DEFAULT_TIMEZONE
): string | null {
  if (repeat === 'none') return null;

  const date = new Date(currentUtcIso);
  if (Number.isNaN(date.getTime())) return null;

  if (repeat === 'hourly') {
    return new Date(date.getTime() + 60 * 60 * 1000).toISOString();
  }

  const offsetMinutes = getTimeZoneOffsetMinutes(date, timeZone);
  const local = new Date(date.getTime() + offsetMinutes * 60000);

  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();
  const hour = local.getUTCHours();
  const minute = local.getUTCMinutes();
  const second = local.getUTCSeconds();

  let nextLocal: Date;
  if (repeat === 'daily') {
    nextLocal = new Date(Date.UTC(year, month, day + 1, hour, minute, second));
  } else if (repeat === 'weekly') {
    nextLocal = new Date(Date.UTC(year, month, day + 7, hour, minute, second));
  } else if (repeat === 'monthly') {
    const targetMonthIndex = month + 1;
    const maxDay = new Date(Date.UTC(year, targetMonthIndex + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, maxDay);
    nextLocal = new Date(Date.UTC(year, targetMonthIndex, clampedDay, hour, minute, second));
  } else {
    const targetYear = year + 1;
    const maxDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, maxDay);
    nextLocal = new Date(Date.UTC(targetYear, month, clampedDay, hour, minute, second));
  }

  const nextUtcMs = nextLocal.getTime() - offsetMinutes * 60000;
  return new Date(nextUtcMs).toISOString();
}

export type ReminderBucket = 'overdue' | 'today' | 'upcoming7' | 'later' | 'done' | 'none';

export function getReminderBucket(
  note: Pick<NoteRow, 'reminder_enabled' | 'reminder_at' | 'reminder_completed'>,
  now = new Date(),
  timeZone = DEFAULT_TIMEZONE
): ReminderBucket {
  if (!note.reminder_enabled || !note.reminder_at) return 'none';
  if (note.reminder_completed) return 'done';

  const due = new Date(note.reminder_at);
  if (Number.isNaN(due.getTime())) return 'none';
  if (due.getTime() < now.getTime()) return 'overdue';

  const offsetMinutes = getTimeZoneOffsetMinutes(now, timeZone);
  const localNow = new Date(now.getTime() + offsetMinutes * 60000);
  const localDue = new Date(due.getTime() + offsetMinutes * 60000);

  const isSameLocalDay =
    localNow.getUTCFullYear() === localDue.getUTCFullYear() &&
    localNow.getUTCMonth() === localDue.getUTCMonth() &&
    localNow.getUTCDate() === localDue.getUTCDate();

  if (isSameLocalDay) return 'today';

  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  if (due.getTime() - now.getTime() <= sevenDaysMs) return 'upcoming7';

  return 'later';
}

export function repeatLabelThai(repeat: ReminderRepeat): string {
  switch (repeat) {
    case 'hourly':
      return 'ซ้ำทุกชั่วโมง';
    case 'daily':
      return 'ซ้ำทุกวัน';
    case 'weekly':
      return 'ซ้ำทุกสัปดาห์';
    case 'monthly':
      return 'ซ้ำทุกเดือน';
    case 'yearly':
      return 'ซ้ำทุกปี';
    default:
      return 'ครั้งเดียว';
  }
}

export function advanceLabelThai(hours: number): string {
  if (hours <= 0) return 'แจ้งเตือนวันจริง';
  if (hours >= 24 && hours % 24 === 0) {
    return `แจ้งล่วงหน้า ${hours / 24} วัน`;
  }
  return `แจ้งล่วงหน้า ${hours} ชั่วโมง`;
}
