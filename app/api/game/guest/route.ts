import { NextResponse, type NextRequest } from "next/server";
import { adminClient } from "@/app/api/tasks/_lib/helpers";
import { GUEST_COOKIE, GUEST_COOKIE_AGE, cleanName, guestCookie, openGuestLink, readGuest } from "@/lib/game/guest";

const gone = () => NextResponse.json({ error: "Not found" }, { status: 404 });

/** GET ?token: is this guest still allowed in (the game is on and the link is the current one)? */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (!(await openGuestLink(adminClient(), token))) return gone();
  return readGuest(request.cookies.get(GUEST_COOKIE)?.value, token) ? NextResponse.json({ ok: true }) : gone();
}

/** POST { token, name }: a guest joins with a name. Only a cookie in their browser remembers them. */
export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}));
  const token = typeof b.token === "string" ? b.token : "";
  if (!(await openGuestLink(adminClient(), token))) return gone();
  const name = cleanName(b.name);
  if (name.length < 2) return NextResponse.json({ error: "Please type a name (at least 2 letters)" }, { status: 400 });
  const { value } = guestCookie(name, token);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(GUEST_COOKIE, value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: GUEST_COOKIE_AGE });
  return res;
}
