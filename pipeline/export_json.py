#!/usr/bin/env python3
"""
สร้างไฟล์ JSON ของแดชบอร์ดสถานการณ์โรคติดต่อ (รายวัน/รายสัปดาห์) จากข้อมูลที่รวมยอดแล้ว
Build the dashboard JSON files from already-aggregated counts (no person-level data).

ข้อมูลเข้า (จากฐานข้อมูลด้วย --dsn + --sql หรือจากไฟล์ --csv) ต้องมีคอลัมน์ตามนี้
แต่ละแถว = ยอดรวมของ วัน × โรค × กลุ่มอายุ × จังหวัด × อำเภอ (ไม่มีข้อมูลรายบุคคล)

    basis       ประเภทวันที่: onset = วันเริ่มป่วย, treat = วันที่รักษา, report = วันที่รายงาน (ไม่มีคอลัมน์นี้ = onset)
    rep_date    วันที่ตามประเภทข้างบน (YYYY-MM-DD)
    dz_code     รหัสโรค (เช่น epidem_report_group_code)
    dz_th       ชื่อโรคภาษาไทย
    dz_en       ชื่อโรคภาษาอังกฤษ
    gr_th       กลุ่มโรคภาษาไทย
    gr_en       กลุ่มโรคภาษาอังกฤษ
    age_group   0-4, 5-9, 10-14, 15-19, 20-29, 30-39, 40-49, 50-59, 60+ (อื่น ๆ = ไม่ระบุ)
    prov_code   รหัสจังหวัด 2 หลัก
    amp_code    รหัสอำเภอ 4 หลัก (ว่างได้)
    tmb_code    รหัสตำบล 6 หลัก (ไม่มีคอลัมน์นี้/ว่างได้ ; ใช้ทำแผนที่รายตำบล)
    cases       จำนวนผู้ป่วย
    deaths      จำนวนผู้เสียชีวิต

วิธีใช้
    python3 export_json.py --csv demo/cases_demo.csv --out ../web/public/data
    python3 export_json.py --dsn "host=... dbname=..." --sql sql/cases_daily.sql --out ../.staging/data
    (รหัสผ่านฐานข้อมูลอ่านจาก PGPASSWORD หรือ ~/.pgpass)

ผลลัพธ์
    meta.json                 รายชื่อโรค/กลุ่มโรค/จังหวัด/อำเภอ (ไทย-อังกฤษ) วันที่ของข้อมูล และประชากร
    s/<b>/<scope>/<area>.json b     = o (นับตามวันเริ่มป่วย) | t (นับตามวันที่รักษา) | r (นับตามวันที่รายงาน)
                              scope = all | g<n> (กลุ่มโรค) | d<code> (โรค)
                              area  = TH (ทั้งประเทศ) | R<เขต> (เขตสุขภาพ 1–13) | รหัสจังหวัด
                              (อำเภอไม่มีไฟล์แยก: เว็บคำนวณจากไฟล์จังหวัด ซึ่งมี xa/xda = กลุ่มอายุรายวันของแต่ละอำเภอ)
                              ไฟล์จังหวัดมี tt/dtt = ผู้ป่วย/เสียชีวิตรายสัปดาห์ของแต่ละตำบล (แผนที่รายตำบล)
                              และ tdt/dtdt = รายวันของแต่ละตำบล (10 อันดับตำบลเมื่อเลือกอำเภอ)
                              c, d  = ผู้ป่วย / เสียชีวิต รายวัน (index 0 = 1 ม.ค.)
                              ad, aw = กลุ่มอายุ รายวัน / รายสัปดาห์
                              td, tw = ผู้ป่วยทุกพื้นที่ที่มีผู้ป่วย (จังหวัด หรือ อำเภอเมื่อเลือกจังหวัด)
                                       เว็บเรียงเอง (ตามจำนวนหรืออัตราป่วย) และใช้ทำแผนที่
                              dad, daw, dtd, dtw = แบบเดียวกันสำหรับผู้เสียชีวิต (มีเฉพาะเมื่อมีผู้เสียชีวิต)

การปกปิดค่าน้อย (ค่าเริ่มต้น --min-cell 5 เพราะแดชบอร์ดเปิดสาธารณะ ; --min-cell 0 = ไม่ปกปิด) — ใช้กับตัวเลขแยกกลุ่มอายุและแยกพื้นที่
    - ยอดรวมของวัน/สัปดาห์นั้นน้อยกว่า MIN_CELL  -> ไม่แสดงรายละเอียดทั้งหมด ("h")
    - ช่องที่มีค่า 1 ถึง MIN_CELL-1               -> -1 (เว็บแสดง "<5")
    - ถ้าซ่อนไว้ช่องเดียว ซ่อนช่องที่เล็กที่สุดถัดไปด้วย -> -2 (เว็บแสดง "ไม่แสดง")
      เพื่อไม่ให้หักลบจากยอดรวมแล้วรู้ค่าที่ซ่อน
    - เมื่อปกปิด ไม่ส่งข้อมูลกลุ่มอายุรายอำเภอ (xa) และรายตำบล (tt, tdt) เว็บจึงเลือกอำเภอไม่ได้
    - โรคติดต่อทางเพศสัมพันธ์ (SENSITIVE_GROUP) รายโรค: แสดงถึงระดับจังหวัด ไฟล์จังหวัดไม่มีรายอำเภอ (td/tw = "h")
      ระดับอำเภอดูได้เป็นยอดรวมทั้งกลุ่มเท่านั้น
"""

