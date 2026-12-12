import "dotenv/config"
import { AIPPlanStatus, ExpenseCategory, PrismaClient } from "@prisma/client"
import { PrismaNeon } from "@prisma/adapter-neon"

const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error("DATABASE_URL is missing from your environment.")
}

const adapter = new PrismaNeon({ connectionString })
const prisma = new PrismaClient({
  adapter,
  transactionOptions: {
    maxWait: 10_000,
    timeout: 20_000,
  },
})

interface SeedBudgetLine {
  category: ExpenseCategory
  description: string
  remarks: string
  plannedAmount: number
}

const REALISTIC_SHS_AIP_LINES: SeedBudgetLine[] = [
  {
    category: ExpenseCategory.UTILITIES,
    description: "Electricity (Meralco)",
    remarks: "26 AC rooms/halls net of solar offset (~60k-70k/mo)",
    plannedAmount: 780_000,
  },
  {
    category: ExpenseCategory.UTILITIES,
    description: "Water Supply",
    remarks: "1,300 learners, 6 outdoor & 4 non-teaching restrooms",
    plannedAmount: 108_000,
  },
  {
    category: ExpenseCategory.UTILITIES,
    description: "Internet & Telecommunications",
    remarks: "Fiber lines for admin, 3 faculty rooms, registrar & 2 labs",
    plannedAmount: 96_000,
  },
  {
    category: ExpenseCategory.SUPPLIES,
    description: "Office & Instructional Supplies",
    remarks: "Bond paper, inks & forms for 13 classrooms & 7 offices",
    plannedAmount: 240_000,
  },
  {
    category: ExpenseCategory.SUPPLIES,
    description: "Janitorial & Sanitation Supplies",
    remarks: "Disinfectants & toiletries for 10 restrooms, 2 bldgs & court",
    plannedAmount: 96_000,
  },
  {
    category: ExpenseCategory.SUPPLIES,
    description: "Laboratory & Technical Consumables",
    remarks: "Instructional materials for 3rd & 4th floor laboratories",
    plannedAmount: 84_000,
  },
  {
    category: ExpenseCategory.SUPPLIES,
    description: "Clinic & DRRM Medical Supplies",
    remarks: "First aid kits & emergency supplies for 1,300 learners",
    plannedAmount: 24_000,
  },
  {
    category: ExpenseCategory.MINOR_REPAIRS,
    description: "Air Conditioning Maintenance",
    remarks: "Bi-annual cleaning & minor repairs for 26 AC units",
    plannedAmount: 120_000,
  },
  {
    category: ExpenseCategory.MINOR_REPAIRS,
    description: "Building, Plumbing & Electrical Repairs",
    remarks: "10 restrooms plumbing, lighting, court & 4 conference halls",
    plannedAmount: 108_000,
  },
  {
    category: ExpenseCategory.MINOR_REPAIRS,
    description: "ICT, Laboratory & Solar System Upkeep",
    remarks: "Lab PCs, printers, projectors & solar inverter checkups",
    plannedAmount: 48_000,
  },
  {
    category: ExpenseCategory.TRAINING,
    description: "Faculty INSET, LAC & Staff Seminars",
    remarks: "4 conference halls trainings, GAD & DRRM workshops",
    plannedAmount: 72_000,
  },
  {
    category: ExpenseCategory.TRAINING,
    description: "Student Leadership & Competitions",
    remarks: "Division/regional contests, research, sports & SSLG",
    plannedAmount: 48_000,
  },
  {
    category: ExpenseCategory.TRAVEL,
    description: "Official Local Travel & Liquidations",
    remarks: "SDO Biñan conferences, COA filings & Division submissions",
    plannedAmount: 36_000,
  },
  {
    category: ExpenseCategory.OTHERS,
    description: "Security & Utility Services (6 Personnel)",
    remarks: "24/7 shifting guards & utility staff MOOE JO share",
    plannedAmount: 720_000,
  },
  {
    category: ExpenseCategory.OTHERS,
    description: "Graduation & School Ceremonies",
    remarks: "SHS graduation, diplomas, stage & 2nd floor court setup",
    plannedAmount: 48_000,
  },
  {
    category: ExpenseCategory.OTHERS,
    description: "Fidelity Bond & Bank Charges",
    remarks: "Mandatory BTr bond for Principal & Disbursing Officer",
    plannedAmount: 12_000,
  },
]

