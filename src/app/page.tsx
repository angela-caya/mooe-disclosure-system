import prisma from "@/lib/prisma"
import Link from "next/link"
import YearFilter from "@/src/components/YearFilter"
import ExpenseDonutChart from "@/src/components/ExpenseDonutChart"
import PublicReportsExplorer, {
  PublicReportItem,
} from "@/src/components/PublicReportsExplorer"

export const dynamic = "force-dynamic"

/**
 * Renders the server-side Public MOOE Transparency Board with charts and interactive report filters.
 */
export default async function PublicTransparencyBoard({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>
}) {
  const resolvedSearchParams = await searchParams

  const dbYears = await prisma.liquidationReport.findMany({
    where: { status: "APPROVED" },
    distinct: ["year"],
    select: { year: true },
    orderBy: { year: "desc" },
  })

  const availableYears = dbYears.map((d) => d.year)
  const currentRealYear = new Date().getFullYear()

  if (!availableYears.includes(currentRealYear)) availableYears.push(currentRealYear)
  availableYears.sort((a, b) => b - a)

  const defaultYear = availableYears.length > 0 ? availableYears[0] : currentRealYear
  const parsedYear = resolvedSearchParams.year
    ? parseInt(resolvedSearchParams.year, 10)
    : NaN
  const displayYear = Number.isNaN(parsedYear) ? defaultYear : parsedYear

  const [allocationAgg, activeYearReports] = await Promise.all([
    prisma.monthlyAllocation.aggregate({
      where: { year: displayYear },
      _sum: { totalAmount: true },
    }),
    prisma.liquidationReport.findMany({
      where: {
        status: "APPROVED",
        year: displayYear,
      },
      include: {
        allocation: {
          select: { id: true, totalAmount: true, month: true, year: true },
        },
        expenses: {
          select: { id: true, category: true, description: true, amount: true, date: true },
        },
      },
      orderBy: [{ month: "desc" }],
    }),
  ])

  const totalAnnualAllocation = allocationAgg._sum.totalAmount ?? 0

  const totalAnnualSpent = activeYearReports.reduce(
    (sum, r) => sum + r.expenses.reduce((eSum, e) => eSum + e.amount, 0),
    0
  )

  const annualUtilizationRate =
    totalAnnualAllocation > 0
      ? ((totalAnnualSpent / totalAnnualAllocation) * 100).toFixed(1)
      : "0"

  const utilizationBarWidth = Math.min(Number(annualUtilizationRate), 100)

  const annualCategoryBreakdown = activeYearReports.reduce(
    (acc: Record<string, number>, report) => {
      report.expenses.forEach((exp) => {
        const cat = exp.category.replace(/_/g, " ")
        acc[cat] = (acc[cat] || 0) + exp.amount
      })
      return acc
    },
    {}
  )

  const chartData = Object.entries(annualCategoryBreakdown)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)

  const chartColors = [
    "bg-blue-600",
    "bg-emerald-500",
    "bg-amber-500",
    "bg-purple-500",
    "bg-rose-500",
    "bg-cyan-500",
  ]

  const serializedReports: PublicReportItem[] = activeYearReports.map((report) => ({
    id: report.id,
    month: report.month,
    year: report.year,
    fundPurpose: report.fundPurpose,
    approvedAt: report.approvedAt ? report.approvedAt.toISOString() : null,
    monthlyAllocation: report.allocation?.totalAmount || 0,
    expenses: report.expenses.map((exp) => ({
      id: exp.id,
      category: exp.category,
      description: exp.description,
      amount: exp.amount,
      date: exp.date.toISOString(),
    })),
  }))

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans flex flex-col">
      <header className="bg-blue-900 text-white py-4 shadow-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center text-blue-900 font-bold text-lg shrink-0 shadow-sm">
              BC
            </div>
            <div>
              <h1 className="text-lg md:text-xl font-bold tracking-tight leading-tight">
                Biñan City Senior High School - West Campus
              </h1>
              <p className="text-blue-200 text-xs font-medium">Digital MOOE Transparency Board</p>
            </div>
          </div>

          <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
            <div className="scale-95 origin-right">
              <YearFilter availableYears={availableYears} currentYear={displayYear} />
            </div>

            <Link
              href="/login"
              className="text-xs font-medium text-blue-300 hover:text-white transition-colors flex items-center gap-1 opacity-70 hover:opacity-100"
              title="Restricted Admin Access"
            >
              🔒 <span className="hidden sm:inline">Admin</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-grow max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 md:p-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="flex flex-col justify-center lg:col-span-1 border-b lg:border-b-0 lg:border-r border-gray-100 pb-6 lg:pb-0 lg:pr-6">
            <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider mb-1">
              Fiscal Year {displayYear} Summary
              <span className="text-xs text-gray-400 normal-case ml-1 font-medium">
                (Buod ng Pondo)
              </span>
            </h2>
            <p className="text-4xl font-black text-gray-900">
              ₱{totalAnnualSpent.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </p>
            <p className="text-gray-500 font-medium mt-1 mb-6 leading-tight">
              Total MOOE Funds Disbursed &amp; Liquidated
              <span className="block text-xs text-gray-400 italic mt-0.5">
                Kabuuang pondo na nagastos at na-report
              </span>
            </p>

            <div className="bg-gray-50 rounded-xl p-5 border border-gray-100">
              <div className="flex justify-between items-end mb-2">
                <span className="text-sm font-bold text-gray-700 leading-tight">
                  Utilization Rate
                  <span className="block text-xs font-normal text-gray-500 mt-0.5">
                    Antas ng paggamit ng pondo
                  </span>
                </span>
                <span className="text-xl font-black text-blue-700">{annualUtilizationRate}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
                <div
                  className="bg-blue-600 h-3 rounded-full transition-all duration-1000"
                  style={{ width: `${utilizationBarWidth}%` }}
                />
              </div>
              <p className="text-xs text-gray-500 mt-3 flex items-center gap-1">
                Based on ₱
                {totalAnnualAllocation.toLocaleString(undefined, { minimumFractionDigits: 2 })}{" "}
                Released Allocation
                <span
                  className="cursor-help text-blue-400 hover:text-blue-600 transition-colors text-sm"
                  title="The total estimated budget allocation based on the school's Annual Improvement Plan (AIP) and Annual Procurement Plan (APP)."
                >
                  ⓘ
                </span>
              </p>
            </div>
          </div>

          <div className="lg:col-span-2 flex flex-col justify-center">
            <h3 className="font-bold text-gray-800 mb-4 text-sm uppercase tracking-wider">
              Annual Expense Breakdown
              <span className="block text-xs text-gray-400 normal-case mt-0.5 font-medium">
                Saan napunta ang pondo?
              </span>
            </h3>

            {chartData.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-gray-400 font-medium py-10 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                No expense data available for visualization.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                <ExpenseDonutChart data={chartData} />

                <div className="space-y-4">
                  {chartData.map((item, index) => {
                    const percentage =
                      totalAnnualSpent > 0 ? (item.value / totalAnnualSpent) * 100 : 0
                    const barColor = chartColors[index % chartColors.length]

                    return (
                      <div key={item.name} className="flex flex-col group cursor-default">
                        <div className="flex justify-between text-sm mb-1.5 items-end">
                          <span className="font-bold text-gray-700 group-hover:text-blue-700 transition-colors">
                            {item.name}
                          </span>
                          <div className="text-right">
                            <span className="font-black text-gray-900">
                              ₱{item.value.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                            <span className="text-gray-500 text-xs font-semibold ml-2 inline-block w-10">
                              {percentage.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                        <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden flex">
                          <div
                            className={`h-2.5 rounded-full ${barColor} transition-all duration-1000 ease-out group-hover:opacity-80`}
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        <PublicReportsExplorer reports={serializedReports} displayYear={displayYear} />
      </main>

      <footer className="bg-gray-100 border-t border-gray-200 mt-12 py-8 text-center px-4">
        <div className="max-w-4xl mx-auto">
          <p className="text-xs text-gray-500 leading-relaxed font-medium">
            <strong>Transparency &amp; Legal Compliance:</strong> This Public Transparency Board
            strictly complies with DepEd Order No. 008, s. 2019, Republic Act No. 11032 (Ease of
            Doing Business Act), and Freedom of Information (FOI) mandates. Only official public
            expenditures and government official signatories are displayed. No sensitive personal
            information is processed or disclosed, ensuring full compliance with the Data Privacy
            Act of 2012 (R.A. 10173).
          </p>
          <p className="text-xs text-gray-400 mt-4">
            &copy; {currentRealYear} Biñan City Senior High School - West Campus. All rights
            reserved.
          </p>
        </div>
      </footer>
    </div>
  )
}