#!/bin/bash
# สร้างเว็บ 2 เว็บจากข้อมูลใน web/public/data/ แล้ว (ถ้าสั่ง) deploy ขึ้น Cloudflare Pages
#   web/         แดชบอร์ดข้อมูลละเอียด (ddssit)
#   public-web/  เว็บสำหรับประชาชน "รู้ทันโรค" (ddsinfo) — เป็นอีก repo วางซ้อนในโฟลเดอร์นี้ (ไม่มีก็สร้างเฉพาะ ddssit)
#                ใช้ข้อมูลย่อจาก public-web/scripts/export_public.py
#
#   ./build.sh            สร้าง web/dist/ และ public-web/dist/ (นำไปวางบนเว็บเซิร์ฟเวอร์ใดก็ได้)
#   ./build.sh deploy     สร้างแล้ว deploy ทั้งสองเว็บขึ้น Cloudflare Pages (รวมระบบเข้าสู่ระบบ = WITH_LOGIN=1)
#   ./build.sh demo       สร้างข้อมูลจำลองใหม่ (pipeline/demo) แล้วสร้างเว็บ
#
# ตัวแปรแวดล้อม
#   WITH_LOGIN=1          ใส่ข้อมูลครบ (web/data-full/ ไม่ปกปิดค่าน้อย) ลงใน web/dist/data-full/
#                         ใช้เฉพาะเมื่อปลายทางมีตัวกั้นให้เฉพาะผู้ที่เข้าสู่ระบบ (web/functions/ บน Cloudflare Pages)
#                         ** ห้ามใช้กับเซิร์ฟเวอร์ไฟล์ธรรมดา: ใครก็เปิด data-full/ ได้ **
#   VITE_SIT_URL          ที่อยู่ของแดชบอร์ด ddssit ที่เว็บประชาชนลิงก์ไป (ค่าเริ่มต้น https://ddssit.pages.dev/)
#   PAGES_PROJECT / PUBLIC_PAGES_PROJECT   ชื่อโปรเจกต์ Cloudflare Pages (ค่าเริ่มต้น ddssit / ddsinfo)
set -euo pipefail
cd "$(dirname "$0")"

PROJECT="${PAGES_PROJECT:-ddssit}"
PUBLIC_PROJECT="${PUBLIC_PAGES_PROJECT:-ddsinfo}"
PY="${PYTHON:-python3}"
[ "${1:-}" = "deploy" ] && WITH_LOGIN="${WITH_LOGIN:-1}"
WITH_LOGIN="${WITH_LOGIN:-0}"

if [ "${1:-}" = "demo" ]; then
  "$PY" -I pipeline/make_demo.py
  "$PY" -I pipeline/export_json.py --csv pipeline/demo/cases_demo.csv --demo --out web/public/data
  "$PY" -I pipeline/export_json.py --csv pipeline/demo/cases_demo.csv --demo --min-cell 0 --out web/data-full
fi

[ -f web/public/data/meta.json ] || { echo "ไม่พบ web/public/data/meta.json: รัน pipeline/update_data.sh ก่อน (หรือ ./build.sh demo)"; exit 1; }
# รุ่นเก่าเก็บข้อมูลครบไว้ใน web/public/data-full/ ซึ่งจะถูก build ไปกับเว็บเสมอ: ย้ายออก
if [ -d web/public/data-full ]; then
  echo "ย้าย web/public/data-full/ -> web/data-full/ (ไม่ให้ข้อมูลครบติดไปกับเว็บโดยไม่ตั้งใจ)"
  rm -rf web/data-full && mv web/public/data-full web/data-full
fi

# ข้อมูลย่อสำหรับเว็บประชาชน (อ่านจากไฟล์ของแดชบอร์ด ไม่ต่อฐานข้อมูล)
HAS_PUBLIC=0
[ -f public-web/package.json ] && HAS_PUBLIC=1
if [ "$HAS_PUBLIC" = 1 ]; then "$PY" -I public-web/scripts/export_public.py --src web/public/data --out public-web/public/data; fi

build() {
  # ติดตั้งตาม package-lock.json เท่านั้น (เวอร์ชันล็อกไว้ ป้องกันแพ็กเกจถูกเปลี่ยน)
  if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
    npm ci --no-audit --no-fund
  fi
  npm run build
}
(cd web && build)
if [ "$WITH_LOGIN" = "1" ]; then
  [ -f web/data-full/meta.json ] || { echo "WITH_LOGIN=1 แต่ไม่มี web/data-full/: รัน pipeline/update_data.sh ก่อน"; exit 1; }
  cp -R web/data-full web/dist/data-full
  echo "ใส่ข้อมูลครบ (data-full/) ลงใน web/dist/ แล้ว: ปลายทางต้องมีระบบเข้าสู่ระบบกั้นไว้"
else
  rm -rf web/dist/data-full
fi
if [ "$HAS_PUBLIC" = 1 ]; then (cd public-web && build); fi
for d in web $([ "$HAS_PUBLIC" = 1 ] && echo public-web); do
  echo "สร้าง $d/dist/ แล้ว: $(find "$d/dist" -type f | wc -l | tr -d ' ') ไฟล์, $(du -sh "$d/dist" | cut -f1) (บนดิสก์)"
done

if [ "${1:-}" = "deploy" ]; then
  (cd web && npx --yes wrangler@3 pages deploy dist --project-name "$PROJECT" --branch main --commit-dirty=true)
  if [ "$HAS_PUBLIC" = 1 ]; then (cd public-web && npx --yes wrangler@3 pages deploy dist --project-name "$PUBLIC_PROJECT" --branch main --commit-dirty=true); fi
fi
