import { NextResponse, type NextRequest } from "next/server";

/**
 * There is no login: OpenSeeker only serves this computer. Refuse any request whose Host isn't local, so a web page
 * can't reach the app through a DNS-rebinding trick, and nothing on the network can use it.
 */
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function proxy(req: NextRequest) {
  if (!LOCAL.test(req.headers.get("host") ?? "")) return new NextResponse("OpenSeeker only answers on this computer (http://localhost).", { status: 403 });
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/|favicon.ico).*)"] };
