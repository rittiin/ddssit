# แดชบอร์ดสถานการณ์โรคติดต่อ (DDS Situation) · 2 เว็บ

กองระบาดวิทยา กรมควบคุมโรค · ข้อมูลจากระบบเฝ้าระวังโรคดิจิทัล (DDS, รายงาน 506)

| เว็บ | โฟลเดอร์ | ผู้ใช้ | ต้นแบบที่ใช้งานอยู่ |
| --- | --- | --- | --- |
| **แดชบอร์ดข้อมูลละเอียด** (ddssit) รายวัน/รายสัปดาห์ ไทย–อังกฤษ ส่งออก PDF/PNG/Excel/PowerPoint | `web/` | นักวิชาการ หน่วยงาน (สาธารณะ) + เจ้าหน้าที่ที่เข้าสู่ระบบ | https://ddssit.pages.dev |
| **รู้ทันโรค** เว็บประชาชน: สถานการณ์รายสัปดาห์ ความรู้เรื่องโรค แบบประเมินความเสี่ยง ไทย–อังกฤษ | **อีก repo** (`ddsinfo`) วางที่ `public-web/` | ประชาชน | https://ddsinfo.pages.dev |

> repo นี้ = แดชบอร์ด ddssit + pipeline ข้อมูลของทั้งสองเว็บ · เว็บประชาชนแยกเป็น repo `ddsinfo` ซึ่งย่อข้อมูลจาก `web/public/data/` ของ repo นี้
> ทำงานในเครื่องให้ clone ซ้อนกัน: `git clone <ddssit> dds-sit && git clone <ddsinfo> dds-sit/public-web` แล้ว `./build.sh` สร้างทั้งสองเว็บ (ไม่มี `public-web/` ก็สร้างเฉพาะ ddssit)

ทั้งสองเว็บเป็น **ไฟล์ static** (Vite 7 + TypeScript ไม่ใช้ framework) อ่านข้อมูล **ที่รวมยอดแล้ว ไม่มีข้อมูลรายบุคคล** เป็นไฟล์ JSON
วางบนเว็บเซิร์ฟเวอร์ใดก็ได้ มีส่วนเสริมฝั่งเซิร์ฟเวอร์เล็กน้อยที่ทำงานบน Cloudflare Pages Functions (ดูหัวข้อ "วางบนเซิร์ฟเวอร์")

> **สถานะปัจจุบัน: ยังไม่ต่อฐานข้อมูลจริง** ข้อมูลมาจากไฟล์ Excel/CSV ที่ส่งออกจาก datamart `d506_daily_bilingual` ด้วยมือ
> แล้วรันสคริปต์ในเครื่อง (หัวข้อ 2) · เมื่อต่อฐานข้อมูลได้ ดูหัวข้อ 7

```
Excel/CSV จาก datamart ──► pipeline/update_data.sh ──► web/public/data/      (ปกปิดค่าน้อย: สาธารณะ)
                                                  └──► web/data-full/        (ไม่ปกปิด: เฉพาะผู้ที่เข้าสู่ระบบ)
./build.sh ──► public-web/scripts/export_public.py ──► public-web/public/data/ (ข้อมูลย่อของเว็บประชาชน, repo ddsinfo)
           └──► npm run build ──► web/dist/ + public-web/dist/  ──► เว็บเซิร์ฟเวอร์ / Cloudflare Pages
```

## 1. สิ่งที่ต้องมี

- Python 3.9 ขึ้นไป (ใช้ไลบรารีมาตรฐานเท่านั้น · ต่อฐานข้อมูลเมื่อไรต้องเพิ่ม `psycopg2-binary`)
- Node.js 20 ขึ้นไป (ใช้ตอน build เท่านั้น ไม่ต้องมีบนเซิร์ฟเวอร์ที่ให้บริการเว็บ)
- `rsync`, `bash`

## 2. อัปเดตข้อมูลจากไฟล์ Excel/CSV

