"use client"

import { useState, useMemo } from "react"
import Link from "next/link"

export interface PublicReportItem {
  id: string
  month: number
  year: number
  fundPurpose: string
  approvedAt: string | null
  monthlyAllocation: number
  expenses: {
    id: string
    category: string
    description: string
    amount: number
    date: string
  }[]
}

interface PublicReportsExplorerProps {
  reports: PublicReportItem[]
  displayYear: number
}

const QUARTERS = [
  { value: "ALL", label: "All Quarters" },
  { value: "Q1", label: "Q1 (Jan – Mar)" },
  { value: "Q2", label: "Q2 (Apr – Jun)" },
  { value: "Q3", label: "Q3 (Jul – Sep)" },
  { value: "Q4", label: "Q4 (Oct – Dec)" },
]

const CATEGORIES = [
  { value: "ALL", label: "All Categories" },
  { value: "UTILITIES", label: "Utilities" },
  { value: "SUPPLIES", label: "Supplies" },
  { value: "MINOR_REPAIRS", label: "Minor Repairs" },
  { value: "TRAVEL", label: "Travel" },
  { value: "TRAINING", label: "Training" },
  { value: "OTHERS", label: "Others" },
]

/**
 * Provides dynamic search, quarterly filtering, and category filtering for public liquidation reports.
 */
