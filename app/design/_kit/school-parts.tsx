"use client"

import { useState } from "react"

import { useDesignBase } from "@/app/design/design-href"
import { AccessRequestCard, Card, NoAccess, OtherSchoolCard, PageError, SiblingRows, toast, type AccessRequestState } from "@/components/kit"

// The school split's parts (#614, prototype Vz38RcCw1TviygruTuRoVz v6),
// built in components/kit and shown here before the staff app uses them
// (DESIGN.md, The Kit First Rule). Fixture data only.

export function NoAccessCard() {
  const [request, setRequest] = useState<AccessRequestState>({ state: "ask", to: "IDRISA MOHAMED" })
  const base = useDesignBase()
  return (
    <Card stack id="no-access" title="No access">
      <NoAccess thing="applicants" request={request} onRequest={() => setRequest({ state: "sent", to: "IDRISA MOHAMED" })} />
      <NoAccess thing="applicants" request={{ state: "ask", to: "IDRISA MOHAMED" }} sending />
      <NoAccess thing="applicants" request={{ state: "sent", to: "IDRISA MOHAMED" }} />
      <NoAccess thing="this family" request={{ state: "declined", by: "IDRISA MOHAMED", on: "2 Dec" }} />
      <p className="kit-spec">
        For a page or data a role can’t see. The Empty state with the <code>locked</code> picture; the line says who gets the request. One orange Request access,
        reading Sending… while it is sent; once sent, a ghost Request sent that can’t be pressed; after a decline, Request again. The page keeps its title and loses its count, actions, search and
        filters.
      </p>
      <NoAccess thing="the audit log" ask="Your role doesn’t include it. Ask an Admissions Manager if you need it." home={base} />
      <p className="kit-spec">
        A page a role can’t open at all has no request to send: the line says who to ask, and a ghost Back to Home takes the button’s place. Used on every staff page
        a role can’t open, from one file (<code>app/staff/forbidden.tsx</code>).
      </p>
    </Card>
  )
}

export function PageErrorCard() {
  const base = useDesignBase()
  return (
    <Card stack id="page-error" title="Page error">
      <PageError
        level={2}
        title="This page could not be shown"
        text="Something went wrong while loading it. Try again; if it keeps happening, tell the Super Admin the reference below."
        digest="3141592653"
        retry={() => toast("Trying again.")}
        backHref={base}
        backLabel="Back to the staff area"
      />
      <p className="kit-spec">
        A page that failed to render: its title and what to do, then Try again and a ghost way back, 10px apart, and the server&apos;s reference in 12.5px
        monospace Slate Quiet, 14px below. The error&apos;s own message is never shown. The staff side&apos;s error page (
        <code>app/staff/error.tsx</code>). <code>ErrorReference</code> is the reference line alone, under the public error page&apos;s Try again.
      </p>
    </Card>
  )
}

export function OtherSchoolCardCard() {
  return (
    <Card stack id="other-school-card" title="Student in the other school">
      <OtherSchoolCard name="IDRISA YUSUF SAIDI" studentClass="STD 3" school="primary" headingId="kp-oth-idrisa" level={3} />
      <p className="kit-spec">
        A Family page card for a child in a school you can’t see, below your own students. Name · class on one line, no “Class” label. Lavender Chrome, a dashed
        edge, no shadow.
      </p>
    </Card>
  )
}

export function SiblingRowsCard() {
  return (
    <Card stack id="sibling-rows" title="Sibling group rows">
      <SiblingRows
        rows={[
          { key: "rahim", name: "RAHIM YUSUF SAIDI", studentClass: "FORM 2", status: "Enrolled", fee: { text: "Full fee", tone: "line" }, href: "#sibling-rows" },
          {
            key: "zuhura",
            name: "ZUHURA YUSUF SAIDI",
            studentClass: "STD 5",
            status: "Enrolled",
            fee: { text: "Sibling 10%", tone: "ok" },
            href: "#sibling-rows",
            note: (
              <>
                <b>Granted: fee edit needed.</b> Granted after enrolment, so the fee has not changed. Staff who record payments can apply the 10%.
              </>
            ),
          },
          { key: "halima", name: "HALIMA YUSUF SAIDI", studentClass: "STD 7", status: "Interviewed", fee: { text: "Sibling 10%", tone: "ok" }, here: true },
          { key: "idrisa", name: "IDRISA YUSUF SAIDI", studentClass: "STD 3", otherSchool: "primary" },
        ]}
      />
      <p className="kit-spec">
        One line a child: name · class · status Tag, the fee Tag on the right; the child whose record this is on Lavender Chrome. A child in the other school
        shows name and class only. A prompt to act on a child, such as Granted: fee edit needed, sits under its line in dark orange. The fee rule once, at the foot.
      </p>
    </Card>
  )
}

export function AccessRequestCardCard() {
  const [added, setAdded] = useState(false)
  return (
    <Card stack id="access-request" title="Access request">
      <AccessRequestCard
        name="ZAINABU MSHAMU"
        from="Applicants"
        when="today 09:14"
        permissions={added ? [] : [{ id: "school.primary", label: "Access primary school data" }]}
        onAdd={() => setAdded(true)}
        onDecline={() => setAdded(false)}
      />
      <AccessRequestCard name="HALIMA SEFU" from="Home" when="2 Dec 16:40" permissions={[{ id: "reports.view", label: "View reports" }]} declining />
      <p className="kit-spec">
        At the top of the asker’s role on Staff and roles, for the people who manage that role. One Add for each missing permission you can give; Add selects it
        below, and nothing changes until Save changes. While a decline is sent, Decline reads Declining… and the buttons wait.
      </p>
    </Card>
  )
}
