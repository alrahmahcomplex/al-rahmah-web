import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { PARTS } from "@/lib/design-site/catalog"
import { factsOf } from "@/lib/design-site/docs"

import { PartFrame } from "../../_docs/docs-pages"
import { PartDemo } from "../../_kit/kit-page"

// One part's page (the design docs, 29 Nov 2026): the part's card from the
// kit page, alone, with how to import it, where its code is and its rules.
// The same facts the docs give an AI at parts/<id> (lib/design-site/docs.ts).
// Static: one page per part of the catalogue, built with the app.

type Props = { params: Promise<{ id: string }> }

export const dynamicParams = false

export function generateStaticParams() {
  return PARTS.map((part) => ({ id: part.id }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  return { title: PARTS.find((part) => part.id === id)?.title }
}

export default async function PartPage({ params }: Props) {
  const { id } = await params
  const part = PARTS.find((one) => one.id === id)
  if (!part) notFound()
  const facts = await factsOf(part)
  return (
    <PartFrame
      part={{
        id: part.id,
        title: part.title,
        summary: part.summary,
        group: part.group,
        imports: facts.imports,
        sources: facts.sources,
        rules: facts.rules.map((rule) => ({ path: rule.path, heading: rule.heading })),
      }}
    >
      <PartDemo id={part.id} />
    </PartFrame>
  )
}
