"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import toast from "react-hot-toast"
import type { ActionResult } from "@/lib/actionError"

interface PrincipalReviewActionsProps {
  approveReport: () => Promise<ActionResult>
  rejectReport: (formData: FormData) => Promise<ActionResult>
}

/**
 * Provides toast-backed certification and rejection controls for the Principal report review page.
 */
export default function PrincipalReviewActions({
  approveReport,
  rejectReport,
}: PrincipalReviewActionsProps) {
  const router = useRouter()
  const [isBusy, setIsBusy] = useState(false)

  const handleApprove = async () => {
    setIsBusy(true)
    const toastId = toast.loading("Certifying and approving report...")
    try {
      const res = await approveReport()
      if (!res.ok) {
        toast.error(res.error, { id: toastId })
        return
      }
      toast.success(res.message || "Liquidation report approved!", { id: toastId })
      router.push("/dashboard/principal")
      router.refresh()
    } finally {
      setIsBusy(false)
    }
  }

  const handleReject = async (formData: FormData) => {
    setIsBusy(true)
    const toastId = toast.loading("Returning report for revision...")
    try {
      const res = await rejectReport(formData)
      if (!res.ok) {
        toast.error(res.error, { id: toastId })
        return
      }
      toast.success(res.message || "Report returned for revision.", { id: toastId })
      router.push("/dashboard/principal")
      router.refresh()
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <div className="flex flex-col lg:flex-row justify-end gap-4 mt-6">
      <form action={handleReject} className="flex flex-col sm:flex-row w-full lg:w-auto gap-2">
        <label htmlFor="rejectionRemarks" className="sr-only">
          Reason for rejection
        </label>
        <input
          id="rejectionRemarks"
          type="text"
          name="remarks"
          required
          placeholder="State reason for revision..."
          className="flex-1 sm:w-72 px-4 py-3 border border-gray-300 rounded-lg text-gray-900 placeholder:text-gray-400 focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-shadow bg-white"
        />
        <button
          type="submit"
          disabled={isBusy}
          className="bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 border border-red-200 font-semibold py-3 px-6 rounded-lg shadow-sm transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap cursor-pointer"
        >
          ❌ Return for Revision
        </button>
      </form>

      <div className="w-full lg:w-auto">
        <button
          type="button"
          disabled={isBusy}
          onClick={handleApprove}
          className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-bold py-3 px-8 rounded-lg shadow-md transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 flex items-center justify-center gap-2 text-lg cursor-pointer"
        >
          ✅ Certify &amp; Approve
        </button>
      </div>
    </div>
  )
}