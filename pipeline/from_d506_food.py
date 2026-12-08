#!/usr/bin/env python3
"""
แปลงตารางสรุป d506_food (รายสัปดาห์) เป็นข้อมูลเข้า export_json.py เพื่อทดสอบเว็บด้วยตัวเลขจากข้อมูลจริง

    python3 from_d506_food.py --th d506_food_xxx.csv --en d506_food_eng_xxx.csv --year 2026 --out demo/cases_food.csv
    python3 export_json.py --csv demo/cases_food.csv --demo --out ../web/public/data

สิ่งที่เป็นข้อมูลจริง  : ยอดผู้ป่วย/เสียชีวิตรายสัปดาห์ (this_year, death_this_year) × โรค × กลุ่มอายุ × จังหวัด × อำเภอ
สิ่งที่จำลองขึ้น      : - วันที่รายวัน: กระจายผู้ป่วยแต่ละรายไปวันในสัปดาห์นั้นแบบสุ่ม (ยอดรายสัปดาห์ตรงกับข้อมูลจริง)
                      - ตำบล: สุ่มตำบลในอำเภอนั้น (d506_food ไม่มีตำบล) ใช้ทดลองแผนที่รายตำบลเท่านั้น
ประเภทวันที่         : data_type "ตามวันเริ่มป่วย..." -> onset ; "ตามวันและสถานที่รายงาน" -> report
เว็บจะขึ้นแถบ "ข้อมูลจำลอง" เสมอ (export_json.py --demo)
"""
import argparse
import csv
import os
import random
import re
import sys
from collections import Counter, defaultdict
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))


def norm(s):
    """เทียบชื่อพื้นที่: ตัดคำว่า เมือง/อำเภอ/เขต ขีด และช่องว่าง"""
    s = re.sub(r"^(อำเภอ|อ\.|เขต|กิ่งอำเภอ)", "", str(s or "").strip())
    s = re.sub(r"^เมือง", "", s)
    return re.sub(r"[\s\-–.]", "", s)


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


def week1_start(year):
    jan1 = date(year, 1, 1)
    return jan1 - timedelta(days=(jan1.weekday() + 1) % 7)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--th", required=True, help="ไฟล์ d506_food (ภาษาไทย)")
    ap.add_argument("--en", required=True, help="ไฟล์ d506_food_eng (ภาษาอังกฤษ) ใช้ชื่อกลุ่มโรคภาษาอังกฤษ")
    ap.add_argument("--year", type=int, default=date.today().year)
    ap.add_argument("--seed", type=int, default=2569)
    ap.add_argument("--out", default=os.path.join(HERE, "demo", "cases_food.csv"))
    args = ap.parse_args()
    rng = random.Random(args.seed)

    prov = {r["name_th"]: r["prov_code"] for r in csv.DictReader(open(os.path.join(HERE, "lookups", "provinces.csv"), encoding="utf-8"))}
    dist = {}
    for r in csv.DictReader(open(os.path.join(HERE, "lookups", "districts.csv"), encoding="utf-8")):
        dist[(r["prov_code"], norm(r["name_th"]))] = r["amp_code"]
    tmbs = defaultdict(list)
    tpath = os.path.join(HERE, "lookups", "tambons.csv")
    if os.path.exists(tpath):
        for r in csv.DictReader(open(tpath, encoding="utf-8")):
            tmbs[r["amp_code"]].append(r["tmb_code"])

    # ชื่อโรค/กลุ่มโรคภาษาอังกฤษ จากไฟล์ภาษาอังกฤษ (รหัสโรค -> ชื่อ, กลุ่มโรค)
    en = {}
    with open(args.en, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            code = r["epidem_report_group_code"].strip().lstrip("0") or "0"
            if code not in en:
                en[code] = (r["disease"].strip(), r["disease_gr"].strip())

    # กลุ่มโรคภาษาไทย -> ชื่อภาษาอังกฤษที่พบบ่อยที่สุด (ไฟล์อังกฤษเรียกกลุ่มเดียวกันต่างกันในบางโรค)
    gr_votes = defaultdict(Counter)
    with open(args.th, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            code = r["epidem_report_group_code"].strip().lstrip("0") or "0"
            if code in en and en[code][1]:
                gr_votes[r["disease_gr"].strip()][en[code][1]] += 1
    gr_en_of = {th: c.most_common(1)[0][0] for th, c in gr_votes.items()}
    # ชื่อกลุ่มโรคมาตรฐาน (ใช้ก่อนเสมอ: ไฟล์อังกฤษบางชุดเรียกชื่อกลุ่มไม่ตรงกัน หรือไม่ครบทุกโรค)
    gr_en_of.update(GROUP_EN)

    w1 = week1_start(args.year)
    basis_of = lambda s: "onset" if "เริ่มป่วย" in s else "report"
    dow_w = [0.6, 1.1, 1.1, 1.05, 1.05, 1.0, 0.75]       # อา.–ส. วันหยุดรายงานน้อยกว่า
    out_rows = Counter()
    stats = Counter()
    miss = Counter()
    with open(args.th, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            n = int(float(r["this_year"] or 0))
            dth = int(float(r["death_this_year"] or 0))
            if n <= 0 and dth <= 0:
                continue
            stats["cases"] += n
            stats["deaths"] += dth
            pc = prov.get(r["chw"].strip())
            if not pc:
                miss["จังหวัด " + r["chw"]] += n
                continue
            ac = dist.get((pc, norm(r["amp"])), pc + "00")
            if ac.endswith("00"):
                miss[r["chw"] + " / " + r["amp"]] += n
            wk = int(r["week_onset"])
            start = w1 + timedelta(days=(wk - 1) * 7)
            code = r["epidem_report_group_code"].strip().lstrip("0") or "0"
            name_en = en.get(code, (r["disease"].strip(), ""))[0]
            gr_en = gr_en_of.get(r["disease_gr"].strip(), "")
            key_base = (basis_of(r["data_type"]), code, r["disease_th"].strip(), name_en,
                        r["disease_gr"].strip(), gr_en, r["age_group"].strip(), pc, ac)
            # กระจายผู้ป่วยและผู้เสียชีวิตแต่ละรายไปวันในสัปดาห์ และตำบลในอำเภอ (จำลอง)
            for kind, k in (("c", n), ("d", dth)):
                for _ in range(k):
                    d = start + timedelta(days=rng.choices(range(7), weights=dow_w)[0])
                    if d.year != args.year:
                        d = start if start.year == args.year else start + timedelta(days=6)
                    tm = rng.choice(tmbs[ac]) if tmbs.get(ac) else ""
                    out_rows[(d.isoformat(),) + key_base + (tm, kind)] += 1

    agg = defaultdict(lambda: [0, 0])
    for (d, basis, code, th, en_, gth, gen, age, pc, ac, tm, kind), v in out_rows.items():
        agg[(basis, d, code, th, en_, gth, gen, age, pc, ac, tm)][0 if kind == "c" else 1] += v
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["basis", "rep_date", "dz_code", "dz_th", "dz_en", "gr_th", "gr_en",
                    "age_group", "prov_code", "amp_code", "tmb_code", "cases", "deaths"])
        for k, (c, d) in sorted(agg.items()):
            w.writerow(list(k) + [c, d])
    print(f"ผู้ป่วย {stats['cases']:,} ราย เสียชีวิต {stats['deaths']:,} ราย -> {len(agg):,} แถว ใน {args.out}")
    if miss:
        print("คำเตือน: จับคู่พื้นที่ไม่ได้ (นับเป็นอำเภอไม่ระบุ): " + ", ".join(f"{k}={v:,}" for k, v in miss.most_common(8)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
