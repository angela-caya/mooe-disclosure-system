"use client"

import { useState } from "react"
import toast from "react-hot-toast"
import YearFilter from "@/src/components/YearFilter"
import type { ActionResult } from "@/lib/actionError"

interface BudgetLineOption {
  id: string
  category: string
  description: string
  remarks: string
  plannedAmount: number
}

interface AdjustmentRecord {
  id: string
  adjustmentType: string
  amount: number
  reason: string
  status: string
  createdAt: string
  requestedByName: string
  approvedByName: string | null
  sourceLine: {
    id: string
    category: string
    description: string
    remarks: string
  } | null
  destinationLine: {
    id: string
    category: string
    description: string
    remarks: string
  } | null
}

interface AdjustmentsClientProps {
  adjustments: AdjustmentRecord[]
  budgetLines: BudgetLineOption[]
  selectedYear: number
  availableYears: number[]
  canRequest: boolean
  canApprove: boolean
  submitAdjustment: (formData: FormData) => Promise<ActionResult>
  processAdjustment: (formData: FormData) => Promise<ActionResult>
}

/**
 * Displays the fiscal-year-filtered budget adjustments ledger and request modal for per-line transfers.
 */
export default function AdjustmentsClient({
  adjustments,
  budgetLines,
  selectedYear,
  availableYears,
  canRequest,
  canApprove,
  submitAdjustment,
  processAdjustment,
}: AdjustmentsClientProps) {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [adjustmentType, setAdjustmentType] = useState("REALLOCATION")
  const [sourceLineId, setSourceLineId] = useState("")
  const [destLineId, setDestLineId] = useState("")
  const [isBusy, setIsBusy] = useState(false)

  const formatLineLabel = (line: {
    category: string
    description?: string
    remarks?: string
  }) => {
    const base = line.category.replace(/_/g, " ")
    const desc = line.description?.trim()
    const remarks = line.remarks?.trim()

    if (desc && remarks && desc !== remarks) {
      return `${base} — ${desc} (${remarks})`
    }
    if (remarks) return `${base} — ${remarks}`
    if (desc) return `${base} — ${desc}`
    return base
  }

  const handleRequestSubmit = async (formData: FormData) => {
    setIsBusy(true)
    const toastId = toast.loading("Submitting adjustment request...")
    try {
      const res = await submitAdjustment(formData)
      if (!res.ok) {
        toast.error(res.error, { id: toastId })
        return
      }
      toast.success(res.message || "Request submitted!", { id: toastId })
      setIsModalOpen(false)
      setAdjustmentType("REALLOCATION")
      setSourceLineId("")
      setDestLineId("")
    } finally {
      setIsBusy(false)
    }
  }

  const handleProcessAdjustment = async (adjustmentId: string, action: "APPROVED" | "REJECTED") => {
    setIsBusy(true)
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
      toast.success(res.message || "Adjustment updated!", { id: toastId })
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 tracking-tight">
            Budget Adjustments (FY {selectedYear})
          </h1>
          <p className="text-gray-600 mt-1 text-sm">
            Manage annual reallocations, additional funds, and surplus returns per AIP budget line.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <YearFilter availableYears={availableYears} currentYear={selectedYear} />

          {canRequest && (
            <button
              type="button"
              disabled={budgetLines.length === 0}
              onClick={() => setIsModalOpen(true)}
              title={
                budgetLines.length === 0
                  ? `Add FY ${selectedYear} AIP budget lines first before requesting adjustments.`
                  : "Create a new budget adjustment request"
              }
              className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 disabled:text-gray-500 text-white px-4 py-2.5 rounded-lg font-semibold text-sm shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              + New Adjustment Request
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-200 text-sm text-gray-500 bg-gray-50">
                <th className="px-6 py-3 font-semibold">Date Requested</th>
                <th className="px-6 py-3 font-semibold">Type &amp; Details</th>
                <th className="px-6 py-3 font-semibold text-right">Amount</th>
                <th className="px-6 py-3 font-semibold text-center">Status</th>
                {canApprove && <th className="px-6 py-3 font-semibold text-center">Action</th>}
              </tr>
            </thead>
            <tbody>
              {adjustments.length === 0 ? (
                <tr>
                  <td
                    colSpan={canApprove ? 5 : 4}
                    className="px-6 py-8 text-center text-sm text-gray-500"
                  >
                    No budget adjustment requests recorded for FY {selectedYear} yet.
                  </td>
                </tr>
              ) : (
                adjustments.map((adj) => (
                  <tr key={adj.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm text-gray-700 whitespace-nowrap">
                      <div>{new Date(adj.createdAt).toLocaleDateString()}</div>
                      <div className="text-xs text-gray-400">by {adj.requestedByName}</div>
                    </td>
                    <td className="px-6 py-4">
                      <p className="font-bold text-gray-900">
                        {adj.adjustmentType.replace(/_/g, " ")}
                      </p>
                      <p className="text-xs text-gray-600 font-medium mt-1">
                        {adj.adjustmentType === "REALLOCATION" && (
                          <>
                            From:{" "}
                            <span className="text-red-600">
                              {adj.sourceLine ? formatLineLabel(adj.sourceLine) : "N/A"}
                            </span>{" "}
                            &rarr; To:{" "}
                            <span className="text-green-600">
                              {adj.destinationLine ? formatLineLabel(adj.destinationLine) : "N/A"}
                            </span>
                          </>
                        )}
                        {adj.adjustmentType === "ADDITIONAL_FUND" && (
                          <>
                            Target Line:{" "}
                            <span className="text-green-600">
                              {adj.destinationLine ? formatLineLabel(adj.destinationLine) : "N/A"}
                            </span>
                          </>
                        )}
                        {adj.adjustmentType === "RETURN_TO_DIVISION" && (
                          <>
                            Source Line:{" "}
                            <span className="text-red-600">
                              {adj.sourceLine ? formatLineLabel(adj.sourceLine) : "N/A"}
                            </span>
                          </>
                        )}
                      </p>
                      <p className="text-xs text-gray-500 mt-1 italic">&quot;{adj.reason}&quot;</p>
                    </td>
                    <td className="px-6 py-4 text-right font-bold text-indigo-600 whitespace-nowrap">
                      ₱{adj.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-bold border ${
                          adj.status === "APPROVED"
                            ? "bg-green-100 text-green-800 border-green-200"
                            : adj.status === "REJECTED"
                            ? "bg-red-100 text-red-800 border-red-200"
                            : "bg-yellow-100 text-yellow-800 border-yellow-200"
                        }`}
                      >
                        {adj.status}
                      </span>
                    </td>
                    {canApprove && (
                      <td className="px-6 py-4 text-center">
                        {adj.status === "PENDING" && (
                          <div className="flex gap-2 justify-center">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleProcessAdjustment(adj.id, "APPROVED")}
                              className="bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors"
                              title="Approve"
                            >
                              ✓
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleProcessAdjustment(adj.id, "REJECTED")}
                              className="bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors"
                              title="Reject"
                            >
                              ✕
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center">
              <h3 className="font-bold text-gray-800">
                New Budget Adjustment Request (FY {selectedYear})
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 text-xl font-bold cursor-pointer"
              >
                &times;
              </button>
            </div>
            <form action={handleRequestSubmit} className="p-6 space-y-4">
              <input type="hidden" name="year" value={selectedYear} />

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Adjustment Type
                </label>
                <select
                  name="adjustmentType"
                  value={adjustmentType}
                  onChange={(e) => {
                    setAdjustmentType(e.target.value)
                    setSourceLineId("")
                    setDestLineId("")
                  }}
                  className="w-full px-4 py-2 border border-gray-400 rounded-lg text-black font-semibold bg-white outline-none cursor-pointer"
                >
                  <option value="REALLOCATION">Reallocation (Transfer)</option>
                  <option value="ADDITIONAL_FUND">Additional Fund (Supplemental)</option>
                  <option value="RETURN_TO_DIVISION">Return to Division</option>
                </select>
              </div>

              {(adjustmentType === "REALLOCATION" ||
                adjustmentType === "RETURN_TO_DIVISION") && (
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    Source AIP Line (Deduct From)
                  </label>
                  <select
                    name="sourceLineId"
                    required
                    value={sourceLineId}
                    onChange={(e) => setSourceLineId(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-400 rounded-lg text-black font-semibold bg-white outline-none cursor-pointer"
                  >
                    <option value="" disabled>
                      -- Select Source Line --
                    </option>
                    {budgetLines.map((line) => (
                      <option key={line.id} value={line.id}>
                        {formatLineLabel(line)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(adjustmentType === "REALLOCATION" || adjustmentType === "ADDITIONAL_FUND") && (
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">
                    Destination AIP Line (Add To)
                  </label>
                  <select
                    name="destinationLineId"
                    required
                    value={destLineId}
                    onChange={(e) => setDestLineId(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-400 rounded-lg text-black font-semibold bg-white outline-none cursor-pointer"
                  >
                    <option value="" disabled>
                      -- Select Destination Line --
                    </option>
                    {budgetLines
                      .filter((line) => line.id !== sourceLineId)
                      .map((line) => (
                        <option key={line.id} value={line.id}>
                          {formatLineLabel(line)}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Amount (₱)</label>
                <input
                  type="number"
                  name="amount"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  className="w-full px-4 py-2 border border-gray-400 rounded-lg text-black font-semibold bg-white outline-none placeholder-gray-500"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">
                  Reason / Justification
                </label>
                <input
                  type="text"
                  name="reason"
                  required
                  placeholder="State reason..."
                  className="w-full px-4 py-2 border border-gray-400 rounded-lg text-black font-semibold bg-white outline-none placeholder-gray-500"
                />
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold py-2.5 rounded-lg mt-4 shadow-sm cursor-pointer"
              >
                {isBusy ? "Submitting..." : "Submit Request"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}