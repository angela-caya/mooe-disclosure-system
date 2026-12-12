import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/src/app/api/auth/[...nextauth]/route"
import { redirect, notFound } from "next/navigation"
import { revalidatePath } from "next/cache"
import ManageExpensesClient from "@/src/components/ManageExpensesClient"
import { ActionResult, formatActionError } from "@/lib/actionError"

export const dynamic = "force-dynamic"

const AUTHORIZED_ROLES = ["SYSTEM_ADMIN", "PRINCIPAL", "DISBURSING_OFFICER"]

/**
 * Computes annual allocated, spent, and remaining balances per individual AIP budget line.
 */
function computeCategoryBalances(
  aipLines: any[],
  allYearExpenses: any[],
  approvedAdjustments: any[]
) {
  const netAdjustmentsByLine = approvedAdjustments.reduce((acc, adj) => {
    const amount = Number(adj.amount)
    const sourceLineId = adj.sourceLine?.aipBudgetLineId
    const destLineId = adj.destinationLine?.aipBudgetLineId

    if (adj.adjustmentType === "REALLOCATION") {
      if (sourceLineId) acc[sourceLineId] = (acc[sourceLineId] || 0) - amount
      if (destLineId) acc[destLineId] = (acc[destLineId] || 0) + amount
    } else if (adj.adjustmentType === "ADDITIONAL_FUND") {
      if (destLineId) acc[destLineId] = (acc[destLineId] || 0) + amount
    } else if (adj.adjustmentType === "RETURN_TO_DIVISION") {
      if (sourceLineId) acc[sourceLineId] = (acc[sourceLineId] || 0) - amount
    }

    return acc
  }, {} as Record<string, number>)

  const categoryLineCounts = aipLines.reduce((acc, line) => {
    acc[line.category] = (acc[line.category] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  const annualSpentByLine: Record<string, number> = {}
  const unlinkedSpentByCategory: Record<string, number> = {}

  for (const exp of allYearExpenses) {
    if (exp.aipBudgetLineId) {
      annualSpentByLine[exp.aipBudgetLineId] =
        (annualSpentByLine[exp.aipBudgetLineId] || 0) + exp.amount
    } else {
      unlinkedSpentByCategory[exp.category] =
        (unlinkedSpentByCategory[exp.category] || 0) + exp.amount
    }
  }

  return aipLines.map((line) => {
    const planned = Number(line.plannedAmount)
    const adjustments = netAdjustmentsByLine[line.id] || 0
    const adjustedPlanned = Number((planned + adjustments).toFixed(2))

    const legacySpent =
      categoryLineCounts[line.category] === 1
        ? unlinkedSpentByCategory[line.category] || 0
        : 0

    const spent = Number(((annualSpentByLine[line.id] || 0) + legacySpent).toFixed(2))
    const remaining = Number((adjustedPlanned - spent).toFixed(2))

    return {
      id: line.id,
      category: line.category,
      description: line.description,
      remarks: line.remarks || "",
      planned: adjustedPlanned,
      spent,
      remaining,
    }
  })
}

/**
 * Loads monthly allocation expenses and exposes server actions with hybrid budget enforcement.
 */
export default async function ManageExpensesPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session) redirect("/login")

  const sessionEmail = session.user.email
  if (!sessionEmail) redirect("/login")

  const dbUser = await prisma.user.findUnique({
    where: { email: sessionEmail },
    select: { id: true, role: true },
  })

  if (!dbUser) redirect("/login")

  const userRole = dbUser.role
  const canEdit = AUTHORIZED_ROLES.includes(userRole)

  const resolvedParams = await params
  const allocationId = resolvedParams.id
  if (!allocationId) notFound()

  const allocation = await prisma.monthlyAllocation.findUnique({
    where: { id: allocationId },
    include: {
      reports: { include: { expenses: { orderBy: { date: "desc" } } } },
    },
  })

  if (!allocation) notFound()

  const activeReport = allocation.reports[0]
  const isLocked = Boolean(
    activeReport &&
      (activeReport.status === "PENDING" || activeReport.status === "APPROVED")
  )
  const currentExpenses = activeReport?.expenses || []

  const totalSpent = Number(
    currentExpenses.reduce((sum, exp) => sum + exp.amount, 0).toFixed(2)
  )
  const monthlyRemainingBalance = Number(
    (allocation.totalAmount - totalSpent).toFixed(2)
  )

  const [allYearExpenses, aipLines, approvedAdjustments] = await Promise.all([
    prisma.expense.findMany({
      where: { report: { year: allocation.year } },
    }),
    prisma.aIPBudgetLine.findMany({
      where: { aipPlan: { year: allocation.year } },
      orderBy: [{ category: "asc" }, { description: "asc" }],
    }),
    prisma.budgetAdjustment.findMany({
      where: {
        status: "APPROVED",
        OR: [
          { sourceLine: { year: allocation.year } },
          { destinationLine: { year: allocation.year } },
        ],
      },
      include: {
        sourceLine: { include: { aipBudgetLine: true } },
        destinationLine: { include: { aipBudgetLine: true } },
      },
    }),
  ])

  const categoryBalances = computeCategoryBalances(
    aipLines,
    allYearExpenses,
    approvedAdjustments
  )

  /**
   * Creates or updates an expense, enforces monthly cash limits, and syncs BIR tax totals.
   */
  async function addOrUpdateExpense(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || !AUTHORIZED_ROLES.includes(session.user.role)) {
        return {
          ok: false,
          error: "Unauthorized: Only authorized personnel can manage expenses.",
        }
      }
      const currentUserId = session.user.id

      const expenseId = (formData.get("expenseId") as string | null)?.trim() || null
      const aipBudgetLineId =
        (formData.get("aipBudgetLineId") as string | null)?.trim() || null
      const amount = parseFloat(formData.get("amount") as string)
      const taxAmount = parseFloat(formData.get("taxAmount") as string) || 0
      const category = formData.get("category") as any
      const description = (formData.get("description") as string)?.trim()
      const date = new Date(formData.get("date") as string)

      if (Number.isNaN(amount) || amount <= 0 || taxAmount < 0) {
        return { ok: false, error: "Amounts must be greater than zero." }
      }

      if (!category || !aipBudgetLineId) {
        return { ok: false, error: "Please select a valid AIP budget line." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const freshAllocation = await tx.monthlyAllocation.findUnique({
          where: { id: allocationId },
          include: {
            reports: { include: { expenses: true } },
          },
        })

        if (!freshAllocation) {
          return { ok: false, error: "Monthly allocation not found." }
        }

        const freshReport = freshAllocation.reports[0]
        if (
          freshReport &&
          (freshReport.status === "PENDING" || freshReport.status === "APPROVED")
        ) {
          return {
            ok: false,
            error: "This report has been submitted and is locked for editing.",
          }
        }

        const freshExpenses = freshReport?.expenses || []
        const freshTotalSpent = freshExpenses.reduce((sum, exp) => sum + exp.amount, 0)
        const freshRemainingBalance = Number(
          (freshAllocation.totalAmount - freshTotalSpent).toFixed(2)
        )

        const entityContext = `Expense (${freshAllocation.month}-${freshAllocation.year})`
        const formattedAmount = `₱${amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
        let targetReportId = freshReport?.id

        if (expenseId) {
          const existingExpense = freshExpenses.find((e) => e.id === expenseId)
          if (!existingExpense) return { ok: false, error: "Expense not found." }

          const availableForEdit = Number(
            (freshRemainingBalance + existingExpense.amount).toFixed(2)
          )
          if (amount > availableForEdit + 0.001) {
            return {
              ok: false,
              error: `Amount (${formattedAmount}) exceeds remaining monthly cash (₱${availableForEdit.toLocaleString(undefined, { minimumFractionDigits: 2 })}).`,
            }
          }

          targetReportId = existingExpense.reportId

          await tx.expense.update({
            where: { id: expenseId },
            data: {
              category,
              aipBudgetLineId,
              amount,
              taxAmount,
              description,
              date,
            },
          })

          const changes = []
          if (existingExpense.category !== category) {
            changes.push(`Category: ${existingExpense.category} -> ${category}`)
          }
          if (existingExpense.aipBudgetLineId !== aipBudgetLineId) {
            changes.push("AIP Line changed")
          }
          if (existingExpense.description !== description) {
            changes.push(`Desc: '${existingExpense.description}' -> '${description}'`)
          }
          if (existingExpense.amount !== amount) {
            changes.push(`Amount: ₱${existingExpense.amount} -> ₱${amount}`)
          }
          if (existingExpense.taxAmount !== taxAmount) {
            changes.push(`Tax: ₱${existingExpense.taxAmount} -> ₱${taxAmount}`)
          }

          const changeDetails =
            changes.length > 0
              ? `Updated expense. Changes: ${changes.join(" | ")}`
              : "Updated expense with no significant value changes."

          await tx.auditLog.create({
            data: {
              userId: currentUserId,
              action: "UPDATE",
              entity: entityContext,
              entityId: expenseId,
              details: changeDetails,
            },
          })
        } else {
          if (amount > freshRemainingBalance + 0.001) {
            return {
              ok: false,
              error: `Amount (${formattedAmount}) exceeds remaining monthly cash (₱${freshRemainingBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}).`,
            }
          }

          if (!targetReportId) {
            const countThisYear = await tx.liquidationReport.count({
              where: { year: freshAllocation.year },
            })
            const newReport = await tx.liquidationReport.create({
              data: {
                month: freshAllocation.month,
                year: freshAllocation.year,
                status: "DRAFT",
                allocationId: freshAllocation.id,
                createdById: currentUserId,
                disbursingOfficerId:
                  session.user.role === "DISBURSING_OFFICER"
                    ? currentUserId
                    : null,
                yearlySequence: countThisYear + 1,
              },
            })
            targetReportId = newReport.id
          }

          const newExpense = await tx.expense.create({
            data: {
              reportId: targetReportId,
              category,
              aipBudgetLineId,
              amount,
              taxAmount,
              description,
              date,
            },
          })

          await tx.auditLog.create({
            data: {
              userId: currentUserId,
              action: "CREATE",
              entity: entityContext,
              entityId: newExpense.id,
              details: `Added ${category.replace(/_/g, " ")} expense: ${description} (${formattedAmount})`,
            },
          })
        }

        if (targetReportId) {
          const taxAgg = await tx.expense.aggregate({
            where: { reportId: targetReportId },
            _sum: { taxAmount: true },
          })
          await tx.liquidationReport.update({
            where: { id: targetReportId },
            data: { birDeduction: taxAgg._sum.taxAmount ?? 0 },
          })
        }

        return {
          ok: true,
          message: expenseId ? "Expense updated successfully!" : "Expense added successfully!",
        }
      })

      if (!result.ok) return result
      revalidatePath(`/dashboard/expenses/${allocationId}`)
      return result
    } catch (error) {
      return formatActionError(error, "Failed to save expense.")
    }
  }

  /**
   * Validates per-line AIP limits and submits the draft liquidation report for Principal approval.
   */
  async function submitReport(): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || !AUTHORIZED_ROLES.includes(session.user.role)) {
        return { ok: false, error: "Unauthorized: You cannot submit this report." }
      }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const freshAllocation = await tx.monthlyAllocation.findUnique({
          where: { id: allocationId },
          include: {
            reports: { include: { expenses: true } },
          },
        })

        const freshReport = freshAllocation?.reports[0]
        if (!freshAllocation || !freshReport) {
          return { ok: false, error: "No draft liquidation report found to submit." }
        }

        if (freshReport.status === "PENDING" || freshReport.status === "APPROVED") {
          return { ok: false, error: "This report has already been submitted." }
        }

        if (freshReport.expenses.length === 0) {
          return { ok: false, error: "Add at least one expense before submitting for approval." }
        }

        const freshTotalSpent = freshReport.expenses.reduce(
          (sum, exp) => sum + exp.amount,
          0
        )
        if (freshTotalSpent > freshAllocation.totalAmount + 0.001) {
          return {
            ok: false,
            error: "Total expenses exceed the monthly cash allocation.",
          }
        }

        const [freshYearExpenses, freshAipLines, freshApprovedAdjustments] =
          await Promise.all([
            tx.expense.findMany({
              where: { report: { year: freshAllocation.year } },
            }),
            tx.aIPBudgetLine.findMany({
              where: { aipPlan: { year: freshAllocation.year } },
            }),
            tx.budgetAdjustment.findMany({
              where: {
                status: "APPROVED",
                OR: [
                  { sourceLine: { year: freshAllocation.year } },
                  { destinationLine: { year: freshAllocation.year } },
                ],
              },
              include: {
                sourceLine: { include: { aipBudgetLine: true } },
                destinationLine: { include: { aipBudgetLine: true } },
              },
            }),
          ])

        const freshBalances = computeCategoryBalances(
          freshAipLines,
          freshYearExpenses,
          freshApprovedAdjustments
        )

        const categoryLineCounts = freshAipLines.reduce((acc, line) => {
          acc[line.category] = (acc[line.category] || 0) + 1
          return acc
        }, {} as Record<string, number>)

        const touchedLineIds = new Set<string>()
        for (const exp of freshReport.expenses) {
          if (exp.aipBudgetLineId) {
            touchedLineIds.add(exp.aipBudgetLineId)
          } else if (categoryLineCounts[exp.category] === 1) {
            const onlyLine = freshAipLines.find((l) => l.category === exp.category)
            if (onlyLine) touchedLineIds.add(onlyLine.id)
          }
        }

        const overBudget = freshBalances.filter(
          (line) => touchedLineIds.has(line.id) && line.remaining < -0.001
        )

        if (overBudget.length > 0) {
          const summary = overBudget
            .map((l) => {
              const label = [l.category.replace(/_/g, " "), l.description]
                .filter(Boolean)
                .join(" — ")
              const deficit = Math.abs(l.remaining).toLocaleString(undefined, {
                minimumFractionDigits: 2,
              })
              return `${label} (short by ₱${deficit})`
            })
            .join("; ")

          return {
            ok: false,
            error: `Submission blocked. Request a Budget Reallocation first for: ${summary}.`,
          }
        }

        await tx.liquidationReport.update({
          where: { id: freshReport.id },
          data: { status: "PENDING", submittedAt: new Date() },
        })

        await tx.auditLog.create({
          data: {
            userId: session.user.id,
            action: "SUBMIT",
            entity: `Liquidation Report (${freshAllocation.month}-${freshAllocation.year})`,
            entityId: freshReport.id,
            details: "Submitted liquidation report for approval",
          },
        })

        return { ok: true, message: "Liquidation report submitted to Principal!" }
      })

      if (!result.ok) return result
      revalidatePath(`/dashboard/expenses/${allocationId}`)
      return result
    } catch (error) {
      return formatActionError(error, "Failed to submit liquidation report.")
    }
  }

  /**
   * Deletes an expense from an unlocked draft report and recalculates the BIR tax deduction.
   */
  async function deleteExpense(formData: FormData): Promise<ActionResult> {
    "use server"

    try {
      const session = await getServerSession(authOptions)
      if (!session?.user?.id || !AUTHORIZED_ROLES.includes(session.user.role)) {
        return { ok: false, error: "Unauthorized: You cannot delete expenses." }
      }

      const expenseId = formData.get("expenseId") as string
      if (!expenseId) return { ok: false, error: "Missing expense ID." }

      const result = await prisma.$transaction<ActionResult>(async (tx) => {
        const existing = await tx.expense.findUnique({
          where: { id: expenseId },
          include: { report: true },
        })
        if (!existing) return { ok: false, error: "Expense entry not found." }
        if (
          existing.report.status === "PENDING" ||
          existing.report.status === "APPROVED"
        ) {
          return {
            ok: false,
            error: "Cannot delete an expense from a submitted or approved report.",
          }
        }

        await tx.expense.delete({ where: { id: expenseId } })

        const taxAgg = await tx.expense.aggregate({
          where: { reportId: existing.reportId },
          _sum: { taxAmount: true },
        })
        await tx.liquidationReport.update({
          where: { id: existing.reportId },
          data: { birDeduction: taxAgg._sum.taxAmount ?? 0 },
        })

        await tx.auditLog.create({
          data: {
            userId: session.user.id,
            action: "DELETE",
            entity: "Expense",
            entityId: expenseId,
            details: `Deleted expense entry (${existing.description})`,
          },
        })

        return { ok: true, message: "Expense deleted successfully!" }
      })

      if (!result.ok) return result
      revalidatePath(`/dashboard/expenses/${allocationId}`)
      return result
    } catch (error) {
      return formatActionError(error, "Failed to delete expense.")
    }
  }

  return (
    <ManageExpensesClient
      allocation={allocation}
      activeReport={activeReport}
      currentExpenses={currentExpenses}
      monthlyRemainingBalance={monthlyRemainingBalance}
      totalSpent={totalSpent}
      categoryBalances={categoryBalances}
      isLocked={isLocked}
      canEdit={canEdit}
      addOrUpdateExpense={addOrUpdateExpense}
      submitReport={submitReport}
      deleteExpense={deleteExpense}
    />
  )
}