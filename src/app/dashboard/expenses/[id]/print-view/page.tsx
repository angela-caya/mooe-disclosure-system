import prisma from "@/lib/prisma"
import { notFound } from "next/navigation"
import Link from "next/link"
import PrintPageButton from "@/src/components/PrintPageButton"

export const dynamic = "force-dynamic"

/**
 * Parses signatory designations supporting both OIC delimited pairs ("Primary||Acting") and legacy text.
 */
function parseSignatoryPosition(
  rawPosition: string | null | undefined,
  fallback: string
) {
  const raw = (rawPosition || fallback).trim()

  if (raw.includes("||")) {
    const [primary, acting] = raw.split("||").map((p) => p.trim())
    return {
      isOic: true,
      primaryLine: primary || "",
      actingLine: acting || fallback,
    }
  }

  const isOic =
    raw.toLowerCase().includes("oic") ||
    raw.toLowerCase().includes("officer-in-charge")

  const cleaned = raw
    .replace(/officer-in-charge|oic/gi, "")
    .replace(/^[\s,\-\/]+|[\s,\-\/]+$/g, "")
    .trim()

  return {
    isOic,
    primaryLine: "",
    actingLine: cleaned || fallback,
  }
}

/**
 * Renders the printable COA Appendix 44 Liquidation Report with immutable signatory snapshots.
 */
