import { PageNotFound } from "./_new-shell/page-states"

// Shown inside the staff layout when a page or record is not there, such as a
// lead link with a wrong id: the not-found picture and Go back, or Home
// (#509). A staff page returns it rather than calling notFound(), which fails
// its streamed loading boundary (#437, #441).
export default function StaffNotFound() {
  return <PageNotFound />
}
