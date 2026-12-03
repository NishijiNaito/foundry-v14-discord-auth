# Discord Login Provider — Foundry VTT v14

ให้ผู้เล่นเข้าสู่ระบบเข้าโลก (World) ของ Foundry ได้ด้วยปุ่ม **“Sign in with Discord”**
โดยจับคู่บัญชี Discord เข้ากับ Foundry User ผ่านตาราง mapping ที่กำหนดเอง

ออกแบบเป็น **ส่วนเสริมแบบแยกส่วน (drop-in)** — โค้ดทั้งหมดอยู่นอกโฟลเดอร์ `dist` ที่ถูกเขียนทับเวลาอัปเดต
ส่วนค่าตั้งค่า/ความลับเก็บอยู่ในโฟลเดอร์ `Config` ของผู้ใช้ซึ่งคงอยู่ข้ามการอัปเดต
ดังนั้นเวลาอัปเดต Foundry ใหม่ เพียง **วางโฟลเดอร์นี้กลับ + เพิ่มโค้ด 1 บรรทัด** ก็ใช้งานต่อได้ทันที

---

## สารบัญ

- [โครงสร้างไฟล์](#โครงสร้างไฟล์)
- [ภาพรวมการทำงาน](#ภาพรวมการทำงาน)
- [การติดตั้งบน Windows](#การติดตั้งบน-windows)
- [ขั้นตอนการติดตั้ง](#ขั้นตอนการติดตั้ง)
  - [1) สร้าง Discord Application](#1-สร้าง-discord-application)
  - [2) สร้างและแก้ไฟล์ config](#2-สร้างและแก้ไฟล์-config)
  - [3) เพิ่มโค้ด 1 บรรทัดใน core](#3-เพิ่มโค้ด-1-บรรทัดใน-core)
  - [4) รีสตาร์ทแล้วทดสอบ](#4-รีสตาร์ทแล้วทดสอบ)
- [การจับคู่ Discord → Foundry User](#การจับคู่-discord--foundry-user)
- [ปุ่ม “Sign in with Discord” บนหน้า Join](#ปุ่ม-sign-in-with-discord-บนหน้า-join)
- [หน้าตั้งค่าสำหรับผู้ดูแล (Administrator)](#หน้าตั้งค่าสำหรับผู้ดูแล-administrator)
- [อ้างอิงค่าตั้งค่าทั้งหมด](#อ้างอิงค่าตั้งค่าทั้งหมด)
- [Endpoints](#endpoints)
- [ความปลอดภัย](#ความปลอดภัย)
- [แก้ปัญหาที่พบบ่อย](#แก้ปัญหาที่พบบ่อย)
- [ปิดการใช้งาน](#ปิดการใช้งาน)

---

## โครงสร้างไฟล์

```
resources/app/
├── foundry-v14-discord-auth/  ← โฟลเดอร์นี้ (วาง/ทับใหม่ได้ทุกครั้งที่อัปเดต)
│   ├── index.mjs            ← entry point: โหลด config + ผูก routes
│   ├── config.mjs           ← constants + ตัวโหลดไฟล์ config
│   ├── provider.mjs         ← OAuth2 flow + การจับคู่ Foundry user
│   ├── join-button.mjs      ← ปุ่ม Discord บนหน้า /join
│   ├── pages.mjs            ← หน้า HTML (เลือก user / error)
│   ├── utils.mjs            ← helper ล้วน (ไม่ import ใคร)
│   ├── config.example.json  ← ตัวอย่างไฟล์ config
│   ├── init.patch.txt       ← ข้อความ patch พร้อมก็อปสำหรับขั้นตอนที่ 3
│   └── README.md
└── dist/init.mjs            ← แก้ 1 บรรทัด (ดูขั้นตอนที่ 3)

<UserData>/Config/discord-auth.json   ← config จริง (มีความลับ, คงอยู่ข้ามอัปเดต)
```

> โค้ดถูกแยกเป็นหลายไฟล์เพื่อให้อ่าน/ดูแลง่าย แต่ core เรียกใช้แค่ `index.mjs` ตัวเดียว
> (patch ในขั้นตอนที่ 3 ไม่เปลี่ยน) — ไฟล์ที่เหลือ `index.mjs` import เข้ามาเอง

`<UserData>` คือโฟลเดอร์ข้อมูลผู้ใช้ของ Foundry — บน Windows มักเป็น
`%LOCALAPPDATA%\FoundryVTT` (ดูได้จากหน้า Setup → **“User Data Path”**)

---

## ภาพรวมการทำงาน

```
ผู้เล่นกดปุ่ม / เปิด /discord/login
        │
        ▼
 เด้งไป Discord (OAuth2, scope=identify) ── ผู้เล่นกดอนุญาต
        │
        ▼
 กลับมาที่ /discord/callback (ตรวจ state กัน CSRF)
        │
        ├─ แลก code → access token → ดึงโปรไฟล์ Discord
        │
        ▼
 จับคู่กับ Foundry User ตาม mappings → คัดเฉพาะคนที่ canJoin ได้
        │
        ├─ จับได้ 0 คน → แจ้ง error + แสดง Discord ID ให้เอาไปบอก GM
        ├─ จับได้ 1 คน → เข้าเกมทันที
        └─ จับได้หลายคน → แสดงหน้าให้เลือก → /discord/select → เข้าเกม
```

---

## การติดตั้งบน Windows

บน Windows มี **2 โฟลเดอร์** ที่ต้องแยกให้ชัด (คนมักสลับกัน):

| โฟลเดอร์ | คืออะไร | ใช้ทำอะไร |
|----------|---------|-----------|
| **โฟลเดอร์โปรแกรม** มี `resources\app` | ที่ติดตั้งตัว Foundry | วางโฟลเดอร์ `foundry-v14-discord-auth` + แก้ `dist\init.mjs` |
| **User Data** มี `Config` | ข้อมูลผู้ใช้ (โลก, โมดูล, ค่าตั้งค่า) | เก็บ `discord-auth.json` |

**หาโฟลเดอร์โปรแกรม (`resources\app`):**
คลิกขวาที่ shortcut ของ Foundry → **Open file location** (หรือใน Task Manager คลิกขวา process → *Open file location*) ตำแหน่งที่พบบ่อย:

```
C:\Program Files\Foundry Virtual Tabletop\resources\app\
%LOCALAPPDATA%\Programs\FoundryVTT\resources\app\        ← บางเวอร์ชันของ installer
<โฟลเดอร์ที่แตก zip เอง>\resources\app\
```

**หาโฟลเดอร์ User Data (`Config`):** ค่าเริ่มต้นคือ `%LOCALAPPDATA%\FoundryVTT`
เช็คให้ชัดจากหน้า Foundry Setup → **“User Data Path”** (เผื่อย้ายไปไดรฟ์อื่น)
เปิดเร็วๆ: วางบรรทัดนี้ในช่อง address bar ของ File Explorer แล้ว Enter

```
%LOCALAPPDATA%\FoundryVTT\Config
```

> ⚠️ **สิทธิ์ admin:** ถ้า `resources\app` อยู่ใน `C:\Program Files\...` การเซฟ `init.mjs` จะถูกบล็อก
> ต้องเปิด editor (VS Code / Notepad++) แบบ **Run as administrator** ก่อนเปิดไฟล์
> (อาการของสิทธิ์ไม่พอ: Notepad จะเด้งให้ “Save As” แทนที่จะเซฟทับได้)

> 💡 `init.mjs` เป็นโค้ดบีบอัด **บรรทัดเดียว** — ใช้ **Find (Ctrl+F)** หาข้อความตาม [ขั้นตอนที่ 3](#3-เพิ่มโค้ด-1-บรรทัดใน-core)
> และปิด Foundry ให้สุด (รวมไอคอนใน system tray มุมขวาล่าง → คลิกขวา → Quit) ก่อนรีสตาร์ท

**ทางลัดด้วย PowerShell** (ปรับ `$app` ให้ตรงกับที่ติดตั้งจริง):

```powershell
$app = "C:\Program Files\Foundry Virtual Tabletop\resources\app"
Copy-Item -Recurse -Force ".\foundry-v14-discord-auth" "$app\"   # วางโฟลเดอร์เข้า resources\app
explorer "$env:LOCALAPPDATA\FoundryVTT\Config"         # เปิดโฟลเดอร์ Config
```

---

## ขั้นตอนการติดตั้ง

### 1) สร้าง Discord Application

1. ไปที่ <https://discord.com/developers/applications> → **New Application**
2. เปิดเมนู **OAuth2**
3. คัดลอก **Client ID** และ **Client Secret** (กด *Reset Secret* ถ้ายังไม่เคยเห็น)
4. ในหัวข้อ **Redirects** เพิ่ม URL ของ callback ให้ตรงกับเซิร์ฟเวอร์ของคุณ เช่น:
   - `http://localhost:30000/discord/callback`
   - หรือโดเมนจริง `https://vtt.example.com/discord/callback`
   - ถ้าใช้ Route Prefix ใน Foundry ต้องใส่ prefix ด้วย เช่น `https://example.com/myprefix/discord/callback`

> **scope:** ใช้ `identify` เท่านั้น — โมดูลส่ง scope ให้เอง ไม่ต้องตั้งค่าเพิ่มในพอร์ทัล

### 2) สร้างและแก้ไฟล์ config

วางโฟลเดอร์ `foundry-v14-discord-auth` นี้ไว้ใน `resources/app/` แล้ว **เริ่ม Foundry หนึ่งครั้ง**
โมดูลจะสร้างไฟล์ template ให้อัตโนมัติที่:

```
<UserData>/Config/discord-auth.json
```

จากนั้นเปิดไฟล์นั้นมาแก้ (หรือก็อปเนื้อหาจาก `config.example.json` ก็ได้):

```json
{
  "enabled": true,
  "clientId": "ใส่ Client ID",
  "clientSecret": "ใส่ Client Secret",
  "redirectUri": "http://localhost:30000/discord/callback",
  "prompt": "none",
  "autoMatchByName": false,
  "mappings": [
    { "discordId": "123456789012345678", "userId": "Foundry user _id หรือ ชื่อผู้เล่น", "note": "จับคู่ด้วย Discord ID" },
    { "discordUsername": "naitosan", "userId": "Naito", "note": "จับคู่ด้วย Discord username" },
    { "discordUsername": "alice", "note": "ไม่ระบุ userId → ใช้ username เทียบกับชื่อ Foundry user" }
  ]
}
```

> **`redirectUri`** ต้องตรงเป๊ะกับที่ลงทะเบียนใน Discord พอร์ทัล (ขั้นตอน 1.4)
> ถ้าเว้นว่าง โมดูลจะเดาจาก request ให้ (เหมาะกับ localhost; ถ้าอยู่หลัง proxy ควรกำหนดเอง)

ดูคำอธิบายทุก field ได้ที่ [อ้างอิงค่าตั้งค่าทั้งหมด](#อ้างอิงค่าตั้งค่าทั้งหมด)

### 3) เพิ่มโค้ด 1 บรรทัดใน core

> นี่คือ **จุดแก้ core เพียงจุดเดียว** ของทั้งโมดูล (ข้อความสำหรับก็อปมีอยู่ใน `init.patch.txt` ด้วย)

แก้ไฟล์ `resources/app/dist/init.mjs` — ค้นหาข้อความ:

```js
d.needsSignature||await launchDefaultWorld(u);try{await p.listen()}
```

แล้วแทรกการเรียกโมดูลคั่นตรงกลาง ให้กลายเป็น:

```js
d.needsSignature||await launchDefaultWorld(u);try{await(await import("../foundry-v14-discord-auth/index.mjs")).default(p)}catch(e){i.error(`[discord-auth] init failed: ${e?.stack||e}`)}try{await p.listen()}
```

> ข้อความข้างต้นตรวจสอบกับ Foundry v14 Build 371 (ชื่อตัวแปรใน `init.mjs` ที่ถูกย่อไว้เปลี่ยนไปตาม build: Express `p`, logger `i`, ส่วน build เก่าใช้ `c` และ `n`)
> เวลาอัปเดต Foundry แล้ว `init.mjs` ถูกเขียนทับ ให้กลับมาแทรกบรรทัดนี้อีกครั้ง และตรวจชื่อตัวแปรให้ตรงกับ build ใหม่

### 4) รีสตาร์ทแล้วทดสอบ

- เปิดโลกขึ้นมาให้พร้อมเล่น (ต้อง active แล้ว — ถ้ายังไม่เปิดโลก endpoint จะตอบ `503`)
- ให้ผู้เล่นเปิดลิงก์ `http://<your-server>/discord/login`
  → ถูกพาไป Discord → กดอนุญาต → กลับมา → เข้าเกมในชื่อผู้เล่นที่จับคู่ไว้
- ตรวจสถานะ/ดีบักได้ที่ `http://<your-server>/discord/status` (ไม่แสดงความลับ)

---

## การจับคู่ Discord → Foundry User

โมดูลจะรวบรวม **ทุก** Foundry user ที่บัญชี Discord มีสิทธิ์เข้าได้จากทุกวิธีด้านล่าง (ตัดที่ซ้ำกันออก):

| ลำดับ | วิธี | คำอธิบาย |
|------|------|----------|
| 1 | `mappings[].discordId` | Discord User ID — เปิด Developer Mode ใน Discord → คลิกขวาที่ผู้ใช้ → *Copy User ID*. **แม่นยำและแนะนำที่สุด** เพราะไม่เปลี่ยนแม้ผู้ใช้เปลี่ยน username |
| 2 | `mappings[].discordUsername` | Discord username (ไม่สนตัวพิมพ์ใหญ่เล็ก) — สะดวกเพราะไม่ต้องก็อปเลข ID |
| 3 | `autoMatchByName: true` | ถ้าไม่มีใน mappings เลย จะเอา **Discord username** เทียบกับ **ชื่อ Foundry user** อัตโนมัติ (ค่าเริ่มต้น `false`) |

**ปลายทางฝั่ง Foundry (`mappings[].userId`):** จับด้วย `_id` ก่อน ถ้าไม่เจอจะลองจับด้วย **ชื่อผู้เล่น** (ไม่สนตัวพิมพ์ใหญ่เล็ก)
ถ้า entry แบบ `discordUsername` ไม่ใส่ `userId` จะใช้ Discord username นั้นไปเทียบกับชื่อ Foundry user แทน

> วิธีหา `_id`: เปิด Console ในเกม (F12) แล้วพิมพ์
> `game.users.map(u => ({name: u.name, id: u.id}))`

> ⚠️ **ความปลอดภัยของการจับด้วยชื่อ:** โมดูลใช้ Discord **`username`** (ชื่อบัญชีที่ unique ทั้งระบบ Discord) เท่านั้น
> ไม่ใช้ display name (`global_name`) ที่ตั้งซ้ำกันได้ — การจับด้วย ID (วิธีที่ 1) ยังปลอดภัยที่สุด

### เมื่อจับคู่ได้มากกว่า 1 คน

ถ้าบัญชี Discord เดียวจับคู่ได้ **หลาย** Foundry user (เช่นมีหลาย mapping ชี้ Discord ID เดียวกัน หรือรวมหลายวิธีเข้าด้วยกัน)
โมดูลจะแสดง **หน้าให้เลือก** ว่าจะเข้าเป็น user คนไหน หลังจากยืนยันตัวตนกับ Discord สำเร็จ — แสดงเฉพาะ user ที่ `canJoin` ผ่านเท่านั้น
ถ้าจับได้คนเดียว จะเข้าเกมทันทีโดยไม่ต้องเลือก

> **ความปลอดภัย:** รายชื่อ candidate ถูกคำนวณและเก็บไว้ **ฝั่ง server ใน session** (ผูกกับ Discord ID ที่ยืนยันแล้ว)
> ตอนเลือก ระบบจะตรวจซ้ำว่า user ที่เลือกอยู่ในชุดที่อนุญาตจริง (กันการแก้ URL เลือก user มั่ว) และหมดอายุใน 10 นาที

---

## ปุ่ม “Sign in with Discord” บนหน้า Join

โมดูลฝังปุ่ม **“Sign in with Discord”** ไว้ใต้ฟอร์มบนหน้า `/join` ให้อัตโนมัติ
(ทำโดยแทรก `<script>` เข้าไปใน HTML ของหน้า `/join` เท่านั้น — ไม่แก้ไฟล์ template ของ core และไม่กระทบหน้า setup อื่น)

ตั้งค่าเพิ่มได้ใน `discord-auth.json` (ทุกค่าเป็น optional):

```json
{
  "joinButton": true,
  "joinButtonLabel": "เข้าสู่ระบบด้วย Discord",
  "hideDefaultLogin": false
}
```

> ⚠️ `hideDefaultLogin` เป็นการซ่อน **ระดับหน้าจอ (UI)** เท่านั้น — endpoint `POST /join` เดิมยังทำงานได้
> เหมาะสำหรับบังคับให้ผู้เล่นใช้ Discord เป็นทางหลัก ไม่ใช่มาตรการความปลอดภัยที่บล็อกได้สนิท
> และยังกัน GM ล็อกตัวเองออกโดยไม่ตั้งใจ (เข้าผ่านฟอร์มเดิมได้ถ้าจำเป็น)

> ถ้าด้วยเหตุใดปุ่มไม่ขึ้น (เช่น Foundry เปลี่ยนโครงสร้างหน้า) ยังใช้ลิงก์ตรง `/discord/login` ได้เสมอ —
> แจกลิงก์นี้/บุ๊กมาร์ก/ปักหมุดในห้อง Discord ก็ได้

---

## หน้าตั้งค่าสำหรับผู้ดูแล (Administrator)

แทนที่จะแก้ไฟล์ `discord-auth.json` ด้วยมือ สามารถแก้ค่าตั้งค่าผ่านหน้าเว็บได้โดยตรง
โมดูลจะเพิ่ม **ปุ่มลอย “Discord Auth”** (มุมขวาล่าง) ไว้บนหน้า **Setup / Administrator** ของ Foundry
กดแล้วจะเปิดหน้าแก้ไขค่าตั้งค่าที่ `/discord/admin`

```
หน้า Setup (Administrator)  ──กดปุ่ม “Discord Auth”──▶  /discord/admin (ฟอร์มแก้ไขค่าตั้งค่า)
```

แก้ได้ทุก field: `enabled`, `clientId`, `clientSecret`, `redirectUri`, `prompt`,
`autoMatchByName`, ปุ่มหน้า join (`joinButton`/`joinButtonLabel`/`hideDefaultLogin`)
และตาราง `mappings` (เพิ่ม/ลบแถวได้) เมื่อกด **Save** ระบบจะเขียนไฟล์ `discord-auth.json` ให้อัตโนมัติ

**ผลของการบันทึก (apply live vs restart):**

| มีผลทันที (ไม่ต้องรีสตาร์ท) | ต้องรีสตาร์ทก่อนถึงจะมีผล |
|---|---|
| `mappings`, `clientId`, `clientSecret`, `redirectUri`, `prompt`, `autoMatchByName` | `enabled` (เปิด/ปิดทั้งโมดูล) และปุ่มหน้า `/join` (`joinButton`/`joinButtonLabel`/`hideDefaultLogin`) |

> 🔒 **สิทธิ์เข้าถึง:** หน้านี้จำกัดเฉพาะ session ที่เป็น **admin** เท่านั้น (กฎเดียวกับหน้า `/setup` ของ Foundry)
> ถ้าตั้ง **Administrator Access Key** ไว้ จะต้องล็อกอิน admin ก่อน (ระบบจะพาไป `/auth` ให้)
> ถ้าไม่ได้ตั้งรหัส admin ไว้ หน้านี้จะเปิดได้เลย — เช่นเดียวกับหน้า Setup ปกติ

> 🔑 **ความลับ:** `clientSecret` จะ **ไม่ถูกส่งมาที่เบราว์เซอร์** — ช่องนี้จะว่างไว้ ถ้าปล่อยว่างคือคงค่าเดิม
> พิมพ์ค่าใหม่เมื่อต้องการเปลี่ยนเท่านั้น

> ถ้าปุ่มบนหน้า Setup ไม่ขึ้น (เช่น Foundry เปลี่ยนโครงสร้างหน้า) ยังเปิดหน้า `/discord/admin` ตรงๆ ได้เสมอ

---

## อ้างอิงค่าตั้งค่าทั้งหมด

ไฟล์: `<UserData>/Config/discord-auth.json`

| Key | ชนิด | ค่าเริ่มต้น | คำอธิบาย |
|-----|------|------------|----------|
| `enabled` | boolean | `true` | เปิด/ปิดทั้งโมดูล (ดู [ปิดการใช้งาน](#ปิดการใช้งาน)) |
| `clientId` | string | — | **จำเป็น** — Client ID ของ Discord Application |
| `clientSecret` | string | — | **จำเป็น** — Client Secret (เก็บฝั่ง server เท่านั้น) |
| `redirectUri` | string | (เดาจาก request) | ต้องตรงเป๊ะกับที่ลงทะเบียนใน Discord พอร์ทัล |
| `prompt` | string | `"none"` | ค่า `prompt` ของ OAuth2 — `"none"` = ไม่ถามซ้ำถ้าเคยอนุญาตแล้ว, `"consent"` = ถามทุกครั้ง |
| `autoMatchByName` | boolean | `false` | จับ Discord username กับชื่อ Foundry user อัตโนมัติเมื่อไม่มีใน mappings |
| `mappings` | array | `[]` | ตารางจับคู่ (ดูด้านล่าง) |
| `joinButton` | boolean | `true` | แสดงปุ่ม Discord บนหน้า `/join` |
| `joinButtonLabel` | string | `"Sign in with Discord"` | ข้อความบนปุ่ม |
| `hideDefaultLogin` | boolean | `false` | ซ่อนฟอร์ม login เดิม (ระดับ UI) เหลือแต่ปุ่ม Discord |

**field ของแต่ละ `mappings[]`:**

| Field | คำอธิบาย |
|-------|----------|
| `discordId` | Discord User ID ที่จะจับคู่ (วิธีที่แนะนำ) |
| `discordUsername` | Discord username ที่จะจับคู่ (ไม่สนตัวพิมพ์ใหญ่เล็ก) |
| `userId` | ปลายทาง Foundry — ใส่ `_id` หรือชื่อผู้เล่นก็ได้ |
| `note` | คอมเมนต์สำหรับมนุษย์อ่าน (โมดูลไม่ได้ใช้) |

---

## Endpoints

ทุก endpoint รองรับ Route Prefix ของ Foundry โดยอัตโนมัติ

| Method | Path | ใช้ทำอะไร |
|--------|------|-----------|
| GET | `/discord/login` | เริ่ม OAuth flow — เด้งไป Discord |
| GET | `/discord/callback` | ปลายทางที่ Discord เด้งกลับมา (ใส่ URL นี้ในพอร์ทัล) |
| GET | `/discord/select` | เลือก user เมื่อจับคู่ได้หลายคน (โมดูลพาไปเอง) |
| GET | `/discord/status` | สถานะ/ดีบัก แบบ JSON (ไม่แสดงความลับ) |
| GET | `/discord/admin` | หน้าแก้ไขค่าตั้งค่าสำหรับผู้ดูแล (เฉพาะ admin) |
| POST | `/discord/admin/save` | บันทึกค่าตั้งค่าจากหน้าแก้ไข (เฉพาะ admin) |

---

## ความปลอดภัย

- ใช้พารามิเตอร์ `state` + cookie กัน CSRF ระหว่าง OAuth flow
- session cookie ถูก re-issue เป็น `SameSite=Lax` เพื่อให้รอดข้ามการ redirect จาก Discord
- เก็บ `clientSecret` ไว้ในไฟล์ฝั่งเซิร์ฟเวอร์เท่านั้น ไม่เคยส่งออกฝั่ง client
- ผู้เล่นที่ไม่มีใน `mappings` จะ login ไม่ได้ (แสดง Discord ID ของตัวเองเพื่อแจ้ง GM)
- ยังคงเคารพกฎ `World.canJoin` ของ Foundry (เช่น ผู้เล่นถูกแบน/ไม่มีสิทธิ์)
- รายชื่อ candidate ที่ใช้ตอนเลือก user ถูกตรวจซ้ำฝั่ง server และหมดอายุใน 10 นาที

---

## แก้ปัญหาที่พบบ่อย

| อาการ | สาเหตุ / วิธีแก้ |
|-------|-----------------|
| `Invalid OAuth2 redirect_uri` จาก Discord | `redirectUri` ในไฟล์ config ไม่ตรงกับที่ลงทะเบียนในพอร์ทัล (ดูเรื่อง prefix/`http` vs `https`/พอร์ต) |
| Login แล้วเด้งกลับหน้า login ไม่เข้าเกม | มักเป็นปัญหา cookie หลัง proxy — ตั้ง `redirectUri` ให้ชัด และให้ proxy ส่ง header `X-Forwarded-Proto` / `X-Forwarded-Host` |
| ขึ้นว่า world ไม่พร้อม (`503`) | ยังไม่ได้เปิดโลกให้ active — เปิดโลกก่อนแล้วลองใหม่ |
| `not linked to any player` (`403`) | Discord account ยังไม่อยู่ใน `mappings` — เอา Discord ID ที่หน้าจอแจ้งไปเพิ่มใน config |
| ปุ่มบนหน้า `/join` ไม่ขึ้น | ใช้ลิงก์ตรง `/discord/login` ได้ และเช็ค log บรรทัด `Join-page button injection` |
| แก้ config แล้วไม่มีผล | ต้อง **รีสตาร์ท** Foundry — config ถูกอ่านตอนเริ่มเท่านั้น |

ดู log ของ Foundry: ทุกบรรทัดของโมดูลขึ้นต้นด้วย `[discord-auth]`
หรือเปิด `/discord/status` เพื่อเช็คว่าโมดูลเห็น config ถูกต้องไหม

---

## ปิดการใช้งาน

ตั้ง `"enabled": false` ใน `discord-auth.json` แล้วรีสตาร์ท หรือเอาบรรทัดในขั้นตอนที่ 3 ออกจาก `init.mjs`
