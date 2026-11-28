"use client"

import { useRouter } from "next/navigation"

import { Select, type SelectOption } from "@/components/kit"

/** The admission year at the top right of "Where your families are": picking one shows that year's numbers. */
export function HomeYearChip({
  label,
  year,
  options,
  hrefs,
}: {
  label: string
  year: number
  options: SelectOption[]
  hrefs: Record<string, string>
}) {
  const router = useRouter()
  return (
    <Select
      size="chip"
      aria-label={label}
      placeholder={label}
      options={options}
      value={String(year)}
      onValueChange={(next) => {
        const href = hrefs[next]
        if (href) router.push(href, { scroll: false })
      }}
    />
  )
}
