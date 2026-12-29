# เช็กลิสต์สำรองข้อมูลก่อน deploy

ทำทุกครั้งก่อน push โค้ดขึ้น `main` (Render deploy อัตโนมัติ) โดยเฉพาะรอบที่แก้ schema/สิทธิ์/คะแนน

## 1. สำรองฐานข้อมูล Turso ปัจจุบัน (อ่านอย่างเดียว)

รันบนเครื่องที่ตั้งค่า `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` ของ production ไว้
(คัดลอกจาก Render → Environment ใส่ใน terminal ชั่วคราว อย่าเขียนลงไฟล์ใน repo):

```bash
TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... \
  node scripts/backup-turso.mjs --out ~/m1test-backups
```

- ได้โฟลเดอร์ `~/m1test-backups/full-<เวลา>/` มีไฟล์ JSON ต่อตาราง + `manifest.json`
  (จำนวนแถว + sha256 ต่อตาราง + เวลาสำรอง)
- สคริปต์ใช้ SELECT อย่างเดียว ไม่เขียนอะไรกลับ และปฏิเสธโฟลเดอร์ปลายทางใน repo
- **ห้าม commit โฟลเดอร์สำรองขึ้น git** เก็บไว้ในที่ปลอดภัยนอก repo

## 2. สำรองคลังข้อสอบแยกต่างหาก

```bash
TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... \
  node scripts/backup-turso.mjs --out ~/m1test-backups --questions-only
```

ได้โฟลเดอร์ `questions-<เวลา>/` เฉพาะตาราง `protected_questions`

## 3. บันทึกค่า env บน Render (เฉพาะชื่อตัวแปร)

จดว่าตัวแปรเหล่านี้มีอยู่บน Render และตั้งค่าถูก (ไม่จดค่าลับลงไฟล์):

- `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`
- `SESSION_SECRET`, `PRETEST_PASS_SECRET` (ต้องเป็นคนละค่า สุ่มยาว)
- `DEPLOYMENT_OWNER_EMAIL` (จำเป็นสำหรับ flow เจ้าของระบบ)
- `GEMINI_API_KEY`, `APP_URL`, `NODE_ENV`, `PORT`
- `OWNER_SETUP_CODE`, `INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET` — ใช้เสร็จแล้วต้องลบออกจาก Render

## 4. จด commit ปัจจุบันบน production สำหรับ rollback

- ดูจาก Render → Deploys (commit ที่ live อยู่) หรือ `GET /api/system/version`
- จด hash ไว้ก่อน push ถ้า deploy ใหม่พัง ใช้ Render → Manual Deploy → เลือก commit เดิม
  หรือ `git revert` แล้ว push ใหม่

## 5. ซ้อมกู้คืนลงฐานท้องถิ่น (ทำก่อน deploy รอบใหญ่)

```bash
node scripts/restore-backup.mjs \
  --from ~/m1test-backups/full-<เวลา> \
  --to file:/tmp/m1test-restore-test.db
```

- สคริปต์ปฏิเสธการกู้ลง Turso จริง กู้ได้เฉพาะไฟล์ท้องถิ่น
- ตรวจ checksum และจำนวนแถวเทียบ manifest ให้อัตโนมัติ ต้องครบทุกตาราง
- จากนั้นรันแอปชี้ฐานที่กู้มาแล้วเช็กสุขภาพ:

```bash
TURSO_LOCAL_PATH=/tmp/m1test-restore-test.db NODE_ENV=production npm start
# อีก terminal: curl http://localhost:3000/api/health
```

`/api/health` ต้องตอบ `ok=true`, `bankReady=true` และจำนวนข้อตรงกับ manifest

## 6. หลัง deploy

- เช็ก Render deploy เป็น live และ `/api/health` บนเว็บจริง
- ทดสอบล็อกอิน (รวม Google), โหมดฝึก, การบ้าน, multiplayer, PWA อย่างละรอบ
- เก็บโฟลเดอร์สำรองรอบนี้ไว้อย่างน้อยจนยืนยันว่าเวอร์ชันใหม่ใช้งานจริงได้ปกติ
