#!/usr/bin/env python3
"""
ดึงรายชื่อโรค 506 และนิยามโรคจาก https://ddscode.pages.dev แล้วสร้างตารางเชื่อม
รหัส 506 -> นิยามโรค (lookups/ddscode_links.json) ให้ export_json.py ใส่ลงใน meta.json
และเก็บข้อความนิยามโรค (lookups/ddscode_defs.json) ให้เว็บเปิดหน้าต่างนิยามโรคได้ในคลิกเดียว

ใช้กติกาการจับคู่เดียวกับหน้าเว็บ ddscode (buildDefLinks):
  ลิงก์เมื่อ (1) ชื่อไทยหรือชื่ออังกฤษตรงกันทั้งชื่อ หรือ (2) รหัสอยู่ใน confirmedCodes506

    python3 sync_ddscode.py            # เขียน lookups/ddscode_links.json
ถ้าเชื่อมต่อไม่ได้ จะคงไฟล์เดิมไว้ (exit 0 พร้อมคำเตือน) เพื่อไม่ให้รอบอัปเดตเว็บล้ม
"""
import json
import os
import re
import sys
import urllib.request

BASE = os.environ.get("DDSCODE_URL", "https://ddscode.pages.dev").rstrip("/")
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "lookups", "ddscode_links.json")
OUT_DEFS = os.path.join(HERE, "lookups", "ddscode_defs.json")
# หนังสือนิยามโรคติดเชื้อ ประเทศไทย (ต้นฉบับ PDF ที่ ddscode อ้างอิง)
DEF_PDF_URL = "https://ddc.moph.go.th/uploads/publish/1119820210315101011.pdf"
DEF_FIELDS = ("group", "nameTh", "nameEn", "icd10", "bookPage", "pdfPage", "invBookPage", "invPdfPage", "content")


def clean(v, n=None):
    v = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(v if v is not None else "")).strip()
    return v[:n] if n else v


def get(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "ddssit-sync/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    if isinstance(data, dict) and data.get("error"):
        raise RuntimeError(data["error"])
    if not isinstance(data, list):
        raise RuntimeError(f"{path}: รูปแบบข้อมูลไม่ถูกต้อง")
    return data


def code_key(c):
    return str(c or "").strip().zfill(2)


def th_key(s):
    return re.sub(r"\s+", "", re.sub(r"\([^)]*\)", "", str(s or "")))


def en_key(s):
    s = re.sub(r"\([^)]*\)", "", str(s or ""))
    s = re.sub(r":.*$", "", s).lower()
    return re.sub(r"[^a-z]", "", s)


def main():
    try:
        diseases = get("/api/diseases")
        defs = get("/api/definitions")
    except Exception as e:  # noqa: BLE001
        print(f"คำเตือน: ดึงข้อมูลจาก {BASE} ไม่ได้ ({e}) ใช้ไฟล์เดิม {os.path.basename(OUT)}")
        return 0

    for d in defs:
        conf = d.get("confirmedCodes506") or []
        if not isinstance(conf, list):
            conf = re.split(r"[,\s]+", str(conf))
        d["_confirmed"] = [code_key(c) for c in conf if c]
        keys = [th_key(re.sub(r"^และ", "", s.strip())) for s in re.split(r"\([^)]*\)", str(d.get("title") or ""))]
        if d.get("nameTh"):
            keys.append(th_key(d["nameTh"]))
        d["_th"] = [k for k in keys if k]
        d["_en"] = [k for k in (en_key(x) for x in re.split(r";\s*", str(d.get("nameEn") or ""))) if k]

    links = {}
    for row in diseases:
        code = code_key(row.get("code506"))
        ths = [k for k in (th_key(x) for x in str(row.get("nameTh") or "").split("/")) if k]
        en = en_key(row.get("nameEn"))
        hit = [d for d in defs
               if any(k in d["_th"] for k in ths) or (en and en in d["_en"]) or code in d["_confirmed"]]
        if not re.fullmatch(r"\d{1,3}", code.lstrip("0") or "0"):
            continue
        links[code.lstrip("0") or "0"] = {
            "th": row.get("nameTh") or "",
            "en": row.get("nameEn") or "",
            "icd10": clean(row.get("icd10"), 300),
            "organism": clean(row.get("organismDetails"), 1000),
            "category": clean(row.get("category"), 200),
            "defs": [{"id": d["id"], "th": d.get("nameTh") or "", "en": d.get("nameEn") or ""}
                     for d in hit if re.fullmatch(r"[A-Za-z0-9_-]{1,20}", str(d.get("id", "")))],
        }

    if not links:
        print("คำเตือน: ไม่พบรายชื่อโรคจาก ddscode ใช้ไฟล์เดิม")
        return 0
    doc = {"source": BASE, "codes": dict(sorted(links.items(), key=lambda kv: int(kv[0])))}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    used = {x["id"] for v in links.values() for x in v["defs"]}
    def_doc = {"pdf": DEF_PDF_URL, "defs": {}}
    for d in defs:
        if d.get("id") in used:
            item = {k: clean(d.get(k), 200 if k != "content" else 60000) for k in DEF_FIELDS}
            item["codes"] = sorted({c for c, v in links.items() if any(x["id"] == d["id"] for x in v["defs"])}, key=int)
            def_doc["defs"][d["id"]] = item
    with open(OUT_DEFS, "w", encoding="utf-8") as f:
        json.dump(def_doc, f, ensure_ascii=False, indent=1)
    n_def = sum(1 for v in links.values() if v["defs"])
    print(f"รหัส 506 จาก ddscode {len(links)} รหัส (มีนิยามโรค {n_def} รหัส) -> {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
