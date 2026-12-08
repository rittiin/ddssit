#!/usr/bin/env python3
"""
ตรวจว่าลิงก์ใน lookups/field_guides.json ยังเปิดได้ (ให้ Airflow รันวันละครั้ง แจ้งเตือนเมื่อมีลิงก์เสีย)

    python3 check_links.py            # คืนค่า 1 ถ้ามีลิงก์เสีย
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))


def all_urls(g):
    base = g["jit_base"]
    for x in g["general"]:
        yield x["url"]
    for r in range(1, 13):
        yield g["odpc"]["url"].replace("{r}", str(r))
    yield g["odpc"]["bkk"]
    for v in g["codes"].values():
        if v.get("jit"):
            yield base + v["jit"]
        for d in v.get("docs", []):
            yield d["url"]


def quote(u):
    # path ภาษาไทยต้อง encode ก่อนส่ง (ไม่ encode ซ้ำส่วนที่ encode แล้ว)
    p = urllib.parse.urlsplit(u)
    return urllib.parse.urlunsplit(p._replace(path=urllib.parse.quote(p.path, safe="/%()_-.,~")))


def check(u):
    req = urllib.request.Request(quote(u), headers={"User-Agent": "ddssit-linkcheck/1.0"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return u, r.status
    except urllib.error.HTTPError as e:
        return u, e.code
    except Exception as e:  # noqa: BLE001  (เครือข่าย/timeout)
        return u, f"error: {e.__class__.__name__}"


def main():
    with open(os.path.join(HERE, "lookups", "field_guides.json"), encoding="utf-8") as f:
        g = json.load(f)
    urls = sorted(set(all_urls(g)))
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(check, urls))
    bad = [(u, s) for u, s in res if s != 200]
    print(f"ตรวจ {len(urls)} ลิงก์ · เสีย {len(bad)}")
    for u, s in bad:
        print(f"  {s}  {u}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
