#!/bin/bash
# สร้างข้อมูลของทั้งสองเว็บจากไฟล์ที่ส่งออกจาก datamart d506_daily_bilingual (ไม่ต่อฐานข้อมูล) — ใช้ทั้งใน Airflow และรันเอง
#
#   bash pipeline/update_data.sh [โฟลเดอร์ที่มีไฟล์]     (ค่าเริ่มต้น: $DATA_DIR หรือโฟลเดอร์โปรเจกต์)
#
# ใช้ไฟล์ล่าสุด (เรียงตามชื่อ) ของ
#   d506_bilingual_cases*.xlsx|csv      ผู้ป่วย/เสียชีวิต รายวัน × โรค × อายุ × พื้นที่
#   d506_bilingual_diseases*.xlsx|csv   ชื่อโรคและกลุ่มโรค
# (SQL สำหรับส่งออกอยู่ใน README หัวข้อ "อัปเดตข้อมูลจากไฟล์ Excel/CSV")
#
# ผลลัพธ์: web/public/data/      ปกปิดค่าน้อย (สาธารณะ ถูก build รวมไปกับเว็บ)
#          web/data-full/        ข้อมูลครบ ไม่ปกปิด (เฉพาะผู้ที่เข้าสู่ระบบ) — อยู่นอก public/ จึงไม่ถูก build ไปกับเว็บ
#                                build.sh ใส่ให้เฉพาะเมื่อ WITH_LOGIN=1 (ปลายทางมีระบบเข้าสู่ระบบกั้นไว้)
#          public-web/public/data/  สร้างตอน build.sh
# ตรวจยอดผิดปกติก่อนทับของเดิม: ปีเดียวกันแต่ยอดสะสมลดลงเกิน 5% -> หยุด ไม่อัปเดต
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python3}"
SRC="${1:-${DATA_DIR:-.}}"

latest() { ls "$SRC"/$1.xlsx "$SRC"/$1.csv 2>/dev/null | sort | tail -1 || true; }
CASES=$(latest 'd506_bilingual_cases*')
DZ=$(latest 'd506_bilingual_diseases*')
[ -n "$CASES" ] || { echo "ไม่พบไฟล์ d506_bilingual_cases*.xlsx/.csv ใน $SRC"; exit 1; }
[ -n "$DZ" ] || { echo "ไม่พบไฟล์ d506_bilingual_diseases*.xlsx/.csv ใน $SRC"; exit 1; }
echo "ใช้ไฟล์: $(basename "$CASES") + $(basename "$DZ")"

STAGE=".staging"
rm -rf "$STAGE"
mkdir -p "$STAGE"

# ตารางเชื่อมนิยามโรค (ไม่สำเร็จก็ไม่หยุด ใช้ไฟล์เดิม)
"$PY" -I pipeline/sync_ddscode.py || true

"$PY" pipeline/from_d506_bilingual.py --cases "$CASES" --diseases "$DZ" --out "$STAGE/cases.csv"
"$PY" -I pipeline/export_json.py --csv "$STAGE/cases.csv" --out "$STAGE/data"
"$PY" -I pipeline/export_json.py --csv "$STAGE/cases.csv" --min-cell 0 --out "$STAGE/data-full"

num() { grep -o "\"$1\":[0-9]*" "$2" 2>/dev/null | head -1 | cut -d: -f2 || true; }
OLD=$(num cases web/public/data/meta.json); NEW=$(num cases "$STAGE/data/meta.json")
OLDY=$(num year web/public/data/meta.json); NEWY=$(num year "$STAGE/data/meta.json")
echo "ผู้ป่วยสะสม ${OLD:-ไม่มีข้อมูลเดิม} -> $NEW (ปี ${OLDY:-?} -> $NEWY)"
if [ -n "${OLD:-}" ] && [ "${OLDY:-}" = "$NEWY" ] && [ "$NEW" -lt $(( OLD * 95 / 100 )) ]; then
  echo "ยอดผู้ป่วยสะสมลดลงผิดปกติ จึงไม่อัปเดตข้อมูลบนเว็บ กรุณาตรวจสอบไฟล์"
  exit 1
fi

mkdir -p web/public/data web/data-full
rsync -a --delete "$STAGE/data"/ web/public/data/
rsync -a --delete "$STAGE/data-full"/ web/data-full/
rm -rf "$STAGE"
echo "อัปเดตข้อมูลแล้ว (ต่อด้วย ./build.sh เพื่อสร้างเว็บ)"
