import { auth } from "@/lib/auth";

// Next.js 16 renamed the `middleware` file convention to `proxy`; this is
// still the request-gating file, just relocated/renamed (see AGENTS.md).
export default auth((req) => {
  if (!req.auth) {
    const loginUrl = new URL("/login", req.nextUrl);
    const target = `${req.nextUrl.pathname}${req.nextUrl.search}`;
    if (target !== "/") loginUrl.searchParams.set("callbackUrl", target);
    return Response.redirect(loginUrl);
  }
});

export const config = {
  matcher: ["/((?!api/auth|api/cron|login|screenshots|_next/static|_next/image|favicon.ico|manifest.webmanifest|icons/|$).*)"],
};
