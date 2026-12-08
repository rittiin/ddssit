#!/usr/bin/env python3
"""
สร้างค่าสำหรับ secret ของการเข้าสู่ระบบแดชบอร์ดเจ้าหน้าที่ (ddssit) — ระบบทดสอบแบบ user/pass

    python3 make_user.py tester1 tester2        # สุ่มรหัสผ่านให้แต่ละคน
    python3 make_user.py tester1 --ask          # พิมพ์รหัสผ่านเอง

ผลลัพธ์:
  1) รายชื่อผู้ใช้ + รหัสผ่าน (ส่งให้ผู้ทดลองใช้เป็นการส่วนตัว ไม่เก็บไว้ที่อื่น)
  2) ค่า AUTH_USERS (เก็บเฉพาะ hash) และ SESSION_SECRET สำหรับตั้งใน Cloudflare:
       cd web
       npx wrangler@3 pages secret put AUTH_USERS --project-name ddssit     (ชื่อโปรเจกต์ Pages ของหน่วยงาน)
       npx wrangler@3 pages secret put SESSION_SECRET --project-name ddssit
     (หรือ Cloudflare dashboard > Workers & Pages > ddssit > Settings > Variables and Secrets แบบ Secret)
  เพิ่ม/ลบผู้ใช้ภายหลัง: --merge '<AUTH_USERS เดิม>'
  เปลี่ยน SESSION_SECRET = ทุกคนถูกออกจากระบบทันที
"""
import argparse
import base64
import getpass
import hashlib
import json
import re
import secrets
import sys

ITER = 100000  # Cloudflare Workers รองรับ PBKDF2 สูงสุด 100,000 รอบ


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def hash_pw(pw):
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ITER, 32)
    return f"pbkdf2${ITER}${b64u(salt)}${b64u(dk)}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("users", nargs="+")
    ap.add_argument("--ask", action="store_true", help="พิมพ์รหัสผ่านเอง (ไม่สุ่ม)")
    ap.add_argument("--merge", default="", help="AUTH_USERS เดิม (JSON) เพื่อเพิ่มผู้ใช้")
    args = ap.parse_args()
    users = json.loads(args.merge) if args.merge else {}
    print("ผู้ใช้ / รหัสผ่าน (ส่งให้ผู้ทดลองใช้):")
    for u in args.users:
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,40}", u):
            sys.exit(f"ชื่อผู้ใช้ไม่ถูกต้อง: {u} (ใช้ a-z 0-9 . _ - ไม่เกิน 40 ตัว)")
        pw = getpass.getpass(f"รหัสผ่านของ {u}: ") if args.ask else secrets.token_urlsafe(9)
        if len(pw) < 8:
            sys.exit("รหัสผ่านต้องยาวอย่างน้อย 8 ตัว")
        users[u] = hash_pw(pw)
        if not args.ask:
            print(f"  {u}  {pw}")
    print("\nAUTH_USERS =")
    print(json.dumps(users, separators=(",", ":")))
    print("\nSESSION_SECRET = (ตั้งครั้งแรกครั้งเดียว)")
    print(secrets.token_urlsafe(48))
    return 0


if __name__ == "__main__":
    sys.exit(main())
