// /data-full/* = ข้อมูลครบ (ไม่ปกปิดค่าน้อย) ส่งให้เฉพาะผู้ที่เข้าสู่ระบบแล้ว
import { type Env, readSession } from "../_lib/session";

interface Ctx { request: Request; env: Env; next: () => Promise<Response> }

export const onRequest = async ({ request, env, next }: Ctx) => {
  if (!(await readSession(env, request)))
    return new Response("login required", { status: 401, headers: { "cache-control": "no-store", "content-type": "text/plain" } });
  const res = await next();
  const out = new Response(res.body, res);
  // ห้ามแคชที่ proxy/CDN ใช้ร่วมกัน
  out.headers.set("cache-control", "private, no-cache");
  out.headers.set("x-robots-tag", "noindex");
  return out;
};
