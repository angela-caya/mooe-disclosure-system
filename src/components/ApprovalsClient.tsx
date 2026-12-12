"use client"

import { useState } from "react"
import Link from "next/link"
import toast from "react-hot-toast"
import type { ActionResult } from "@/lib/actionError"

export interface PendingReportItem {
  id: string
  allocationId: string
  month: number
  year: number
  preparedBy: string
  totalSpent: number
}

export interface PendingAdjustmentItem {
  id: string
  adjustmentType: string
  amount: number
  reason: string
  requestedByName: string
  sourceLabel: string
  destinationLabel: string
}

interface ApprovalsClientProps {
  pendingReports: PendingReportItem[]
  pendingAdjustments: PendingAdjustmentItem[]
  processReport: (formData: FormData) => Promise<ActionResult>
  processAdjustment: (formData: FormData) => Promise<ActionResult>
}

/**
 * Interactive Principal Approval Inbox with toast feedback for liquidation reports and budget adjustments.
 */
export default function ApprovalsClient({
  pendingReports,
  pendingAdjustments,
  processReport,
  processAdjustment,
}: ApprovalsClientProps) {
  const [busyId, setBusyId] = useState<string | null>(null)

  const getMonthName = (monthNum: number) => {
    const d = new Date(2024, monthNum - 1, 1)
    return d.toLocaleString("default", { month: "long" })
  }

  const handleReportDecision = async (reportId: string, action: "APPROVED" | "REJECTED") => {
    setBusyId(reportId)
    const toastId = toast.loading(
      action === "APPROVED" ? "Approving liquidation report..." : "Returning report for revision..."
    )
    try {
      const formData = new FormData()
      formData.append("reportId", reportId)
      formData.append("action", action)

      const res = await processReport(formData)
      if (!res.ok) {
        toast.error(res.error, { id: toastId })
        return
      }
      toast.success(res.message || "Report processed!", { id: toastId })
    } finally {
      setBusyId(null)
    }
  }

  const handleAdjustmentDecision = async (
    adjustmentId: string,
    action: "APPROVED" | "REJECTED"
  ) => {
    setBusyId(adjustmentId)
    const toastId = toast.loading(
      action === "APPROVED" ? "Approving adjustment..." : "Rejecting adjustment..."
    )
    try {
      const formData = new FormData()
      formData.append("adjustmentId", adjustmentId)
      formData.append("action", action)

      const res = await processAdjustment(formData)
      if (!res.ok) {
        toast.error(res.error, { id: toastId })
        return
      }
      toast.success(res.message || "Adjustment processed!", { id: toastId })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
          Principal&apos;s Approval Inbox
        </h2>
        <p className="text-sm text-gray-600 mt-1">
          Review and manage pending liquidation reports and budget adjustment requests.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex flex-col h-full">
          <div className="px-6 py-4 border-b border-gray-200 bg-blue-50 flex justify-between items-center">
            <h3 className="font-bold text-blue-900 text-lg flex items-center gap-2">
              <span>📋</span> Pending Liquidation Reports
            </h3>
            <span className="bg-blue-200 text-blue-800 text-xs font-bold px-2 py-1 rounded-full">
              {pendingReports.length}
            </span>
          </div>

          <div className="p-6 flex-1 bg-gray-50/50">
            {pendingReports.length === 0 ? (
              <div className="text-center py-10 text-gray-500 font-medium">
                No pending reports for review.
              </div>
            ) : (
              <div className="space-y-4">
                {pendingReports.map((report) => (
                  <div
                    key={report.id}
                    className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm"
                  >
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <h4 className="font-bold text-gray-900 text-lg">
                          {getMonthName(report.month)} {report.year}
                        </h4>
                        <p className="text-xs text-gray-500 font-medium mt-0.5">
                          Prepared by: {report.preparedBy}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-bold text-gray-500 uppercase">Gross Amount</p>
                        <p className="font-black text-blue-700 text-lg">
                          ₱{report.totalSpent.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-2 mt-4 pt-4 border-t border-gray-100">
                      <Link
                        href={`/dashboard/expenses/${report.allocationId}/print-view`}
                        target="_blank"
                        className="flex-1 text-center bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold py-2 rounded transition-colors"
                      >
                        📄 Review Appendix 44
                      </Link>

                      <div className="flex-1 flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === report.id}
                          onClick={() => handleReportDecision(report.id, "APPROVED")}
                          className="flex-1 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-xs font-bold py-2 rounded transition-colors cursor-pointer shadow-sm"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === report.id}
                          onClick={() => handleReportDecision(report.id, "REJECTED")}
                          className="flex-1 bg-red-100 hover:bg-red-200 disabled:opacity-50 text-red-700 text-xs font-bold py-2 rounded transition-colors cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex flex-col h-full">
          <div className="px-6 py-4 border-b border-gray-200 bg-yellow-50 flex justify-between items-center">
            <h3 className="font-bold text-yellow-900 text-lg flex items-center gap-2">
              <span>⚖️</span> Pending Adjustments
            </h3>
            <span className="bg-yellow-200 text-yellow-800 text-xs font-bold px-2 py-1 rounded-full">
              {pendingAdjustments.length}
            </span>
          </div>

          <div className="p-6 flex-1 bg-gray-50/50">
            {pendingAdjustments.length === 0 ? (
              <div className="text-center py-10 text-gray-500 font-medium">
                No budget adjustments pending.
              </div>
            ) : (
              <div className="space-y-4">
                {pendingAdjustments.map((adj) => (
                  <div
                    key={adj.id}
                    className="bg-white p-5 rounded-lg border border-gray-200 shadow-sm border-l-4 border-l-yellow-400"
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                          Request Type
                        </span>
                        <span className="font-bold text-gray-800 text-sm">
                          {adj.adjustmentType.replace(/_/g, " ")}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                          Amount
                        </span>
                        <p className="font-black text-gray-900 text-lg">
                          ₱{adj.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className="bg-gray-50 p-3 rounded border border-gray-100 mb-3 text-xs flex flex-wrap items-center gap-2">
                      <span className="text-red-600 font-semibold">{adj.sourceLabel}</span>
                      <span className="text-gray-400">&rarr;</span>
                      <span className="text-green-600 font-semibold">{adj.destinationLabel}</span>
                    </div>

                    <p className="text-xs text-gray-600 italic mb-4">
                      <span className="font-semibold not-italic">Justification:</span> &quot;
                      {adj.reason}&quot;
                      <span className="text-gray-400 text-[10px] not-italic mt-1 block">
                        — Requested by {adj.requestedByName}
                      </span>
                    </p>

                    <div className="flex gap-2 pt-3 border-t border-gray-100">
                      <button
                        type="button"
                        disabled={busyId === adj.id}
                        onClick={() => handleAdjustmentDecision(adj.id, "APPROVED")}
                        className="flex-1 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-xs font-bold py-2 rounded transition-colors cursor-pointer shadow-sm"
                      >
                        Approve Transfer
                      </button>
                      <button
                        type="button"
                        disabled={busyId === adj.id}
                        onClick={() => handleAdjustmentDecision(adj.id, "REJECTED")}
                        className="flex-1 bg-red-100 hover:bg-red-200 disabled:opacity-50 text-red-700 text-xs font-bold py-2 rounded transition-colors cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}