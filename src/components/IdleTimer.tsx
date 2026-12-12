"use client"

import { useEffect } from "react"
import { signOut } from "next-auth/react"
import toast from "react-hot-toast"

/**
 * Monitors user activity and signs out automatically after the configured idle timeout.
 */
export default function IdleTimer({ timeoutMinutes = 25 }: { timeoutMinutes?: number }) {
  useEffect(() => {
    let timeoutId: NodeJS.Timeout

    const handleLogout = async () => {
      toast.error("Session expired due to inactivity. Signing out...")
      setTimeout(() => {
        signOut({ callbackUrl: "/login" })
      }, 1500)
    }

    const resetTimer = () => {
      if (timeoutId) clearTimeout(timeoutId)
      timeoutId = setTimeout(handleLogout, timeoutMinutes * 60 * 1000)
    }

    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart"]

    events.forEach((event) => window.addEventListener(event, resetTimer))
    resetTimer()

    return () => {
      if (timeoutId) clearTimeout(timeoutId)
      events.forEach((event) => window.removeEventListener(event, resetTimer))
    }
  }, [timeoutMinutes])

  return null
}