import argparse
import csv
import json
import os
import re
import shutil
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
SENSITIVE_GROUP = "เพศสัมพันธ์"    # ส่วนของชื่อกลุ่มโรค (ไทย) ที่ไม่แสดงรายโรคต่ำกว่าระดับจังหวัด
AGES = ["0-4", "5-9", "10-14", "15-19", "20-29", "30-39", "40-49", "50-59", "60+"]
UNK_AGE = len(AGES)          # ช่องสุดท้าย = ไม่ระบุอายุ
UNKNOWN_AMP_SUFFIX = "00"    # อำเภอไม่ระบุ = รหัสจังหวัด + 00
BASES = {"onset": "o", "treat": "t", "report": "r"}
COLUMNS = ["basis", "rep_date", "dz_code", "dz_th", "dz_en", "gr_th", "gr_en",
           "age_group", "prov_code", "amp_code", "tmb_code", "cases", "deaths"]
OPTIONAL = {"basis", "tmb_code"}


# ---------------------------------------------------------------- สัปดาห์ระบาดวิทยา
def week1_start(year):
    """สัปดาห์ที่ 1 = สัปดาห์ (อาทิตย์–เสาร์) ที่มีวันที่ 1 ม.ค."""
    jan1 = date(year, 1, 1)
    return jan1 - timedelta(days=(jan1.weekday() + 1) % 7)


def epi_week(d, year):
    return (d - week1_start(year)).days // 7 + 1


# ---------------------------------------------------------------- อ่านข้อมูล
def norm_age(s):
    s = re.sub(r"\s*(years?|ปี)\s*$", "", str(s or "").strip(), flags=re.I).replace(" ", "")
    s = s.replace("–", "-")
    if s in ("<1", "0", "0-1", "1-4", "0-4"):
        return 0
    if s in ("60+", "60ปีขึ้นไป", ">=60", "60up"):
        return 8
    if s in AGES:
        return AGES.index(s)
    m = re.match(r"^(\d+)", s)
    if m and "-" not in s:            # อายุเป็นตัวเลขตรง ๆ
        a = int(m.group(1))
        for i, band in enumerate(AGES[:-1]):
            lo, hi = (int(x) for x in band.split("-"))
            if lo <= a <= hi:
                return i
        return 8
    return UNK_AGE


def as_date(v):
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    return date.fromisoformat(str(v).strip()[:10])


def as_int(v):
    if v in (None, ""):
        return 0
    return int(float(v))


def digits(v):
    return re.sub(r"\D", "", str(v or ""))


def rows_from_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        r = csv.DictReader(f)
        missing = [c for c in COLUMNS if c not in OPTIONAL and c not in (r.fieldnames or [])]
        if missing:
            sys.exit(f"ไฟล์ {path} ไม่มีคอลัมน์: {', '.join(missing)}")
        for row in r:
            yield row


