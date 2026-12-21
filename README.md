# NoteSaw — เว็บบันทึกโน้ตความจำส่วนตัวพร้อมแจ้งเตือนทางอีเมล

เว็บแอปพลิเคชันแบบ **Multi-Page มาตรฐาน (MPA)** พัฒนาด้วย **Cloudflare Workers (Hono TypeScript) + Cloudflare D1 (Free 100%) + Cron Triggers + Bootstrap 5.3 Stable** ออกแบบสำหรับกลุ่มผู้ใช้ไม่เกิน 10 คน **ฟรี 100% ไม่ต้องใช้ R2 ไม่ต้องผูกบัตรเครดิต**

---

## ฟีเจอร์หลัก

1. **ระบบสมาชิกแบบ Account ID (Admin สร้างให้เท่านั้น)**
   - ปิดหน้าสมัครสมาชิกสาธารณะ มีเฉพาะผู้ดูแลระบบสร้างบัญชีให้ได้
   - เข้าสู่ระบบด้วย `Account ID` (ไม่อนุญาตให้ใช้อีเมลเป็นตัว Login)
   - เก็บอีเมลไว้สำหรับส่งการแจ้งเตือนเท่านั้น
   - **บังคับเปลี่ยนรหัสผ่านเมื่อ Login ครั้งแรก** (หลัง Admin สร้างบัญชีหรือรีเซ็ตรหัสผ่าน)
   - ระบบป้องกันการเดารหัสผ่าน (Login Rate Limit ล็อกชั่วคราวหลังกรอกผิด 5 ครั้ง)
2. **โน้ตส่วนตัว 100%**
   - เห็นเฉพาะเจ้าของบัญชี แยกสิทธิ์ระดับ Query ทั้งใน D1 และ R2
   - รองรับหมวดหมู่พร้อมสีป้าย, สีแถบการ์ด, ปักหมุด (Pin), ค้นหาและกรอง, เก็บเข้าคลัง (Archive)
   - รองรับแนบรูปภาพและไฟล์เอกสารใน **Cloudflare D1 Free** (สูงสุด 5 ไฟล์/โน้ต, 1 MB/ไฟล์, แบ่งสัดส่วน 250 MB ไฟล์ / 250 MB โน้ตและระบบ จากโควตาฟรี 500 MB · บีบอัดรูปอัตโนมัติเป็น WebP คุณภาพสูง)
   - สำรองข้อมูลส่วนตัวเป็น **JSON / CSV** ได้ตลอดเวลา
3. **ระบบแจ้งเตือนวันผ่านทางอีเมล**
   - ตั้งวัน-เวลาแจ้งเตือนระบบ 24 ชั่วโมง (00:00–23:59 น. เวลาประเทศไทย `Asia/Bangkok`)
   - แจ้งเตือนล่วงหน้า (1 / 3 / 7 วัน) และแจ้งเตือนวันจริง
   - แจ้งเตือนซ้ำ (รายชั่วโมง / รายวัน / รายสัปดาห์ / รายเดือน / รายปี)
   - หน้า Dashboard แยกดู **เลยกำหนด / วันนี้ / 7 วันข้างหน้า** พร้อมปุ่มกด "เสร็จแล้ว"
   - ทำงานอัตโนมัติด้วย **Cloudflare Cron Triggers** ทุก 15 นาที (`*/15 * * * *`) พร้อม `notification_logs` ป้องกันส่งซ้ำ
   - รองรับการส่งอีเมลผ่าน **Google / Gmail App Password** (`smtp.gmail.com:465` TLS ผ่าน `cloudflare:sockets` โดยตรง) รวมถึง **Resend** และ **Brevo**
