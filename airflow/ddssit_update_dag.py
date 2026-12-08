"""
อัปเดตทั้งสองเว็บ (แดชบอร์ด ddssit + เว็บประชาชน ddsinfo) ผ่าน Airflow

ขั้นตอน
    export_data        อ่านไฟล์ล่าสุด d506_bilingual_cases*.xlsx|csv + d506_bilingual_diseases*.xlsx|csv (ไม่ต่อฐานข้อมูล)
                       -> JSON 2 ชุด: web/public/data/ (ปกปิดค่าน้อย) และ web/data-full/ (ข้อมูลครบ เฉพาะผู้ที่เข้าสู่ระบบ)
                       ตรวจยอดผิดปกติ แล้วค่อยคัดลอกทับ (pipeline/update_data.sh)
                       ** เมื่อต่อฐานข้อมูลได้: เปลี่ยนขั้นนี้เป็นรันคำสั่ง SQL ใน README แล้วบันทึกเป็นไฟล์ 2 ไฟล์เดิม **
                       + อัปเดตตารางเชื่อมนิยามโรคจาก ddscode.pages.dev (ถ้าดึงไม่ได้ใช้ของเดิม)
    build_site         สร้างเว็บ web/dist/ (เจ้าหน้าที่) และ public-web/dist/ (ประชาชน) (build.sh)
    deploy_cloudflare  อัปโหลดทั้งสองเว็บขึ้น Cloudflare Pages (wrangler)
    check_links        ตรวจลิงก์เอกสารสอบสวนโรค (pipeline/lookups/field_guides.json) แยกจากงานหลัก
                       ลิงก์เสีย -> task นี้ล้มเหลว (แจ้งเตือน) แต่ไม่หยุดการอัปเดตเว็บ ; แก้ลิงก์ในไฟล์ json แล้วรอบถัดไปจะใช้

ต้องตั้งค่าใน Airflow ก่อน (Admin → Connections / Variables) — ใช้ชุดเดียวกับ ddsflood ได้
    Variable    ddssit_project_dir       โฟลเดอร์โปรเจกต์บนเซิร์ฟเวอร์ เช่น /opt/airflow/projects/dds-sit
    Variable    ddssit_csv_dir           (ไม่บังคับ) โฟลเดอร์ที่วางไฟล์ Excel/CSV ใหม่ ค่าเริ่มต้น = โฟลเดอร์โปรเจกต์
    Variable    ddsflood_python          (ไม่บังคับ) python3 ที่จะใช้ ค่าเริ่มต้น python3
    Variable    cloudflare_api_token     token สิทธิ์ Cloudflare Pages: Edit
    Variable    cloudflare_account_id    Account ID ของ Cloudflare

เครื่องที่รัน task ต้องมี: python3, rsync, Node.js 20 ขึ้นไป (npm + npx wrangler)
"""

import os
from datetime import timedelta

import pendulum
from airflow import DAG, __version__ as AIRFLOW_VERSION

try:                                    # Airflow 3
    from airflow.providers.standard.operators.bash import BashOperator
except ImportError:                     # Airflow 2
    from airflow.operators.bash import BashOperator

_V = tuple(int(x) for x in AIRFLOW_VERSION.split(".")[:2] if x.isdigit())
SCHEDULE_KW = "schedule" if _V >= (2, 4) else "schedule_interval"


def bash_env(extra):
    """ตัวแปรแวดล้อมของ task: รุ่นใหม่ต่อท้าย env เดิม รุ่นเก่าต้องใส่ PATH/HOME เอง"""
    if _V >= (2, 3):
        return {"env": extra, "append_env": True}
    base = {k: os.environ[k] for k in ("PATH", "HOME", "LANG") if k in os.environ}
    return {"env": {**base, **extra}}


PAGES_PROJECT = "ddssit"
PUBLIC_PAGES_PROJECT = "ddsinfo"     # เว็บประชาชน (public-web/)
COMMON_ENV = {"PROJECT_DIR": "{{ var.value.ddssit_project_dir }}"}

