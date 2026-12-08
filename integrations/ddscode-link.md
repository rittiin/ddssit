# เชื่อม ddscode.pages.dev ↔ ddssit.pages.dev

กุญแจที่ใช้เชื่อม = **รหัส 506** (`code506` ใน ddscode = `epidem_report_group_code` ในข้อมูล DDS)

## ฝั่ง ddssit (ทำแล้ว)

- เลือกโรคบนแดชบอร์ด → กล่อง "ข้อมูล" → ปุ่ม **"ดูนิยามโรค"** เปิดหน้าต่างนิยามโรคใน ddssit ทันที (ไม่ต้องรอแก้ ddscode)
  ข้อความนิยามดึงจาก `/api/definitions` โดย `sync_ddscode.py` → `lookups/ddscode_defs.json` → `data/defs/<id>.json`
  ในหน้าต่างมีลิงก์ "เปิดใน ddscode" (ลิงก์ด้านล่างนี้)
  ลิงก์: `https://ddscode.pages.dev/?tab=defs&def=<รหัสนิยาม เช่น D28>&q=<ชื่อนิยาม>&from=ddssit`
  - ddscode ตัวปัจจุบันใช้ `tab` + `q` อยู่แล้ว → เปิดแท็บนิยามโรคและกรองเหลือโรคนั้น
  - หลังเพิ่มโค้ดข้อ 1 ด้านล่าง → เปิดหน้าต่างนิยามโรคนั้นทันที
- การจับคู่ รหัส 506 → นิยามโรค สร้างโดย `pipeline/sync_ddscode.py` (ใช้กติกาเดียวกับ `buildDefLinks()` ของ ddscode)
  ผลอยู่ที่ `pipeline/lookups/ddscode_links.json` · Airflow รันทุกรอบ ถ้า ddscode ล่มจะใช้ไฟล์เดิม
- รับลิงก์ขาเข้า: `https://ddssit.pages.dev/?code506=15` (ใส่ `&view=weekly` หรือ `&lang=en` เพิ่มได้)
  ถ้าโรคนั้นปีนี้ยังไม่มีผู้ป่วย จะแสดงแถบแจ้งและแสดงข้อมูลทุกโรค

## ฝั่ง ddscode (ทำแล้ว 28 ต.ค. 2569)

ซอร์ส ddscode อยู่ที่ `web d506 search/` (Cloudflare Pages + Functions + D1) แก้ใน `public/index.html` ตามด้านล่าง
(สำรองไฟล์เดิมไว้ที่ `web d506 search/backup/index.before-ddssit-link.html`)
deploy: `cd "web d506 search" && npx wrangler@3 pages deploy public --project-name ddscode --branch main`
(ต้องรันจากโฟลเดอร์นี้ เพื่อให้รวม `functions/` และการเชื่อม D1 ใน wrangler.toml ไปด้วย)

---
รายละเอียดที่แก้

### 1) รับ `?def=` แล้วเปิดนิยามโรคทันที

ในตัวจัดการ `DOMContentLoaded` ส่วน "ลิงก์ตรงแบบ ?q=คำค้น&tab=defs" ต่อท้ายบรรทัด `if (q) { ... }`:

```js
      // ลิงก์ตรงไปยังนิยามโรค เช่น ?tab=defs&def=D28 (จาก ddssit.pages.dev)
      const def = params.get('def');
      if (def && /^[A-Za-z0-9_-]{1,20}$/.test(def)) openDef(def);   // ถ้ายังโหลดไม่เสร็จ openDef จะรอผ่าน pendingDefId เอง
```

### 2) ปุ่ม "สถานการณ์โรค" ในตารางรายชื่อโรค 506

เพิ่มค่าคงที่ไว้ใกล้ `API_PATH`:

```js
    const SIT_URL = 'https://ddssit.pages.dev/';
    const sitLink = code => `<a class="def-btn" href="${SIT_URL}?code506=${encodeURIComponent(String(code).replace(/\D/g, ''))}" target="_blank" rel="noopener" title="ดูสถานการณ์โรคล่าสุด (ddssit)">
        <span class="material-symbols-outlined text-[16px]">monitoring</span>สถานการณ์โรค</a>`;
```

ในแถวตาราง 506 (บรรทัดที่มี `${defButtons(defByCode[codeKey(item.code506)])}`) เพิ่มต่อท้าย:

```js
            ${defButtons(defByCode[codeKey(item.code506)])}${sitLink(item.code506)}
```

### 3) ปุ่ม "สถานการณ์โรค" ในหน้าต่างนิยามโรค

ใน `openDef(id)` ก่อนบรรทัด `set('defFooter', ...)`:

```js
      d._codes.forEach(c => links.push(sitLink(c).replace('class="def-btn"', 'class="def-link"')
        .replace('สถานการณ์โรค</a>', `สถานการณ์โรค (รหัส ${escapeHtml(c)})</a>`)));
```

หมายเหตุ: นิยามที่ไม่มีรหัส 506 (`_codes` ว่าง) จะไม่มีปุ่ม เพราะ DDS ไม่มีข้อมูลผู้ป่วยของโรคนั้น