1. ส่งออก 2 ตารางจาก datamart (DBeaver หรือเครื่องมืออื่น) เป็น **.xlsx หรือ .csv (UTF-8)** มีหัวคอลัมน์ตามชื่อใน SQL
   - `d506_bilingual_cases_<วันที่>.xlsx` (หรือ .csv) ราว 7 แสนแถว/ปี
     ```sql
     SELECT date, epidem_report_group_code AS code, age_group, chw_code, code4amp,
            SUM(count_report) AS count_report, SUM(death_report) AS death_report,
            SUM(count_onset) AS count_onset, SUM(death_onset) AS death_onset
     FROM d506_daily_bilingual
     WHERE count_report > 0 OR count_onset > 0 OR death_report > 0 OR death_onset > 0
     GROUP BY 1, 2, 3, 4, 5 ORDER BY 1;
     ```
   - `d506_bilingual_diseases_<วันที่>.xlsx` (หรือ .csv) ราว 60 แถว
     ```sql
     SELECT DISTINCT epidem_report_group_code AS code, disease_th, disease, disease_gr_th, disease_gr
     FROM d506_daily_bilingual ORDER BY 1;
     ```
   Excel มีได้ไม่เกิน 1,048,576 แถว ถ้าเกิน (ปลายปีที่ข้อมูลมาก) ให้ส่งออกเป็น .csv
2. วางทั้งสองไฟล์ในโฟลเดอร์โปรเจกต์ (หรือโฟลเดอร์ใดก็ได้ แล้วส่งเป็นอาร์กิวเมนต์) · ชื่อขึ้นต้น `d506_` ถูกกันไม่ให้เข้า git แล้ว
3. รัน
   ```bash
   bash pipeline/update_data.sh            # ใช้ไฟล์ล่าสุด (เรียงตามชื่อ) ในโฟลเดอร์โปรเจกต์
   bash pipeline/update_data.sh /path/to/files
   ./build.sh                              # สร้าง web/dist/ และ public-web/dist/
   ```
   `update_data.sh` ตรวจยอดก่อนทับของเดิม: ปีเดียวกันแต่ยอดสะสมลดลงเกิน 5% จะหยุด ไม่อัปเดต

ตัวแปลงคือ `pipeline/from_d506_bilingual.py` (อ่าน .xlsx เองด้วย `pipeline/tables.py` ไม่ต้องติดตั้งอะไรเพิ่ม · วันที่ที่ Excel เก็บเป็นเลขลำดับวันแปลงให้อัตโนมัติ)

**ข้อสังเกตของข้อมูลต้นทาง** (ตรวจ 10 พ.ย. 2569 · ควรแจ้งผู้ดูแล datamart)
- `code4amp` เป็น "รหัสจังหวัด + 00" (อำเภอไม่ระบุ) ทุกแถว → `meta.amp_data = false` เว็บแสดงแผนที่/อันดับระดับจังหวัดเสมอ · เมื่อต้นทางมีอำเภอจริง เว็บจะแสดงรายอำเภอเองโดยไม่ต้องแก้โค้ด
- `count_onset` / `death_onset` เป็น 0 ทั้งหมด → มีเฉพาะตัวเลขตามวันที่รายงาน
- ไข้เลือดออกรวมเป็นรหัส `26_27_66` → ตัวแปลงใช้รหัส 26
- ชื่อกลุ่มโรคภาษาอังกฤษในต้นทางไม่ตรงกับภาษาไทยบางกลุ่ม → ตัวแปลงใช้ชื่อตามกลุ่มภาษาไทย (`GROUP_EN`)
- datamart เก็บเฉพาะปีปัจจุบัน → เว็บแสดงปีปัจจุบัน และเทียบกับค่าเฉลี่ย 4 สัปดาห์ก่อนหน้า (ยังไม่มีค่ามัธยฐาน 5 ปี)

## 3. Build

```bash
./build.sh               # web/dist/ + public-web/dist/ (นำไปวางบนเว็บเซิร์ฟเวอร์)
./build.sh demo          # ข้อมูลจำลอง (เว็บขึ้นแถบ "ข้อมูลจำลอง") สำหรับทดสอบโดยไม่มีไฟล์ข้อมูล
./build.sh deploy        # build แล้ว deploy ขึ้น Cloudflare Pages (ต้อง login wrangler หรือมี CLOUDFLARE_API_TOKEN)
cd web && npm run dev    # พัฒนาในเครื่อง http://localhost:5173 (public-web: 5174)
```

