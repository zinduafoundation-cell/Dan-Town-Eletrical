import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { applySessionPersistence, AUTH_SESSION_PERSISTENCE_COOKIE, readSessionPersistence } from "./lib/auth/session-cookies";

const protectedPrefixes = ["/account", "/business", "/business-center", "/centre", "/staff", "/admin", "/pos"];
const staffDestinationPrefixes = ["/business-center", "/business", "/centre", "/staff", "/admin", "/pos"];

function isStaffDestination(value: string | null) {
  return Boolean(
    value &&
      value.startsWith("/") &&
      !value.startsWith("//") &&
      staffDestinationPrefixes.some((prefix) => value === prefix || value.startsWith(`${prefix}/`)),
  );
}

function shouldBypassRouteAuth() {
  if (process.env.NODE_ENV !== "development") return false;
  const override = process.env.NEXT_PUBLIC_ALLOW_AUTH_BYPASS;
  if (override === undefined) return false;
  return !["0", "false", "no", "off", "disabled"].includes(override.toLowerCase());
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isLegacyCentreRoute = pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/business" ||
    pathname.startsWith("/business/") ||
    pathname === "/business-center" ||
    pathname.startsWith("/business-center/");

  if (isLegacyCentreRoute) {
    const destination = new URL("/centre", request.url);
    request.nextUrl.searchParams.forEach((value, key) => destination.searchParams.set(key, value));
    let tab = "home";
    if (pathname.includes("/inventory") || pathname.includes("/catalog") || pathname.includes("/purchases") || pathname.includes("/suppliers")) tab = "stock";
    else if (pathname.includes("/customers")) tab = "customers";
    else if (pathname.includes("/reports") || pathname.includes("/dashboard") || pathname.includes("/payments") || pathname.includes("/orders")) tab = "reports";
    else if (pathname.includes("/documents") || pathname.includes("/quotations")) tab = "documents";
    else if (pathname.includes("/settings") || pathname.includes("/team") || pathname.includes("/automation") || pathname.includes("/knowledge") || pathname.includes("/ceo")) tab = "settings";
    else if (pathname.includes("/pos")) tab = "sell";
    destination.searchParams.set("tab", tab);
    return NextResponse.redirect(destination);
  }

  let response = NextResponse.next({ request });
  if (request.nextUrl.pathname === "/login") {
    const requestedNext = request.nextUrl.searchParams.get("next");
    if (isStaffDestination(requestedNext)) {
      const staffLogin = new URL("/centre/login", request.url);
      staffLogin.searchParams.set("next", requestedNext!);
      return NextResponse.redirect(staffLogin);
    }
  }
  if (shouldBypassRouteAuth()) return response;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const sessionPersistence = readSessionPersistence(
    request.cookies.get(AUTH_SESSION_PERSISTENCE_COOKIE)?.value,
  );
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        for (const [name, value] of Object.entries(headers)) {
          response.headers.set(name, value);
        }
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, applySessionPersistence(options, sessionPersistence)),
        );
      },
    },
  });

  const isAccountRoute = request.nextUrl.pathname === "/account" || request.nextUrl.pathname.startsWith("/account/");
  const isCentreLogin = request.nextUrl.pathname === "/centre/login";
  const isProtected = !isCentreLogin && protectedPrefixes.some(
    (prefix) => request.nextUrl.pathname === prefix || request.nextUrl.pathname.startsWith(`${prefix}/`),
  );
  if (!isProtected) return response;

  const result = await supabase.auth.getClaims();
  const claims = result?.data?.claims ?? null;
  const error = result?.error;
  if (error || !claims?.sub) {
    const loginUrl = new URL(isAccountRoute ? "/login" : "/centre/login", request.url);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    const redirectResponse = NextResponse.redirect(loginUrl);
    for (const cookie of response.cookies.getAll()) {
      redirectResponse.cookies.set(cookie);
    }
    for (const header of ["Cache-Control", "Expires", "Pragma"]) {
      const value = response.headers.get(header);
      if (value) redirectResponse.headers.set(header, value);
    }
    return redirectResponse;
  }
  return response;
}

export const config = {
  matcher: ["/login", "/account/:path*", "/business/:path*", "/business-center/:path*", "/centre/:path*", "/staff/:path*", "/admin/:path*", "/pos/:path*"],
};
