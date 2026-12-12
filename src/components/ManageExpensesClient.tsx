"use client"

import { useState, useRef, useMemo } from "react"
import Link from "next/link"
import toast from "react-hot-toast"
import PrintReportButton from "@/src/components/PrintReportButton"
import type { ActionResult } from "@/lib/actionError"

interface CategoryBalance {
  id: string
  category: string
  description?: string
  remarks?: string
  planned: number
  spent: number
  remaining: number
}

interface ManageExpensesClientProps {
  allocation: any
  activeReport: any
  currentExpenses: any[]
  monthlyRemainingBalance: number
  totalSpent: number
  categoryBalances: CategoryBalance[]
  isLocked: boolean
  canEdit: boolean
  addOrUpdateExpense: (formData: FormData) => Promise<ActionResult>
  submitReport: () => Promise<ActionResult>
  deleteExpense: (formData: FormData) => Promise<ActionResult>
}

/**
 * Interactive client interface for encoding receipts, viewing per-line balances, and submitting reports.
 */
export default function ManageExpensesClient({
  allocation,
  activeReport,
  currentExpenses,
  monthlyRemainingBalance,
  totalSpent,
  categoryBalances,
  isLocked,
  canEdit,
  addOrUpdateExpense,
  submitReport,
  deleteExpense,
}: ManageExpensesClientProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [selectedLineId, setSelectedLineId] = useState("")
  const [expenseDate, setExpenseDate] = useState("")
  const [description, setDescription] = useState("")
  const [amount, setAmount] = useState("")
  const [taxAmount, setTaxAmount] = useState("")
  const [formError, setFormError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isSubmittingReport, setIsSubmittingReport] = useState(false)

  const formRef = useRef<HTMLFormElement>(null)

  const getMonthName = (monthNum: number) => {
    const d = new Date(2024, monthNum - 1, 1)
    return d.toLocaleString("default", { month: "long" })
  }

  const formatCategoryOption = (cat: CategoryBalance) => {
    const base = cat.category.replace(/_/g, " ")
    const desc = cat.description?.trim()
    const remarks = cat.remarks?.trim()

    if (desc && remarks && desc !== remarks) {
      return `${base} — ${desc} (${remarks})`
    }
    if (remarks) return `${base} — ${remarks}`
    if (desc) return `${base} — ${desc}`
    return base
  }

  const lineById = useMemo(() => {
    const map = new Map<string, CategoryBalance>()
    for (const line of categoryBalances) {
      map.set(line.id, line)
    }
    return map
  }, [categoryBalances])

  const overBudgetLines = useMemo(() => {
    const categoryCounts: Record<string, number> = {}
    for (const line of categoryBalances) {
      categoryCounts[line.category] = (categoryCounts[line.category] || 0) + 1
    }

    const touchedIds = new Set<string>()
    for (const exp of currentExpenses) {
      if (exp.aipBudgetLineId) {
        touchedIds.add(exp.aipBudgetLineId)
      } else if (categoryCounts[exp.category] === 1) {
        const onlyLine = categoryBalances.find((l) => l.category === exp.category)
        if (onlyLine) touchedIds.add(onlyLine.id)
      }
    }

    return categoryBalances.filter(
      (line) => touchedIds.has(line.id) && line.remaining < -0.001
    )
  }, [categoryBalances, currentExpenses])

  const overBudgetLineIds = useMemo(
    () => new Set(overBudgetLines.map((l) => l.id)),
    [overBudgetLines]
  )

  const activeCategoryData = categoryBalances.find((c) => c.id === selectedLineId)
  const editingExpense = editingId
    ? currentExpenses.find((e) => e.id === editingId)
    : null

  const numericAmount = parseFloat(amount) || 0
  const isEditingSameLine = Boolean(
    editingExpense &&
      activeCategoryData &&
      editingExpense.aipBudgetLineId === activeCategoryData.id
  )
  const projectedLineRemaining = activeCategoryData
    ? Number(
        (
          activeCategoryData.remaining +
          (isEditingSameLine ? Number(editingExpense.amount) : 0) -
          numericAmount
        ).toFixed(2)
      )
    : null

  const willExceedAipLine =
    numericAmount > 0 &&
    projectedLineRemaining !== null &&
    projectedLineRemaining < -0.001

  const availableMonthlyCash = Number(
    (
      monthlyRemainingBalance +
      (editingExpense ? Number(editingExpense.amount) : 0)
    ).toFixed(2)
  )
  const willExceedMonthlyCash =
    numericAmount > 0 && numericAmount > availableMonthlyCash + 0.001

  const handleEditClick = (exp: any) => {
    setFormError(null)
    setEditingId(exp.id)
    const matchedLine =
      categoryBalances.find(
        (c) => exp.aipBudgetLineId && c.id === exp.aipBudgetLineId
      ) || categoryBalances.find((c) => c.category === exp.category)

    setSelectedLineId(matchedLine?.id || "")
    setDescription(exp.description)
    setAmount(exp.amount.toString())
    setTaxAmount(exp.taxAmount?.toString() || "0")
    setExpenseDate(new Date(exp.date).toISOString().split("T")[0])
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const handleCancelEdit = () => {
    setFormError(null)
    setEditingId(null)
    setSelectedLineId("")
    setDescription("")
    setAmount("")
    setTaxAmount("")
    setExpenseDate("")
  }

  const handleSaveExpense = async (formData: FormData) => {
    setFormError(null)
    setSubmitError(null)
    setIsSaving(true)
    const toastId = toast.loading(editingId ? "Updating expense..." : "Saving expense...")
    try {
      const res = await addOrUpdateExpense(formData)
      if (!res.ok) {
        setFormError(res.error)
        toast.error(res.error, { id: toastId })
        return
      }
      toast.success(res.message || "Expense saved!", { id: toastId })
      handleCancelEdit()
    } finally {
      setIsSaving(false)
    }
  }

  const handleSubmitReport = async () => {
    setSubmitError(null)
    setIsSubmittingReport(true)
    const toastId = toast.loading("Submitting report to Principal...")
    try {
      const res = await submitReport()
      if (!res.ok) {
        setSubmitError(res.error)
        toast.error(res.error, { id: toastId })
        return
      }
      toast.success(res.message || "Report submitted!", { id: toastId })
    } finally {
      setIsSubmittingReport(false)
    }
  }

  const handleDeleteExpense = async (formData: FormData) => {
    setSubmitError(null)
    const toastId = toast.loading("Deleting expense...")
    const res = await deleteExpense(formData)
    if (!res.ok) {
      setSubmitError(res.error)
      toast.error(res.error, { id: toastId })
      return
    }
    toast.success(res.message || "Expense deleted!", { id: toastId })
  }

  const hasOverBudgetBlock = overBudgetLines.length > 0

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <Link
            href="/dashboard/expenses"
            className="text-sm text-blue-600 hover:text-blue-800 font-semibold hover:underline mb-2 inline-block transition-colors"
          >
            &larr; Back to Allocations
          </Link>
          <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
            Manage Expenses: {getMonthName(allocation.month)} {allocation.year}
          </h2>
        </div>
        <div>
          <span
            className={`px-4 py-2 rounded-full text-sm font-bold border shadow-sm ${
              isLocked
                ? "bg-yellow-100 text-yellow-800 border-yellow-200"
                : "bg-gray-100 text-gray-800 border-gray-200"
            }`}
          >
            Status: {activeReport?.status || "DRAFT"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="p-6 bg-white rounded-xl shadow-sm border border-gray-200 border-l-4 border-l-blue-500">
          <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
            Monthly Allocation
          </p>
          <p className="text-2xl font-black text-gray-900 mt-1">
            ₱{allocation.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="p-6 bg-white rounded-xl shadow-sm border border-gray-200 border-l-4 border-l-yellow-500">
          <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
            Total Disbursed
          </p>
          <p className="text-2xl font-black text-gray-900 mt-1">
            ₱{totalSpent.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="p-6 bg-white rounded-xl shadow-sm border border-gray-200 border-l-4 border-l-green-500">
          <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
            Remaining Cash
          </p>
          <p className="text-2xl font-black text-gray-900 mt-1">
            ₱{monthlyRemainingBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-1">
          <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200 sticky top-24">
            <h3 className="text-lg font-bold text-gray-900 mb-4 border-b border-gray-100 pb-3">
              {editingId ? "Edit Receipt" : "Record Receipt"}
            </h3>

            {isLocked ? (
              <div className="p-4 bg-yellow-50 text-yellow-800 rounded-lg text-sm font-medium border border-yellow-200">
                This report has been submitted and is locked for editing.
              </div>
            ) : (
              <form ref={formRef} action={handleSaveExpense} className="space-y-4">
                {editingId && <input type="hidden" name="expenseId" value={editingId} />}
                <input
                  type="hidden"
                  name="category"
                  value={activeCategoryData?.category || ""}
                />
                <input type="hidden" name="aipBudgetLineId" value={selectedLineId} />

                {formError && (
                  <div className="p-3 bg-red-50 text-red-700 border border-red-200 rounded-lg text-xs font-semibold">
                    {formError}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="expenseDate"
                    className="block text-sm font-semibold text-gray-700 mb-1"
                  >
                    Date on Receipt
                  </label>
                  <input
                    id="expenseDate"
                    type="date"
                    name="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="expenseCategory"
                    className="block text-sm font-semibold text-gray-700 mb-1"
                  >
                    Category (AIP Budget Line)
                  </label>
                  <select
                    id="expenseCategory"
                    required
                    value={selectedLineId}
                    onChange={(e) => setSelectedLineId(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white outline-none cursor-pointer"
                  >
                    <option value="" disabled>
                      -- Select a category --
                    </option>
                    {categoryBalances.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {formatCategoryOption(cat)}
                      </option>
                    ))}
                  </select>

                  {activeCategoryData && (
                    <div className="mt-2 p-2.5 rounded-lg bg-gray-50 border border-gray-200 text-xs space-y-1">
                      <div className="flex justify-between text-gray-600">
                        <span>Allocated Budget (Annual):</span>
                        <span className="font-bold text-gray-900">
                          ₱
                          {activeCategoryData.planned.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Annual Remaining Balance:</span>
                        <span
                          className={`font-bold ${
                            activeCategoryData.remaining < 0
                              ? "text-red-600"
                              : "text-blue-600"
                          }`}
                        >
                          ₱
                          {activeCategoryData.remaining.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                      {activeCategoryData.remarks && (
                        <p className="text-[11px] text-gray-500 pt-1 border-t border-gray-200">
                          Remarks: {activeCategoryData.remarks}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="expenseDesc"
                    className="block text-sm font-semibold text-gray-700 mb-1"
                  >
                    Description / Payee
                  </label>
                  <input
                    id="expenseDesc"
                    type="text"
                    name="description"
                    placeholder="e.g. Meralco Bill"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="expenseAmount"
                      className="block text-sm font-semibold text-gray-700 mb-1"
                    >
                      Amount (₱)
                    </label>
                    <input
                      id="expenseAmount"
                      type="number"
                      name="amount"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="expenseTax"
                      className="block text-sm font-semibold text-gray-700 mb-1"
                    >
                      Tax (₱)
                    </label>
                    <input
                      id="expenseTax"
                      type="number"
                      name="taxAmount"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={taxAmount}
                      onChange={(e) => setTaxAmount(e.target.value)}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg text-gray-900 bg-white outline-none"
                    />
                  </div>
                </div>

                <p className="text-xs text-gray-500 font-medium">
                  Monthly cash remaining: ₱
                  {monthlyRemainingBalance.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                  })}
                </p>

                {willExceedMonthlyCash && (
                  <div className="p-2.5 bg-red-50 text-red-700 border border-red-200 rounded-lg text-xs font-medium">
                    Exceeds available monthly cash (₱
                    {availableMonthlyCash.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                    ). Cannot be saved.
                  </div>
                )}

                {!willExceedMonthlyCash && willExceedAipLine && (
                  <div className="p-2.5 bg-amber-50 text-amber-800 border border-amber-300 rounded-lg text-xs font-medium">
                    <span className="font-bold">AIP Line Over-Budget Warning:</span> This exceeds
                    the selected AIP line by ₱
                    {Math.abs(projectedLineRemaining!).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                    . You may save this as a draft, but an approved Budget Adjustment
                    (Reallocation) is required before submitting to the Principal.
                  </div>
                )}

                {canEdit && (
                  <div className="flex gap-2 mt-4">
                    {editingId && (
                      <button
                        type="button"
                        onClick={handleCancelEdit}
                        className="w-1/3 bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold py-2.5 rounded-lg transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={isSaving || willExceedMonthlyCash}
                      className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-2.5 rounded-lg shadow-sm cursor-pointer transition-colors"
                    >
                      {isSaving
                        ? "Saving..."
                        : editingId
                        ? "Update Expense"
                        : "+ Add Expense"}
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {!isLocked && hasOverBudgetBlock && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800 space-y-1.5">
              <p className="font-bold">Budget Reallocation Required Before Submission</p>
              <p className="text-xs text-red-700">
                The following AIP budget line(s) have a negative remaining balance. Request and
                obtain Principal approval for a Budget Adjustment before submitting this report:
              </p>
              <ul className="list-disc list-inside text-xs font-semibold text-red-900 space-y-0.5">
                {overBudgetLines.map((line) => (
                  <li key={line.id}>
                    {formatCategoryOption(line)} — Short by ₱
                    {Math.abs(line.remaining).toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {submitError && (
            <div className="p-3 bg-red-50 text-red-700 border border-red-200 rounded-lg text-xs font-semibold">
              {submitError}
            </div>
          )}

          <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex flex-col sm:flex-row justify-between items-center gap-4">
              <h3 className="font-bold text-gray-900 text-lg">Itemized Breakdown</h3>
              <div className="flex gap-2">
                <PrintReportButton
                  allocationId={allocation.id}
                  monthName={getMonthName(allocation.month)}
                  year={allocation.year}
                />
                {canEdit && !isLocked && activeReport && (
                  <form action={handleSubmitReport}>
                    <button
                      type="submit"
                      disabled={
                        isSubmittingReport ||
                        hasOverBudgetBlock ||
                        currentExpenses.length === 0
                      }
                      title={
                        hasOverBudgetBlock
                          ? "Resolve over-budget AIP line(s) via Budget Adjustment first"
                          : "Submit liquidation report to Principal"
                      }
                      className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg shadow-sm cursor-pointer transition-colors"
                    >
                      {isSubmittingReport ? "Submitting..." : "Submit to Principal \u2192"}
                    </button>
                  </form>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-200 text-sm text-gray-500 bg-white">
                    <th className="px-6 py-3 font-semibold">Date</th>
                    <th className="px-6 py-3 font-semibold">Category &amp; Desc.</th>
                    <th className="px-6 py-3 font-semibold text-right">Tax</th>
                    <th className="px-6 py-3 font-semibold text-right">Amount</th>
                    {canEdit && !isLocked && (
                      <th className="px-6 py-3 font-semibold text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {currentExpenses?.map((exp: any) => {
                    const linkedLine = exp.aipBudgetLineId
                      ? lineById.get(exp.aipBudgetLineId)
                      : undefined
                    const isOverBudgetRow = Boolean(
                      exp.aipBudgetLineId && overBudgetLineIds.has(exp.aipBudgetLineId)
                    )

                    return (
                      <tr
                        key={exp.id}
                        className={`border-b border-gray-100 hover:bg-gray-50 transition-colors ${
                          editingId === exp.id ? "bg-blue-50" : ""
                        }`}
                      >
                        <td className="px-6 py-4 text-sm text-gray-700 whitespace-nowrap">
                          {new Date(exp.date).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-gray-900">
                              {exp.category.replace(/_/g, " ")}
                            </p>
                            {isOverBudgetRow && (
                              <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-amber-100 text-amber-800 border border-amber-300 rounded-full">
                                Exceeds AIP Line
                              </span>
                            )}
                          </div>
                          {linkedLine && (
                            <p className="text-[11px] text-blue-700 font-medium">
                              {[linkedLine.description, linkedLine.remarks]
                                .filter(Boolean)
                                .join(" — ")}
                            </p>
                          )}
                          <p className="text-xs text-gray-500">{exp.description}</p>
                        </td>
                        <td className="px-6 py-4 text-right text-sm text-gray-500">
                          {exp.taxAmount > 0
                            ? `₱${exp.taxAmount.toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                              })}`
                            : "-"}
                        </td>
                        <td className="px-6 py-4 text-right text-red-600 font-bold whitespace-nowrap">
                          ₱
                          {exp.amount.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        {canEdit && !isLocked && (
                          <td className="px-6 py-4 flex justify-end gap-1">
                            <button
                              onClick={() => handleEditClick(exp)}
                              type="button"
                              className="text-blue-500 hover:text-blue-700 p-2 hover:bg-blue-100 rounded-lg cursor-pointer transition-colors"
                              title="Edit Expense"
                            >
                              ✏️
                            </button>
                            <form action={handleDeleteExpense}>
                              <input type="hidden" name="expenseId" value={exp.id} />
                              <button
                                type="submit"
                                className="text-red-500 hover:text-red-700 p-2 hover:bg-red-100 rounded-lg cursor-pointer transition-colors"
                                title="Delete Expense"
                              >
                                🗑️
                              </button>
                            </form>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                  <tr className="bg-gray-50">
                    <td
                      colSpan={3}
                      className="px-6 py-5 text-right font-bold text-gray-700 uppercase tracking-wide"
                    >
                      Total Disbursed:
                    </td>
                    <td className="px-6 py-5 text-right font-black text-xl text-gray-900 border-t-2 border-gray-300">
                      ₱
                      {totalSpent.toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    {canEdit && !isLocked && (
                      <td className="bg-gray-50 border-t-2 border-gray-300" />
                    )}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}