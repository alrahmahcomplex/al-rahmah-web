"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button, DateField, Field, FilterBar, FilterBarActions, FilterField, RoundButton, Select } from "@/components/kit"
import { AUDIT_AREAS, SYSTEM_ACTORS, auditHref, type AuditActor, type AuditFilters } from "@/lib/services/system-audit"

// The five filters of /staff/audit in one row outside the table card (#504):
// From, To, Who, Area, Record, with Apply and the reset RoundButton at the end.
// Preserves GET form submission and URL params (auditFilters/auditHref).
export function AuditFiltersForm({ filters, actors }: { filters: AuditFilters; actors: readonly AuditActor[] }) {
  const router = useRouter()
  const filtersKey = auditHref(filters, 1)
  const [seenKey, setSeenKey] = useState(filtersKey)
  const [cleared, setCleared] = useState(false)
  const [resetNonce, setResetNonce] = useState(0)

  if (seenKey !== filtersKey) {
    setSeenKey(filtersKey)
    setCleared(false)
  }

  const shown = cleared ? {} : filters
  const fieldsKey = `${filtersKey}:${resetNonce}`

  function handleClear() {
    setCleared(true)
    setResetNonce((n) => n + 1)
    if (filtersKey !== "/staff/audit") router.push("/staff/audit")
  }

  return (
    <FilterBar method="get" action="/staff/audit" aria-label="Filter the audit">
      <div key={fieldsKey} className="contents">
        <FilterField size="date">
          <DateField id="audit-from" label="From" name="from" defaultValue={shown.from ?? ""} />
        </FilterField>
        <FilterField size="date">
          <DateField id="audit-to" label="To" name="to" defaultValue={shown.to ?? ""} />
        </FilterField>
        <FilterField size="narrow">
          <Select
            id="audit-actor"
            name="actor"
            prefix="Who"
            aria-label="Who"
            defaultValue={shown.actor ?? ""}
            options={[
              { value: "", label: "Anyone" },
              ...SYSTEM_ACTORS.map((actor) => ({ value: actor.value, label: actor.label })),
              ...actors.map((actor) => ({ value: actor.id, label: actor.name })),
            ]}
          />
        </FilterField>
        <FilterField size="medium">
          <Select
            id="audit-area"
            name="area"
            prefix="Area"
            aria-label="Area"
            defaultValue={shown.area ?? ""}
            options={[{ value: "", label: "Everything" }, ...AUDIT_AREAS.map((area) => ({ value: area.value, label: area.label }))]}
          />
        </FilterField>
        <FilterField size="wide">
          <Field
            id="audit-record"
            name="record"
            aria-label="Record"
            size="compact"
            alignStart
            placeholder="Admission Number or record id"
            defaultValue={shown.record ?? ""}
          />
        </FilterField>
      </div>
      <FilterBarActions>
        <Button type="submit">Apply</Button>
        <RoundButton icon="reset" label="Clear filters" onClick={handleClear} />
      </FilterBarActions>
    </FilterBar>
  )
}
