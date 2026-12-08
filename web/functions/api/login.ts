// POST /api/login  {"user": "...", "pass": "..."} -> ตั้ง cookie session
import { type Env, USER_RE, checkPassword, makeCookie, sameOrigin, json } from "../_lib/session";

// นับครั้งที่ผิดต่อ IP (เก็บในหน่วยความจำของแต่ละ instance: กันการเดารหัสแบบง่าย สำหรับช่วงทดสอบ)
const fails = new Map<string, { n: number; until: number }>();
const LIMIT = 5;
const LOCK_MS = 10 * 60 * 1000;

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  if (!env.AUTH_USERS || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return json({ error: "not_configured" }, 503);
  const ip = request.headers.get("cf-connecting-ip") || "?";
  const f = fails.get(ip);
  if (f && f.n >= LIMIT && f.until > Date.now()) return json({ error: "locked" }, 429);

  let user = "", pass = "";
  try {
    const text = await request.text();
    if (text.length > 1024) return json({ error: "bad" }, 413);
    const b = JSON.parse(text);
    user = typeof b.user === "string" ? b.user.trim() : "";
    pass = typeof b.pass === "string" ? b.pass : "";
  } catch {
    return json({ error: "bad" }, 400);
  }
  const ok = USER_RE.test(user) && pass.length > 0 && pass.length <= 200 && (await checkPassword(env, user, pass));
  if (!ok) {
    const cur = f && f.until > Date.now() ? f : { n: 0, until: 0 };
    fails.set(ip, { n: cur.n + 1, until: Date.now() + LOCK_MS });
    await new Promise((r) => setTimeout(r, 400));
    return json({ error: "invalid" }, 401);
  }
  fails.delete(ip);
  return json({ user }, 200, { "set-cookie": await makeCookie(env, user) });
};
