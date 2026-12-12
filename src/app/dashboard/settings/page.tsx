import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "../../api/auth/[...nextauth]/route"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import SettingsClient from "@/src/components/SettingsClient"
import { ActionResult, formatActionError } from "@/lib/actionError"

export const dynamic = "force-dynamic"

/**
 * Loads official Appendix 44 signatories and handles updates for Principal and System Admin roles.
 */
export default async function SettingsPage() {
  const session = await getServerSession(authOptions)
  if (!session || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
    redirect("/dashboard")
  }

  const signatories = await prisma.signatory.findMany({
    orderBy: { createdAt: "asc" },
  })

  /**
   * Creates or updates a signatory record inside a transaction and logs the change.
   */
  async function updateSignatory(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
        return {
          ok: false,
          error: "Unauthorized: Only Principals can modify system settings.",
        }
      }
      const currentUserId = session.user.id

      const id = (formData.get("id") as string)?.trim()
      const name = (formData.get("name") as string)?.trim()
      const position = (formData.get("position") as string)?.trim()
      const box = (formData.get("box") as string)?.trim()
      const isActive = formData.get("isActive") === "true"

      if (!name || !position || !box) {
        return { ok: false, error: "Name, position, and box are required." }
      }

      await prisma.$transaction(async (tx) => {
        if (id) {
          await tx.signatory.update({
            where: { id },
            data: { name, position, box, isActive },
          })
        } else {
          await tx.signatory.create({
            data: { name, position, box, isActive },
          })
        }

        await tx.auditLog.create({
          data: {
            userId: currentUserId,
            action: "UPDATE",
            entity: "System Settings",
            entityId: id || box,
            details: `Updated official signatory for Box ${box}: ${name}`,
          },
        })
      })

      revalidatePath("/dashboard/settings")
      return { ok: true, message: `Box ${box} signatory saved successfully!` }
    } catch (error) {
      return formatActionError(error, "Failed to save signatory.")
    }
  }

  return <SettingsClient signatories={signatories} updateSignatory={updateSignatory} />
}