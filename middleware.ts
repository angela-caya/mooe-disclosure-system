import { withAuth } from "next-auth/middleware"
import { NextResponse } from "next/server"

const PRINCIPAL_ONLY_PATHS = [
  "/dashboard/approvals",
  "/dashboard/principal",
  "/dashboard/users",
  "/dashboard/audit",
  "/dashboard/settings",
]

/**
 * Protects dashboard routes with session authentication and role-based route enforcement.
 */
export default withAuth(
  function middleware(req) {
    const pathname = req.nextUrl.pathname
    const role = req.nextauth.token?.role as string | undefined

    const requiresPrincipal = PRINCIPAL_ONLY_PATHS.some((path) =>
      pathname.startsWith(path)
    )

    if (requiresPrincipal && role !== "PRINCIPAL" && role !== "SYSTEM_ADMIN") {
      return NextResponse.redirect(new URL("/dashboard", req.url))
    }

    return NextResponse.next()
  },
  {
    callbacks: {
      authorized: ({ token }) => !!token,
    },
    pages: {
      signIn: "/login",
    },
  }
)

export const config = {
  matcher: ["/dashboard/:path*"],
}