4. **แยกหน้า Admin Portal ชัดเจน (`/manage-admin`)**
   - ใช้ Layout และ Session Cookie แยกจากหน้าเว็บผู้ใช้โดยสมบูรณ์
   - จัดการสร้าง/แก้ไข/ระงับ/ลบบัญชีสมาชิก, รีเซ็ตรหัสผ่าน, **ตั้งค่า Gmail App Password + ชื่อผู้ส่ง (Display Name)** ได้จากหน้าเว็บ Admin โดยตรง (เข้ารหัส AES-GCM ก่อนจัดเก็บใน D1), ดูประวัติการส่งอีเมล, ทดสอบส่งอีเมล
   - Admin ไม่สามารถเปิดดูเนื้อหาโน้ตส่วนตัวของสมาชิกได้ (ดูได้เฉพาะยอดสถิติรวม)
5. **Responsive เต็มรูปแบบ + PWA พื้นฐาน**
   - ใช้ **Bootstrap 5.3.9 (Stable)** + Bootstrap Icons
   - รองรับ Windows, macOS, Android, iPhone, Tablet, iPad และกด Add to Home Screen ได้

---

## โครงสร้างโปรเจกต์

```text
NoteSaw/
├── migrations/
│   └── 0001_initial.sql          # โครงสร้างตาราง Cloudflare D1
├── public/
│   ├── manifest.json             # PWA Manifest
│   ├── icon.svg                  # ไอคอนแอป
│   └── styles.css                # สไตล์เพิ่มเติมบน Bootstrap 5.3
├── src/
│   ├── index.ts                  # Worker Entrypoint + Cron Handler
│   ├── types.ts                  # TypeScript Interfaces & Cloudflare Bindings
│   ├── lib/
│   │   ├── auth.ts               # Session (แยก user/admin), Rate Limit, Admin Seed
│   │   ├── crypto.ts             # PBKDF2-SHA256 (Web Crypto API) & Validation
│   │   ├── csrf.ts               # CSRF Protection
│   │   ├── dates.ts              # เวลาไทย (Asia/Bangkok) & คำนวณแจ้งเตือนซ้ำ
│   │   ├── email.ts              # ส่งอีเมลผ่าน Resend / Brevo / Console
│   │   ├── r2.ts                 # อัปโหลด/ดาวน์โหลด/ลบไฟล์บน Cloudflare R2
│   │   └── reminders.ts          # ประมวลผลการแจ้งเตือนและบันทึก Log
│   ├── routes/
│   │   ├── auth.tsx              # /login, /logout, /force-change-password, /profile
│   │   ├── notes.tsx             # /, /notes/*, /categories/*, /attachments/*, /export.*
│   │   └── admin.tsx             # /manage-admin/* (แยกต่างหาก)
│   └── views/
│       ├── layout.tsx            # Layout หน้าผู้ใช้ (Bootstrap 5.3)
│       ├── admin-layout.tsx      # Layout หน้า Admin (แยกต่างหาก)
│       ├── components.tsx        # Badge, Alert, CSRF Input
│       ├── auth-pages.tsx        # หน้า Login, เปลี่ยนรหัสผ่าน, โปรไฟล์
│       ├── user-pages.tsx        # Dashboard, โน้ต, ฟอร์มโน้ต, หมวดหมู่
│       └── admin-pages.tsx       # หน้า Admin Dashboard, สมาชิก, Log อีเมล
├── wrangler.jsonc                # ค่าตั้งค่า Cloudflare Worker, D1, R2, Cron
├── package.json
└── tsconfig.json
```

---

## การติดตั้งและทดสอบบนเครื่อง (Local Development)

