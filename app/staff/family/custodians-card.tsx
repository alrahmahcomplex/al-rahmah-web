"use client"

import { useState } from "react"

import { Icon } from "@/components/icons"
import { Card, TextLink } from "@/components/kit"
import type { Relationship } from "@/lib/services/leads"
import { list } from "@/lib/sibling-sentences"

import { CustodianSheet, type CustodianView } from "./custodian-sheet"

// The Custodians card (#512, prototype v54): each custodian once, with the
// students on the page they are custodian of, their numbers and Change,
// then who brought the students on the visit.

export type CustodianCardData = Omit<CustodianView, "members" | "children"> & {
  // A current student's custodian may have no relationship yet (#581).
  members: { leadId: string; firstName: string; relationship: Relationship | null; relationshipDescription: string | null }[]
  // Null when it may not be changed here.
  children: CustodianView["children"] | null
}

const said = (m: { relationship: Relationship | null; relationshipDescription: string | null }) =>
  m.relationship === "Other" && m.relationshipDescription ? m.relationshipDescription : m.relationship

// Null when no student here has a relationship to say.
function relationshipLine(members: CustodianCardData["members"]): string | null {
  const each = members.map(said)
  if (each.every((r) => r === each[0])) return each[0] ?? null
  return members.flatMap((m) => (m.relationship ? [`${said(m)} of ${m.firstName}`] : [])).join(" · ")
}

// The sheet changes the relationship, so it needs one on every student.
const withRelationships = (members: CustodianCardData["members"]): CustodianView["members"] | null => {
  const known = members.flatMap((m) => (m.relationship ? [{ ...m, relationship: m.relationship }] : []))
  return known.length === members.length ? known : null
}

export function CustodiansCard({ custodians, broughtBy }: { custodians: CustodianCardData[]; broughtBy: string[] }) {
  const [editing, setEditing] = useState<string | null>(null)
  // Each Change mounts the sheet afresh, so it starts from the custodian as they are now.
  const [session, setSession] = useState(0)
  return (
    <Card title="Custodians" className="fam-side">
      {custodians.map((c) => {
        const line = relationshipLine(c.members)
        const members = withRelationships(c.members)
        const children = members && c.children
        return (
        <div key={c.contactId} className="fam-c">
          <div className="fam-c-t">
            <Icon name="user" size={16} />
            <b>{c.fullName}</b>
            {line && <span>· {line}</span>}
            {children && (
              <TextLink aria-label={`Change the custodian ${c.fullName}`} onClick={() => {
                  setSession((n) => n + 1)
                  setEditing(c.contactId)
                }}>
                Change
              </TextLink>
            )}
          </div>
          <small>Custodian of {list(c.members.map((m) => m.firstName), "and")}</small>
          <div className="fam-c-p kit-num">
            <Icon name="phone" size={16} />
            <span>
              {c.phone}
              {c.whatsapp ? ` · WhatsApp ${c.whatsapp}` : ""}
            </span>
          </div>
          {members && children && (
            <CustodianSheet
              key={session}
              custodian={{ ...c, members, children }}
              open={editing === c.contactId}
              onOpenChange={(open) => setEditing(open ? c.contactId : null)}
            />
          )}
        </div>
        )
      })}
      {broughtBy.length > 0 && (
        <div className="fam-c">
          <small>Brought on the visit by</small>
          {broughtBy.map((who) => (
            <b key={who}>{who}</b>
          ))}
        </div>
      )}
    </Card>
  )
}
