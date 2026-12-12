import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/src/app/api/auth/[...nextauth]/route"
import { redirect } from "next/navigation"
import AllocationsClient from "@/src/components/AllocationsClient"
import { revalidatePath } from "next/cache"
import { ActionResult, formatActionError } from "@/lib/actionError"

export const dynamic = "force-dynamic"

/**
 * Displays monthly allocations for the selected fiscal year and handles draft initialization.
 */
export default async function AllocationsIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>
}) {
  const session = await getServerSession(authOptions)
  if (!session) redirect("/login")

  const userRole = session.user.role
  const resolvedParams = await searchParams

  const selectedYear = resolvedParams.year
    ? parseInt(resolvedParams.year, 10)
    : new Date().getFullYear()

  const [distinctYears, allocations, activeSignatories, aipPlan] = await Promise.all([
    prisma.monthlyAllocation.findMany({
      select: { year: true },
      distinct: ["year"],
      orderBy: { year: "desc" },
    }),
    prisma.monthlyAllocation.findMany({
      where: { year: selectedYear },
      orderBy: { month: "asc" },
      include: {
        reports: {
          include: {
            expenses: { orderBy: { date: "desc" } },
          },
        },
      },
    }),
    prisma.signatory.findMany({
      where: { isActive: true },
    }),
    prisma.aIPPlan.findUnique({
      where: { year: selectedYear },
      include: { budgetLines: true },
    }),
  ])

  const availableYears = [
    ...new Set([...distinctYears.map((y) => y.year), new Date().getFullYear()]),
  ].sort((a, b) => b - a)

  const totalAnnualBudget =
    aipPlan?.budgetLines.reduce((sum, line) => sum + Number(line.plannedAmount), 0) || 0
  const defaultMonthlyAllocation =
    totalAnnualBudget > 0 ? Number((totalAnnualBudget / 12).toFixed(2)) : 0
  const hasApprovedAip =
    aipPlan?.status === "APPROVED" && aipPlan.budgetLines.length > 0

  /**
   * Initializes a monthly allocation and draft liquidation report using default or custom signatories.
   */
  async function createDraft(
    formData: FormData
  ): Promise<ActionResult<{ allocationId: string }>> {
    "use server"

    try {
      const sessionContext = await getServerSession(authOptions)
      const activeUserId = sessionContext?.user?.id
      const activeRole = sessionContext?.user?.role

      if (
        !activeUserId ||
        !["SYSTEM_ADMIN", "PRINCIPAL", "DISBURSING_OFFICER"].includes(activeRole || "")
      ) {
        return { ok: false, error: "Unauthorized: You cannot create a liquidation draft." }
      }

      const month = Number(formData.get("month"))
      const year = Number(formData.get("year"))
      const rawAmount = String(formData.get("totalAmount") ?? "").replace(/,/g, "")
      const totalAmount = Number(rawAmount)

      if (
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12 ||
        !Number.isInteger(year) ||
        year < 2000 ||
        !Number.isFinite(totalAmount) ||
        totalAmount <= 0
      ) {
        return { ok: false, error: "Invalid month, year, or allocation amount." }
      }

      const approvedAip = await prisma.aIPPlan.findUnique({
        where: { year },
        select: { status: true, budgetLines: { select: { id: true } } },
      })

      if (
        !approvedAip ||
        approvedAip.status !== "APPROVED" ||
        approvedAip.budgetLines.length === 0
      ) {
        return {
          ok: false,
          error: `Cannot create a draft for ${year}. An approved AIP/APP with budget lines is required first.`,
        }
      }

      const fundPurpose = (formData.get("fundPurpose") as string) || "MOOE"
      const dvNumber = (formData.get("dvNumber") as string)?.trim() || null
      const birDeduction = parseFloat(formData.get("birDeduction") as string) || 0
      const useDefaults = formData.get("useDefaultSignatories") !== "off"

      let principalSig
      let sdsSig
      let accountantSig

      if (useDefaults) {
        ;[principalSig, sdsSig, accountantSig] = await Promise.all([
          prisma.signatory.findFirst({ where: { isActive: true, box: "A" } }),
          prisma.signatory.findFirst({ where: { isActive: true, box: "B" } }),
          prisma.signatory.findFirst({ where: { isActive: true, box: "C" } }),
        ])
      } else {
        const principalId = formData.get("principalId") as string
        const sdsId = formData.get("sdsId") as string
        const accountantId = formData.get("accountantId") as string

        ;[principalSig, sdsSig, accountantSig] = await Promise.all([
          principalId ? prisma.signatory.findUnique({ where: { id: principalId } }) : null,
          sdsId ? prisma.signatory.findUnique({ where: { id: sdsId } }) : null,
          accountantId ? prisma.signatory.findUnique({ where: { id: accountantId } }) : null,
        ])
      }

      if (!principalSig || !sdsSig || !accountantSig) {
        return {
          ok: false,
          error:
            "Missing active signatories for Box A, Box B, or Box C. Please configure them in Settings first.",
        }
      }

      let targetAllocationId = ""
      let alreadyExisted = false

      await prisma.$transaction(async (tx) => {
        let allocation = await tx.monthlyAllocation.findUnique({
          where: { month_year: { month, year } },
        })

        if (!allocation) {
          allocation = await tx.monthlyAllocation.create({
            data: { month, year, totalAmount },
          })
        }

        targetAllocationId = allocation.id

        const existingReport = await tx.liquidationReport.findUnique({
          where: { month_year: { month, year } },
        })

        if (existingReport) {
          alreadyExisted = true
          return
        }

        const countThisYear = await tx.liquidationReport.count({ where: { year } })
        const report = await tx.liquidationReport.create({
          data: {
            month,
            year,
            status: "DRAFT",
            allocationId: allocation.id,
            createdById: activeUserId,
            disbursingOfficerId:
              activeRole === "DISBURSING_OFFICER" ? activeUserId : null,
            yearlySequence: countThisYear + 1,
            fundPurpose,
            dvNumber,
            birDeduction,
            dvDate: new Date(),
            principalName: principalSig.name,
            principalPosition: principalSig.position,
            sdsName: sdsSig.name,
            sdsPosition: sdsSig.position,
            accountantName: accountantSig.name,
            accountantPosition: accountantSig.position,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: activeUserId,
            action: "CREATE",
            entity: "LiquidationReport",
            entityId: report.id,
            details: `Initialized draft for Month ${month}, Year ${year}`,
          },
        })
      })

      revalidatePath("/dashboard/expenses")
      return {
        ok: true,
        message: alreadyExisted
          ? "Opening existing monthly draft..."
          : "Monthly draft initialized successfully!",
        data: { allocationId: targetAllocationId },
      }
    } catch (error) {
      return formatActionError(error, "Failed to initialize monthly draft.")
    }
  }

  return (
    <AllocationsClient
      allocations={allocations}
      signatories={activeSignatories}
      createDraft={createDraft}
      selectedYear={selectedYear}
      availableYears={availableYears}
      userRole={userRole}
      defaultMonthlyAllocation={defaultMonthlyAllocation}
      hasApprovedAip={hasApprovedAip}
    />
  )
}