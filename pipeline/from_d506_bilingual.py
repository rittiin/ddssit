#!/usr/bin/env python3
"""
แปลงไฟล์ที่ส่งออกจาก datamart d506_daily_bilingual (รวมยอดแล้ว) เป็นข้อมูลเข้า export_json.py
ข้อมูลจริงทั้งหมด ไม่มีการจำลอง

    python3 from_d506_bilingual.py --cases ../d506_bilingual_cases.csv --diseases ../d506_bilingual_diseases.csv \
        --out demo/cases_real.csv
    python3 export_json.py --csv demo/cases_real.csv --out ../web/public/data

ไฟล์เข้า .csv (UTF-8) หรือ .xlsx (ชีตแรก) ส่งออกด้วย SQL ใน README หัวข้อ "อัปเดตข้อมูลจากไฟล์ Excel/CSV"
    --cases     date, code, age_group, chw_code, code4amp, count_report, death_report, count_onset, death_onset
    --diseases  code, disease_th, disease, disease_gr_th, disease_gr

ข้อสังเกตของข้อมูลต้นทาง (ตรวจเมื่อ 10 พ.ย. 2569)
    - code4amp เป็น "รหัสจังหวัด+00" (อำเภอไม่ระบุ) แทบทั้งหมด -> export_json ตั้ง meta.amp_data = false เว็บจึงไม่แสดงแผนที่รายอำเภอ
    - count_onset เป็น 0 ทั้งหมด -> ส่งออกเฉพาะชุด report (ถ้าวันหนึ่งมีค่า onset จะส่งชุด onset ด้วยอัตโนมัติ)
    - ไข้เลือดออกรวมเป็นรหัส 26_27_66 -> ใช้รหัส 26 (เว็บผูกความรู้/ลิงก์ไว้กับ 26)
    - ชื่อกลุ่มโรคภาษาอังกฤษในต้นทางไม่ตรงกับภาษาไทยบางกลุ่ม และสะกดต่างกันในกลุ่มเดียว -> ใช้ชื่อตามรหัสกลุ่มภาษาไทย (GROUP_EN)
"""
import argparse
import csv
import os
import sys
from collections import Counter, defaultdict

from tables import excel_date, read_rows

HERE = os.path.dirname(os.path.abspath(__file__))
GROUP_EN = {
    "กลุ่มโรคติดต่อทางเพศสัมพันธ์": "Sexually Transmitted Infections",
    "กลุ่มโรคติดเชื้อจากการสัมผัส": "Contact-Transmitted Infections",
    "กลุ่มโรคติดเชื้อที่นำโดยแมลง": "Vector-borne Diseases",
    "กลุ่มโรคติดเชื้อที่ป้องกันได้ด้วยวัคซีน": "Vaccine-Preventable Diseases",
    "กลุ่มโรคติดเชื้อระบบทางเดินหายใจ": "Respiratory Infectious Diseases",
    "กลุ่มโรคติดเชื้อระบบประสาทส่วนกลาง": "Central Nervous System Infections",
    "กลุ่มโรคระบบทางเดินอาหารและน้ำ": "Foodborne and Waterborne Diseases",
    "กลุ่มโรคอื่นๆ": "Other Diseases",
    "โรคติดต่อจากสัตว์สู่คน": "Zoonotic Diseases",
}
# รหัสรวมในต้นทาง -> รหัสที่เว็บใช้ และชื่อที่แสดง
MERGED = {"26_27_66": ("26", "ไข้เลือดออก", "Dengue fever")}


def num(v):
    try:
        return int(float(v or 0))
    except ValueError:
        return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cases", required=True)
    ap.add_argument("--diseases", required=True)
    ap.add_argument("--out", default=os.path.join(HERE, "demo", "cases_real.csv"))
    args = ap.parse_args()

    names = {}
    for r in read_rows(args.diseases):
        code = str(r["code"]).strip()
        gr_th = r["disease_gr_th"].strip()
        if gr_th not in GROUP_EN:
            sys.exit(f"ไม่รู้จักกลุ่มโรค '{gr_th}' (รหัส {code}) เพิ่มใน GROUP_EN ก่อน")
        code2, th, en = MERGED.get(code, (code, r["disease_th"].strip(), r["disease"].strip()))
        names[code] = (code2, th, en, gr_th, GROUP_EN[gr_th])

    # รวมยอดซ้ำ (ถ้ามี) ตาม basis × วัน × โรค × อายุ × อำเภอ
    agg = defaultdict(lambda: [0, 0])
    missing, tot = Counter(), Counter()
    for r in read_rows(args.cases):
        code = str(r["code"]).strip()
        if code not in names:
            missing[code] += num(r["count_report"])
            continue
        prov = str(r["chw_code"]).strip().zfill(2)
        amp = str(r["code4amp"]).strip().zfill(4)
        for basis, c, d in (("report", "count_report", "death_report"), ("onset", "count_onset", "death_onset")):
            n, dn = num(r[c]), num(r[d])
            if n or dn:
                k = (basis, excel_date(r["date"]), code, str(r["age_group"]).strip(), prov, amp)
                agg[k][0] += n
                agg[k][1] += dn
                tot[basis] += n
    if missing:
        print("ไม่มีชื่อโรค (ข้ามไป):", dict(missing), file=sys.stderr)

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["basis", "rep_date", "dz_code", "dz_th", "dz_en", "gr_th", "gr_en", "age_group", "prov_code", "amp_code", "cases", "deaths"])
        for (basis, day, code, age, prov, amp), (n, dn) in sorted(agg.items()):
            code2, th, en, gth, gen = names[code]
            w.writerow([basis, day, code2, th, en, gth, gen, age, prov, amp, n, dn])
    amp_known = sum(v[0] for k, v in agg.items() if not k[5].endswith("00"))
    print(f"{len(agg):,} แถว -> {args.out} · ผู้ป่วย {dict(tot)} · มีรหัสอำเภอจริง {amp_known:,} ราย")


if __name__ == "__main__":
    main()