# Node ที่ติดตั้งผ่าน nvm ไม่อยู่ใน PATH ของ Airflow: เติมให้เอง (เลือกเวอร์ชันล่าสุด)
NODE_PATH_SH = r"""
NODE_BIN="$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | sort -V | tail -1 || true)"
[ -n "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"
command -v npx >/dev/null || { echo "ไม่พบ Node.js/npx บนเครื่องนี้"; exit 1; }
echo "node $(node -v)"
"""

EXPORT_SH = r"""
set -euo pipefail
cd "$PROJECT_DIR"
bash pipeline/update_data.sh "$CSV_DIR"
"""

BUILD_SH = NODE_PATH_SH + r"""
set -euo pipefail
cd "$PROJECT_DIR"
WITH_LOGIN=1 bash build.sh      # deploy ขึ้น Cloudflare Pages ซึ่งมีระบบเข้าสู่ระบบ (ดู build.sh)
"""

CHECK_LINKS_SH = r"""
set -euo pipefail
cd "$PROJECT_DIR"
"$PYTHON" -I pipeline/check_links.py
"""

DEPLOY_SH = NODE_PATH_SH + r"""
set -euo pipefail
cd "$PROJECT_DIR/web"
npx --yes wrangler@3 pages deploy dist --project-name "$PAGES_PROJECT" --branch main --commit-dirty=true
cd "$PROJECT_DIR/public-web"
npx --yes wrangler@3 pages deploy dist --project-name "$PUBLIC_PAGES_PROJECT" --branch main --commit-dirty=true
"""

default_args = {
    "owner": "incd",
    "priority_weight": 90,
    "weight_rule": "absolute",
    "retries": 3,
    "retry_delay": timedelta(minutes=30),
}

with DAG(
    dag_id="ddssit_update",
    description="อัปเดตแดชบอร์ดสถานการณ์โรคติดต่อ (ddssit) และเว็บประชาชน (ddsinfo)",
    # วันละ 2 รอบ เวลาไทย 07:45 (ก่อนประชุมเช้า) และ 13:45 น.
    **{SCHEDULE_KW: "45 7,13 * * *"},
    start_date=pendulum.datetime(2026, 10, 1, tz="Asia/Bangkok"),
    catchup=False,
    max_active_runs=1,
    default_args=default_args,
    tags=["ddc", "dds", "situation"],
) as dag:

    export_data = BashOperator(
        task_id="export_data",
        bash_command=EXPORT_SH,
        **bash_env({
            **COMMON_ENV,
            "PYTHON": "{{ var.value.get('ddsflood_python', 'python3') }}",
            "CSV_DIR": "{{ var.value.get('ddssit_csv_dir', var.value.ddssit_project_dir) }}",
        }),
        execution_timeout=timedelta(minutes=45),
    )

    build_site = BashOperator(
        task_id="build_site",
        bash_command=BUILD_SH,
        **bash_env(COMMON_ENV),
        execution_timeout=timedelta(minutes=15),
    )

    deploy_cloudflare = BashOperator(
        task_id="deploy_cloudflare",
        bash_command=DEPLOY_SH,
        **bash_env({
            **COMMON_ENV,
            "PAGES_PROJECT": PAGES_PROJECT,
            "PUBLIC_PAGES_PROJECT": PUBLIC_PAGES_PROJECT,
            "CLOUDFLARE_API_TOKEN": "{{ var.value.cloudflare_api_token }}",
            "CLOUDFLARE_ACCOUNT_ID": "{{ var.value.cloudflare_account_id }}",
        }),
        execution_timeout=timedelta(minutes=15),
    )

    check_links = BashOperator(
        task_id="check_links",
        bash_command=CHECK_LINKS_SH,
        **bash_env({**COMMON_ENV, "PYTHON": "{{ var.value.get('ddsflood_python', 'python3') }}"}),
        retries=0,
        execution_timeout=timedelta(minutes=10),
    )

    export_data >> build_site >> deploy_cloudflare
