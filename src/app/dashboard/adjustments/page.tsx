import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/src/app/api/auth/[...nextauth]/route"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import AdjustmentsClient from "@/src/components/AdjustmentsClient"
import { ActionResult, formatActionError } from "@/lib/actionError"

export const dynamic = "force-dynamic"

/**
 * Loads fiscal-year-filtered budget adjustments and AIP lines, exposing role-guarded server actions.
 */
export default async function AdjustmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session) redirect("/login")

  const userRole = session.user.role
  const canRequest = userRole === "DISBURSING_OFFICER"
  const canApprove = userRole === "PRINCIPAL" || userRole === "SYSTEM_ADMIN"

  const resolvedParams = await searchParams
  const currentRealYear = new Date().getFullYear()
  const parsedYear = resolvedParams.year ? parseInt(resolvedParams.year, 10) : NaN
  const selectedYear = Number.isNaN(parsedYear) ? currentRealYear : parsedYear

  const [aipYears, allocationYears, rawAdjustments, aipPlan] = await Promise.all([
    prisma.aIPPlan.findMany({
      select: { year: true },
      distinct: ["year"],
      orderBy: { year: "desc" },
    }),
    prisma.monthlyAllocation.findMany({
      select: { year: true },
      distinct: ["year"],
      orderBy: { year: "desc" },
    }),
    prisma.budgetAdjustment.findMany({
      where: {
        OR: [
          { sourceLine: { year: selectedYear } },
          { destinationLine: { year: selectedYear } },
        ],
      },
      orderBy: { createdAt: "desc" },
      include: {
        sourceLine: { include: { aipBudgetLine: true } },
        destinationLine: { include: { aipBudgetLine: true } },
        requestedBy: { select: { name: true, email: true } },
        approvedBy: { select: { name: true, email: true } },
      },
    }),
    prisma.aIPPlan.findUnique({
      where: { year: selectedYear },
      include: {
        budgetLines: { orderBy: [{ category: "asc" }, { description: "asc" }] },
      },
    }),
  ])

  const availableYears = [
    ...new Set([
      ...aipYears.map((y) => y.year),
      ...allocationYears.map((y) => y.year),
      currentRealYear,
      selectedYear,
    ]),
  ].sort((a, b) => b - a)

  const adjustments = rawAdjustments.map((adj) => ({
    id: adj.id,
    adjustmentType: adj.adjustmentType,
    amount: Number(adj.amount),
    reason: adj.reason,
    status: adj.status,
    createdAt: adj.createdAt.toISOString(),
    requestedByName: adj.requestedBy?.name || adj.requestedBy?.email || "Unknown",
    approvedByName: adj.approvedBy?.name || adj.approvedBy?.email || null,
    sourceLine: adj.sourceLine?.aipBudgetLine
      ? {
          id: adj.sourceLine.aipBudgetLine.id,
          category: adj.sourceLine.aipBudgetLine.category,
          description: adj.sourceLine.aipBudgetLine.description,
          remarks: adj.sourceLine.aipBudgetLine.remarks || "",
        }
      : null,
    destinationLine: adj.destinationLine?.aipBudgetLine
      ? {
          id: adj.destinationLine.aipBudgetLine.id,
          category: adj.destinationLine.aipBudgetLine.category,
          description: adj.destinationLine.aipBudgetLine.description,
          remarks: adj.destinationLine.aipBudgetLine.remarks || "",
        }
      : null,
  }))

  const budgetLines =
    aipPlan?.budgetLines.map((line) => ({
      id: line.id,
      category: line.category,
      description: line.description,
      remarks: line.remarks || "",
      plannedAmount: Number(line.plannedAmount),
    })) || []

  /**
   * Creates a pending budget adjustment request linked to specific AIP budget lines for the target fiscal year.
   */
  async function submitAdjustment(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || session.user.role !== "DISBURSING_OFFICER") {
        return {
          ok: false,
          error: "Unauthorized: Only Disbursing Officers can submit adjustment requests.",
        }
      }
      const currentUserId = session.user.id

      const rawYear = parseInt(formData.get("year") as string, 10)
      const targetYear = Number.isNaN(rawYear) ? selectedYear : rawYear
      const type = formData.get("adjustmentType") as string
      const amount = parseFloat(formData.get("amount") as string)
      const reason = (formData.get("reason") as string)?.trim()
      const sourceAipLineId = (formData.get("sourceLineId") as string | null)?.trim() || null
      const destAipLineId = (formData.get("destinationLineId") as string | null)?.trim() || null

      if (!["REALLOCATION", "ADDITIONAL_FUND", "RETURN_TO_DIVISION"].includes(type)) {
        return { ok: false, error: "Invalid adjustment type." }
      }

      if (Number.isNaN(amount) || amount <= 0) {
        return { ok: false, error: "Amount must be greater than zero." }
      }

      if (!reason) {
        return { ok: false, error: "Please provide a reason or justification." }
      }

      if (type === "REALLOCATION") {
        if (!sourceAipLineId || !destAipLineId) {
          return { ok: false, error: "Select both source and destination AIP budget lines." }
        }
        if (sourceAipLineId === destAipLineId) {
          return { ok: false, error: "Source and destination AIP budget lines must be different." }
        }
      }

      if (type === "RETURN_TO_DIVISION" && !sourceAipLineId) {
        return { ok: false, error: "Select the source AIP budget line to return funds from." }
      }

      if (type === "ADDITIONAL_FUND" && !destAipLineId) {
        return { ok: false, error: "Select the destination AIP budget line for additional funds." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        let resolvedSourceMonthlyId: string | null = null
        let resolvedDestMonthlyId: string | null = null

        if (type === "REALLOCATION" || type === "RETURN_TO_DIVISION") {
          const monthLine = await tx.monthlyBudgetLine.findFirst({
            where: { aipBudgetLineId: sourceAipLineId!, year: targetYear },
            orderBy: { month: "asc" },
          })
          if (!monthLine) {
            return {
              ok: false,
              error: `Selected source budget line was not found for FY ${targetYear}.`,
            }
          }
          resolvedSourceMonthlyId = monthLine.id
        }

        if (type === "REALLOCATION" || type === "ADDITIONAL_FUND") {
          const monthLine = await tx.monthlyBudgetLine.findFirst({
            where: { aipBudgetLineId: destAipLineId!, year: targetYear },
            orderBy: { month: "asc" },
          })
          if (!monthLine) {
            return {
              ok: false,
              error: `Selected destination budget line was not found for FY ${targetYear}.`,
            }
          }
          resolvedDestMonthlyId = monthLine.id
        }

        const adj = await tx.budgetAdjustment.create({
          data: {
            adjustmentType: type as any,
            sourceLineId: resolvedSourceMonthlyId,
            destinationLineId: resolvedDestMonthlyId,
            amount,
            reason,
            requestedById: currentUserId,
            status: "PENDING",
          },
        })

        await tx.auditLog.create({
          data: {
            userId: currentUserId,
            action: "CREATE",
            entity: `BudgetAdjustment (${targetYear})`,
            entityId: adj.id,
            details: `Requested ${type.replace(/_/g, " ")} of ₱${amount.toLocaleString(undefined, { minimumFractionDigits: 2 })} for FY ${targetYear}`,
          },
        })

        return { ok: true, message: "Budget adjustment request submitted for Principal approval!" }
      })

      if (!result.ok) return result
      revalidatePath("/dashboard/adjustments")
      revalidatePath("/dashboard/approvals")
      return result
    } catch (error) {
      return formatActionError(error, "Failed to submit budget adjustment request.")
    }
  }

  /**
   * Approves or rejects a pending budget adjustment inside an atomic transaction.
   */
  async function processAdjustment(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (
        !session?.user?.id ||
        !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)
      ) {
        return {
          ok: false,
          error: "Unauthorized: Only Principals can approve or reject budget adjustments.",
        }
      }
      const currentUserId = session.user.id

      const adjustmentId = (formData.get("adjustmentId") as string)?.trim()
      const action = (formData.get("action") as string)?.trim()

      if (!adjustmentId || !["APPROVED", "REJECTED"].includes(action)) {
        return { ok: false, error: "Invalid adjustment action." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const existing = await tx.budgetAdjustment.findUnique({
          where: { id: adjustmentId },
        })

        if (!existing || existing.status !== "PENDING") {
          return {
            ok: false,
            error: "Adjustment request no longer exists or has already been processed.",
          }
        }

        await tx.budgetAdjustment.update({
          where: { id: adjustmentId },
          data: {
            status: action as "APPROVED" | "REJECTED",
            approvedById: currentUserId,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: currentUserId,
            action: action === "APPROVED" ? "APPROVE" : "REJECT",
            entity: "BudgetAdjustment",
            entityId: adjustmentId,
            details: `Principal ${action.toLowerCase()} budget adjustment request`,
          },
        })

        return {
          ok: true,
          message:
            action === "APPROVED"
              ? "Budget adjustment approved!"
              : "Budget adjustment rejected.",
        }
      })

      if (!result.ok) return result
      revalidatePath("/dashboard/adjustments")
      revalidatePath("/dashboard/approvals")
      revalidatePath("/dashboard/expenses")
      return result
    } catch (error) {
      return formatActionError(error, "Failed to process budget adjustment.")
    }
  }

  return (
    <AdjustmentsClient
      adjustments={adjustments}
      budgetLines={budgetLines}
      selectedYear={selectedYear}
      availableYears={availableYears}
      canRequest={canRequest}
      canApprove={canApprove}
      submitAdjustment={submitAdjustment}
      processAdjustment={processAdjustment}
    />
  )
}