| ตัวแปรแวดล้อม | ความหมาย |
| --- | --- |
| `VITE_SIT_URL` | ที่อยู่ของ ddssit ที่เว็บประชาชนลิงก์ไป ("ข้อมูลละเอียดสำหรับนักวิชาการ") ค่าเริ่มต้น `https://ddssit.pages.dev/` · **ต้องตั้งเมื่อย้ายโดเมน** เช่น `VITE_SIT_URL=https://sit.ddc.moph.go.th/ ./build.sh` |
| `WITH_LOGIN=1` | ใส่ข้อมูลครบ (`web/data-full/` ไม่ปกปิดค่าน้อย) ลงใน `web/dist/data-full/` · **ใช้เฉพาะเมื่อปลายทางมีระบบเข้าสู่ระบบกั้น** (Cloudflare Pages + `web/functions/`) · `./build.sh deploy` ตั้งให้เอง |
| `PAGES_PROJECT`, `PUBLIC_PAGES_PROJECT` | ชื่อโปรเจกต์ Cloudflare Pages (ค่าเริ่มต้น `ddssit`, `ddsinfo`) |

> deploy ด้วย `wrangler@3` — `wrangler@4` เปลี่ยนคำสั่ง pages ไปเป็น Workers

## 4. วางบนเซิร์ฟเวอร์ / ย้ายไปโดเมนของหน่วยงาน

มี 2 ทาง

**ก. Cloudflare Pages + โดเมนของหน่วยงาน (ง่ายที่สุด ทุกฟังก์ชันทำงาน)** — ผูก custom domain กับโปรเจกต์ Pages (ตั้ง CNAME) แล้ว build ด้วย `VITE_SIT_URL` ใหม่

**ข. เว็บเซิร์ฟเวอร์ของหน่วยงาน (nginx/Apache)** — คัดลอก `web/dist/` และ `public-web/dist/` ขึ้นเซิร์ฟเวอร์ · ตัวอย่าง nginx พร้อม security headers และ cache ที่ `deploy/nginx.conf.example`
ส่วนที่ผูกกับ Cloudflare และผลเมื่อวางบนเซิร์ฟเวอร์ไฟล์ธรรมดา:

| ส่วน | ไฟล์ | บนเซิร์ฟเวอร์ไฟล์ธรรมดา |
| --- | --- | --- |
| Security headers / cache | `*/public/_headers` | ไม่มีผล → ใส่ใน nginx ตาม `deploy/nginx.conf.example` |
| เข้าสู่ระบบเจ้าหน้าที่ + ข้อมูลครบ `data-full/` | `web/functions/` (PBKDF2 + cookie HMAC), secret `AUTH_USERS`, `SESSION_SECRET` | ไม่มี → หน้าเว็บตรวจพบเองและซ่อนปุ่มเข้าสู่ระบบ/สไลด์ · build **ห้าม** ตั้ง `WITH_LOGIN=1` · ถ้าต้องการ ให้ทำ endpoint `api/login`, `api/logout`, `api/me` และป้องกัน `/data-full/` ด้วยระบบยืนยันตัวตนของหน่วยงาน |
| เก็บผลแบบประเมินความเสี่ยง | `public-web/functions/api/check.ts` + D1 (`public-web/db/schema.sql`), ดาวน์โหลด `api/checks.csv` (secret `EXPORT_KEY`) | ไม่มี → แบบประเมินทำงานปกติ แค่ไม่บันทึกผล · ถ้าต้องการ ทำ `POST /api/check` รับ JSON ตาม `check.ts` |
| นับผู้เข้าชม | Cloudflare Web Analytics (แทรกสคริปต์ตอน deploy) | ไม่มี → ใช้ระบบของหน่วยงาน และเพิ่มโดเมนนั้นใน CSP (`script-src`, `connect-src`) |
| ลิงก์ระหว่างเว็บ | `VITE_SIT_URL` (ประชาชน → ddssit), ddssit ลิงก์ไปนิยามโรคที่ `https://ddscode.pages.dev` (`DDSCODE_URL` ใน `pipeline/sync_ddscode.py`) | ตั้งค่าตามโดเมนใหม่ |

