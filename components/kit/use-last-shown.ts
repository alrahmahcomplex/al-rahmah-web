"use client"

import { useState } from "react"

/**
 * The value now, or the last one shown while it is null (kit inventory #508,
 * step 4): a side sheet keeps its row while it slides out.
 */
export function useLastShown<T>(value: T | null): T | null {
  const [last, setLast] = useState<T | null>(value)
  if (value && value !== last) setLast(value)
  return value ?? last
}
