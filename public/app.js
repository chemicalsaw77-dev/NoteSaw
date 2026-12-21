// NoteSaw lightweight client helpers (CSP-compliant, zero inline scripts)

// 1) Confirmation dialogs for forms with data-confirm="..."
document.addEventListener('submit', function (event) {
  var form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  var msg = form.getAttribute('data-confirm');
  if (msg && !window.confirm(msg)) {
    event.preventDefault();
  }
});

// 2) Client-side square 192x192 WebP/JPEG ultra-compression for profile avatars
(function () {
  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) {
        resolve(blob);
      }, mime, quality);
    });
  }

  async function compressAvatarFile(file) {
    var dataUrl = await new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    var img = await new Promise(function (resolve, reject) {
      var el = new Image();
      el.onload = function () { resolve(el); };
      el.onerror = reject;
      el.src = String(dataUrl);
    });

    var targetSize = 192;
    var canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    var ctx = canvas.getContext('2d');
    if (!ctx) return file;

    // Center-crop to 1:1 square
    var minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    var sx = Math.floor(((img.naturalWidth || img.width) - minSide) / 2);
    var sy = Math.floor(((img.naturalHeight || img.height) - minSide) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

    // Prefer WebP (smallest); fall back to JPEG if browser cannot encode WebP
    var mime = 'image/webp';
    var ext = 'webp';
    var blob = await canvasToBlob(canvas, mime, 0.72);
    if (!blob || blob.type !== 'image/webp') {
      mime = 'image/jpeg';
      ext = 'jpg';
      blob = await canvasToBlob(canvas, mime, 0.72);
    }
    if (!blob) return file;

    // Step down quality if still above 35 KB to keep avatars ultra-lightweight
    var qualities = [0.6, 0.48, 0.38];
    for (var i = 0; i < qualities.length && blob.size > 35 * 1024; i++) {
      var smaller = await canvasToBlob(canvas, mime, qualities[i]);
      if (smaller && smaller.size < blob.size) {
        blob = smaller;
      }
    }

    return new File([blob], 'avatar.' + ext, { type: blob.type || mime });
  }

  document.addEventListener('change', async function (event) {
    var input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (!input.hasAttribute('data-avatar-compress')) return;
    if (!input.files || !input.files[0]) return;

    var originalFile = input.files[0];
    var statusId = input.getAttribute('data-avatar-status');
    var previewId = input.getAttribute('data-avatar-preview');
    var statusEl = statusId ? document.getElementById(statusId) : null;
    var previewEl = previewId ? document.getElementById(previewId) : null;

    if (statusEl) {
      statusEl.textContent = 'กำลังบีบอัดรูปภาพให้ขนาดเล็กที่สุด...';
      statusEl.className = 'small text-primary mt-2';
    }

    try {
      var compressed = await compressAvatarFile(originalFile);

      if (typeof DataTransfer !== 'undefined') {
        var dt = new DataTransfer();
        dt.items.add(compressed);
        input.files = dt.files;
      }

      if (previewEl && previewEl instanceof HTMLImageElement) {
        var reader = new FileReader();
        reader.onload = function () {
          if (typeof reader.result === 'string') {
            previewEl.src = reader.result;
            previewEl.classList.remove('d-none');
            var siblingFallback = previewEl.nextElementSibling;
            if (siblingFallback) siblingFallback.classList.add('d-none');
          }
        };
        reader.readAsDataURL(compressed);
      }

      if (statusEl) {
        var savedPct =
          originalFile.size > 0
            ? Math.max(0, Math.round((1 - compressed.size / originalFile.size) * 100))
            : 0;
        statusEl.textContent =
          'บีบอัดเรียบร้อย: ' +
          formatBytes(originalFile.size) +
          ' → ' +
          formatBytes(compressed.size) +
          ' (ประหยัด ' +
          savedPct +
          '% · 192×192px) กดปุ่ม "บันทึกรูปโปรไฟล์" เพื่ออัปโหลด';
        statusEl.className = 'small text-success fw-medium mt-2';
      }
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = 'ไม่สามารถบีบอัดรูปอัตโนมัติได้ กรุณาเลือกไฟล์รูป JPG/PNG/WebP ขนาดไม่เกิน 512 KB';
        statusEl.className = 'small text-danger mt-2';
      }
    }
  });

  // 3) Auto-compress note image attachments to high-quality WebP (never larger than original!)
  function isCompressibleImage(file) {
    if (file.type && /^image\/(jpeg|png|webp)$/i.test(file.type)) return true;
    return /\.(jpe?g|png|webp)$/i.test(file.name || '');
  }

  function replaceExt(name, newExt) {
    var base = (name || 'image').replace(/\.[^.]+$/, '');
    return (base || 'image') + '.' + newExt;
  }

  async function compressNoteImageSmart(file) {
    var dataUrl = await new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    var img = await new Promise(function (resolve, reject) {
      var el = new Image();
      el.onload = function () { resolve(el); };
      el.onerror = reject;
      el.src = String(dataUrl);
    });

    var origW = img.naturalWidth || img.width;
    var origH = img.naturalHeight || img.height;
    // Preserve high sharpness (up to 1600px on longest side — crisp for text, receipts, and photos)
    var maxSide = 1600;
    var scale = Math.min(1, maxSide / Math.max(origW, origH));
    var w = Math.max(1, Math.round(origW * scale));
    var h = Math.max(1, Math.round(origH * scale));

    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (!ctx) return { file: file, compressed: false };

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    // Encode to WebP at high visual quality (0.82); fallback to JPEG if browser lacks WebP encoding
    var mime = 'image/webp';
    var ext = 'webp';
    var blob = await canvasToBlob(canvas, mime, 0.82);
    if (!blob || blob.type !== 'image/webp') {
      mime = 'image/jpeg';
      ext = 'jpg';
      blob = await canvasToBlob(canvas, mime, 0.84);
    }

    // If still above 900 KB (D1 attachment ceiling is 1 MB), step down gently to guarantee smooth upload
    var fallbackSteps = [
      { side: 1280, q: 0.76 },
      { side: 1024, q: 0.68 },
      { side: 800, q: 0.60 },
    ];
    for (var s = 0; s < fallbackSteps.length && blob && blob.size > 900 * 1024; s++) {
      var st = fallbackSteps[s];
      var sc = Math.min(1, st.side / Math.max(origW, origH));
      canvas.width = Math.max(1, Math.round(origW * sc));
      canvas.height = Math.max(1, Math.round(origH * sc));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      var smaller = await canvasToBlob(canvas, mime, st.q);
      if (smaller && smaller.size < blob.size) {
        blob = smaller;
      }
    }

    // Strict guard: NEVER return a file larger than (or equal to) the original (unless original > 1 MB)
    if (!blob || (blob.size >= file.size && file.size <= 1024 * 1024)) {
      return { file: file, compressed: false };
    }

    return {
      file: new File([blob], replaceExt(file.name, ext), { type: blob.type || mime }),
      compressed: true,
    };
  }

  document.addEventListener('change', async function (event) {
    var input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (!input.hasAttribute('data-note-images-compress')) return;
    if (!input.files || input.files.length === 0) return;

    var statusId = input.getAttribute('data-note-images-status');
    var statusEl = statusId ? document.getElementById(statusId) : null;
    var form = input.form;
    var submitBtn = form ? form.querySelector('button[type="submit"]') : null;

    var originalFiles = Array.from(input.files);
    var hasImages = originalFiles.some(isCompressibleImage);
    if (!hasImages) return;

    if (submitBtn) submitBtn.disabled = true;
    if (statusEl) {
      statusEl.textContent = 'กำลังบีบอัดไฟล์รูปภาพคุณภาพสูง...';
      statusEl.className = 'small text-primary mt-2';
    }

    try {
      var processed = [];
      var origImageBytes = 0;
      var newImageBytes = 0;
      var imageCount = 0;
      var compressedCount = 0;

      for (var i = 0; i < originalFiles.length; i++) {
        var f = originalFiles[i];
        if (isCompressibleImage(f)) {
          imageCount++;
          origImageBytes += f.size;
          var res = await compressNoteImageSmart(f);
          if (res.compressed) compressedCount++;
          newImageBytes += res.file.size;
          processed.push(res.file);
        } else {
          processed.push(f);
        }
      }

      if (typeof DataTransfer !== 'undefined') {
        var dt = new DataTransfer();
        for (var j = 0; j < processed.length; j++) {
          dt.items.add(processed[j]);
        }
        input.files = dt.files;
      }

      if (statusEl) {
        if (compressedCount === 0) {
          statusEl.textContent =
            'ไฟล์รูปภาพ (' +
            formatBytes(origImageBytes) +
            ') มีขนาดเล็กที่สุดอยู่แล้ว ใช้ไฟล์ต้นฉบับโดยไม่ลดคุณภาพ';
          statusEl.className = 'small text-muted mt-2';
        } else {
          var diffPct =
            origImageBytes > 0
              ? Math.max(0, Math.round((1 - newImageBytes / origImageBytes) * 100))
              : 0;
          statusEl.textContent =
            'บีบอัดรูปภาพแล้ว ' +
            compressedCount +
            '/' +
            imageCount +
            ' ไฟล์ (.webp คุณภาพสูง): ' +
            formatBytes(origImageBytes) +
            ' → ' +
            formatBytes(newImageBytes) +
            ' (ประหยัด ' +
            diffPct +
            '%)';
          statusEl.className = 'small text-success fw-medium mt-2';
        }
      }
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = 'ไม่สามารถบีบอัดบางไฟล์ได้ จะอัปโหลดไฟล์ต้นฉบับแทน';
        statusEl.className = 'small text-warning mt-2';
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // 4) Web Push Notifications client controller (Profile page)
  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var rawData = window.atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    for (var i = 0; i < rawData.length; i++) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function detectDeviceLabel() {
    var ua = navigator.userAgent || '';
    if (/iPhone/i.test(ua)) return 'iPhone (Safari PWA)';
    if (/iPad/i.test(ua)) return 'iPad (Safari PWA)';
    if (/Android/i.test(ua)) return 'Android';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Mac OS X/i.test(ua)) return 'macOS';
    return 'Web Browser';
  }

  async function initWebPushUi() {
    var box = document.getElementById('webPushBox');
    if (!box) return;

    var csrf = box.getAttribute('data-csrf') || '';
    var statusEl = document.getElementById('webPushStatus');
    var enableBtn = document.getElementById('webPushEnableBtn');
    var disableBtn = document.getElementById('webPushDisableBtn');

    var isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    var isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      if (statusEl) {
        if (isIos && !isStandalone) {
          statusEl.textContent =
            'บน iPhone/iPad กรุณากดปุ่ม Share → "Add to Home Screen" แล้วเปิด NoteSaw จากไอคอนบนหน้าจอโฮมเพื่อเปิดแจ้งเตือน Push';
          statusEl.className = 'alert alert-info py-2 small mb-3';
        } else {
          statusEl.textContent = 'เบราว์เซอร์นี้ยังไม่รองรับ Web Push Notifications';
          statusEl.className = 'alert alert-secondary py-2 small mb-3';
        }
      }
      if (enableBtn) enableBtn.disabled = true;
      return;
    }

    async function refreshState() {
      try {
        var reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        var sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === 'granted') {
          if (statusEl) {
            statusEl.textContent = 'เครื่องนี้เปิดรับการแจ้งเตือนเด้งหน้าจอ (Web Push) เรียบร้อยแล้ว';
            statusEl.className = 'alert alert-success py-2 small mb-3';
          }
          if (enableBtn) enableBtn.classList.add('d-none');
          if (disableBtn) disableBtn.classList.remove('d-none');
        } else if (Notification.permission === 'denied') {
          if (statusEl) {
            statusEl.textContent =
              'เบราว์เซอร์ถูกตั้งค่าบล็อกการแจ้งเตือนไว้ กรุณาอนุญาต Notifications ในตั้งค่าเบราว์เซอร์สำหรับเว็บไซต์นี้ก่อน';
            statusEl.className = 'alert alert-danger py-2 small mb-3';
          }
          if (enableBtn) enableBtn.classList.remove('d-none');
          if (disableBtn) disableBtn.classList.add('d-none');
        } else {
          if (statusEl) {
            statusEl.textContent = 'เครื่องนี้ยังไม่ได้เปิดรับการแจ้งเตือนเด้งหน้าจอ — กดปุ่มด้านล่างเพื่อเปิดใช้งาน';
            statusEl.className = 'alert alert-light border py-2 small mb-3';
          }
          if (enableBtn) enableBtn.classList.remove('d-none');
          if (disableBtn) disableBtn.classList.add('d-none');
        }
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = 'ไม่สามารถเริ่มต้น Service Worker ได้: ' + (err && err.message ? err.message : String(err));
          statusEl.className = 'alert alert-warning py-2 small mb-3';
        }
      }
    }

    if (enableBtn) {
      enableBtn.addEventListener('click', async function () {
        enableBtn.disabled = true;
        try {
          var perm = await Notification.requestPermission();
          if (perm !== 'granted') {
            await refreshState();
            return;
          }
          var reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
          await navigator.serviceWorker.ready;

          var keyRes = await fetch('/push/public-key', { credentials: 'same-origin' });
          if (!keyRes.ok) throw new Error('โหลด VAPID public key ไม่สำเร็จ');
          var keyData = await keyRes.json();

          var existing = await reg.pushManager.getSubscription();
          var sub =
            existing ||
            (await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
            }));

          var subJson = sub.toJSON();
          var saveRes = await fetch('/push/subscribe', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': csrf,
            },
            body: JSON.stringify({
              endpoint: subJson.endpoint,
              keys: subJson.keys,
              device_label: detectDeviceLabel(),
            }),
          });
          if (!saveRes.ok) {
            var errText = await saveRes.text();
            throw new Error(errText || 'บันทึกข้อมูล Push ไม่สำเร็จ');
          }
          window.location.reload();
        } catch (err) {
          if (statusEl) {
            statusEl.textContent = 'เปิดแจ้งเตือนไม่สำเร็จ: ' + (err && err.message ? err.message : String(err));
            statusEl.className = 'alert alert-danger py-2 small mb-3';
          }
        } finally {
          enableBtn.disabled = false;
        }
      });
    }

    if (disableBtn) {
      disableBtn.addEventListener('click', async function () {
        disableBtn.disabled = true;
        try {
          var reg = await navigator.serviceWorker.getRegistration('/');
          var sub = reg ? await reg.pushManager.getSubscription() : null;
          if (sub) {
            var endpoint = sub.endpoint;
            await sub.unsubscribe();
            await fetch('/push/unsubscribe', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                'X-CSRF-Token': csrf,
              },
              body: JSON.stringify({ endpoint: endpoint }),
            });
          }
          window.location.reload();
        } catch (err) {
          if (statusEl) {
            statusEl.textContent = 'ปิดแจ้งเตือนไม่สำเร็จ: ' + (err && err.message ? err.message : String(err));
            statusEl.className = 'alert alert-danger py-2 small mb-3';
          }
        } finally {
          disableBtn.disabled = false;
        }
      });
    }

    await refreshState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWebPushUi);
  } else {
    initWebPushUi();
  }
})();
