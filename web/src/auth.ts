// เข้าสู่ระบบแดชบอร์ดเจ้าหน้าที่ (เรียก Pages Functions: functions/api/*)
// ข้อมูลครบอยู่ที่ data-full/ ซึ่งเซิร์ฟเวอร์ส่งให้เฉพาะเมื่อมี session — การซ่อนปุ่มในหน้าเว็บเป็นแค่ส่วนแสดงผล

export interface Session { user: string; exp: number }

/**
 * เซิร์ฟเวอร์มีระบบเข้าสู่ระบบหรือไม่ (api/me ตอบเป็น JSON ทั้งตอนเข้าแล้ว 200 และยังไม่เข้า 401)
 * วางเว็บบนเซิร์ฟเวอร์ไฟล์ธรรมดา (ไม่มี functions/) = false: หน้าเว็บซ่อนปุ่มเข้าสู่ระบบและปุ่มสไลด์
 */
export let loginAvailable = false;

/** session ปัจจุบัน หรือ null (ยังไม่เข้า / เปิดจากเครื่องที่ไม่มี Functions เช่น vite dev) */
export async function getSession(): Promise<Session | null> {
  try {
    const r = await fetch("api/me", { cache: "no-store", credentials: "same-origin" });
    loginAvailable = (r.headers.get("content-type") || "").includes("json");
    if (!r.ok || !loginAvailable) return null;
    const j = await r.json();
    return typeof j.user === "string" ? { user: j.user, exp: Number(j.exp) } : null;
  } catch {
    return null;
  }
}

export type LoginResult = "ok" | "invalid" | "locked" | "not_configured" | "error";
export async function login(user: string, pass: string): Promise<LoginResult> {
  try {
    const r = await fetch("api/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ user, pass }),
    });
    if (r.ok) return "ok";
    if (r.status === 401) return "invalid";
    if (r.status === 429) return "locked";
    if (r.status === 503) return "not_configured";
    return "error";
  } catch {
    return "error";
  }
}

export async function logout() {
  try {
    await fetch("api/logout", { method: "POST", credentials: "same-origin" });
  } catch {
    /* ไม่มีเครือข่าย: โหลดหน้าใหม่ก็ยังเห็นข้อมูลตาม cookie ที่เหลือ */
  }
}