def rows_from_db(dsn, sql_path, year):
    try:
        import psycopg2
    except ImportError:
        sys.exit("ต้องติดตั้งก่อน: pip install psycopg2-binary")
    sql = open(sql_path, encoding="utf-8").read()
    conn = psycopg2.connect(dsn)
    try:
        # อ่านอย่างเดียว ป้องกันคำสั่งใน .sql แก้ไขข้อมูลโดยไม่ตั้งใจ
        conn.set_session(readonly=True)
        cur = conn.cursor(name="dds_sit_export")      # server-side cursor ไม่โหลดทั้งหมดเข้าหน่วยความจำ
        cur.itersize = 50000
        cur.execute(sql, {"year_start": date(year, 1, 1), "year_end": date(year + 1, 1, 1)})
        for rec in cur:
            yield dict(zip(COLUMNS, rec))
    finally:
        conn.close()


def load_lookup(name):
    with open(os.path.join(HERE, "lookups", name), encoding="utf-8") as f:
        return list(csv.DictReader(f))


# ---------------------------------------------------------------- การปกปิดค่าน้อย
def suppress(cells, min_cell):
    """cells: list ของจำนวน (หรือ dict) -> ค่าที่ปกปิดแล้ว หรือ "h" เมื่อยอดรวมน้อยเกินไป"""
    if min_cell <= 1:
        return cells
    is_dict = isinstance(cells, dict)
    keys = list(cells) if is_dict else list(range(len(cells)))
    vals = {k: cells[k] for k in keys}
    total = sum(vals.values())
    if total == 0:
        return cells
    if total < min_cell:
        return "h"
    small = [k for k in keys if 0 < vals[k] < min_cell]
    out = dict(vals)
    for k in small:
        out[k] = -1
    if len(small) == 1:
        rest = sorted((vals[k], str(k)) for k in keys if vals[k] >= min_cell)
        if len(rest) >= 1:
            # ซ่อนช่องเล็กสุดถัดไป เพื่อไม่ให้คำนวณย้อนกลับจากยอดรวมได้
            v, k = rest[0]
            k = k if is_dict else int(k)
            out[k] = -2
    return out if is_dict else [out[k] for k in keys]


def top_list(sub, min_cell):
    """sub: {รหัสพื้นที่: จำนวน} -> [[รหัส, จำนวน], ...] ทุกพื้นที่ที่มีผู้ป่วย เรียงมากไปน้อย (หลังปกปิด)"""
    s = suppress(sub, min_cell)
    if s == "h":
        return "h"
    real = sorted(([k, v] for k, v in s.items() if v > 0), key=lambda kv: (-kv[1], kv[0]))
    # ค่าที่ปกปิดเรียงตามรหัสไว้ท้ายสุด ไม่ให้ลำดับบอกขนาดของค่าที่ซ่อน
    hid = sorted(([k, v] for k, v in s.items() if v < 0), key=lambda kv: kv[0])
    return real + hid


