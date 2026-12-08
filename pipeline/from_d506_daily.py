#!/usr/bin/env python3
"""
แปลงตาราง d506_daily (รายวัน ระดับจังหวัด) + สัดส่วนอำเภอจาก d506_food เป็นข้อมูลเข้า export_json.py
เพื่อทดสอบเว็บด้วยตัวเลขจากข้อมูลจริง

    python3 from_d506_daily.py --daily d506_daily_xxx.csv --food d506_food_xxx.csv --out demo/cases_daily.csv
    python3 export_json.py --csv demo/cases_daily.csv --demo --out ../web/public/data

สิ่งที่เป็นข้อมูลจริง : ผู้ป่วย/เสียชีวิต รายวัน × โรค × กลุ่มอายุ × จังหวัด (d506_daily)
                     count_report/death_report = ตามวันที่รายงาน ; count_onset/death_onset = ตามวันเริ่มป่วย
สิ่งที่จำลองขึ้น     : - อำเภอ: d506_daily ไม่มีอำเภอ จึงกระจายตามสัดส่วนอำเภอจริงของจังหวัด × โรค จาก d506_food
                       (ไม่มีข้อมูลโรคนั้น ใช้สัดส่วนของทั้งจังหวัด)
                     - ตำบล: สุ่มตำบลในอำเภอ (ไม่มีตำบลในข้อมูล) ใช้ทดลองแผนที่รายตำบลเท่านั้น
ประเภทวันที่        : ตามวันเริ่มป่วย -> onset ; ตามวันที่รายงาน -> report
"""
import argparse
import csv
import os
import random
import sys
from collections import Counter, defaultdict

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


def norm(s):
    import re
    s = re.sub(r"^(อำเภอ|อ\.|เขต|กิ่งอำเภอ)", "", str(s or "").strip())
    s = re.sub(r"^เมือง", "", s)
    return re.sub(r"[\s\-–.]", "", s)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--daily", required=True, help="ไฟล์ d506_daily (ภาษาไทย)")
    ap.add_argument("--food", required=True, help="ไฟล์ d506_food (ภาษาไทย) ใช้สัดส่วนอำเภอ")
    ap.add_argument("--seed", type=int, default=2569)
    ap.add_argument("--out", default=os.path.join(HERE, "demo", "cases_daily.csv"))
    args = ap.parse_args()
    rng = random.Random(args.seed)

    prov = {r["name_th"]: r["prov_code"] for r in csv.DictReader(open(os.path.join(HERE, "lookups", "provinces.csv"), encoding="utf-8"))}
    dist = {}
    amps_of = defaultdict(list)
    for r in csv.DictReader(open(os.path.join(HERE, "lookups", "districts.csv"), encoding="utf-8")):
        dist[(r["prov_code"], norm(r["name_th"]))] = r["amp_code"]
        amps_of[r["prov_code"]].append(r["amp_code"])
    tmbs = defaultdict(list)
    for r in csv.DictReader(open(os.path.join(HERE, "lookups", "tambons.csv"), encoding="utf-8")):
        tmbs[r["amp_code"]].append(r["tmb_code"])

    # สัดส่วนอำเภอจริง: (จังหวัด, โรค) และ จังหวัด  จาก d506_food (ผู้ป่วยปีนี้ + ปีก่อน ให้มีข้อมูลพอ)
    by_dz = defaultdict(Counter)
    by_pv = defaultdict(Counter)
    with open(args.food, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            pc = prov.get(r["chw"].strip())
            ac = dist.get((pc, norm(r["amp"]))) if pc else None
            if not ac:
                continue
            n = float(r["this_year"] or 0) + float(r["last_year"] or 0)
            if n > 0:
                code = r["epidem_report_group_code"].strip().lstrip("0") or "0"
                by_dz[(pc, code)][ac] += n
                by_pv[pc][ac] += n
    weights = {}

    def pick(pc, code, k):
        key = (pc, code)
        if key not in weights:
            c = by_dz.get(key) or by_pv.get(pc) or Counter({a: 1 for a in amps_of.get(pc, [pc + "00"])})
            weights[key] = (list(c), list(c.values()))
        pop, w = weights[key]
        return rng.choices(pop, weights=w, k=k)

    agg = defaultdict(lambda: [0, 0])
    stats = Counter()
    with open(args.daily, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            pc = str(r["chw_code"]).strip().zfill(2)
            code = r["epidem_report_group_code"].strip().lstrip("0") or "0"
            th = r["disease_th"].strip()
            en = r["disease"].strip()
            gth = r["disease_gr"].strip()
            gen = GROUP_EN.get(gth, gth)
            for basis, ck, dk in (("onset", "count_onset", "death_onset"), ("report", "count_report", "death_report")):
                n = int(float(r[ck] or 0))
                d = int(float(r[dk] or 0))
                if n <= 0 and d <= 0:
                    continue
                stats[basis + "_cases"] += n
                stats[basis + "_deaths"] += d
                for idx, k in ((0, n), (1, d)):
                    for ac in (pick(pc, code, k) if k > 0 else []):
                        tm = rng.choice(tmbs[ac]) if tmbs.get(ac) else ""
                        agg[(basis, r["date"][:10], code, th, en, gth, gen, r["age_group"].strip(), pc, ac, tm)][idx] += 1

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["basis", "rep_date", "dz_code", "dz_th", "dz_en", "gr_th", "gr_en",
                    "age_group", "prov_code", "amp_code", "tmb_code", "cases", "deaths"])
        for k, (c, d) in sorted(agg.items()):
            w.writerow(list(k) + [c, d])
    print(f"ตามวันที่รายงาน: ผู้ป่วย {stats['report_cases']:,} เสียชีวิต {stats['report_deaths']:,} · "
          f"ตามวันเริ่มป่วย: ผู้ป่วย {stats['onset_cases']:,} เสียชีวิต {stats['onset_deaths']:,} -> {len(agg):,} แถว ใน {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
