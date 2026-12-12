import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/src/app/api/auth/[...nextauth]/route"
import { redirect, notFound } from "next/navigation"
import { revalidatePath } from "next/cache"
import Link from "next/link"
import PrintReportButton from "@/src/components/PrintReportButton"
import PrincipalReviewActions from "@/src/components/PrincipalReviewActions"
import { ActionResult, formatActionError } from "@/lib/actionError"

export const dynamic = "force-dynamic"

/**
 * Displays a liquidation report for Principal verification and exposes transactional approval actions.
 */
export default async function PrincipalReviewPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session || !["PRINCIPAL", "SYSTEM_ADMIN"].includes(session.user.role)) {
    redirect("/dashboard")
  }

  const resolvedParams = await params
  const reportId = resolvedParams.id

  if (!reportId) notFound()

  const report = await prisma.liquidationReport.findUnique({
    where: { id: reportId },
    include: {
      allocation: true,
      disbursingOfficer: true,
      createdBy: { select: { name: true, email: true } },
      expenses: { orderBy: { date: "asc" } },
    },
  })

  if (!report) notFound()

  const totalSpent = report.expenses.reduce((sum, exp) => sum + exp.amount, 0)
  const isPending = report.status === "PENDING"

  const getMonthName = (monthNum: number) => {
    const d = new Date(2024, monthNum - 1, 1)
    return d.toLocaleString("default", { month: "long" })
  }

  /**
   * Authorizes and publishes a pending liquidation report to the Public Transparency Board.
   */
  async function approveReport(): Promise<ActionResult> {
    "use server"

    try {
      const authSession = await getServerSession(authOptions)
      if (
        !authSession?.user?.id ||
        !["PRINCIPAL", "SYSTEM_ADMIN"].includes(authSession.user.role)
      ) {
        return { ok: false, error: "Unauthorized: Only Principals can approve reports." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const freshReport = await tx.liquidationReport.findUnique({
          where: { id: reportId },
          include: { allocation: true },
        })

        if (!freshReport || freshReport.status !== "PENDING") {
          return { ok: false, error: "Report is no longer pending approval." }
        }

        await tx.liquidationReport.update({
          where: { id: reportId },
          data: {
            status: "APPROVED",
            approvedAt: new Date(),
            remarks: null,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: authSession.user.id,
            action: "APPROVE",
            entity: "LiquidationReport",
            entityId: reportId,
            details: `Certified and approved liquidation report for Month ${freshReport.allocation.month}`,
          },
        })

        return { ok: true, message: "Liquidation report certified and published!" }
      })

      if (!result.ok) return result
      revalidatePath("/dashboard/principal")
      revalidatePath("/dashboard/approvals")
      revalidatePath("/", "layout")
      return result
    } catch (error) {
      return formatActionError(error, "Failed to approve liquidation report.")
    }
  }

  /**
   * Returns a pending liquidation report to DRAFT status with administrative revision remarks.
   */
  async function rejectReport(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const authSession = await getServerSession(authOptions)
      if (
        !authSession?.user?.id ||
        !["PRINCIPAL", "SYSTEM_ADMIN"].includes(authSession.user.role)
      ) {
        return { ok: false, error: "Unauthorized: Only Principals can reject reports." }
      }

      const remarks = (formData.get("remarks") as string)?.trim()
      if (!remarks) {
        return { ok: false, error: "Please state a reason for revision." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const freshReport = await tx.liquidationReport.findUnique({
          where: { id: reportId },
          include: { allocation: true },
        })

        if (!freshReport || freshReport.status !== "PENDING") {
          return { ok: false, error: "Report is no longer pending review." }
        }

        await tx.liquidationReport.update({
          where: { id: reportId },
          data: {
            status: "DRAFT",
            remarks,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: authSession.user.id,
            action: "REJECT",
            entity: "LiquidationReport",
            entityId: reportId,
            details: `Returned liquidation report for Month ${freshReport.allocation.month}. Reason: ${remarks}`,
          },
        })

        return { ok: true, message: "Liquidation report returned for revision." }
      })

      if (!result.ok) return result
      revalidatePath("/dashboard/principal")
      revalidatePath("/dashboard/approvals")
      revalidatePath("/dashboard/expenses")
      return result
    } catch (error) {
      return formatActionError(error, "Failed to return liquidation report.")
    }
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      <div className="flex justify-between items-start">
        <div>
          <Link
            href="/dashboard/principal"
            className="text-sm font-semibold text-blue-600 hover:text-blue-800 hover:underline mb-2 inline-flex items-center transition-colors cursor-pointer"
          >
            &larr; Back to Dashboard
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
            Liquidation Review: {getMonthName(report.allocation.month)} {report.allocation.year}
          </h1>
          <p className="text-gray-600 mt-1">
            Prepared by:{" "}
            <span className="font-semibold text-gray-800">
              {report.createdBy?.name ||
                report.disbursingOfficer?.name ||
                report.createdBy?.email ||
                report.disbursingOfficer?.email ||
                "Not specified"}
            </span>
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span
            className={`px-4 py-1.5 rounded-full text-sm font-bold border shadow-sm ${
              isPending
                ? "bg-yellow-100 text-yellow-800 border-yellow-200"
                : "bg-green-100 text-green-800 border-green-200"
            }`}
          >
            Status: {report.status}
          </span>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden mb-8 hover:shadow-md transition-shadow duration-300">
        <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
          <h3 className="font-bold text-gray-900 text-lg">Itemized Expense Breakdown</h3>
          <PrintReportButton
            allocationId={report.allocationId}
            monthName={getMonthName(report.allocation.month)}
            year={report.allocation.year}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white text-sm text-gray-500 uppercase tracking-wider border-b border-gray-200">
                <th className="px-6 py-4 font-semibold">Date</th>
                <th className="px-6 py-4 font-semibold">Category</th>
                <th className="px-6 py-4 font-semibold">Description</th>
                <th className="px-6 py-4 font-semibold text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {report.expenses.map((exp) => (
                <tr key={exp.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                  <td className="px-6 py-4 text-sm text-gray-700">
                    {exp.date.toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 font-semibold text-gray-900">
                    {exp.category.replace(/_/g, " ")}
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-700">{exp.description}</td>
                  <td className="px-6 py-4 text-right text-red-600 font-bold">
                    ₱{exp.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
              <tr className="bg-gray-50">
                <td
                  colSpan={3}
                  className="px-6 py-5 text-right font-bold text-gray-700 uppercase tracking-wide"
                >
                  Total Disbursed:
                </td>
                <td className="px-6 py-5 text-right font-black text-xl text-gray-900 border-t-2 border-gray-300">
                  ₱{totalSpent.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {isPending && (
        <PrincipalReviewActions approveReport={approveReport} rejectReport={rejectReport} />
      )}
    </div>
  )
}