## 5. ประมาณการพื้นที่และปริมาณการใช้งาน

วัดจากข้อมูลจริง 1 ม.ค.–2 พ.ย. 2569 (44 สัปดาห์, ผู้ป่วย 2.79 ล้านราย, 58 โรค, 77 จังหวัด) แล้วคาดการณ์ถึงสิ้นปี (×1.2 ตามจำนวนวัน)

**ไฟล์ที่ให้บริการ (บนเว็บเซิร์ฟเวอร์)**

| ส่วน | ตอนนี้ | สิ้นปี (ประมาณ) | หมายเหตุ |
| --- | --- | --- | --- |
| ddssit `web/dist/` | 40 MB · 4,673 ไฟล์ | ~50 MB · ~4,700 ไฟล์ | ข้อมูล 36 MB + แผนที่/โค้ด/ฟอนต์ 5 MB |
| ข้อมูลครบ `data-full/` (เฉพาะเมื่อมีระบบเข้าสู่ระบบ) | 53 MB · 4,557 ไฟล์ | ~65 MB | |
| ddsinfo `public-web/dist/` | 7 MB · 3,546 ไฟล์ | ~8 MB · ~4,200 ไฟล์ | ไฟล์สัปดาห์ย้อนหลังเพิ่มสัปดาห์ละ 79 ไฟล์ |
| **รวม** | **47 MB** (มีระบบเข้าสู่ระบบ 100 MB) | **~60 MB** (~125 MB) | |

- ไฟล์เล็กจำนวนมาก: บนดิสก์ใช้มากกว่าขนาดจริงราว 20–25% (บล็อก 4 KB) → เผื่อ **~80 MB** (มีระบบเข้าสู่ระบบ ~160 MB)
- ข้อมูลเป็นของปีปัจจุบันปีเดียว ขึ้นปีใหม่ขนาดเริ่มใหม่ ถ้าจะเก็บปีเก่าไว้ให้ดูย้อนหลัง +~60 MB ต่อปี
- ถ้าต้นทางมีข้อมูลรายอำเภอจริง ข้อมูลของ ddssit อาจเพิ่มเป็น 2–3 เท่า (~100–150 MB)
- บีบอัด gzip ได้ราว 1/5 (ข้อมูล 36 MB → 7 MB) ควรเปิด gzip/brotli สำหรับ `.json`
- Cloudflare Pages รับได้ไม่เกิน 20,000 ไฟล์ต่อ deploy (ตอนนี้ ~9,200 รวม data-full)

**เครื่องที่ใช้อัปเดตข้อมูลและ build**

| ส่วน | ขนาด |
| --- | --- |
| ซอร์สโค้ด + ตารางอ้างอิง (`pipeline/lookups/`, แผนที่) | ~10 MB |
| `node_modules` (สองเว็บ) | ~135 MB |
| ไฟล์ข้อมูลเข้า (CSV ทั้งปี; xlsx เล็กกว่า) | ~40 MB ต่อชุด |
| ไฟล์ชั่วคราวระหว่างอัปเดต (`.staging/` ลบเองเมื่อเสร็จ) | ~200 MB |
| ผล build + ข้อมูล (`dist/`, `web/public/data/`, `web/data-full/`) | ~250 MB |
| **เผื่อรวม** | **~1 GB** |

**ปริมาณรับส่ง** (วัดจากการเปิดหน้าแรกครั้งแรก ก่อนบีบอัด)
- ddsinfo ~0.3 MB / ddssit ~0.4 MB ต่อการเข้าครั้งแรก · เปิดครั้งต่อไปส่วนใหญ่ใช้ cache (โค้ดแคช 1 ปี ข้อมูลตรวจใหม่ทุก 60 วินาที)
- ตัวอย่าง: 10,000 คน/วัน ที่เข้าครั้งแรก ≈ 3–4 GB/วัน (~100 GB/เดือน) · เปิด gzip จะลดลงราวครึ่ง

