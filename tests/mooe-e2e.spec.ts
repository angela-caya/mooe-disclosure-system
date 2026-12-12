import "dotenv/config"
import { test, expect, Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"
import { PrismaNeon } from "@prisma/adapter-neon"

const TEST_YEAR = 2099
const TEST_DATE = `${TEST_YEAR}-01-15`

const connectionString = process.env.DATABASE_URL
if (!connectionString) {
  throw new Error("DATABASE_URL is required to run E2E tests.")
}

const adapter = new PrismaNeon({ connectionString })
const prisma = new PrismaClient({ adapter })

/**
 * Removes all test fiscal year records so automated runs stay isolated and repeatable.
 */
async function cleanupTestYearData() {
  await prisma.budgetAdjustment.deleteMany({
    where: {
      OR: [
        { sourceLine: { year: TEST_YEAR } },
        { destinationLine: { year: TEST_YEAR } },
      ],
    },
  })
  await prisma.monthlyAllocation.deleteMany({ where: { year: TEST_YEAR } })
  await prisma.aIPPlan.deleteMany({ where: { year: TEST_YEAR } })
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { entity: { contains: String(TEST_YEAR) } },
        { details: { contains: String(TEST_YEAR) } },
        { details: { contains: "E2E Meralco" } },
      ],
    },
  })
}

/**
 * Ensures active Box A, B, and C signatories exist so draft initialization tests can proceed.
 */
async function ensureActiveSignatories() {
  const defaults = [
    { box: "A", name: "TEST PRINCIPAL", position: "School Principal II" },
    {
      box: "B",
      name: "ARLENE S. RICASATA, CESO VI",
      position: "Assistant Schools Division Superintendent||Schools Division Superintendent",
    },
    { box: "C", name: "TEST ACCOUNTANT, CPA", position: "Head, Accounting Division Unit" },
  ]

  for (const sig of defaults) {
    const existing = await prisma.signatory.findFirst({
      where: { box: sig.box, isActive: true },
    })
    if (!existing) {
      await prisma.signatory.create({
        data: { ...sig, isActive: true },
      })
    }
  }
}

/**
 * Clears session cookies and signs in via the credentials login form.
 */
async function loginAs(page: Page, email: string, password: string) {
  await page.context().clearCookies()
  await page.goto("/login")
  await page.getByPlaceholder("admin@school.edu.ph").fill(email)
  await page.getByPlaceholder("••••••••").fill(password)
  await page.getByRole("button", { name: /sign in to portal/i }).click()
  await expect(page).toHaveURL(/\/dashboard/)
}

