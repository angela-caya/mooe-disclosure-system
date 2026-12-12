"use server"

import prisma from "@/lib/prisma"
import { ExpenseCategory } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { getServerSession } from "next-auth/next"
import { authOptions } from "@/src/app/api/auth/[...nextauth]/route"
import { logSystemAction } from "@/lib/auditLogger"
import { ActionResult, formatActionError } from "@/lib/actionError"

const EDIT_ROLES = ["SYSTEM_ADMIN", "PRINCIPAL", "DISBURSING_OFFICER"]
const APPROVE_ROLES = ["SYSTEM_ADMIN", "PRINCIPAL"]

/**
 * Creates or updates an annual AIP budget line and syncs its 12-month baseline allocations.
 */
export async function saveBudgetLine(formData: FormData): Promise<ActionResult> {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return { ok: false, error: "Unauthorized. Please sign in again." }
    }

    if (!EDIT_ROLES.includes(session.user.role)) {
      return { ok: false, error: "You are not authorized to modify AIP budget lines." }
    }

    const userId = session.user.id
    const lineId = (formData.get("lineId") as string | null)?.trim() || null
    const selectedYear = parseInt(formData.get("year") as string, 10)
    const category = formData.get("category") as ExpenseCategory
    const description = (formData.get("description") as string)?.trim()
    const remarks = (formData.get("remarks") as string)?.trim() || ""
    const plannedAmount = parseFloat(formData.get("plannedAmount") as string)

    if (
      Number.isNaN(selectedYear) ||
      !category ||
      !description ||
      Number.isNaN(plannedAmount) ||
      plannedAmount <= 0
    ) {
      return {
        ok: false,
        error: "Please provide valid budget line details and an amount greater than zero.",
      }
    }

    let plan = await prisma.aIPPlan.findUnique({ where: { year: selectedYear } })

    if (plan?.status === "APPROVED") {
      return {
        ok: false,
        error: `FY ${selectedYear} AIP is already approved and locked for editing.`,
      }
    }

    if (!plan) {
      plan = await prisma.aIPPlan.create({
        data: { year: selectedYear, status: "DRAFT" },
      })
      await logSystemAction(
        userId,
        "CREATE",
        `AIP Plan (${selectedYear})`,
        plan.id,
        `Initialized AIP for Fiscal Year ${selectedYear}`
      )
    }

    let budgetLine
    if (lineId) {
      const existingLine = await prisma.aIPBudgetLine.findUnique({
        where: { id: lineId },
        include: { aipPlan: true },
      })

      if (!existingLine) return { ok: false, error: "Budget line not found." }
      if (existingLine.aipPlan.status === "APPROVED") {
        return { ok: false, error: "Cannot edit a budget line from an approved AIP." }
      }

      budgetLine = await prisma.aIPBudgetLine.update({
        where: { id: lineId },
        data: { category, description, remarks, plannedAmount },
      })
      await logSystemAction(
        userId,
        "UPDATE",
        `AIP Category (${selectedYear})`,
        lineId,
        `Updated ${category.replace(/_/g, " ")} budget to ₱${plannedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
      )
    } else {
      budgetLine = await prisma.aIPBudgetLine.create({
        data: { aipPlanId: plan.id, category, description, remarks, plannedAmount },
      })
      await logSystemAction(
        userId,
        "CREATE",
        `AIP Category (${selectedYear})`,
        budgetLine.id,
        `Added ${category.replace(/_/g, " ")} budget amounting to ₱${plannedAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
      )
    }

    const monthlyAmount = plannedAmount / 12
    await prisma.$transaction(
      Array.from({ length: 12 }, (_, idx) => {
        const m = idx + 1
        return prisma.monthlyBudgetLine.upsert({
          where: {
            aipBudgetLineId_month_year: {
              aipBudgetLineId: budgetLine.id,
              month: m,
              year: selectedYear,
            },
          },
          update: { plannedAmount: monthlyAmount },
          create: {
            aipBudgetLineId: budgetLine.id,
            month: m,
            year: selectedYear,
            plannedAmount: monthlyAmount,
          },
        })
      })
    )

    revalidatePath("/dashboard/aip")
    revalidatePath("/dashboard/expenses")
    return {
      ok: true,
      message: lineId ? "Budget line updated successfully!" : "Budget line added successfully!",
    }
  } catch (error) {
    return formatActionError(error, "Failed to save budget line.")
  }
}

/**
 * Deletes a draft AIP budget line and records the action in the audit log.
 */
export async function deleteBudgetLine(formData: FormData): Promise<ActionResult> {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return { ok: false, error: "Unauthorized. Please sign in again." }
    }

    if (!EDIT_ROLES.includes(session.user.role)) {
      return { ok: false, error: "You are not authorized to delete AIP budget lines." }
    }

    const lineId = formData.get("lineId") as string
    if (!lineId) return { ok: false, error: "Missing budget line ID." }

    const existingLine = await prisma.aIPBudgetLine.findUnique({
      where: { id: lineId },
      include: { aipPlan: true },
    })

    if (!existingLine) return { ok: false, error: "Budget line not found." }
    if (existingLine.aipPlan.status === "APPROVED") {
      return {
        ok: false,
        error: `Cannot delete budget lines from an approved FY ${existingLine.aipPlan.year} AIP.`,
      }
    }

    await prisma.aIPBudgetLine.delete({ where: { id: lineId } })
    await logSystemAction(
      session.user.id,
      "DELETE",
      `AIP Category (${existingLine.aipPlan.year})`,
      lineId,
      `Deleted ${existingLine.category.replace(/_/g, " ")} budget allocation (${existingLine.description})`
    )

    revalidatePath("/dashboard/aip")
    revalidatePath("/dashboard/expenses")
    return { ok: true, message: "Budget line deleted successfully!" }
  } catch (error) {
    return formatActionError(error, "Failed to delete budget line.")
  }
}

/**
 * Approves and locks the annual AIP plan for the selected fiscal year.
 */
export async function approveAIP(formData: FormData): Promise<ActionResult> {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return { ok: false, error: "Unauthorized. Please sign in again." }
    }

    if (!APPROVE_ROLES.includes(session.user.role)) {
      return { ok: false, error: "Only the School Principal can approve the AIP/APP." }
    }

    const year = Number(formData.get("year"))
    if (Number.isNaN(year)) return { ok: false, error: "Invalid fiscal year." }

    const plan = await prisma.aIPPlan.findUnique({
      where: { year },
      include: { budgetLines: true },
    })

    if (!plan || plan.budgetLines.length === 0) {
      return { ok: false, error: "Add at least one budget line before approval." }
    }

    if (plan.status === "APPROVED") {
      return { ok: false, error: `AIP for Fiscal Year ${year} is already approved.` }
    }

    await prisma.aIPPlan.update({
      where: { year },
      data: {
        status: "APPROVED",
        approvedAt: new Date(),
      },
    })

    await logSystemAction(
      session.user.id,
      "APPROVE",
      "AIP Plan",
      plan.id,
      `Approved AIP for Fiscal Year ${year}`
    )

    revalidatePath("/dashboard/aip")
    revalidatePath("/dashboard/expenses")
    return { ok: true, message: `FY ${year} AIP/APP approved and locked!` }
  } catch (error) {
    return formatActionError(error, "Failed to approve AIP/APP.")
  }
}