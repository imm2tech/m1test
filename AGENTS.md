# AGENTS.md - กฎสำหรับ AI Studio และ AI ทุกตัวที่แก้ repo นี้

Repo นี้คือ SMART M.1 EXAM MASTER (m1test) งานต้นฉบับทำใน Google AI Studio
และมีผู้ช่วยภายนอกช่วยตรวจ log / แก้บั๊ก deploy ผ่าน GitHub ด้วย
อ่านไฟล์นี้ก่อนแก้โค้ดทุกครั้ง

## ตัวจริงมีตัวเดียว

- GitHub `imm2tech/m1test` branch `main` คือโค้ดตัวจริงตัวเดียว
- ก่อนเริ่มแก้ทุกครั้ง ให้ดึงโค้ดล่าสุดจาก GitHub ก่อนเสมอ
  ห้ามเขียนทับ commit ที่ใหม่กว่า โดยเฉพาะ commit แก้บั๊ก deploy
- อย่าแก้ไฟล์เดียวกันพร้อมกันสองที่ (AI Studio กับที่อื่น)
  แก้เสร็จ push ก่อน แล้วอีกฝั่งค่อยดึงไปทำต่อ
- Render deploy อัตโนมัติทุกครั้งที่ push ขึ้น `main`
  push แล้วต้องเช็กว่า deploy เป็น `live` ไม่ใช่แค่ build ผ่าน

## กับดักที่เคยทำ deploy พัง (26 ธ.ค. 2026)

Render รัน production ด้วย `npm start` ซึ่งคือ `node server.ts` (Node 22 ESM)
ไม่ใช่ `tsx` แบบตอน dev และไม่ใช่ Vite
ดังนั้น **build ผ่าน ไม่ได้แปลว่า start จะผ่าน**

ไฟล์ที่อยู่ในสาย server คือ `server.ts`, `server/**` และไฟล์ใน `src/**`
ทุกไฟล์ที่ server import ถึง ไม่ว่าทางตรงหรือทางอ้อม
(เช่น `src/lib/topicMiniLessonEngine.ts`, `src/types/exam.ts`)
ไฟล์กลุ่มนี้ต้องทำตามกฎ 2 ข้อข้างล่างเคร่งครัด

### กฎ 1: relative import ต้องมีนามสกุลไฟล์เสมอ

```ts
// ผิด - Vite ยอม แต่ Node ESM พัง ERR_MODULE_NOT_FOUND
import { SUBJECT_MAP } from '../types/exam';

// ถูก
import { SUBJECT_MAP } from '../types/exam.ts';
```

ห้ามใช้ path alias `@/...` ในไฟล์สาย server ด้วย ให้ใช้ relative path พร้อมนามสกุล

### กฎ 2: type ต้องแยกเป็น `import type` เสมอ

ห้าม import ชื่อที่เป็น type/interface ปนกับค่าจริงในบรรทัดเดียวกัน
Node จะหา export ที่เป็นค่าไม่เจอและพังตอน start
(`SyntaxError: does not provide an export named ...`)

```ts
// ผิด - ModuleKey, Question, SubjectKey เป็น type ล้วน
import { ModuleKey, Question, SUBJECT_MAP, SubjectKey } from '../types/exam.ts';

// ถูก
import { SUBJECT_MAP } from '../types/exam.ts';
import type { ModuleKey, Question, SubjectKey } from '../types/exam.ts';
```

ไฟล์ฝั่ง client ล้วน ๆ ใน `src/**` ที่ server ไม่ได้ import ถึง
ใช้ import แบบไม่มีนามสกุลได้ตามปกติ
แต่ถ้าย้ายหรือแชร์ไฟล์นั้นมาใช้ฝั่ง server เมื่อไหร่ ต้องแก้ import ตามกฎ 2 ข้อทันที

## ตรวจก่อน push ทุกครั้ง

```bash
npm run lint
npm run build
```

และต้องทดสอบ start แบบ production ด้วย เพราะ dev ใช้ `tsx` ซึ่งบังบั๊ก import ไว้

```bash
NODE_ENV=production npm start
# แล้วเปิด http://localhost:3000/api/health ต้องตอบกลับ ไม่ใช่ตายตอน import
```

ถ้า deploy บน Render พัง ให้อ่าน log ก่อนแก้ อย่าเดา
build สำเร็จแต่ start พัง มักเป็นเรื่อง import ตามกฎข้างบน

## ข้อห้ามอื่น

- ห้าม commit secret, API key, token หรือไฟล์ `.env` จริงลง repo
- ห้ามแตะข้อมูล Firebase production โดยไม่ได้รับอนุญาตเฉพาะครั้ง
- ห้ามเปลี่ยนเวอร์ชัน ฟีเจอร์ หรือคลังข้อสอบ ถ้าไม่ได้สั่ง
- commit ให้เล็กและบอกชัดว่าแก้อะไร อย่ารวมงานหลายเรื่องใน commit เดียว