test.describe.serial("MOOE Disclosure System — End-to-End Automated Verification", () => {
  let createdAllocationId = ""

  test.beforeAll(async () => {
    await cleanupTestYearData()
    await ensureActiveSignatories()
  })

  test.afterAll(async () => {
    await cleanupTestYearData()
    await prisma.$disconnect()
  })

  test("1. Security: redirects unauthenticated visitors from protected routes", async ({
    page,
  }) => {
    await page.context().clearCookies()

    for (const route of ["/dashboard", "/dashboard/expenses", "/dashboard/audit"]) {
      await page.goto(route)
      await expect(page).toHaveURL(/\/login/)
    }
  })

  test("2. RBAC: blocks Disbursing Officer from Principal-only administrative routes", async ({
    page,
  }) => {
    await loginAs(page, "disbursing@school.edu.ph", "disbursing123")

    const restrictedRoutes = [
      "/dashboard/approvals",
      "/dashboard/users",
      "/dashboard/audit",
      "/dashboard/settings",
    ]

    for (const route of restrictedRoutes) {
      await page.goto(route)
      await expect(page).toHaveURL(/\/dashboard$/)
    }
  })

  test("3. AIP Workflow: encodes duplicate-category lines and approves FY 2099 plan", async ({
    page,
  }) => {
    await loginAs(page, "disbursing@school.edu.ph", "disbursing123")
    await page.goto(`/dashboard/aip?year=${TEST_YEAR}`)

    // Add first UTILITIES line (Electricity)
    await page.locator('select[name="category"]').selectOption("UTILITIES")
    await page.locator('input[name="description"]').fill("Electricity")
    await page.locator('input[name="remarks"]').fill("Meralco")
    await page.locator('input[name="plannedAmount"]').fill("10000")
    await page.getByRole("button", { name: /save budget/i }).click()
    await expect(page.getByText("Electricity")).toBeVisible()

    // Add second UTILITIES line (Water) to verify duplicate-category separation
    await page.locator('select[name="category"]').selectOption("UTILITIES")
    await page.locator('input[name="description"]').fill("Water")
    await page.locator('input[name="remarks"]').fill("Maynilad")
    await page.locator('input[name="plannedAmount"]').fill("5000")
    await page.getByRole("button", { name: /save budget/i }).click()
    await expect(page.getByText("Water")).toBeVisible()

    // Disbursing Officer should not see the Principal approval button
    await expect(page.getByRole("button", { name: /approve aip\/app/i })).toHaveCount(0)

    // Principal approves and locks the AIP plan
    await loginAs(page, "admin@school.edu.ph", "admin123")
    await page.goto(`/dashboard/aip?year=${TEST_YEAR}`)
    page.once("dialog", (dialog) => dialog.accept())
    await page.getByRole("button", { name: /approve aip\/app/i }).click()
    await expect(page.getByText(/status:\s*approved/i)).toBeVisible()
  })

  test("4. Hybrid Budget Enforcement: validates monthly hard block, per-line isolation, and submit block", async ({
    page,
  }) => {
    await loginAs(page, "disbursing@school.edu.ph", "disbursing123")
    await page.goto(`/dashboard/expenses?year=${TEST_YEAR}`)

    // Initialize January 2099 monthly draft
    await page.getByRole("button", { name: /\+ new draft/i }).click()
    await page.locator("#modalMonth").selectOption("1")
    await page.locator("#modalAmount").fill("50000")
    await page.locator('input[name="dvNumber"]').fill("DV-2099-001")
    await page.getByRole("button", { name: /initialize draft/i }).click()

    await expect(page).toHaveURL(/\/dashboard\/expenses\/[^/]+$/)
    createdAllocationId = page.url().split("/").pop() || ""
    expect(createdAllocationId).toBeTruthy()

    // Check Monthly Cash Hard Block (60,000 > 50,000 allocation)
    await page.locator("#expenseDate").fill(TEST_DATE)
    await page
      .locator("#expenseCategory")
      .selectOption({ label: "UTILITIES — Electricity (Meralco)" })
    await page.locator("#expenseDesc").fill("E2E Meralco Bill")
    await page.locator("#expenseAmount").fill("60000")
    await expect(page.getByText(/exceeds available monthly cash/i)).toBeVisible()
    await expect(page.getByRole("button", { name: /\+ add expense/i })).toBeDisabled()

    // Check Hybrid AIP Soft Warning (12,000 fits 50,000 cash, exceeds 10,000 Electricity AIP line)
    await page.locator("#expenseAmount").fill("12000")
    await expect(page.getByText(/aip line over-budget warning/i)).toBeVisible()
    await page.getByRole("button", { name: /\+ add expense/i }).click()

    // Verify saved in DRAFT with Exceeds AIP Line badge and blocked submission
    await expect(page.getByText("E2E Meralco Bill")).toBeVisible()
    await expect(page.getByText(/exceeds aip line/i)).toBeVisible()
    await expect(page.getByText(/budget reallocation required before submission/i)).toBeVisible()
    await expect(page.getByRole("button", { name: /submit to principal/i })).toBeDisabled()

    // Verify per-line isolation: Water (Maynilad) still has its full ₱5,000.00 remaining balance
    await page
      .locator("#expenseCategory")
      .selectOption({ label: "UTILITIES — Water (Maynilad)" })
    await expect(page.getByText("₱5,000.00").first()).toBeVisible()

    // Edit Electricity expense down to ₱8,000.00 (+ ₱400.00 tax) to clear the over-budget block
    await page.locator('button[title="Edit Expense"]').first().click()
    await page.locator("#expenseAmount").fill("8000")
    await page.locator("#expenseTax").fill("400")
    await page.getByRole("button", { name: /update expense/i }).click()

    await expect(page.getByText(/budget reallocation required before submission/i)).toHaveCount(0)
    await expect(page.getByRole("button", { name: /submit to principal/i })).toBeEnabled()

    // Submit report to Principal
    await page.getByRole("button", { name: /submit to principal/i }).click()
    await expect(page.getByText(/status:\s*pending/i)).toBeVisible()
    await expect(page.getByText(/submitted and is locked for editing/i)).toBeVisible()
  })

  test("5. Principal Approval & Appendix 44: verifies BIR tax sync, OIC rendering, and approval", async ({
    page,
  }) => {
    await loginAs(page, "admin@school.edu.ph", "admin123")

    // Verify Appendix 44 print-view includes synced BIR deduction and expense particulars
    await page.goto(`/dashboard/expenses/${createdAllocationId}/print-view`)
    await expect(page.getByText("Appendix 44", { exact: true })).toBeVisible()
    await expect(page.getByText(/JANUARY 2099/i)).toBeVisible()
    await expect(page.getByText("DUE TO B.I.R.")).toBeVisible()
    await expect(page.getByText("400.00", { exact: true })).toBeVisible()
    await expect(page.getByText(/7,600\.00/).first()).toBeVisible()

    // Approve the January 2099 report from the Approval Inbox
    await page.goto("/dashboard/approvals")
    const reportCard = page
      .locator("div.bg-white.p-5.rounded-lg")
      .filter({ hasText: `January ${TEST_YEAR}` })
      .first()
    await expect(reportCard).toBeVisible()
    await reportCard.getByRole("button", { name: /^approve$/i }).click()
    await expect(reportCard).toHaveCount(0)
  })

  test("6. Public Transparency Board: verifies published report, search, filters, and CDR view", async ({
    page,
  }) => {
    await page.context().clearCookies()
    await page.goto(`/?year=${TEST_YEAR}`)

    await expect(page.getByText(/Digital MOOE Transparency Board/i)).toBeVisible()
    await expect(page.getByText(`January ${TEST_YEAR}`)).toBeVisible()

    // Quarter filter check (Q2 hides January; Q1 shows it)
    await page.getByLabel("Filter by quarter").selectOption("Q2")
    await expect(page.getByText(`January ${TEST_YEAR}`)).toHaveCount(0)

    await page.getByLabel("Filter by quarter").selectOption("Q1")
    await expect(page.getByText(`January ${TEST_YEAR}`)).toBeVisible()

    // Search filter check
    await page.getByLabel("Search liquidation reports").fill("E2E Meralco")
    await expect(page.getByText(`January ${TEST_YEAR}`)).toBeVisible()

    // Open Cash Disbursement Register (CDR) details
    await page.getByRole("link", { name: /view cdr details/i }).first().click()
    await expect(page).toHaveURL(/\/transparency\//)
    await expect(
      page.getByRole("heading", { name: /Cash Disbursement Register \(CDR\)/i }).first()
    ).toBeVisible()
    await expect(page.getByText("E2E Meralco Bill")).toBeVisible()
    await expect(page.getByText("₱400.00", { exact: true })).toBeVisible()
  })
})