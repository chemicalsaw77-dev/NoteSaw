/**
 * Zero-dependency Web Push Notification implementation for Cloudflare Workers
 * - RFC 8292 VAPID Authentication (ES256 / P-256 JWT)
 * - RFC 8291 + RFC 8188 Message Payload Encryption (aes128gcm)
 * - Automatic VAPID keypair generation & AES-GCM encrypted storage in D1
 */

import { decryptSecret, encryptSecret } from './crypto';
import { nowIso } from './dates';
import type { Env, PushSubscriptionRow } from '../types';

export interface WebPushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export interface VapidKeySet {
  publicKeyB64Url: string;
  privateJwk: JsonWebKey;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, data);
  return new Uint8Array(sig);
}

/**
 * RFC 8291 Section 3.3 & 3.4 + RFC 8188 aes128gcm payload encryption
 */
export async function encryptWebPushPayload(params: {
  userPublicKeyB64Url: string;
  userAuthB64Url: string;
  plaintext: Uint8Array;
  saltOverride?: Uint8Array;
  ephemeralKeyPairOverride?: CryptoKeyPair;
}): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlToBytes(params.userPublicKeyB64Url);
  const authSecret = base64UrlToBytes(params.userAuthB64Url);

  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Invalid p256dh public key');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid auth secret length');
  }

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair =
    params.ephemeralKeyPairOverride ??
    ((await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    )) as CryptoKeyPair);

  const asPublicBytes = new Uint8Array(
    (await crypto.subtle.exportKey('raw', asKeyPair.publicKey)) as ArrayBuffer
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      asKeyPair.privateKey,
      256
    )
  );

  const encoder = new TextEncoder();

  // Step 1: Derive IKM from ecdhSecret + authSecret (RFC 8291 Section 3.3)
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(
    encoder.encode('WebPush: info\0'),
    uaPublicBytes,
    asPublicBytes,
    new Uint8Array([0x01])
  );
  const ikm = await hmacSha256(prkKey, keyInfo);

  // Step 2: Derive CEK (16 bytes) & NONCE (12 bytes) from IKM + random 16-byte salt (RFC 8291 Section 3.4)
  const salt = params.saltOverride ?? crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);

  const cekInfo = concatBytes(encoder.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([0x01]));
  const cek = (await hmacSha256(prk, cekInfo)).slice(0, 16);

  const nonceInfo = concatBytes(encoder.encode('Content-Encoding: nonce\0'), new Uint8Array([0x01]));
  const nonce = (await hmacSha256(prk, nonceInfo)).slice(0, 12);

  // Step 3: Encrypt plaintext + 0x02 final-record delimiter with AES-128-GCM
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const paddedPlaintext = concatBytes(params.plaintext, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, paddedPlaintext)
  );

  // Step 4: RFC 8188 aes128gcm header: salt (16) || rs (4 BE = 4096) || idlen (1 = 65) || asPublic (65) || ciphertext
  const rsBytes = new Uint8Array(4);
  new DataView(rsBytes.buffer).setUint32(0, 4096, false);

  return concatBytes(salt, rsBytes, new Uint8Array([asPublicBytes.length]), asPublicBytes, ciphertext);
}

/**
 * RFC 8292 VAPID ES256 JWT Authorization header
 */
async function buildVapidAuthHeader(
  endpoint: string,
  subject: string,
  vapid: VapidKeySet
): Promise<string> {
  const origin = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const encoder = new TextEncoder();

  const headerB64 = bytesToBase64Url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64 = bytesToBase64Url(
    encoder.encode(JSON.stringify({ aud: origin, exp, sub: subject }))
  );
  const unsigned = `${headerB64}.${payloadB64}`;

  const privateKey = await crypto.subtle.importKey(
    'jwk',
    vapid.privateJwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      encoder.encode(unsigned)
    )
  );

  const jwt = `${unsigned}.${bytesToBase64Url(signature)}`;
  return `vapid t=${jwt}, k=${vapid.publicKeyB64Url}`;
}