## 6. ข้อมูลส่วนบุคคล (PDPA) และความปลอดภัย

- ข้อมูลเข้าเป็นยอดรวมจาก datamart (GROUP BY) ไม่มีแถวรายบุคคล
- เว็บเปิดสาธารณะ จึงปกปิดค่าน้อยเป็นค่าเริ่มต้น (`pipeline/export_json.py` ฟังก์ชัน `suppress()`, `--min-cell 5`)
  - ตัวเลขแยกพื้นที่/กลุ่มอายุที่มี 1–4 ราย แสดงเป็น "<5" · ถ้าซ่อนช่องเดียว ซ่อนช่องถัดไปด้วยกันหักลบ · ยอดรวมน้อยกว่า 5 ซ่อนทั้งชุด
  - ไม่มีข้อมูลรายตำบลและกลุ่มอายุรายอำเภอในชุดสาธารณะ
  - โรคติดต่อทางเพศสัมพันธ์รายโรคแสดงถึงระดับจังหวัด (`SENSITIVE_GROUP`) · เว็บประชาชนแสดงเป็นยอดรวมกลุ่ม
  - เว็บประชาชนอ่านไฟล์ที่ปกปิดแล้ว (`scripts/export_public.py` ใน repo ddsinfo ไม่รวมยอดเอง)
- `--min-cell 0` (ไม่ปกปิด) ใช้สร้างเฉพาะ `web/data-full/` ซึ่งอยู่นอก `web/public/` จึงไม่ติดไปกับเว็บ เว้นแต่ `WITH_LOGIN=1`
- ความเสี่ยงที่ยังเหลือ: หักลบข้ามตาราง (ยอดกลุ่มโรค − ยอดรายโรค) · ควรให้ผู้ดูแลข้อมูลพิจารณา
- CSP เข้มงวด (`script-src 'self'`, ไม่มี inline script), ห้าม iframe, HSTS · ฟอนต์/โลโก้เก็บในเว็บเอง · ไม่มี cookie ฝั่งประชาชน
- ตำแหน่งผู้ใช้ (เว็บประชาชน) คำนวณจังหวัดในเครื่อง ไม่ส่งพิกัดออก (`public-web/src/locate.ts`)
- ไม่มีรหัสผ่าน/secret ในซอร์สโค้ด (Cloudflare secrets / Airflow Connections & Variables)
- `npm audit --omit=dev` = 0 ทั้งสองเว็บ · เครื่องมือ build (vite → picomatch) มี advisory GHSA-fc5q-39xc-vjpf ใช้เฉพาะตอน build ไม่อยู่ในเว็บที่ให้บริการ

## 7. เมื่อต่อฐานข้อมูลได้

- `pipeline/sql/cases_from_datamart.sql` ดึงจาก `d506_daily_bilingual` ตรงเข้า `export_json.py` (ผลเหมือนตัวแปลงไฟล์ Excel)
  ```bash
  PGPASSWORD=... python3 pipeline/export_json.py --dsn "host=... dbname=... user=..." --sql pipeline/sql/cases_from_datamart.sql --out web/public/data
  PGPASSWORD=... python3 pipeline/export_json.py --dsn "..." --sql pipeline/sql/cases_from_datamart.sql --min-cell 0 --out web/data-full
  ./build.sh
  ```
  เชื่อมต่อแบบอ่านอย่างเดียว (read-only) · ทดสอบ SQL ใน DBeaver ก่อน (แทน `%(year_start)s`/`%(year_end)s` ด้วยวันที่)
- `airflow/ddssit_update_dag.py` (ยังไม่ได้ติดตั้ง): export → build → deploy วันละ 2 รอบ (07:45, 13:45) ปัจจุบันอ่านไฟล์ผ่าน `update_data.sh` · เปลี่ยนขั้น export เป็นคำสั่งข้างบน และขั้น deploy ตามปลายทางของหน่วยงาน
- `pipeline/sql/cases_daily.sql` = SQL รุ่นแรกที่ดึงจากตาราง d506 รายบุคคลโดยตรง (รวมยอดในฐาน · ยังไม่ได้ทดสอบกับฐานจริง)

