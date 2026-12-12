import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "../../api/auth/[...nextauth]/route"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import bcrypt from "bcryptjs"
import { Role } from "@prisma/client"
import UsersClient, { UserListItem } from "@/src/components/UsersClient"
import { ActionResult, formatActionError } from "@/lib/actionError"

export const dynamic = "force-dynamic"

/**
 * Loads system user accounts and handles transactional user creation with audit logging.
 */
export default async function UsersPage() {
  const session = await getServerSession(authOptions)

  if (!session || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
    redirect("/dashboard")
  }

  const rawUsers = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  })

  const users: UserListItem[] = rawUsers.map((u) => ({
    ...u,
    createdAt: u.createdAt.toISOString(),
  }))

  /**
   * Validates inputs, creates a new hashed user account, and records an audit log entry.
   */
  async function createUser(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
        return { ok: false, error: "Unauthorized: Only Principals can create accounts." }
      }

      const name = (formData.get("name") as string)?.trim()
      const email = (formData.get("email") as string)?.trim().toLowerCase()
      const password = formData.get("password") as string
      const roleValue = formData.get("role")

      const validRoles: Role[] = ["PRINCIPAL", "DISBURSING_OFFICER"]

      if (
        !name ||
        !email ||
        !password ||
        password.length < 6 ||
        typeof roleValue !== "string" ||
        !validRoles.includes(roleValue as Role)
      ) {
        return {
          ok: false,
          error: "Invalid form data. Password must be at least 6 characters.",
        }
      }

      const role = roleValue as Role
      const existingUser = await prisma.user.findUnique({ where: { email } })

      if (existingUser) {
        return { ok: false, error: "An account with this email already exists." }
      }

      const hashedPassword = await bcrypt.hash(password, 10)

      await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            name,
            email,
            password: hashedPassword,
            role,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: session.user.id,
            action: "CREATE",
            entity: "User Management",
            entityId: created.id,
            details: `Created ${role.replace(/_/g, " ")} account for ${name} (${email})`,
          },
        })
      })

      revalidatePath("/dashboard/users")
      return { ok: true, message: `Account created for ${name}!` }
    } catch (error) {
      return formatActionError(error, "Failed to create user account.")
    }
  }

  return <UsersClient users={users} createUser={createUser} />
}