function getVapidEncryptionSecret(env: Env): string {
  return env.SESSION_SECRET || env.ADMIN_INIT_PASSWORD || 'notesaw-local-encryption-key';
}

export async function getOrCreateVapidKeys(env: Env): Promise<VapidKeySet> {
  const rows = await env.DB.prepare(
    "SELECT key, value FROM system_settings WHERE key IN ('vapid_public_key', 'vapid_private_jwk_enc')"
  ).all<{ key: string; value: string }>();

  const map: Record<string, string> = {};
  for (const r of rows.results) {
    map[r.key] = r.value;
  }

  const encSecret = getVapidEncryptionSecret(env);

  if (map['vapid_public_key'] && map['vapid_private_jwk_enc']) {
    const jwkStr = await decryptSecret(map['vapid_private_jwk_enc'], encSecret);
    if (jwkStr) {
      try {
        const privateJwk = JSON.parse(jwkStr) as JsonWebKey;
        if (privateJwk && privateJwk.d) {
          return { publicKeyB64Url: map['vapid_public_key'], privateJwk };
        }
      } catch {
        // regenerate below if corrupted
      }
    }
  }

  const keyPair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;

  const rawPub = new Uint8Array(
    (await crypto.subtle.exportKey('raw', keyPair.publicKey)) as ArrayBuffer
  );
  const publicKeyB64Url = bytesToBase64Url(rawPub);
  const privateJwk = (await crypto.subtle.exportKey('jwk', keyPair.privateKey)) as JsonWebKey;
  const encryptedJwk = await encryptSecret(JSON.stringify(privateJwk), encSecret);
  const now = nowIso();

  await env.DB.prepare(
    `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
    .bind('vapid_public_key', publicKeyB64Url, now)
    .run();

  await env.DB.prepare(
    `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  )
    .bind('vapid_private_jwk_enc', encryptedJwk, now)
    .run();

  return { publicKeyB64Url, privateJwk };
}

/** Validate push subscription endpoint strictly (HTTPS only, blocks private/local hosts to prevent SSRF) */
export function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host === '::1' ||
      host === '0.0.0.0'
    ) {
      return false;
    }
    return endpoint.length <= 1024;
  } catch {
    return false;
  }
}

export async function sendWebPushToUser(
  env: Env,
  userId: string,
  payload: WebPushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  const subsRes = await env.DB.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?')
    .bind(userId)
    .all<PushSubscriptionRow>();

  if (subsRes.results.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const vapid = await getOrCreateVapidKeys(env);
  const subjectEmail = (env.GMAIL_USER || env.ADMIN_INIT_EMAIL || 'admin@notesaw.local').trim();
  const subject = subjectEmail.includes('@') ? `mailto:${subjectEmail}` : 'https://notesaw.local';
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  let sent = 0;
  let failed = 0;
  let removed = 0;

  for (const sub of subsRes.results) {
    if (!isValidPushEndpoint(sub.endpoint)) {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
      removed++;
      continue;
    }

    try {
      const encryptedBody = await encryptWebPushPayload({
        userPublicKeyB64Url: sub.p256dh,
        userAuthB64Url: sub.auth,
        plaintext,
      });

      const authHeader = await buildVapidAuthHeader(sub.endpoint, subject, vapid);

      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
          Urgency: 'high',
        },
        body: encryptedBody,
      });

      if (res.status >= 200 && res.status < 300) {
        sent++;
      } else if (res.status === 404 || res.status === 410) {
        // Subscription expired or unsubscribed by browser — clean up automatically
        await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
        removed++;
      } else {
        failed++;
        console.error('[WebPush] failed:', res.status, await res.text().catch(() => ''));
      }
    } catch (err) {
      failed++;
      console.error('[WebPush] error:', err);
    }
  }

  return { sent, failed, removed };
}
