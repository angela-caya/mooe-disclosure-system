export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string }

export function formatActionError(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): ActionResult<never> {
  console.error("[ServerAction Error]:", error)

  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code)

    switch (code) {
      case "P2002":
        return { ok: false, error: "A duplicate record already exists." }
      case "P2003":
        return {
          ok: false,
          error: "This record is linked to existing data and cannot be modified or deleted.",
        }
      case "P2025":
        return { ok: false, error: "Record not found. It may have already been deleted." }
      case "P2028":
        return {
          ok: false,
          error: "The database took too long to respond. Please try again.",
        }
      case "P1001":
        return {
          ok: false,
          error: "Unable to connect to the database. Please check your internet connection.",
        }
    }
  }

  if (error instanceof Error && error.message) {
    return { ok: false, error: error.message }
  }

  return { ok: false, error: fallback }
}