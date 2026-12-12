import { PrismaClient } from "@prisma/client"
import { PrismaNeon } from "@prisma/adapter-neon"

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient
}

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured")
  }

  const adapter = new PrismaNeon({ connectionString })

  return new PrismaClient({
    adapter,
    transactionOptions: {
      maxWait: 10_000, // default ay 2_000 ms (2s) -> gawing 10s para sa Neon cold start / latency
      timeout: 20_000, // default ay 5_000 ms (5s) -> gawing 20s para sa multi-query transactions
    },
  })
}

const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma
}

export default prisma
