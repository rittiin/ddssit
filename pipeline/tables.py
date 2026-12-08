"""
อ่านตารางจากไฟล์ .csv หรือ .xlsx (ชีตแรก) เป็นแถวแบบ dict (แถวแรก = หัวคอลัมน์) — ใช้ไลบรารีมาตรฐานของ Python เท่านั้น

    from tables import read_rows
    for r in read_rows("d506_bilingual_cases.xlsx"):
        r["date"]

- CSV: UTF-8 (มีหรือไม่มี BOM ก็ได้)
- XLSX: อ่านแบบทีละแถว (ไฟล์ใหญ่ได้) · ตัวเลขได้เป็นข้อความตามที่เก็บในไฟล์
  วันที่ใน Excel เก็บเป็นเลขลำดับวัน (เช่น 46023) ใช้ excel_date() แปลงเป็น YYYY-MM-DD
"""
import csv
import re
import zipfile
from datetime import date, timedelta
from xml.etree.ElementTree import iterparse

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def read_rows(path):
    if path.lower().endswith(".xlsx"):
        yield from _xlsx_rows(path)
    else:
        with open(path, encoding="utf-8-sig", newline="") as f:
            yield from csv.DictReader(f)


def excel_date(v):
    """'2026-01-01' / '2026-01-01 00:00:00' / เลขลำดับวันของ Excel -> 'YYYY-MM-DD'"""
    v = str(v or "").strip()
    if re.fullmatch(r"\d+(\.0+)?", v) and 20000 < float(v) < 80000:
        return (date(1899, 12, 30) + timedelta(days=int(float(v)))).isoformat()
    return v[:10]


def _col(ref):
    """'C12' -> 2"""
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def _xlsx_rows(path):
    with zipfile.ZipFile(path) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            with z.open("xl/sharedStrings.xml") as f:
                for _, el in iterparse(f):
                    if el.tag == NS + "si":
                        shared.append("".join(t.text or "" for t in el.iter(NS + "t")))
                        el.clear()
        sheet = _first_sheet(z)
        header = None
        with z.open(sheet) as f:
            for _, el in iterparse(f):
                if el.tag != NS + "row":
                    continue
                vals = {}
                for c in el.iter(NS + "c"):
                    t = c.get("t")
                    if t == "inlineStr":
                        v = "".join(x.text or "" for x in c.iter(NS + "t"))
                    else:
                        ve = c.find(NS + "v")
                        v = ve.text if ve is not None and ve.text is not None else ""
                        if t == "s" and v:
                            v = shared[int(v)]
                    vals[_col(c.get("r"))] = v
                el.clear()
                if not vals:
                    continue
                row = [vals.get(i, "") for i in range(max(vals) + 1)]
                if header is None:
                    header = [h.strip() for h in row]
                    continue
                yield {h: (row[i] if i < len(row) else "") for i, h in enumerate(header) if h}


def _first_sheet(z):
    """ชีตแรกตามลำดับใน workbook.xml"""
    with z.open("xl/workbook.xml") as f:
        rid = next(el.get(REL + "id") for _, el in iterparse(f) if el.tag == NS + "sheet")
    with z.open("xl/_rels/workbook.xml.rels") as f:
        for _, el in iterparse(f):
            if el.get("Id") == rid:
                t = el.get("Target").lstrip("/")
                return t if t.startswith("xl/") else "xl/" + t
    return "xl/worksheets/sheet1.xml"
