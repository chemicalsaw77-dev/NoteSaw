import { connect } from 'cloudflare:sockets';
import { getEffectiveEmailSettings, type EffectiveEmailSettings } from './settings';
import type { Env } from '../types';

export interface EmailPayload {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailResult {
  ok: boolean;
  provider: string;
  error?: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function wrapBase64(b64: string, lineLength = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += lineLength) {
    lines.push(b64.slice(i, i + lineLength));
  }
  return lines.join('\r\n');
}

function encodeMimeHeader(value: string): string {
  // RFC 2047 UTF-8 Base64 encoding for Thai / non-ASCII subjects & display names
  if (/^[\x20-\x7E]*$/.test(value)) {
    return value;
  }
  return `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function buildReminderEmailHtml(params: {
  appName: string;
  appUrl: string;
  userName: string;
  noteId: string;
  noteTitle: string;
  noteContent: string;
  dueDateFormatted: string;
  reminderType: 'advance' | 'due' | 'test';
  advanceHours: number;
}): { subject: string; html: string; text: string } {
  const {
    appName,
    appUrl,
    userName,
    noteId,
    noteTitle,
    noteContent,
    dueDateFormatted,
    reminderType,
    advanceHours,
  } = params;

  const advanceText =
    advanceHours >= 24 && advanceHours % 24 === 0
      ? `${advanceHours / 24} วัน`
      : `${advanceHours} ชั่วโมง`;

  const badgeText =
    reminderType === 'advance'
      ? `แจ้งเตือนล่วงหน้า ${advanceText}`
      : reminderType === 'test'
        ? 'ทดสอบระบบแจ้งเตือนอีเมล'
        : 'ถึงกำหนดแจ้งเตือนแล้ว';

  const badgeColor =
    reminderType === 'advance' ? '#0d6efd' : reminderType === 'test' ? '#6c757d' : '#dc3545';

  const subjectPrefix =
    reminderType === 'advance'
      ? `[แจ้งล่วงหน้า ${advanceText}]`
      : reminderType === 'test'
        ? '[ทดสอบ]'
        : '[ถึงกำหนด]';

  const subject = `${subjectPrefix} ${noteTitle} — ${appName}`;
  const baseUrl = appUrl.replace(/\/$/, '');
  const noteLink = noteId ? `${baseUrl}/notes/${noteId}` : `${baseUrl}/`;
  const excerpt = noteContent.trim().slice(0, 600);

  const html = `<!DOCTYPE html>
<html lang="th">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#212529;">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:#0d6efd;color:#ffffff;padding:20px 24px;">
      <h2 style="margin:0;font-size:20px;">${escapeHtml(appName)}</h2>
      <p style="margin:4px 0 0;font-size:13px;opacity:0.9;">ระบบแจ้งเตือนบันทึกโน้ตความจำ</p>
    </div>
    <div style="padding:24px;">
      <span style="display:inline-block;background:${badgeColor};color:#ffffff;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;">
        ${escapeHtml(badgeText)}
      </span>
      <p style="margin:16px 0 8px;">สวัสดีคุณ <strong>${escapeHtml(userName)}</strong>,</p>
      <h3 style="margin:12px 0 8px;font-size:18px;color:#0f172a;">${escapeHtml(noteTitle)}</h3>
      <p style="margin:0 0 16px;color:#475569;font-size:14px;">
        <strong>วันและเวลาที่กำหนด:</strong> ${escapeHtml(dueDateFormatted)}
      </p>
      ${
        excerpt
          ? `<div style="background:#f8fafc;border-left:4px solid ${badgeColor};padding:12px 16px;border-radius:6px;white-space:pre-line;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(excerpt)}${noteContent.length > 600 ? '...' : ''}</div>`
          : ''
      }
      <div style="margin-top:24px;">
        <a href="${escapeHtml(noteLink)}" style="display:inline-block;background:#0d6efd;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;font-size:14px;">
          เปิดดูโน้ตฉบับเต็ม
        </a>
      </div>
    </div>
    <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
      อีเมลนี้ส่งอัตโนมัติจากระบบ ${escapeHtml(appName)} กรุณาอย่าตอบกลับอีเมลนี้
    </div>
  </div>
</body>
</html>`;

  const text = `${appName} - ${badgeText}\n\nสวัสดีคุณ ${userName}\nหัวข้อ: ${noteTitle}\nวันและเวลาที่กำหนด: ${dueDateFormatted}\n\n${excerpt}\n\nเปิดดูโน้ต: ${noteLink}`;

  return { subject, html, text };
}

function parseFromHeader(fromStr: string): { name: string; email: string } {
  const match = /^(.*)<([^>]+)>$/.exec(fromStr.trim());
  if (match) {
    return { name: match[1].trim().replace(/^"|"$/g, ''), email: match[2].trim() };
  }
  return { name: 'NoteSaw', email: fromStr.trim() };
}

async function sendViaGmailSmtp(
  env: Env,
  settings: EffectiveEmailSettings,
  payload: EmailPayload
): Promise<EmailResult> {
  const gmailUser = settings.gmailUser.trim();
  const gmailAppPassword = settings.gmailAppPassword.replace(/\s+/g, '');
  const smtpHost = (env.SMTP_HOST || 'smtp.gmail.com').trim();
  const smtpPort = Number(env.SMTP_PORT || '465') || 465;

  if (!gmailUser || !gmailAppPassword) {
    return {
      ok: false,
      provider: 'gmail',
      error: 'ยังไม่ได้ตั้งค่า Gmail หรือ App Password (กรุณาตั้งค่าที่หน้า Admin → ตั้งค่าอีเมล)',
    };
  }

  const displayName = sanitizeHeaderValue(settings.displayName || env.APP_NAME || 'NoteSaw');
  const recipient = sanitizeHeaderValue(payload.to);
  const subject = sanitizeHeaderValue(payload.subject);

  const safeEmailRegex = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  if (!safeEmailRegex.test(gmailUser) || !safeEmailRegex.test(recipient)) {
    return {
      ok: false,
      provider: 'gmail',
      error: 'รูปแบบอีเมลผู้ส่งหรือผู้รับไม่ถูกต้อง',
    };
  }

  const socket = connect(
    { hostname: smtpHost, port: smtpPort },
    { secureTransport: 'on', allowHalfOpen: false }
  );

  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let buffer = '';

  const readResponse = async (): Promise<{ code: number; raw: string }> => {
    while (true) {
      const lines = buffer.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i];
        if (/^\d{3} /.test(line)) {
          const consumed = lines.slice(0, i + 1).join('\r\n');
          buffer = lines.slice(i + 1).join('\r\n');
          return { code: Number(line.slice(0, 3)), raw: consumed };
        }
      }
      const { value, done } = await reader.read();
      if (done) {
        throw new Error(`SMTP connection closed unexpectedly (${buffer.trim()})`);
      }
      buffer += decoder.decode(value, { stream: true });
    }
  };

  const sendCommand = async (cmd: string, expectedCodes: number[]): Promise<string> => {
    await writer.write(encoder.encode(`${cmd}\r\n`));
    const res = await readResponse();
    if (!expectedCodes.includes(res.code)) {
      throw new Error(`SMTP error ${res.code}: ${res.raw.slice(0, 220)}`);
    }
    return res.raw;
  };

  try {
    const greeting = await readResponse();
    if (greeting.code !== 220) {
      throw new Error(`SMTP greeting failed (${greeting.code}): ${greeting.raw.slice(0, 200)}`);
    }

    await sendCommand('EHLO notesaw.local', [250]);
    await sendCommand('AUTH LOGIN', [334]);
    await sendCommand(utf8ToBase64(gmailUser), [334]);
    await sendCommand(utf8ToBase64(gmailAppPassword), [235]);

    await sendCommand(`MAIL FROM:<${gmailUser}>`, [250]);
    await sendCommand(`RCPT TO:<${recipient}>`, [250, 251]);
    await sendCommand('DATA', [354]);

    const boundary = `----=_Part_${crypto.randomUUID().replace(/-/g, '')}`;
    const messageId = `<${crypto.randomUUID()}@notesaw.local>`;
    const dateHeader = new Date().toUTCString();
    const fromHeader = `${encodeMimeHeader(displayName)} <${gmailUser}>`;
    const toHeader = payload.toName
      ? `${encodeMimeHeader(sanitizeHeaderValue(payload.toName))} <${recipient}>`
      : recipient;

    const mimeMessage = [
      `Date: ${dateHeader}`,
      `Message-ID: ${messageId}`,
      `From: ${fromHeader}`,
      `To: ${toHeader}`,
      `Subject: ${encodeMimeHeader(subject)}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="utf-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(utf8ToBase64(payload.text)),
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset="utf-8"',
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64(utf8ToBase64(payload.html)),
      '',
      `--${boundary}--`,
      '.',
    ].join('\r\n');

