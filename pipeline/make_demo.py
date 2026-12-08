#!/usr/bin/env python3
"""
สร้างข้อมูลจำลอง (DEMO) สำหรับทดสอบเว็บ ก่อนต่อฐานข้อมูลจริง — ไม่ใช่ข้อมูลจริง
Generate SYNTHETIC aggregated data in the export_json.py input format.

    python3 make_demo.py --through 2026-10-26 --out demo/cases_demo.csv
    python3 export_json.py --csv demo/cases_demo.csv --demo --out ../web/public/data
"""
import argparse
import csv
import math
import os
import random
from collections import Counter
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
AGES = ["0-4", "5-9", "10-14", "15-19", "20-29", "30-39", "40-49", "50-59", "60+"]

G = {
    "food": ("กลุ่มโรคระบบทางเดินอาหารและน้ำ", "Foodborne and Waterborne Diseases"),
    "resp": ("กลุ่มโรคติดเชื้อระบบทางเดินหายใจ", "Respiratory Infectious Diseases"),
    "vect": ("กลุ่มโรคติดเชื้อที่นำโดยแมลง", "Vector-borne Diseases"),
    "syn":  ("กลุ่มอาการ", "Syndromes"),
    "cont": ("กลุ่มโรคติดเชื้อจากการสัมผัส", "Contact-transmitted Diseases"),
    "zoo":  ("กลุ่มโรคติดต่อจากสัตว์สู่คน", "Zoonotic Diseases"),
    "std":  ("กลุ่มโรคติดต่อทางเพศสัมพันธ์", "Sexually Transmitted Diseases"),
    "vpd":  ("กลุ่มโรคติดเชื้อที่ป้องกันได้ด้วยวัคซีน", "Vaccine-preventable Diseases"),
}
# code (รหัส 506 ตาม ddscode), th, en, group, mean cases/day, case fatality, age weights (9 bands), peak week, peak strength
DISEASES = [
    ("1",   "อหิวาตกโรค", "Cholera", "food", 0.08, 0.0, [2, 1, 1, 1, 2, 2, 2, 2, 3], 30, 0.5),
    ("2", "โรคอุจจาระร่วงเฉียบพลัน", "Acute diarrhea", "syn", 520, 0.00002, [16, 6, 4, 4, 11, 11, 10, 10, 18], 4, 0.35),
    ("3", "อาหารเป็นพิษ", "Food poisoning", "food", 45, 0.0, [5, 8, 9, 9, 15, 14, 12, 11, 12], 20, 0.3),
    ("11",  "โรคไวรัสตับอักเสบเฉียบพลัน ชนิด เอ", "Acute hepatitis A Virus", "food", 0.6, 0.0, [1, 3, 3, 3, 5, 5, 4, 3, 2], 10, 0.2),
    ("8",   "ไข้ไทฟอยด์หรือไข้รากสาดน้อย", "Typhoid fever", "food", 0.5, 0.0, [1, 2, 2, 2, 4, 4, 3, 3, 3], 25, 0.2),
    ("15",  "ไข้หวัดใหญ่", "Influenza", "resp", 380, 0.00015, [18, 16, 10, 6, 11, 11, 9, 7, 12], 38, 1.6),
    ("31",  "โรคปอดอักเสบหรือโรคปอดบวม", "Pneumonia", "resp", 210, 0.0012, [26, 6, 2, 1, 3, 4, 6, 10, 42], 38, 0.5),
    ("92",  "โรคติดเชื้อไวรัสโคโรนา 2019", "COVID-19", "resp", 60, 0.0009, [5, 4, 4, 4, 13, 14, 13, 12, 31], 22, 0.9),
    ("26",  "ไข้เลือดออก", "Dengue hemorrhagic fever", "vect", 70, 0.0009, [6, 12, 17, 16, 18, 11, 8, 6, 6], 28, 1.2),
    ("30",  "ไข้มาลาเรีย", "Malaria", "vect", 6, 0.0005, [2, 3, 4, 7, 22, 21, 17, 13, 11], 24, 0.6),
    ("84",  "ไข้ปวดข้อยุงลาย", "Chikungunya fever", "vect", 8, 0.0, [3, 5, 6, 7, 16, 17, 16, 14, 16], 30, 0.9),
    ("14",  "โรคตาแดง", "Conjunctivitis", "syn", 130, 0.0, [12, 15, 12, 9, 15, 12, 9, 7, 9], 34, 0.9),
    ("71",  "โรคมือเท้าปาก", "Hand, foot and mouth disease", "cont", 55, 0.00004, [85, 11, 2, 0.5, 0.5, 0.5, 0.3, 0.1, 0.1], 27, 0.8),
    ("43",  "โรคเลปโตสไปโรสิส", "Leptospirosis", "zoo", 7, 0.012, [0.5, 1, 3, 5, 14, 16, 20, 21, 19], 40, 1.0),
    ("72",  "โรคเมลิออยโดสิส", "Melioidosis", "cont", 9, 0.03, [1, 1, 1, 2, 5, 8, 16, 26, 40], 36, 0.8),
    ("42",  "โรคพิษสุนัขบ้า", "Rabies", "zoo", 0.02, 1.0, [1, 1, 1, 1, 2, 2, 2, 3, 3], 20, 0.0),
    ("12",  "โรคไวรัสตับอักเสบเฉียบพลัน ชนิด บี", "Acute hepatitis B Virus", "std", 4, 0.0, [0.5, 0.5, 1, 3, 15, 22, 24, 19, 15], 20, 0.1),
    ("37",  "โรคซิฟิลิส", "Syphilis", "std", 28, 0.0, [1, 0.2, 1, 14, 38, 22, 12, 7, 5], 20, 0.1),
    ("38",  "โรคหนองใน", "Gonorrhea", "std", 22, 0.0, [0.2, 0.1, 1, 22, 46, 18, 8, 3, 1], 20, 0.1),
    ("21",  "ไข้หัด", "Measles", "vpd", 3, 0.002, [38, 15, 8, 6, 15, 9, 5, 2, 2], 12, 0.8),
    ("24",  "โรคไอกรน", "Pertussis", "vpd", 2, 0.002, [70, 12, 8, 3, 2, 2, 1, 1, 1], 15, 0.6),
    ("17",  "โรคสุกใส", "Chickenpox", "vpd", 40, 0.0, [12, 30, 22, 12, 12, 6, 3, 2, 1], 8, 0.8),
]