## 8. โครงสร้าง

| ที่อยู่ | หน้าที่ |
| --- | --- |
| `web/` | ddssit · `src/main.ts` หน้าเว็บ, `charts.ts` กราฟ/แผนที่ SVG, `exporters.ts`/`pptx.ts` ส่งออก, `i18n.ts` ข้อความ 2 ภาษา, `functions/` ระบบเข้าสู่ระบบ (Cloudflare) |
| `public-web/` | (repo ddsinfo วางซ้อน ไม่อยู่ใน repo นี้) เว็บประชาชน · รายละเอียดใน README ของ repo นั้น |
| `pipeline/update_data.sh` | ไฟล์ Excel/CSV → ข้อมูลของทั้งสองเว็บ |
| `pipeline/from_d506_bilingual.py`, `tables.py` | แปลงไฟล์จาก datamart (อ่าน .xlsx/.csv) |
| `pipeline/export_json.py` | สร้าง JSON ของ ddssit + ปกปิดค่าน้อย (จาก CSV หรือฐานข้อมูล) |
| `pipeline/sync_ddscode.py`, `check_links.py` | ลิงก์นิยามโรค (ddscode) และตรวจลิงก์เอกสารสอบสวนโรค |
| `pipeline/make_demo.py` | ข้อมูลจำลอง |
| `pipeline/make_user.py` | สร้างผู้ใช้สำหรับระบบเข้าสู่ระบบ (เก็บเฉพาะ hash) |
| `pipeline/build_maps.py`, `build_population.py` | (รันครั้งเดียว) แผนที่ ประชากร · ผลลัพธ์อยู่ใน repo แล้ว |
| `pipeline/lookups/` | ชื่อจังหวัด/อำเภอ/ตำบล ไทย–อังกฤษ, เขตสุขภาพ, ประชากร, ตารางเชื่อม ddscode, ลิงก์เอกสารสอบสวนโรค |
| `pipeline/from_d506_daily.py`, `from_d506_food.py` | **เลิกใช้แล้ว** (ตัวแปลงรุ่นทดสอบที่จำลองอำเภอ) |
| `airflow/` | DAG สำหรับอัปเดตอัตโนมัติ |
| `deploy/nginx.conf.example` | ตัวอย่างการตั้งค่าเว็บเซิร์ฟเวอร์ของหน่วยงาน |
| `integrations/ddscode-link.md` | โค้ดฝั่ง ddscode เพื่อลิงก์กลับมาที่ ddssit |

## 9. รูปแบบข้อมูล JSON (ddssit)

- `data/meta.json` รายชื่อโรค/กลุ่มโรค/จังหวัด/อำเภอ 2 ภาษา, วันที่ข้อมูล, ประชากร (`pop`, `pop_amp`), `min_cell`, `amp_data`
- `data/s/<b>/<scope>/<area>.json` · b = `r` (วันที่รายงาน) | `o` (วันเริ่มป่วย) | `t` (วันที่รักษา) · scope = `all` | `g<n>` | `d<รหัส506>` · area = `TH` | `R<เขต>` | รหัสจังหวัด
  `c`/`d` ผู้ป่วย/เสียชีวิตรายวัน · `ad`/`aw` กลุ่มอายุรายวัน/สัปดาห์ · `td`/`tw` รายพื้นที่ (`-1` = 1–4 ราย, `-2` = ซ่อน, `"h"` = ซ่อนทั้งชุด) · `dad`/`daw`/`dtd`/`dtw` ของผู้เสียชีวิต
- สัปดาห์ระบาดวิทยา อาทิตย์–เสาร์ สัปดาห์ที่ 1 = สัปดาห์ที่มี 1 ม.ค.
- เว็บประชาชน: `public-web/public/data/` (`meta.json`, `a/<พื้นที่>.json`, `w/<พื้นที่>/<สัปดาห์>.json`) ดู README ของ repo ddsinfo
