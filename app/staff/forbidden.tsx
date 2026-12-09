import { Card, NoAccess, PageHeader } from "@/components/kit"

// Shown inside the staff layout when someone's role does not include the
// permission a page needs. A staff page returns it rather than calling
// forbidden(), which fails its streamed loading boundary (#441). The page
// keeps its title; the kit No access says what is locked and who to ask, with
// no request to send (#508 step 2).
export default function StaffForbidden({ title = "No access", thing = "this page" }: { title?: string; thing?: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Card>
        <NoAccess thing={thing} ask="Your role doesn’t include it. Ask an Admissions Manager if you need it." home="/staff" />
      </Card>
    </>
  )
}