export default async function PrintReportPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const resolvedParams = await params
  const targetId = resolvedParams.id?.replace(/[{}]/g, "").trim()

  if (!targetId) notFound()

  let report: any = null
  let allocation: any = null

  try {
    report = await prisma.liquidationReport.findUnique({
      where: { id: targetId },
      include: {
        allocation: true,
        expenses: { orderBy: { date: "asc" } },
      },
    })

    if (report) {
      allocation = report.allocation
    } else {
      allocation = await prisma.monthlyAllocation.findUnique({
        where: { id: targetId },
        include: {
          reports: {
            include: {
              expenses: { orderBy: { date: "asc" } },
            },
          },
        },
      })
      if (allocation && allocation.reports.length > 0) {
        report = allocation.reports[0]
      }
    }
  } catch (error) {
    console.error("Error fetching print report data:", error)
  }

  if (!allocation || !report) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-200 max-w-md w-full">
          <span className="text-4xl mb-3 block">⚠️</span>
          <h2 className="text-xl font-bold text-gray-800 mb-2">Report Not Found</h2>
          <p className="text-sm text-gray-600 mb-6">
            The liquidation report for this month has not been initialized or contains no valid
            data yet.
          </p>
          <Link
            href="/dashboard/expenses"
            className="inline-block bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2.5 rounded-lg transition-colors text-sm"
          >
            &larr; Return to Allocations
          </Link>
        </div>
      </div>
    )
  }

  const expenses = report.expenses || []

  const entityName = report.entityName || "BINAN CITY SENIOR HIGH SCHOOL-WEST CAMPUS"
  const fundCluster = report.fundCluster || "01"
  const responsibilityCenterCode = report.centerCode || "070010804019"
  const fundPurpose = report.fundPurpose || "MOOE"
  const yearlySequence = report.yearlySequence || 1
  const dvNumber = report.dvNumber || "___________"

  const formatDateOrBlank = (dateString?: Date | null, status?: string) => {
    if (!dateString || status !== "APPROVED") return "______________"
    return new Date(dateString).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    })
  }

  const reportDate = formatDateOrBlank(report.submittedAt, report.status)
  const preparedDate = formatDateOrBlank(report.submittedAt, report.status)

  const reportMonth = new Date(2024, report.month - 1, 1)
  const monthName = reportMonth.toLocaleString("en-US", { month: "long" })

  const serialNo = `${report.year}-${report.month.toString().padStart(2, "0")}-${yearlySequence
    .toString()
    .padStart(3, "0")}`

  const computedTaxFromExpenses = expenses.reduce(
    (sum: number, exp: any) => sum + (exp.taxAmount || 0),
    0
  )
  const birDeduction =
    report.birDeduction > 0 ? report.birDeduction : computedTaxFromExpenses

  const grossTotal = expenses.reduce((sum: number, exp: any) => sum + exp.amount, 0)
  const totalAmountSpent = grossTotal - birDeduction

  const allSignatories = await prisma.signatory.findMany({ where: { isActive: true } })
  const activePrincipal = allSignatories.find((s) => s.box === "A")
  const activeSds = allSignatories.find((s) => s.box === "B")
  const activeAccountant = allSignatories.find((s) => s.box === "C")

  const useSnapshot = report.status === "APPROVED"

  const principalName =
    (useSnapshot ? report.principalName : activePrincipal?.name) ||
    report.principalName ||
    activePrincipal?.name ||
    "________________________"
  const principalPos = parseSignatoryPosition(
    (useSnapshot ? report.principalPosition : activePrincipal?.position) ||
      report.principalPosition ||
      activePrincipal?.position,
    "School Principal II"
  )

  const sdsName =
    (useSnapshot ? report.sdsName : activeSds?.name) ||
    report.sdsName ||
    activeSds?.name ||
    "ARLENE S. RICASATA, CESO VI"
  const sdsPos = parseSignatoryPosition(
    (useSnapshot ? report.sdsPosition : activeSds?.position) ||
      report.sdsPosition ||
      activeSds?.position,
    "Schools Division Superintendent"
  )

  const accountantName =
    (useSnapshot ? report.accountantName : activeAccountant?.name) ||
    report.accountantName ||
    activeAccountant?.name ||
    "________________________"
  const accountantPos = parseSignatoryPosition(
    (useSnapshot ? report.accountantPosition : activeAccountant?.position) ||
      report.accountantPosition ||
      activeAccountant?.position,
    "Head, Accounting Division Unit"
  )

  return (
    <div className="min-h-screen bg-gray-100 py-8 print:py-0 print:bg-white text-black">
      <div className="max-w-[210mm] mx-auto mb-6 flex justify-between items-center print:hidden">
        <Link
          href={`/dashboard/expenses/${allocation.id}`}
          className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-2"
        >
          &larr; Back to Expenses
        </Link>
        <div className="print:hidden">
          <PrintPageButton />
        </div>
      </div>

      <div
        className="max-w-[210mm] mx-auto bg-white shadow-xl print:shadow-none print:m-0 box-border overflow-hidden report-page"
        style={{ minHeight: "297mm", padding: "10mm 15mm" }}
      >
        <div
          style={{
            textAlign: "right",
            fontSize: "10pt",
            fontWeight: "bold",
            fontStyle: "italic",
            marginBottom: "8px",
            paddingRight: "8px",
            width: "100%",
          }}
        >
          Appendix 44
        </div>

        <table
          width="100%"
          cellPadding={0}
          cellSpacing={0}
          style={{
            border: "2px solid black",
            width: "100%",
            borderCollapse: "collapse",
            boxSizing: "border-box",
          }}
          className="font-serif text-[10pt] leading-tight text-black"
        >
          <tbody>
            <tr>
              <td style={{ padding: 0, margin: 0, verticalAlign: "top" }}>
                <table
                  width="100%"
                  cellPadding={0}
                  cellSpacing={0}
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    margin: 0,
                    tableLayout: "fixed",
                  }}
                >
                  <tbody>
                    <tr>
                      <td
                        style={{
                          width: "70%",
                          borderBottom: "1px solid black",
                          borderRight: "1px solid black",
                          padding: "12px",
                          textAlign: "center",
                          verticalAlign: "middle",
                        }}
                      >
                        <h1
                          style={{
                            fontSize: "1.125rem",
                            fontWeight: "bold",
                            letterSpacing: "0.025em",
                            margin: 0,
                          }}
                        >
                          LIQUIDATION REPORT
                        </h1>
                        <p style={{ fontSize: "0.875rem", margin: "4px 0 0 0" }}>
                          Period Covered:{" "}
                          <strong style={{ textTransform: "uppercase" }}>
                            {monthName} {report.year}
                          </strong>
                        </p>
                      </td>
                      <td
                        style={{
                          width: "30%",
                          borderBottom: "1px solid black",
                          padding: "12px",
                          fontSize: "0.875rem",
                          verticalAlign: "middle",
                        }}
                      >
                        <p style={{ margin: 0 }}>
                          Serial No.:{" "}
                          <strong>
                            <u style={{ textUnderlineOffset: "2px" }}>{serialNo}</u>
                          </strong>
                        </p>
                        <p style={{ margin: "4px 0 0 0" }}>
                          Date:{" "}
                          <strong>
                            <u style={{ textUnderlineOffset: "2px" }}>{reportDate}</u>
                          </strong>
                        </p>
                      </td>
                    </tr>

                    <tr>
                      <td
                        style={{
                          borderBottom: "1px solid black",
                          borderRight: "1px solid black",
                          padding: "12px",
                          verticalAlign: "middle",
                        }}
                      >
                        <p style={{ fontWeight: "bold", margin: 0 }}>
                          Entity Name : <span style={{ fontWeight: "normal" }}>{entityName}</span>
                        </p>
                        <p style={{ fontWeight: "bold", margin: "4px 0 0 0" }}>
                          Fund Cluster :{" "}
                          <span
                            style={{
                              fontWeight: "normal",
                              textDecoration: "underline",
                              textUnderlineOffset: "2px",
                            }}
                          >
                            &nbsp;&nbsp;{fundCluster}&nbsp;&nbsp;
                          </span>
                        </p>
                      </td>
                      <td
                        style={{
                          borderBottom: "1px solid black",
                          padding: "12px",
                          textAlign: "center",
                          verticalAlign: "middle",
                        }}
                      >
                        <p style={{ margin: 0 }}>Responsibility Center Code:</p>
                        <p
                          style={{
                            fontWeight: "bold",
                            textDecoration: "underline",
                            textUnderlineOffset: "2px",
                            margin: "4px 0 0 0",
                          }}
                        >
                          {responsibilityCenterCode}
                        </p>
                      </td>
                    </tr>

                    <tr>
                      <td
                        style={{
                          borderBottom: "1px solid black",
                          borderRight: "1px solid black",
                          padding: "8px",
                          textAlign: "center",
                          fontWeight: "bold",
                        }}
                      >
                        PARTICULARS
                      </td>
                      <td
                        style={{
                          borderBottom: "1px solid black",
                          padding: "8px",
                          textAlign: "center",
                          fontWeight: "bold",
                        }}
                      >
                        AMOUNT
                      </td>
                    </tr>

                    <tr>
                      <td
                        style={{
                          borderRight: "1px solid black",
                          padding: "12px",
                          textAlign: "justify",
                          verticalAlign: "top",
                        }}
                      >
                        To liquidate the cash advance for {fundPurpose} of {entityName} as per
                        supporting documents attached in the amount of ....
                      </td>
                      <td style={{ borderBottom: "none", padding: "12px" }} />
                    </tr>

                    {expenses.map((expense: any) => (
                      <tr key={expense.id}>
                        <td
                          style={{
                            borderRight: "1px solid black",
                            padding: "4px 16px",
                            fontSize: "0.75rem",
                            wordBreak: "break-word",
                          }}
                        >
                          {expense.category.replace(/_/g, " ")}{" "}
                          {expense.description ? `- ${expense.description}` : ""}
                        </td>
                        <td
                          style={{
                            padding: "4px 16px",
                            textAlign: "right",
                            fontSize: "0.75rem",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {expense.amount.toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    ))}

                    <tr>
                      <td style={{ borderRight: "1px solid black", padding: "24px 0" }} />
                      <td />
                    </tr>

                    {birDeduction > 0 && (
                      <tr>
                        <td
                          style={{
                            borderRight: "1px solid black",
                            padding: "8px 16px",
                            fontWeight: "500",
                            color: "#dc2626",
                            fontSize: "0.75rem",
                          }}
                        >
                          DUE TO B.I.R.
                        </td>
                        <td
                          style={{
                            padding: "8px 16px",
                            textAlign: "right",
                            color: "#dc2626",
                            fontSize: "0.75rem",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {birDeduction.toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    )}

                    <tr>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          borderRight: "1px solid black",
                          padding: "6px 8px",
                        }}
                      >
                        <table width="100%" cellPadding={0} cellSpacing={0} border={0}>
                          <tbody>
                            <tr>
                              <td
                                align="left"
                                style={{
                                  fontWeight: "bold",
                                  textTransform: "uppercase",
                                  fontSize: "0.75rem",
                                }}
                              >
                                TOTAL AMOUNT SPENT
                              </td>
                              <td align="right" style={{ fontWeight: "bold" }}>
                                &rarr;
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          padding: "6px 16px",
                          textAlign: "right",
                          fontWeight: "bold",
                          fontSize: "0.75rem",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {totalAmountSpent.toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                    </tr>

                    <tr>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          borderRight: "1px solid black",
                          padding: "6px 8px",
                        }}
                      >
                        <table width="100%" cellPadding={0} cellSpacing={0} border={0}>
                          <tbody>
                            <tr>
                              <td
                                align="left"
                                style={{ textTransform: "uppercase", fontSize: "0.75rem" }}
                              >
                                AMOUNT OF CASH ADVANCE PER DV NO.{" "}
                                <strong>
                                  <u style={{ textUnderlineOffset: "2px" }}>{dvNumber}</u>
                                </strong>{" "}
                                DTD.{" "}
                                <strong>
                                  <u style={{ textUnderlineOffset: "2px" }}>________</u>
                                </strong>
                              </td>
                              <td
                                align="right"
                                style={{ fontWeight: "bold", verticalAlign: "middle" }}
                              >
                                &rarr;
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          padding: "6px 16px",
                          textAlign: "right",
                          fontWeight: "bold",
                          fontSize: "0.75rem",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {totalAmountSpent.toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                    </tr>

                    <tr>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          borderRight: "1px solid black",
                          padding: "6px 8px",
                        }}
                      >
                        <table width="100%" cellPadding={0} cellSpacing={0} border={0}>
                          <tbody>
                            <tr>
                              <td
                                align="left"
                                style={{ textTransform: "uppercase", fontSize: "0.75rem" }}
                              >
                                AMOUNT REFUNDED PER OR NO.{" "}
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: "64px",
                                    borderBottom: "1px solid black",
                                  }}
                                />{" "}
                                DTD.{" "}
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: "64px",
                                    borderBottom: "1px solid black",
                                  }}
                                />
                              </td>
                              <td
                                align="right"
                                style={{ fontWeight: "bold", verticalAlign: "middle" }}
                              >
                                &rarr;
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          padding: "6px 16px",
                          textAlign: "right",
                          fontSize: "0.75rem",
                        }}
                      />
                    </tr>

                    <tr>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          borderRight: "1px solid black",
                          padding: "6px 8px",
                        }}
                      >
                        <table width="100%" cellPadding={0} cellSpacing={0} border={0}>
                          <tbody>
                            <tr>
                              <td
                                align="left"
                                style={{
                                  fontWeight: "bold",
                                  textTransform: "uppercase",
                                  fontSize: "0.75rem",
                                }}
                              >
                                AMOUNT TO BE REIMBURSED
                              </td>
                              <td align="right" style={{ fontWeight: "bold" }}>
                                &rarr;
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                      <td
                        style={{
                          borderTop: "1px solid black",
                          padding: "6px 16px",
                          textAlign: "right",
                          fontSize: "1rem",
                          fontWeight: "bold",
                        }}
                      >
                        -
                      </td>
                    </tr>
                  </tbody>
                </table>

                <table
                  width="100%"
                  cellPadding={0}
                  cellSpacing={0}
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    margin: 0,
                    tableLayout: "fixed",
                    borderTop: "1px solid black",
                  }}
                >
                  <tbody>
                    <tr style={{ height: "145px" }}>
                      <td
                        style={{
                          width: "31%",
                          borderRight: "1px solid black",
                          padding: "8px",
                          verticalAlign: "top",
                        }}
                      >
                        <div style={{ fontSize: "11px", marginBottom: "16px", lineHeight: "1.2" }}>
                          <span
                            style={{
                              border: "1px solid black",
                              padding: "0 4px",
                              fontWeight: "bold",
                              marginRight: "6px",
                            }}
                          >
                            A
                          </span>
                          Certified: Correctness of the above data
                        </div>
                        <div style={{ textAlign: "center", marginTop: "20px" }}>
                          <div
                            style={{
                              fontWeight: "bold",
                              textTransform: "uppercase",
                              textDecoration: "underline",
                              textUnderlineOffset: "4px",
                              fontSize: "11px",
                            }}
                          >
                            {principalName}
                          </div>
                          <div style={{ fontSize: "10px", marginTop: "2px" }}>
                            Signature over Printed Name
                          </div>
                          <div
                            style={{
                              fontSize: "10px",
                              fontWeight: "500",
                              marginTop: "2px",
                              lineHeight: "1.2",
                            }}
                          >
                            {principalPos.primaryLine && <div>{principalPos.primaryLine}</div>}
                            {principalPos.isOic && <div>Officer-in-Charge</div>}
                            <div>{principalPos.actingLine}</div>
                          </div>
                        </div>
                        <div style={{ textAlign: "left", fontSize: "11px", marginTop: "16px" }}>
                          Date: <strong>{preparedDate}</strong>
                        </div>
                      </td>

                      <td
                        style={{
                          width: "39%",
                          borderRight: "1px solid black",
                          padding: "8px",
                          verticalAlign: "top",
                        }}
                      >
                        <div style={{ fontSize: "11px", marginBottom: "16px", lineHeight: "1.2" }}>
                          <span
                            style={{
                              border: "1px solid black",
                              padding: "0 4px",
                              fontWeight: "bold",
                              marginRight: "6px",
                            }}
                          >
                            B
                          </span>
                          Certified: Purpose of travel /<br />
                          cash advance duly accomplished
                        </div>
                        <div style={{ textAlign: "center", marginTop: "20px" }}>
                          <div
                            style={{
                              fontWeight: "bold",
                              textTransform: "uppercase",
                              textDecoration: "underline",
                              textUnderlineOffset: "4px",
                              fontSize: "11px",
                            }}
                          >
                            {sdsName}
                          </div>
                          <div style={{ fontSize: "10px", marginTop: "2px" }}>
                            Signature over Printed Name
                          </div>
                          <div
                            style={{
                              fontSize: "10px",
                              fontWeight: "500",
                              lineHeight: "1.2",
                              marginTop: "4px",
                            }}
                          >
                            {sdsPos.primaryLine && <div>{sdsPos.primaryLine}</div>}
                            {sdsPos.isOic && <div>Officer-in-Charge</div>}
                            <div>{sdsPos.actingLine}</div>
                          </div>
                        </div>
                        <div style={{ textAlign: "left", fontSize: "11px", marginTop: "16px" }}>
                          Date: ______________
                        </div>
                      </td>

                      <td style={{ width: "30%", padding: "8px", verticalAlign: "top" }}>
                        <div style={{ fontSize: "11px", marginBottom: "16px", lineHeight: "1.2" }}>
                          <span
                            style={{
                              border: "1px solid black",
                              padding: "0 4px",
                              fontWeight: "bold",
                              marginRight: "6px",
                            }}
                          >
                            C
                          </span>
                          Certified: Supporting documents
                          <br />
                          complete and proper
                        </div>
                        <div style={{ textAlign: "center", marginTop: "20px" }}>
                          <div
                            style={{
                              fontWeight: "bold",
                              textTransform: "uppercase",
                              textDecoration: "underline",
                              textUnderlineOffset: "4px",
                              fontSize: "11px",
                            }}
                          >
                            {accountantName}
                          </div>
                          <div style={{ fontSize: "10px", marginTop: "2px" }}>
                            Signature over Printed Name
                          </div>
                          <div
                            style={{
                              fontSize: "10px",
                              fontWeight: "500",
                              marginTop: "2px",
                              lineHeight: "1.2",
                            }}
                          >
                            {accountantPos.primaryLine && <div>{accountantPos.primaryLine}</div>}
                            {accountantPos.isOic && <div>Officer-in-Charge</div>}
                            <div>{accountantPos.actingLine}</div>
                          </div>
                        </div>
                        <div
                          style={{
                            textAlign: "left",
                            fontSize: "11px",
                            marginTop: "16px",
                            lineHeight: "1.4",
                          }}
                        >
                          <div>JEV No.: ______________</div>
                          <div>Date: ______________</div>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <style>{`
        @page {
          size: A4 portrait;
          margin: 0;
        }

        @media print {
          aside, nav, header, footer, .sidebar, [class*="sidebar"], [class*="nav"] {
            display: none !important;
          }

          html,
          body {
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            height: 100% !important;
            overflow: hidden !important;
          }

          .report-page {
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            margin: 0 auto !important;
            padding: 10mm 15mm !important;
            box-shadow: none !important;
            page-break-after: avoid !important;
            page-break-inside: avoid !important;
            overflow: hidden !important;
          }
        }

        .report-page {
          box-sizing: border-box;
          font-family: 'Times New Roman', Times, serif;
          color: #000;
        }
      `}</style>
    </div>
  )
}