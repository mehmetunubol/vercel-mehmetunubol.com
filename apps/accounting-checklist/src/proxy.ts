import { auth } from "@/lib/auth";

// Next.js 16 renamed the `middleware` file convention to `proxy`; this is
// still the request-gating file, just relocated/renamed.
export default auth((req) => {
  if (!req.auth) {
    const loginUrl = new URL("/login", req.nextUrl);
    return Response.redirect(loginUrl);
  }
});

export const config = {
  // The manifest and icons must load before sign-in, or "Add to Home Screen"
  // gets the login redirect instead and installs without a name or icon.
  matcher: ["/((?!api/auth|login|screenshots|_next/static|_next/image|favicon.ico|manifest.webmanifest|icons/|$).*)"],
};
