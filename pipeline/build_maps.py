#!/usr/bin/env python3
"""
เตรียมแผนที่รายอำเภอ/ตำบลของแต่ละจังหวัด (รันครั้งเดียว หรือเมื่อขอบเขตปกครองเปลี่ยน)

    python3 build_maps.py <โฟลเดอร์ tha_admin_boundaries.shp> <โฟลเดอร์แผนที่ ddsflood data/map>

ผลลัพธ์
    lookups/tambons.csv                  รหัสตำบล 6 หลัก, รหัสอำเภอ, ชื่อไทย/อังกฤษ (ใช้กับข้อมูลจำลองและตรวจรหัส)
    ../web/public/assets/map/<จว>.json   {a: อำเภอ [{c, d}], t: ตำบล [{c, a, d}], n: {รหัส: [ไทย, อังกฤษ]}}
                                         เส้นขอบ (path SVG) ฉายพิกัดไว้แล้วจาก ddsflood ; เว็บโหลดเฉพาะจังหวัดที่เลือก
"""
import csv
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def read_dbf(path):
    """อ่านตาราง .dbf (dBase III) แบบง่าย: คืน list ของ dict"""
    with open(path, "rb") as f:
        hdr = f.read(32)
        n = struct.unpack("<I", hdr[4:8])[0]
        hlen, rlen = struct.unpack("<HH", hdr[8:12])
        fields = []
        while True:
            d = f.read(32)
            if d[0] == 0x0D:
                break
            fields.append((d[:11].split(b"\0")[0].decode(), d[16]))
        f.seek(hlen)
        rows = []
        for _ in range(n):
            r = f.read(rlen)
            if r[:1] == b"*":
                continue
            pos, row = 1, {}
            for name, ln in fields:
                row[name] = r[pos:pos + ln].decode("utf-8", "replace").strip()
                pos += ln
            rows.append(row)
    return rows


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    shp_dir, map_dir = sys.argv[1], sys.argv[2]
    tmb = {}
    for r in read_dbf(os.path.join(shp_dir, "tha_admin3.dbf")):
        code = r["adm3_pcode"].replace("TH", "")
        if len(code) == 6 and code.isdigit():
            tmb[code] = (r["adm2_pcode"].replace("TH", ""), r["adm3_name1"], r["adm3_name"])
    amp = {}
    with open(os.path.join(HERE, "lookups", "districts.csv"), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            amp[r["amp_code"]] = (r["name_th"], r["name_en"])

    with open(os.path.join(HERE, "lookups", "tambons.csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["tmb_code", "amp_code", "name_th", "name_en"])
        for c in sorted(tmb):
            w.writerow([c, tmb[c][0], tmb[c][1], tmb[c][2]])

    out = os.path.join(HERE, "..", "web", "public", "assets", "map")
    os.makedirs(out, exist_ok=True)
    miss_t = miss_a = n_t = n_a = 0
    for fn in sorted(os.listdir(map_dir)):
        if not fn.endswith(".json") or len(fn) != 7:
            continue
        with open(os.path.join(map_dir, fn), encoding="utf-8") as f:
            g = json.load(f)
        names = {}
        for a in g["a"]:
            n_a += 1
            if a["c"] in amp:
                names[a["c"]] = list(amp[a["c"]])
            else:
                miss_a += 1
        for t in g["t"]:
            n_t += 1
            if t["c"] in tmb:
                names[t["c"]] = [tmb[t["c"]][1], tmb[t["c"]][2]]
            else:
                miss_t += 1
        doc = {"a": [{"c": a["c"], "d": a["d"]} for a in g["a"]],
               "t": [{"c": t["c"], "a": t["a"], "d": t["d"]} for t in g["t"]],
               "n": names}
        with open(os.path.join(out, fn), "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"ตำบลในทะเบียน {len(tmb):,} · แผนที่: อำเภอ {n_a:,} (ไม่พบชื่อ {miss_a}) ตำบล {n_t:,} (ไม่พบชื่อ {miss_t}) -> {os.path.normpath(out)}")


if __name__ == "__main__":
    main()
