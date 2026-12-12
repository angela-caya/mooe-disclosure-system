import NextAuth, { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import prisma from "@/lib/prisma"
import bcrypt from "bcryptjs"

const rateLimitMap = new Map<string, { count: number; timestamp: number }>()
const MAX_FAILED_ATTEMPTS = 5
const LOCKOUT_DURATION_MS = 15 * 60 * 1000

/**
 * Configures NextAuth credentials authentication with IP rate limiting, JWT sessions, and LOGIN audit logs.
 */
export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        const ipHeader = req.headers?.["x-forwarded-for"] || req.headers?.["x-real-ip"]
        const ip = Array.isArray(ipHeader) ? ipHeader[0] : ipHeader || "unknown-ip"
        const now = Date.now()
        const userRecord = rateLimitMap.get(ip)

        if (!credentials?.email || !credentials?.password) return null

        if (userRecord && userRecord.count >= MAX_FAILED_ATTEMPTS) {
          if (now - userRecord.timestamp < LOCKOUT_DURATION_MS) {
            throw new Error(
              "Account locked due to too many failed attempts. Try again in 15 minutes."
            )
          } else {
            rateLimitMap.delete(ip)
          }
        }

        const user = await prisma.user.findUnique({
          where: { email: credentials.email },
        })

        const isPasswordValid = user?.password
          ? await bcrypt.compare(credentials.password, user.password)
          : false

        if (!user || !isPasswordValid) {
          const currentAttempts = rateLimitMap.get(ip)?.count || 0
          rateLimitMap.set(ip, { count: currentAttempts + 1, timestamp: now })
          throw new Error("Invalid credentials")
        }

        rateLimitMap.delete(ip)

        await prisma.auditLog
          .create({
            data: {
              userId: user.id,
              action: "LOGIN",
              entity: "Authentication",
              entityId: user.id,
              details: `${user.name || user.email} signed in to MOOE Portal`,
            },
          })
          .catch((err) => console.error("Failed to record LOGIN audit log:", err))

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        } as any
      },
    }),
  ],
  session: {
    strategy: "jwt" as const,
    maxAge: 60 * 30,
    updateAge: 60 * 10,
  },
  jwt: {
    maxAge: 60 * 30,
  },
  pages: { signIn: "/login" },
  callbacks: {
    async jwt({ token, user }: any) {
      if (user) {
        token.role = user.role
        token.id = user.id
      }
      return token
    },
    async session({ session, token }: any) {
      if (session.user) {
        session.user.role = token.role
        session.user.id = token.id
      }
      return session
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
}

const handler = NextAuth(authOptions)
export { handler as GET, handler as POST }