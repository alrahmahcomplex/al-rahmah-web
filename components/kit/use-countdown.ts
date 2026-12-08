"use client"

import { useEffect, useState } from "react"

/**
 * Whole seconds left of `seconds` counted from `from` (a Date.now() time),
 * ticking each second (kit inventory #508, step 4). For "Send again in 0:42".
 */
export function useCountdown(from: number, seconds: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return Math.min(seconds, Math.max(0, Math.ceil((from + seconds * 1000 - now) / 1000)))
}
