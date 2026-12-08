// การเข้าสู่ระบบแดชบอร์ดเจ้าหน้าที่ (ระบบทดสอบ: user/pass)
// - รหัสผ่านเก็บเป็น PBKDF2-SHA256 ใน secret AUTH_USERS (JSON {"ชื่อผู้ใช้": "pbkdf2$<รอบ>$<salt>$<hash>"})
//   สร้างด้วย: python3 pipeline/make_user.py <ชื่อผู้ใช้>
// - session = cookie ที่ลงลายเซ็น HMAC ด้วย secret SESSION_SECRET (ไม่ต้องมีฐานข้อมูล)
// ภายหลังเปลี่ยนเป็น Provider ID ได้: เปลี่ยนแค่ขั้นตรวจตัวตน แล้วเรียก makeCookie() เหมือนเดิม

export interface Env {
  AUTH_USERS?: string;
  SESSION_SECRET?: string;
}

export const COOKIE = "__Host-dds_sess";
export const MAX_AGE = 8 * 3600; // 8 ชั่วโมง

const enc = new TextEncoder();
const b64u = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(t + "===".slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));
};

/** เทียบแบบใช้เวลาเท่ากัน */
function same(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

export const USER_RE = /^[A-Za-z0-9._-]{1,40}$/;

/** ตรวจชื่อผู้ใช้/รหัสผ่านกับ AUTH_USERS ; ผู้ใช้ไม่มีอยู่ก็คำนวณ hash ด้วย เวลาตอบจะได้ไม่ต่างกัน */
export async function checkPassword(env: Env, user: string, pass: string) {
  let users: Record<string, string> = {};
  try {
    users = JSON.parse(env.AUTH_USERS || "{}");
  } catch {
    return false;
  }
  const rec = Object.prototype.hasOwnProperty.call(users, user) ? users[user] : "";
  const m = /^pbkdf2\$(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/.exec(rec);
  const iter = m ? Math.min(Number(m[1]), 100000) : 100000; // Workers รองรับสูงสุด 100,000 รอบ
  const salt = m ? unb64(m[2]) : new Uint8Array(16);
  const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
  return !!m && same(bits, unb64(m[3]));
}

export async function makeCookie(env: Env, user: string) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const body = b64u(enc.encode(JSON.stringify({ u: user, exp })));
  const sig = b64u(await hmac(env.SESSION_SECRET!, body));
  return `${COOKIE}=${body}.${sig}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Strict`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

/** อ่าน session จาก cookie: คืน { u, exp } หรือ null */
export async function readSession(env: Env, req: Request): Promise<{ u: string; exp: number } | null> {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return null;
  const raw = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [body, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!body || !sig) return null;
  try {
    if (!same(await hmac(env.SESSION_SECRET, body), unb64(sig))) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64(body)));
    if (typeof p.u !== "string" || !USER_RE.test(p.u) || typeof p.exp !== "number") return null;
    if (p.exp < Date.now() / 1000) return null;
    return { u: p.u, exp: p.exp };
  } catch {
    return null;
  }
}

/** คำขอ POST ต้องมาจากเว็บเดียวกัน (กัน CSRF เพิ่มจาก SameSite) */
export function sameOrigin(req: Request) {
  const o = req.headers.get("origin");
  if (!o) return false;
  try {
    const u = new URL(o);
    return u.host === (req.headers.get("host") || new URL(req.url).host) && (u.protocol === "https:" || u.hostname === "localhost");
  } catch {
    return false;
  }
}

export const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