> ต้องมี **Node.js 20 LTS ขึ้นไป** ติดตั้งบนเครื่องก่อน (ดาวน์โหลดจาก https://nodejs.org/ หรือรัน `winget install OpenJS.NodeJS.LTS`)

```powershell
# 1. ติดตั้ง Dependencies
npm install

# 2. สร้างไฟล์ .dev.vars จากไฟล์ตัวอย่าง
Copy-Item .dev.vars.example .dev.vars

# 3. รัน Migration สร้างตารางใน D1 จำลองบนเครื่อง
npm run db:migrate:local

# 4. เปิดเซิร์ฟเวอร์พัฒนา (http://localhost:8787)
npm run dev
```

- **หน้าผู้ใช้ทั่วไป**: `http://localhost:8787/login`
- **หน้า Admin Portal**: `http://localhost:8787/manage-admin/login`
  - บัญชีเริ่มต้นตามไฟล์ `.dev.vars`: Account ID = `admin` / รหัสผ่าน = `Admin@ChangeMe123` (ระบบจะสร้างให้อัตโนมัติเมื่อเปิดหน้า Login ครั้งแรก)

---

## ขั้นตอน Deploy ขึ้น Cloudflare ฟรี (พร้อมผูก Domain ของคุณ)

### 1. เข้าสู่ระบบ Wrangler
```powershell
npx wrangler login
```

### 2. สร้างฐานข้อมูล Cloudflare D1 (ฟรี 100% ไม่ต้องใช้ R2 ไม่ต้องผูกบัตร)
```powershell
# สร้าง D1 Database
npx wrangler d1 create notesaw-db

# นำ database_id ที่ได้ไปแทนที่ "REPLACE_WITH_YOUR_D1_DATABASE_ID" ในไฟล์ wrangler.jsonc

# รัน Migration ทั้งหมดขึ้น D1 จริง
npm run db:migrate:remote
```

### 3. ตั้งค่าตัวแปรและ Secrets สำหรับ Production (ใช้ Gmail App Password)
แก้ไขค่า `APP_URL` และ `EMAIL_PROVIDER` ใน `wrangler.jsonc` ให้ตรงกับโดเมนของคุณ เช่น:
```jsonc
"vars": {
  "APP_NAME": "NoteSaw",
  "APP_TIMEZONE": "Asia/Bangkok",
  "APP_URL": "https://notes.yourdomain.com",
  "EMAIL_PROVIDER": "gmail",
  "EMAIL_FROM": "NoteSaw <your-email@gmail.com>"
}
```

จากนั้นตั้งค่า Secrets ด้วย Wrangler (จะไม่ถูกเก็บในโค้ด):
```powershell
npx wrangler secret put ADMIN_INIT_ACCOUNT_ID
npx wrangler secret put ADMIN_INIT_PASSWORD
npx wrangler secret put GMAIL_USER
npx wrangler secret put GMAIL_APP_PASSWORD
```
*(หมายเหตุ: การสร้าง Google App Password ต้องเปิด **2-Step Verification** ในบัญชี Google ก่อน แล้วไปที่ [Google Account → App Passwords](https://myaccount.google.com/apppasswords) เพื่อสร้างรหัสผ่าน 16 หลัก และ Gmail ฟรีส่งได้สูงสุดประมาณ 500 อีเมล/วัน ซึ่งเหลือเฟือสำหรับทีมไม่เกิน 10 คน)*

### 4. Deploy และผูก Custom Domain บน Cloudflare
```powershell
npm run deploy
```
หลัง Deploy สำเร็จ:
1. เข้า **Cloudflare Dashboard → Workers & Pages → notesaw → Settings → Domains & Routes**
2. กด **Add → Custom Domain** แล้วใส่โดเมนย่อยที่ต้องการ เช่น `notes.yourdomain.com`
3. Cloudflare จะสร้าง DNS Record และ SSL ให้อัตโนมัติในไม่กี่วินาที

### 5. เริ่มต้นใช้งานจริง
1. เปิด `https://notes.yourdomain.com/manage-admin/login` ล็อกอินด้วย Admin Account ที่ตั้งไว้
2. กดทดสอบส่งอีเมลในหน้า Admin Dashboard เพื่อเช็กว่าส่งอีเมลได้จริง
3. ไปที่เมนู **จัดการสมาชิก** เพื่อสร้าง `Account ID` และรหัสผ่านเริ่มต้นให้สมาชิกทั้ง 10 คน (เมื่อสมาชิกเข้าสู่ระบบครั้งแรก ระบบจะบังคับเปลี่ยนรหัสผ่านทันที)
