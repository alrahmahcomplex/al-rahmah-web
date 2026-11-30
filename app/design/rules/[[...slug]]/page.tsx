import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ruleSections, ruleTree } from "@/lib/design-site/docs"

import { RulePage, type RulePageFacts } from "../../_docs/docs-pages"

// The rules as pages (the design docs, 29 Nov 2026): /rules lists the rule
// sections (the files under design/ that DESIGN.md names), /rules/<section> and /rules/<section>/<sub> each show one. The
// same pages the docs give an AI at rules/... (lib/design-site/docs.ts).
// Static: one page per section, built with the app.

type Props = { params: Promise<{ slug?: string[] }> }

export const dynamicParams = false

export async function generateStaticParams() {
  return [{ slug: [] as string[] }, ...(await ruleSections()).map((section) => ({ slug: section.path.split("/").slice(1) }))]
}

async function ruleAt(slug: string[] | undefined): Promise<RulePageFacts | null> {
  const tree = await ruleTree()
  const link = (section: { path: string; heading: string }) => ({ path: section.path, heading: section.heading })
  if (!slug || slug.length === 0) return { path: "rules", heading: "Rules", body: "", children: tree.map(link) }
  const path = `rules/${slug.join("/")}`
  const parent = tree.find((section) => section.path === `rules/${slug[0]}`)
  const section = slug.length === 1 ? parent : parent?.children.find((child) => child.path === path)
  if (!section || !parent) return null
  return { path, heading: section.heading, body: section.body, parent: section === parent ? undefined : link(parent), children: section.children.map(link) }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const rule = await ruleAt((await params).slug)
  return { title: rule ? (rule.path === "rules" ? "Rules" : `${rule.heading} · Rules`) : undefined }
}

export default async function RulesPage({ params }: Props) {
  const rule = await ruleAt((await params).slug)
  if (!rule) notFound()
  return <RulePage rule={rule} />
}