    await sendCommand(mimeMessage, [250]);
    try {
      await sendCommand('QUIT', [221]);
    } catch {
      // ignore QUIT errors after mail is already accepted
    }

    return { ok: true, provider: 'gmail' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const friendly = msg.includes('535')
      ? 'ยืนยันตัวตน Gmail ไม่สำเร็จ (535) — กรุณาตรวจสอบ GMAIL_USER และรหัส App Password 16 หลัก (ต้องเปิด 2-Step Verification)'
      : msg;
    return { ok: false, provider: 'gmail', error: friendly };
  } finally {
    try {
      writer.releaseLock();
    } catch {
      // ignore
    }
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
    try {
      await socket.close();
    } catch {
      // ignore
    }
  }
}

export async function sendEmail(
  env: Env,
  payload: EmailPayload,
  preloadedSettings?: EffectiveEmailSettings
): Promise<EmailResult> {
  const settings = preloadedSettings ?? (await getEffectiveEmailSettings(env));
  const provider = settings.provider;
  const parsedFrom = parseFromHeader(settings.emailFrom);
  const displayName = sanitizeHeaderValue(settings.displayName || parsedFrom.name || 'NoteSaw');
  const formattedFrom = `${displayName} <${parsedFrom.email}>`;

  if (provider === 'console') {
    console.log('=== [DEV EMAIL] ===');
    console.log(`From: ${settings.gmailUser ? `${displayName} <${settings.gmailUser}>` : formattedFrom}`);
    console.log(`To: ${payload.to}`);
    console.log(`Subject: ${payload.subject}`);
    console.log(payload.text);
    console.log('===================');
    return { ok: true, provider: 'console' };
  }

  if (provider === 'gmail') {
    return sendViaGmailSmtp(env, settings, payload);
  }

  if (!settings.emailApiKey) {
    return { ok: false, provider, error: 'ยังไม่ได้ตั้งค่า EMAIL_API_KEY (ตั้งค่าได้ที่หน้า Admin → ตั้งค่าอีเมล)' };
  }

  try {
    if (provider === 'resend') {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${settings.emailApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: formattedFrom,
          to: [payload.to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        return { ok: false, provider: 'resend', error: `Resend HTTP ${res.status}: ${body.slice(0, 300)}` };
      }
      return { ok: true, provider: 'resend' };
    }

    if (provider === 'brevo') {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': settings.emailApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: displayName, email: parsedFrom.email },
          to: [{ email: payload.to, name: payload.toName || payload.to }],
          subject: payload.subject,
          htmlContent: payload.html,
          textContent: payload.text,
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        return { ok: false, provider: 'brevo', error: `Brevo HTTP ${res.status}: ${body.slice(0, 300)}` };
      }
      return { ok: true, provider: 'brevo' };
    }

    return { ok: false, provider, error: `ไม่รองรับ EMAIL_PROVIDER: ${provider}` };
  } catch (err) {
    return {
      ok: false,
      provider,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