export default function PublicReportsExplorer({
  reports,
  displayYear,
}: PublicReportsExplorerProps) {
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedQuarter, setSelectedQuarter] = useState("ALL")
  const [selectedCategory, setSelectedCategory] = useState("ALL")

  const getMonthName = (monthNum: number) => {
    const d = new Date(2024, monthNum - 1, 1)
    return d.toLocaleString("default", { month: "long" })
  }

  const getQuarter = (monthNum: number) => {
    if (monthNum <= 3) return "Q1"
    if (monthNum <= 6) return "Q2"
    if (monthNum <= 9) return "Q3"
    return "Q4"
  }

  const filteredReports = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return reports.filter((report) => {
      if (selectedQuarter !== "ALL" && getQuarter(report.month) !== selectedQuarter) {
        return false
      }

      if (
        selectedCategory !== "ALL" &&
        !report.expenses.some((exp) => exp.category === selectedCategory)
      ) {
        return false
      }

      if (!query) return true

      const monthText = `${getMonthName(report.month)} ${report.year}`.toLowerCase()
      const purposeMatch = report.fundPurpose.toLowerCase().includes(query)
      const expenseMatch = report.expenses.some(
        (exp) =>
          exp.description.toLowerCase().includes(query) ||
          exp.category.replace(/_/g, " ").toLowerCase().includes(query)
      )

      return monthText.includes(query) || purposeMatch || expenseMatch
    })
  }, [reports, searchQuery, selectedQuarter, selectedCategory])

  const hasActiveFilters =
    searchQuery.trim() !== "" || selectedQuarter !== "ALL" || selectedCategory !== "ALL"

  return (
    <section className="space-y-6">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 mt-8">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
            Summary of Liquidation Reports &amp; Cash Disbursement Register (CDR)
          </h2>
          <p className="text-gray-600 text-sm mt-1">
            Publicly disclosed monthly and quarterly financial records as mandated by DepEd Order
            No. 008, s. 2019.
          </p>
        </div>

        <div className="w-full lg:w-auto flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search month, item, or category..."
              aria-label="Search liquidation reports"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-gray-300 rounded-lg text-gray-900 outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
            />
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">
              🔍
            </span>
          </div>

          <select
            value={selectedQuarter}
            onChange={(e) => setSelectedQuarter(e.target.value)}
            aria-label="Filter by quarter"
            className="px-3 py-2 text-sm font-semibold bg-white border border-gray-300 rounded-lg text-gray-800 outline-none focus:border-blue-600 cursor-pointer"
          >
            {QUARTERS.map((q) => (
              <option key={q.value} value={q.value}>
                {q.label}
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter by expense category"
            className="px-3 py-2 text-sm font-semibold bg-white border border-gray-300 rounded-lg text-gray-800 outline-none focus:border-blue-600 cursor-pointer"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("")
                setSelectedQuarter("ALL")
                setSelectedCategory("ALL")
              }}
              className="px-3 py-2 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer transition-colors"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {filteredReports.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center">
          <span className="text-4xl mb-3 block">📄</span>
          <p className="font-bold text-gray-700 text-lg">
            {reports.length === 0
              ? `No approved reports published for ${displayYear}.`
              : "No liquidation reports match your search or filter criteria."}
          </p>
          <p className="text-gray-500 text-sm mt-1">
            {reports.length === 0
              ? "Check back later once the Principal approves the monthly liquidations."
              : "Try clearing your filters or searching a different keyword."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredReports.map((report) => {
            const safeExpenses = Array.isArray(report.expenses) ? report.expenses : []
            const totalSpent = safeExpenses.reduce((sum, exp) => sum + (exp?.amount || 0), 0)

            const expensesByCategory = safeExpenses.reduce(
              (acc: Record<string, number>, exp) => {
                const cat = (exp?.category || "UNCATEGORIZED").replace(/_/g, " ")
                acc[cat] = (acc[cat] || 0) + (exp?.amount || 0)
                return acc
              },
              {}
            )

            return (
              <div
                key={report.id}
                className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex flex-col hover:shadow-md transition-shadow"
              >
                <div className="px-6 py-5 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-gray-900">
                        {getMonthName(report.month)} {report.year}
                      </h3>
                      <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                        {getQuarter(report.month)}
                      </span>
                    </div>
                    <p className="text-xs text-green-600 font-bold flex items-center gap-1 mt-0.5">
                      <span className="w-2 h-2 rounded-full bg-green-500 block" />
                      VERIFIED &amp; POSTED
                    </p>
                  </div>
                  <span className="text-xs font-bold text-gray-500 border border-gray-300 px-2 py-1 rounded bg-white">
                    {report.fundPurpose}
                  </span>
                </div>

                <div className="p-6 flex-1">
                  <div className="flex justify-between items-end mb-4 border-b border-gray-100 pb-4">
                    <div>
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                        Monthly Allocation
                      </p>
                      <p className="text-lg font-bold text-gray-600">
                        ₱
                        {report.monthlyAllocation.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">
                        Amount Spent
                      </p>
                      <p className="text-2xl font-black text-gray-900">
                        ₱{totalSpent.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 mb-2">
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">
                      Expense Breakdown
                    </p>
                    {Object.entries(expensesByCategory)
                      .sort(([, a], [, b]) => b - a)
                      .slice(0, 3)
                      .map(([cat, amount]) => (
                        <div key={cat} className="flex justify-between items-center text-sm">
                          <span className="text-gray-700 truncate pr-2 font-medium">{cat}</span>
                          <span className="font-bold text-gray-900 shrink-0">
                            ₱{amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      ))}
                    {Object.keys(expensesByCategory).length > 3 && (
                      <p className="text-xs text-blue-600 font-bold italic pt-1">
                        + {Object.keys(expensesByCategory).length - 3} more categories
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-6 py-4 border-t border-gray-100 bg-gray-50">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div className="text-xs text-gray-500">
                      <span className="block font-bold text-gray-700">
                        Approved on:{" "}
                        {report.approvedAt
                          ? new Date(report.approvedAt).toLocaleDateString()
                          : "N/A"}
                      </span>
                      <span
                        className="text-emerald-600 font-semibold flex items-center gap-1 mt-1"
                        title="Data is secured, immutable, and backed by system audit logs."
                      >
                        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                          <path
                            fillRule="evenodd"
                            d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                            clipRule="evenodd"
                          />
                        </svg>
                        System-Verified Record
                      </span>
                    </div>
                    <Link
                      href={`/transparency/${report.id}`}
                      className="text-sm font-bold text-blue-600 hover:text-blue-800 transition-colors w-full sm:w-auto text-center border sm:border-none border-blue-200 py-1.5 rounded-md sm:py-0"
                    >
                      View CDR Details &rarr;
                    </Link>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}