# ---------------------------------------------------------------- main
def load_guides(have):
    """ลิงก์สนับสนุนทีมสอบสวนโรค (lookups/field_guides.json) เฉพาะโรคที่มีในข้อมูล ; ไม่มีไฟล์ -> None"""
    path = os.path.join(HERE, "lookups", "field_guides.json")
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        g = json.load(f)
    codes = {}
    for c, v in g.get("codes", {}).items():
        if c not in have:
            continue
        item = {"docs": v.get("docs", [])}
        if v.get("jit"):
            item["jit"] = g["jit_base"] + v["jit"]
        codes[c] = item
    return {"updated": g.get("updated", ""), "general": g.get("general", []), "contacts": g.get("contacts", []),
            "odpc": {k: v for k, v in g.get("odpc", {}).items() if not k.startswith("_")}, "codes": codes}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--csv", help="ไฟล์ CSV ที่รวมยอดแล้ว (คอลัมน์ตามด้านบน)")
    src.add_argument("--dsn", help="PostgreSQL DSN เช่น 'host=... port=5432 dbname=... user=...'")
    ap.add_argument("--sql", default=os.path.join(HERE, "sql", "cases_daily.sql"))
    ap.add_argument("--year", type=int, default=None, help="ปี ค.ศ. (ค่าเริ่มต้น: ปีของวันที่ล่าสุดในข้อมูล/ปีปัจจุบัน)")
    ap.add_argument("--through", default=None, help="วันที่ข้อมูลล่าสุด YYYY-MM-DD (ค่าเริ่มต้น: วันที่ล่าสุดที่มีข้อมูล)")
    ap.add_argument("--min-cell", type=int, default=5, help="เกณฑ์ปกปิดค่าน้อย (5 = แสดง 1–4 เป็น <5 ค่าเริ่มต้น ; 0 = ไม่ปกปิด ใช้ภายในเท่านั้น)")
    ap.add_argument("--demo", action="store_true", help="ทำเครื่องหมายว่าเป็นข้อมูลจำลอง (เว็บแสดงแถบเตือน)")
    ap.add_argument("--out", required=True, help="โฟลเดอร์ผลลัพธ์ (จะถูกลบและสร้างใหม่)")
    args = ap.parse_args()

    now_th = datetime.now(timezone(timedelta(hours=7)))
    year = args.year or now_th.year

    provinces = {r["prov_code"]: r for r in load_lookup("provinces.csv")}
    districts = {r["amp_code"]: r for r in load_lookup("districts.csv")}
    tambons = {r["tmb_code"] for r in load_lookup("tambons.csv")} if os.path.exists(os.path.join(HERE, "lookups", "tambons.csv")) else set()

    rows = rows_from_csv(args.csv) if args.csv else rows_from_db(args.dsn, args.sql, year)

    # วันที่เป็น index ของปี ; ยอดเก็บตาม (scope, area)
    start = date(year, 1, 1)
    ndays = (date(year + 1, 1, 1) - start).days
    # key = (b, scope, area) ; b = o (วันเริ่มป่วย) | t (วันที่รักษา)
    series = defaultdict(lambda: [[0] * ndays, [0] * ndays])              # key -> [cases, deaths]
    age_day = defaultdict(lambda: defaultdict(lambda: [0] * (UNK_AGE + 1)))   # key -> day -> ages
    sub_day = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))      # key -> day -> subarea -> n
    age_day_d = defaultdict(lambda: defaultdict(lambda: [0] * (UNK_AGE + 1)))  # ผู้เสียชีวิต: key -> day -> ages
    sub_day_d = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))     # ผู้เสียชีวิต: key -> day -> subarea -> n
    # กลุ่มอายุรายวันของแต่ละอำเภอ (เก็บในไฟล์จังหวัด): key -> amp -> day -> ages
    amp_age = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: [0] * (UNK_AGE + 1))))
    amp_age_d = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: [0] * (UNK_AGE + 1))))
    # ตำบลรายสัปดาห์ (เก็บในไฟล์จังหวัด): key -> week -> tambon -> n
    tmb_w = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    tmb_wd = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    # ตำบลรายวัน (10 อันดับตำบลในมุมมองรายวัน เมื่อเลือกอำเภอ): key -> day -> tambon -> n
    tmb_d = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    tmb_dd = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    w1_off = (start - week1_start(year)).days
    n_by_basis = defaultdict(int)

    dz_info, groups = {}, {}
    n_rows = n_cases = skipped_date = 0
    bad_prov = defaultdict(int)
    last_day = -1

    for r in rows:
        n_rows += 1
        cases, deaths = as_int(r["cases"]), as_int(r["deaths"])
        if cases <= 0 and deaths <= 0:
            continue
        b = BASES.get(str(r.get("basis") or "onset").strip().lower())
        if not b:
            continue
        try:
            d = as_date(r["rep_date"])
        except ValueError:
            skipped_date += 1
            continue
        if d.year != year:
            skipped_date += 1
            continue
        i = (d - start).days
        last_day = max(last_day, i)

        code = re.sub(r"[^0-9A-Za-z_-]", "", str(r["dz_code"]).strip()).lstrip("0") or "0"
        gkey = (str(r["gr_th"] or "").strip(), str(r["gr_en"] or "").strip())
        if gkey not in groups:
            groups[gkey] = None
        if code not in dz_info:
            dz_info[code] = {"code": code, "th": str(r["dz_th"] or code).strip(),
                             "en": str(r["dz_en"] or r["dz_th"] or code).strip(), "gkey": gkey}

        pc = digits(r["prov_code"])[:2]
        if pc not in provinces:
            bad_prov[pc or "(ว่าง)"] += cases
            pc = "00"                                   # ไม่ระบุจังหวัด: นับเฉพาะยอดทั้งประเทศ
        ac = digits(r["amp_code"])[:4]
        if pc != "00" and (len(ac) != 4 or not ac.startswith(pc) or ac not in districts):
            ac = pc + UNKNOWN_AMP_SUFFIX
        a = norm_age(r["age_group"])
        n_by_basis[b] += cases
        tc = digits(r.get("tmb_code"))[:6]
        if len(tc) != 6 or not tc.startswith(ac) or tc not in tambons:
            tc = ""
        wk_i = (w1_off + i) // 7 + 1

        reg = "R" + str(int(provinces[pc]["health_region"])) if pc in provinces else "00"
        for scope in ("all", "g:" + "|".join(gkey), "d" + code):
            for area, subarea in (("TH", pc), (reg, pc), (pc, ac)):
                if area == "00":
                    continue
                key = (b, scope, area)
                s = series[key]
                s[0][i] += cases
                s[1][i] += deaths
                if cases:
                    age_day[key][i][a] += cases
                    sub_day[key][i][subarea] += cases
                if deaths:
                    age_day_d[key][i][a] += deaths
                    sub_day_d[key][i][subarea] += deaths
                if area == pc:
                    if tc and cases:
                        tmb_w[key][wk_i][tc] += cases
                        tmb_d[key][i][tc] += cases
                    if tc and deaths:
                        tmb_wd[key][wk_i][tc] += deaths
                        tmb_dd[key][i][tc] += deaths
                    if cases:
                        amp_age[key][ac][i][a] += cases
                    if deaths:
                        amp_age_d[key][ac][i][a] += deaths

    n_cases = max(n_by_basis.values(), default=0)
    if n_cases == 0:
        sys.exit("ไม่พบข้อมูลผู้ป่วยของปี %d — หยุดการทำงาน (ไม่เขียนไฟล์)" % year)

    through = as_date(args.through) if args.through else start + timedelta(days=last_day)
    nd = (through - start).days + 1

    # กลุ่มโรค: เรียงตามชื่อไทย ให้รหัส g1, g2, ... คงที่ตามชื่อ
    gids = {}
    for n, gkey in enumerate(sorted(groups, key=lambda g: g[0]), 1):
        gids["g:" + "|".join(gkey)] = "g%d" % n

    def scope_id(scope):
        return gids.get(scope, scope)

    # ---------------- เขียนไฟล์
    out = os.path.abspath(args.out)
    if os.path.isdir(out):
        shutil.rmtree(out)
    os.makedirs(os.path.join(out, "s"))

    w1 = week1_start(year)
    n_files = 0

    def breakdown(ages, subs):
        """แยกกลุ่มอายุ/พื้นที่ รายวัน (ad, td) และรายสัปดาห์ (aw, tw) จากยอดรายวัน"""
        ad, aw, td, tw = {}, {}, {}, {}
        week_age = defaultdict(lambda: [0] * (UNK_AGE + 1))
        week_sub = defaultdict(lambda: defaultdict(int))
        for i in range(nd):
            wk = ((start - w1).days + i) // 7 + 1
            if i in ages:
                ad[str(i)] = suppress(ages[i], args.min_cell)
                for k, v in enumerate(ages[i]):
                    week_age[wk][k] += v
            if i in subs:
                td[str(i)] = top_list(subs[i], args.min_cell)
                for k, v in subs[i].items():
                    week_sub[wk][k] += v
        for wk, v in week_age.items():
            aw[str(wk)] = suppress(v, args.min_cell)
        for wk, v in week_sub.items():
            tw[str(wk)] = top_list(v, args.min_cell)
        return ad, aw, td, tw
    for (b, scope, area), (c, dth) in series.items():
        if area == "00":
            continue
        ad, aw, td, tw = breakdown(age_day[(b, scope, area)], sub_day[(b, scope, area)])
        dad, daw, dtd, dtw = breakdown(age_day_d.get((b, scope, area), {}), sub_day_d.get((b, scope, area), {}))
        doc = {"c": c[:nd], "d": dth[:nd], "ad": ad, "aw": aw, "td": td, "tw": tw}
        if dtd:
            doc.update({"dad": dad, "daw": daw, "dtd": dtd, "dtw": dtw})
        # โรคติดต่อทางเพศสัมพันธ์รายโรค: ไฟล์จังหวัดไม่แสดงรายอำเภอ
        if args.min_cell > 1 and len(area) == 2 and scope.startswith("d") and \
                SENSITIVE_GROUP in dz_info.get(scope[1:], {}).get("gkey", ("",))[0]:
            for k in ("td", "tw", "dtd", "dtw"):
                if k in doc:
                    doc[k] = {d: "h" for d in doc[k]}
        # ไฟล์จังหวัด: กลุ่มอายุรายวันของแต่ละอำเภอ (เมื่อไม่ปกปิดค่าน้อย) ให้เว็บกรองระดับอำเภอได้
        if len(area) == 2 and args.min_cell <= 1:
            k = (b, scope, area)
            doc["xa"] = {amp: {str(i): v for i, v in sorted(days.items()) if i < nd}
                         for amp, days in sorted(amp_age.get(k, {}).items())}
            if k in tmb_w:
                doc["tt"] = {str(w): sorted(v.items(), key=lambda kv: -kv[1]) for w, v in sorted(tmb_w[k].items())}
            if k in tmb_d:
                doc["tdt"] = {str(i): sorted(v.items(), key=lambda kv: -kv[1]) for i, v in sorted(tmb_d[k].items()) if i < nd}
            if k in tmb_dd:
                doc["dtdt"] = {str(i): sorted(v.items(), key=lambda kv: -kv[1]) for i, v in sorted(tmb_dd[k].items()) if i < nd}
            if k in tmb_wd:
                doc["dtt"] = {str(w): sorted(v.items(), key=lambda kv: -kv[1]) for w, v in sorted(tmb_wd[k].items())}
            if k in amp_age_d:
                doc["xda"] = {amp: {str(i): v for i, v in sorted(days.items()) if i < nd}
                              for amp, days in sorted(amp_age_d[k].items())}
        folder = os.path.join(out, "s", b, scope_id(scope))
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, area + ".json"), "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        n_files += 1

    group_list = [{"id": gids["g:" + "|".join(g)], "th": g[0] or "ไม่ระบุกลุ่มโรค", "en": g[1] or g[0] or "Unspecified"}
                  for g in sorted(groups, key=lambda g: g[0])]
    # นิยามโรคใน ddscode.pages.dev (จาก sync_ddscode.py) จับคู่ด้วยรหัส 506
    ddscode = {"source": "", "codes": {}}
    link_file = os.path.join(HERE, "lookups", "ddscode_links.json")
    if os.path.exists(link_file):
        with open(link_file, encoding="utf-8") as f:
            ddscode = json.load(f)
    dz_list = sorted(({"id": "d" + v["code"], "code": v["code"], "th": v["th"], "en": v["en"],
                       "g": gids["g:" + "|".join(v["gkey"])],
                       "defs": [d["id"] for d in ddscode["codes"].get(v["code"], {}).get("defs", [])],
                       # ข้อมูลโรคจาก ddscode (ICD-10, Organism type) แสดงในกล่องข้อมูล
                       "icd10": ddscode["codes"].get(v["code"], {}).get("icd10", ""),
                       "org": ddscode["codes"].get(v["code"], {}).get("organism", "")}
                      for v in dz_info.values()),
                     key=lambda x: x["th"])
    # ข้อความนิยามโรค: data/defs/<รหัสนิยาม>.json (เปิดในหน้าต่างบนเว็บได้ทันที)
    def_file = os.path.join(HERE, "lookups", "ddscode_defs.json")
    def_pdf = ""
    if os.path.exists(def_file):
        with open(def_file, encoding="utf-8") as f:
            def_doc = json.load(f)
        def_pdf = def_doc.get("pdf", "")
        wanted = {i for d in dz_list for i in d["defs"]}
        os.makedirs(os.path.join(out, "defs"), exist_ok=True)
        for did, item in def_doc.get("defs", {}).items():
            if did in wanted and re.fullmatch(r"[A-Za-z0-9_-]{1,20}", did):
                with open(os.path.join(out, "defs", did + ".json"), "w", encoding="utf-8") as f:
                    json.dump(item, f, ensure_ascii=False, separators=(",", ":"))
    used_prov = sorted({a for (_, _, a) in series if a not in ("TH", "00")})
    used_amp = sorted({k for key, days in sub_day.items() if key[2] != "TH" for day in days.values() for k in day})

    # ประชากรสำหรับอัตราป่วยต่อแสน: รายกลุ่มอายุของประเทศ/จังหวัด และรวมรายอำเภอ
    pop, pop_amp, pop_year = {}, {}, ""
    pop_file = os.path.join(HERE, "lookups", "population.csv")
    if os.path.exists(pop_file):
        for r in load_lookup("population.csv"):
            i = AGES.index(r["age_group"])
            n = int(r["pop"])
            pop_year = r["pop_year"]
            for k in ("TH", r["amp_code"][:2]):
                pop.setdefault(k, [0] * len(AGES))[i] += n
            pop_amp.setdefault(r["amp_code"], [0] * len(AGES))[i] += n

    guides = load_guides({d["code"] for d in dz_list})

    meta = {
        "schema": 2,
        "generated_at": now_th.isoformat(timespec="seconds"),
        "demo": bool(args.demo),
        "year": year,
        "start": start.isoformat(),
        "through": through.isoformat(),
        "week1_start": w1.isoformat(),
        "min_cell": args.min_cell,
        "bases": sorted(n_by_basis, key=lambda x: "otr".index(x)),
        "pop_year": pop_year,
        "pop": pop,
        "pop_amp": {a: pop_amp[a] for a in sorted(pop_amp)},
        "ages": AGES + ["unk"],
        "groups": group_list,
        "diseases": dz_list,
        "provinces": [{"c": p, "th": provinces[p]["name_th"], "en": provinces[p]["name_en"],
                       "r": int(provinces[p]["health_region"])} for p in sorted(provinces)],
        "districts": {a: ([districts[a]["name_th"], districts[a]["name_en"]] if a in districts else None)
                      for a in used_amp},
        "has": {"areas": used_prov},
        # มีผู้ป่วยที่ระบุอำเภอได้จริงหรือไม่ (false = ต้นทางมีแต่ "อำเภอไม่ระบุ" เว็บไม่แสดงแผนที่/รายชื่อรายอำเภอ)
        "amp_data": any(len(a) == 4 and not a.endswith(UNKNOWN_AMP_SUFFIX) for a in used_amp),
        "ddscode": {
            "url": ddscode.get("source") or "https://ddscode.pages.dev",
            "pdf": def_pdf,
            # รหัส 506 ทั้งหมดที่ ddscode รู้จัก (ใช้แจ้งว่า "ปีนี้ยังไม่มีรายงาน" เมื่อเปิดลิงก์มาจาก ddscode)
            "codes": {k: [v.get("th", ""), v.get("en", "")] for k, v in ddscode["codes"].items()},
            "defs": {d["id"]: [d["th"], d["en"]] for v in ddscode["codes"].values() for d in v.get("defs", [])},
        },
        "totals": {"cases": n_cases, "by_basis": dict(n_by_basis)},
        "guides": guides,
    }
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))

    print(f"อ่าน {n_rows:,} แถว ผู้ป่วยรวม {n_cases:,} ราย ถึงวันที่ {through} "
          f"(โรค {len(dz_list)} กลุ่มโรค {len(group_list)}) -> {n_files:,} ไฟล์ ใน {out}")
    if skipped_date:
        print(f"คำเตือน: ข้ามแถวที่วันที่ไม่อยู่ในปี {year} หรืออ่านไม่ได้ {skipped_date:,} แถว")
    if bad_prov:
        print("คำเตือน: รหัสจังหวัดไม่ถูกต้อง (นับเฉพาะยอดทั้งประเทศ): "
              + ", ".join(f"{k}={v:,}" for k, v in sorted(bad_prov.items())[:10]))


if __name__ == "__main__":
    main()
