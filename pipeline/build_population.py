#!/usr/bin/env python3
"""
สร้างตารางประชากรรายอำเภอ × กลุ่มอายุ (lookups/population.csv) สำหรับคำนวณอัตราป่วยต่อแสนประชากร
จากไฟล์ประชากรกลางปี (คอลัมน์ year_pop, code_chw, code_amp, age_gr, gender, pop) แบบเดียวกับที่ ddsflood ใช้

    python3 build_population.py "../../dds-flood-2569/pop/pop - 2568.csv"

ไฟล์ประชากรไม่ใช่ข้อมูลส่วนบุคคล เปลี่ยนเมื่อมีข้อมูลปีใหม่เท่านั้น
"""
import csv
import os
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "lookups", "population.csv")
AGES = ["0-4", "5-9", "10-14", "15-19", "20-29", "30-39", "40-49", "50-59", "60+"]


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    tot = defaultdict(int)
    year = set()
    with open(sys.argv[1], encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            age = r["age_gr"].strip()
            amp = "".join(ch for ch in r["code_amp"] if ch.isdigit()).zfill(4)
            if age not in AGES or len(amp) != 4:
                continue
            tot[(amp, age)] += int(float(r["pop"] or 0))
            year.add(r["year_pop"].strip())
    with open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["pop_year", "amp_code", "age_group", "pop"])
        y = ",".join(sorted(year))
        for (amp, age), n in sorted(tot.items(), key=lambda kv: (kv[0][0], AGES.index(kv[0][1]))):
            w.writerow([y, amp, age, n])
    print(f"ประชากรปี {','.join(sorted(year))}: {len({a for a, _ in tot}):,} อำเภอ รวม {sum(tot.values()):,} คน -> {OUT}")


if __name__ == "__main__":
    main()
