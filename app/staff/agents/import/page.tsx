import type { Metadata } from "next"

import { Card, ListRow, PageHeader, PageStack, pageTitle } from "@/components/kit"
import { tanzaniaTime } from "@/lib/school-calendar"
import { listAgentImports } from "@/lib/services/agent-import"
import { createClient } from "@/utils/supabase/server"

import StaffForbidden from "../../forbidden"
import { requireStaff } from "../../session"
import { AgentImport } from "./agent-import"
import "../agents.css"

export const metadata: Metadata = {
  title: pageTitle("Import agents"),
}

// The Manager's agent import (#190): template, upload, check, confirm and
// the refused rows. Earlier imports link to the agents each created.
export default async function AgentImportPage() {
  const staff = await requireStaff()
  if (!staff.permissions.includes("agents.approve")) return <StaffForbidden title="Import agents" thing="importing agents" />
  const imports = await listAgentImports(await createClient(), 10)

  return (
    <PageStack>
      <PageHeader
        title="Import agents"
        trail={[{ label: "Marketing Agents", href: "/staff/agents" }]}
        subtitle="Add existing agents from a spreadsheet, keeping their codes. Imported agents start Approved. The import sends no email."
      />

      <AgentImport />

      {imports.ok && imports.data.length > 0 && (
        <Card title="Earlier imports">
          <div>
            {imports.data.map((batch) => (
              <ListRow
                key={batch.id}
                href={`/staff/agents?import=${batch.id}`}
                icon="upload"
                title={batch.fileName}
                caption={
                  <>
                    <time dateTime={batch.importedAt}>{tanzaniaTime(batch.importedAt)}</time>
                    {batch.importedBy ? ` by ${batch.importedBy}` : ""}: {batch.createdCount} created,{" "}
                    {batch.updatedCount === 1 ? "1 email" : `${batch.updatedCount} emails`} added, {batch.skippedCount} skipped
                  </>
                }
              />
            ))}
          </div>
        </Card>
      )}
    </PageStack>
  )
}
