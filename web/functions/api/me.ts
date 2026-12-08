// GET /api/me -> {"user": "...", "exp": <unix>} เมื่อเข้าสู่ระบบอยู่ ; 401 เมื่อยังไม่เข้า
import { type Env, readSession, json } from "../_lib/session";

export const onRequestGet = async ({ request, env }: { request: Request; env: Env }) => {
  const s = await readSession(env, request);
  return s ? json({ user: s.u, exp: s.exp }) : json({ user: null }, 401);
};
