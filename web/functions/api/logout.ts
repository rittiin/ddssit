// POST /api/logout -> ลบ cookie session
import { clearCookie, sameOrigin, json } from "../_lib/session";

export const onRequestPost = async ({ request }: { request: Request }) => {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  return json({ ok: true }, 200, { "set-cookie": clearCookie() });
};