/**
 * Seeds a realistic Senior High School Annual Implementation Plan and its 12-month baseline lines.
 */
async function main() {
  const yearArg = process.argv.find((arg) => /^\d{4}$/.test(arg))
  const targetYear = yearArg ? parseInt(yearArg, 10) : new Date().getFullYear()
  const shouldApprove = process.argv.includes("--approved")
  const forceReset = process.argv.includes("--reset")

  console.log(`Seeding realistic SHS AIP for Fiscal Year ${targetYear}...`)

  const existingPlan = await prisma.aIPPlan.findUnique({
    where: { year: targetYear },
    include: { budgetLines: true },
  })

  if (existingPlan && existingPlan.budgetLines.length > 0 && !forceReset) {
    console.log(
      `FY ${targetYear} AIP already has ${existingPlan.budgetLines.length} budget lines. Re-run with --reset to replace them.`
    )
    return
  }

  const plan = await prisma.aIPPlan.upsert({
    where: { year: targetYear },
    update: {
      status: shouldApprove ? AIPPlanStatus.APPROVED : AIPPlanStatus.DRAFT,
      approvedAt: shouldApprove ? new Date() : null,
    },
    create: {
      year: targetYear,
      status: shouldApprove ? AIPPlanStatus.APPROVED : AIPPlanStatus.DRAFT,
      approvedAt: shouldApprove ? new Date() : null,
    },
  })

  if (existingPlan && forceReset) {
    await prisma.budgetAdjustment.deleteMany({
      where: {
        OR: [
          { sourceLine: { year: targetYear } },
          { destinationLine: { year: targetYear } },
        ],
      },
    })
    await prisma.aIPBudgetLine.deleteMany({
      where: { aipPlanId: plan.id },
    })
  }

  const monthlyRows: {
    aipBudgetLineId: string
    month: number
    year: number
    plannedAmount: number
  }[] = []

  for (const item of REALISTIC_SHS_AIP_LINES) {
    const createdLine = await prisma.aIPBudgetLine.create({
      data: {
        aipPlanId: plan.id,
        category: item.category,
        description: item.description,
        remarks: item.remarks,
        plannedAmount: item.plannedAmount,
      },
    })

    const monthlyShare = item.plannedAmount / 12
    for (let month = 1; month <= 12; month++) {
      monthlyRows.push({
        aipBudgetLineId: createdLine.id,
        month,
        year: targetYear,
        plannedAmount: monthlyShare,
      })
    }
  }

  await prisma.monthlyBudgetLine.createMany({
    data: monthlyRows,
  })

  const totalBudget = REALISTIC_SHS_AIP_LINES.reduce(
    (sum, item) => sum + item.plannedAmount,
    0
  )

  console.log("---------------------------------------------------------")
  console.log(`AIP FY ${targetYear} seeded successfully!`)
  console.log(`Status          : ${plan.status}`)
  console.log(`Budget Lines    : ${REALISTIC_SHS_AIP_LINES.length}`)
  console.log(`Monthly Rows    : ${monthlyRows.length}`)
  console.log(`Annual Budget   : ₱${totalBudget.toLocaleString("en-PH", { minimumFractionDigits: 2 })}`)
  console.log(`Monthly Average : ₱${(totalBudget / 12).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`)
  console.log("---------------------------------------------------------")
}

main()
  .catch((error) => {
    console.error("AIP seeding failed:", error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })