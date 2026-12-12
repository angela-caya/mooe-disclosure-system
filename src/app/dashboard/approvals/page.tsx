import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "../../api/auth/[...nextauth]/route"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import ApprovalsClient, {
  PendingAdjustmentItem,
  PendingReportItem,
} from "@/src/components/ApprovalsClient"
import { ActionResult, formatActionError } from "@/lib/actionError"

export const dynamic = "force-dynamic"

/**
 * Formats an AIP budget line reference with its description and remarks for approval review.
 */
function formatBudgetLineLabel(
  line:
    | { category: string; description: string; remarks: string | null }
    | null
    | undefined,
  fallback: string
) {
  if (!line) return fallback
  const base = line.category.replace(/_/g, " ")
  const detail = [line.description?.trim(), line.remarks?.trim()].filter(Boolean).join(" - ")
  return detail ? `${base} (${detail})` : base
}

/**
 * Loads pending liquidation reports and budget adjustments for Principal review and authorization.
 */
export default async function PrincipalApprovalInbox() {
  const session = await getServerSession(authOptions)

  if (!session || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
    redirect("/dashboard")
  }

  const [rawPendingReports, rawPendingAdjustments] = await Promise.all([
    prisma.liquidationReport.findMany({
      where: { status: "PENDING" },
      include: {
        allocation: true,
        disbursingOfficer: { select: { name: true, email: true } },
        createdBy: { select: { name: true, email: true } },
        expenses: true,
      },
      orderBy: { submittedAt: "desc" },
    }),
    prisma.budgetAdjustment.findMany({
      where: { status: "PENDING" },
      include: {
        sourceLine: { include: { aipBudgetLine: true } },
        destinationLine: { include: { aipBudgetLine: true } },
        requestedBy: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ])

  const pendingReports: PendingReportItem[] = rawPendingReports.map((report) => ({
    id: report.id,
    allocationId: report.allocationId,
    month: report.month,
    year: report.year,
    preparedBy:
      report.createdBy?.name ||
      report.disbursingOfficer?.name ||
      report.createdBy?.email ||
      report.disbursingOfficer?.email ||
      "Not specified",
    totalSpent: report.expenses.reduce((sum, exp) => sum + exp.amount, 0),
  }))

  const pendingAdjustments: PendingAdjustmentItem[] = rawPendingAdjustments.map((adj) => ({
    id: adj.id,
    adjustmentType: adj.adjustmentType,
    amount: Number(adj.amount),
    reason: adj.reason,
    requestedByName: adj.requestedBy?.name || adj.requestedBy?.email || "Unknown",
    sourceLabel: formatBudgetLineLabel(adj.sourceLine?.aipBudgetLine, "External / Division"),
    destinationLabel: formatBudgetLineLabel(
      adj.destinationLine?.aipBudgetLine,
      "Division Office"
    ),
  }))

  /**
   * Approves or returns a pending liquidation report within a database transaction.
   */
  async function processReport(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
        return { ok: false, error: "Unauthorized: Only Principals can approve reports." }
      }

      const currentUserId = session.user.id
      const reportId = (formData.get("reportId") as string)?.trim()
      const action = (formData.get("action") as string)?.trim()

      if (!reportId || (action !== "APPROVED" && action !== "REJECTED")) {
        return { ok: false, error: "Invalid action request." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const report = await tx.liquidationReport.findUnique({
          where: { id: reportId },
          include: { allocation: true },
        })

        if (!report || report.status !== "PENDING") {
          return { ok: false, error: "Report is no longer pending or does not exist." }
        }

        await tx.liquidationReport.update({
          where: { id: reportId },
          data:
            action === "APPROVED"
              ? { status: "APPROVED", approvedAt: new Date(), remarks: null }
              : { status: "DRAFT", approvedAt: null, remarks: "Returned for revision by Principal" },
        })

        await tx.auditLog.create({
          data: {
            userId: currentUserId,
            action: action === "APPROVED" ? "APPROVE" : "REJECT",
            entity: `Liquidation Report (${report.allocation.month}-${report.allocation.year})`,
            entityId: reportId,
            details: `Principal ${action.toLowerCase()} the liquidation report.`,
          },
        })

        return {
          ok: true,
          message:
            action === "APPROVED"
              ? "Liquidation report approved and published to the Transparency Board!"
              : "Liquidation report returned to draft for revision.",
        }
      })

      if (!result.ok) return result
      revalidatePath("/dashboard/approvals")
      revalidatePath("/dashboard/principal")
      revalidatePath("/dashboard/expenses")
      if (action === "APPROVED") {
        revalidatePath("/", "layout")
      }
      return result
    } catch (error) {
      return formatActionError(error, "Failed to process liquidation report.")
    }
  }

  /**
   * Approves or rejects a pending budget adjustment request within a database transaction.
   */
  async function processAdjustment(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
        return { ok: false, error: "Unauthorized: Only Principals can approve adjustments." }
      }

      const currentUserId = session.user.id
      const adjustmentId = (formData.get("adjustmentId") as string)?.trim()
      const action = (formData.get("action") as string)?.trim()

      if (!adjustmentId || (action !== "APPROVED" && action !== "REJECTED")) {
        return { ok: false, error: "Invalid action request." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const adjustment = await tx.budgetAdjustment.findUnique({
          where: { id: adjustmentId },
        })

        if (!adjustment || adjustment.status !== "PENDING") {
          return {
            ok: false,
            error: "Adjustment request is no longer pending or does not exist.",
          }
        }

        await tx.budgetAdjustment.update({
          where: { id: adjustmentId },
          data: {
            status: action,
            approvedById: currentUserId,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: currentUserId,
            action: action === "APPROVED" ? "APPROVE" : "REJECT",
            entity: "BudgetAdjustment",
            entityId: adjustmentId,
            details: `Principal ${action.toLowerCase()} the budget adjustment request.`,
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
      revalidatePath("/dashboard/approvals")
      revalidatePath("/dashboard/adjustments")
      revalidatePath("/dashboard/expenses")
      return result
    } catch (error) {
      return formatActionError(error, "Failed to process budget adjustment.")
    }
  }

  return (
    <ApprovalsClient
      pendingReports={pendingReports}
      pendingAdjustments={pendingAdjustments}
      processReport={processReport}
      processAdjustment={processAdjustment}
    />
  )
}