def poisson(lam, rng):
    if lam < 30:
        l, k, p = math.exp(-lam), 0, 1.0
        while True:
            p *= rng.random()
            if p <= l:
                return k
            k += 1
    return max(0, int(round(rng.gauss(lam, math.sqrt(lam)))))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--through", default="2026-10-26")
    ap.add_argument("--seed", type=int, default=506)
    ap.add_argument("--out", default=os.path.join(HERE, "demo", "cases_demo.csv"))
    args = ap.parse_args()
    rng = random.Random(args.seed)
    through = date.fromisoformat(args.through)
    start = date(through.year, 1, 1)

    with open(os.path.join(HERE, "lookups", "provinces.csv"), encoding="utf-8") as f:
        provs = [r["prov_code"] for r in csv.DictReader(f)]
    with open(os.path.join(HERE, "lookups", "districts.csv"), encoding="utf-8") as f:
        amps = {}
        for r in csv.DictReader(f):
            amps.setdefault(r["prov_code"], []).append(r["amp_code"])
    # น้ำหนักจังหวัด: สุ่มแบบคงที่ (กรุงเทพฯ และจังหวัดใหญ่มีน้ำหนักมาก)
    big = {"10": 9, "20": 3.2, "34": 2.8, "12": 2.2, "30": 2.2, "90": 2.1, "50": 2.0, "40": 1.9, "57": 1.6, "83": 1.5}
    pw = [big.get(p, 0.5 + rng.random()) for p in provs]
    aw = {p: [0.3 + rng.random() * (3 if i == 0 else 1) for i, _ in enumerate(a)] for p, a in amps.items()}

    # ตำบลในแต่ละอำเภอ (จาก lookups/tambons.csv)
    tmbs = {}
    tpath = os.path.join(HERE, "lookups", "tambons.csv")
    if os.path.exists(tpath):
        with open(tpath, encoding="utf-8") as tf:
            for r in csv.DictReader(tf):
                tmbs.setdefault(r["amp_code"], []).append(r["tmb_code"])
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    nrows = ncases = 0
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["basis", "rep_date", "dz_code", "dz_th", "dz_en", "gr_th", "gr_en",
                    "age_group", "prov_code", "amp_code", "tmb_code", "cases", "deaths"])
        ndays = (through - start).days + 1
        for i in range(ndays):
            d = start + timedelta(days=i)
            wk = i // 7 + 1
            dow = 0.55 if d.weekday() == 6 else 0.75 if d.weekday() == 5 else 1.08
            # รายงานล่าช้า: 7 วันล่าสุดยังรายงานไม่ครบ
            lag = through - d
            completeness = 1.0 if lag.days >= 7 else 0.35 + 0.09 * lag.days
            for code, th, en, g, mean, cfr, ages, peak, amp in DISEASES:
                season = 1 + amp * math.exp(-((wk - peak) ** 2) / (2 * 4.5 ** 2))
                lam = mean * season * dow * completeness * (0.9 + 0.2 * rng.random())
                n = poisson(lam, rng)
                if n == 0:
                    continue
                cells = Counter()
                for p in rng.choices(provs, weights=pw, k=n):
                    a = rng.choices(amps[p], weights=aw[p])[0]
                    age = rng.choices(range(9), weights=ages)[0]
                    cells[(AGES[age], p, a)] += 1
                for (age, p, a), c in cells.items():
                    deaths = sum(1 for _ in range(c) if rng.random() < cfr * (4 if age == "60+" else 1))
                    # วันเริ่มป่วย = d ; วันที่รักษา = d + 0–3 วัน (ไม่เกินวันข้อมูลล่าสุด)
                    tm = rng.choice(tmbs[a]) if tmbs.get(a) else ""
                    w.writerow(["onset", d.isoformat(), code, th, en, G[g][0], G[g][1], age, p, a, tm, c, deaths])
                    td = d + timedelta(days=rng.choices(range(4), weights=[3, 4, 2, 1])[0])
                    if td <= through:
                        w.writerow(["treat", td.isoformat(), code, th, en, G[g][0], G[g][1], age, p, a, tm, c, deaths])
                    nrows += 1
                    ncases += c
    print(f"ข้อมูลจำลอง {nrows:,} แถว ผู้ป่วย {ncases:,} ราย ถึง {through} -> {args.out}")


if __name__ == "__main__":
    main()
