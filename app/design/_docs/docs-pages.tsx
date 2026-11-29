"use client"

import { Bento, Card, CodeBlock, CodeChip, EmptyState, KeyValueList, ListRow, PageHeader, Tag } from "@/components/kit"
import { PART_GROUPS, partMatches, partsIn } from "@/lib/design-site/catalog"
import { HOME_LEAD, HOME_RULES } from "@/lib/design-site/home"

import "../_kit/kit-page.css"
import { useDesignBase } from "../design-href"
import { usePartSearch } from "../part-search"
import { Prose } from "./prose"

// The pages of the design docs (29 Nov 2026): the start page, a rule's page
// and the frame of a part's page. Each is one small page, as the docs give
// them to an AI (lib/design-site/docs.ts), drawn with the kit's own parts.
// The pages are static; the links take the browser's own base
// (design-href.ts).

const COPY = { copiedMessage: "Copied", copyFailedMessage: "Couldn’t copy. Press the copy button again." }
const COPY_BLOCK = { copiedMessage: "Copied", copyFailedMessage: "Couldn’t copy. The text is selected: press Ctrl+C." }

/** Where a docs path opens for a person: a rule's or a part's page; the tokens are on the Colour part. */
const pageOf = (path: string) => (path === "tokens" ? "parts/colour" : path)

/** The path an AI opens for the page on screen, in a chip with a copy button. */
function AiPath({ path }: { path: string }) {
  return <CodeChip code={path} prefix="The path for an AI" copyValue={path} copyLabel="Copy path" {...COPY} />
}

/** The start page: the rules for every screen, then every part by group. The top bar's search narrows the parts. */
export function StartPage() {
  const base = useDesignBase()
  const query = usePartSearch()
  const searching = query.trim() !== ""
  const groups = PART_GROUPS.map((group) => ({ group, parts: partsIn(group).filter((part) => partMatches(part, query)) })).filter((g) => g.parts.length > 0)
  return (
    <>
      <PageHeader title="Design system" subtitle={HOME_LEAD} />
      {!searching && (
        <Card id="rules" title="Rules" caption="These rules apply to each screen. Open a rule to read all of it." className="kp-part">
          {HOME_RULES.map((rule, i) => (
            <ListRow key={rule.text} inset leading={<Tag tone="line">{i + 1}</Tag>} title={rule.text} href={rule.path ? `${base}/${pageOf(rule.path)}` : undefined} />
          ))}
        </Card>
      )}
      <Bento columns={3} className="kp-part">
        {groups.map(({ group, parts }) => (
          <Card key={group} title={group} caption={parts.length === 1 ? "1 part" : `${parts.length} parts`}>
            {parts.map((part) => (
              <ListRow key={part.id} inset title={part.title} caption={searching ? part.summary : undefined} href={`${base}/parts/${part.id}`} />
            ))}
          </Card>
        ))}
      </Bento>
      {groups.length === 0 && (
        <Card className="kp-part">
          <EmptyState illustration="search" title="No part matches" hint="Clear the search to see every part." />
        </Card>
      )}
    </>
  )
}

export type PartPageFacts = {
  id: string
  title: string
  summary: string
  group: string
  imports: string[]
  sources: string[]
  rules: { path: string; heading: string }[]
}

/** What a part's page says around its live example: how to import it, where its code is, and its rules. */
export function PartFrame({ part, children }: { part: PartPageFacts; children: React.ReactNode }) {
  const base = useDesignBase()
  const code = part.imports.join("\n")
  return (
    <>
      <PageHeader title={part.title} subtitle={part.summary} trail={[{ label: "Design system", href: base || "/" }]} />
      {children}
      <Bento columns={2} className="kp-ds kp-part">
        <Card id="use" title="Use it" caption="Import the part. Do not draw it again.">
          {code && (
            <CodeBlock copyValue={code} copyLabel="Copy import" {...COPY_BLOCK}>
              {code}
            </CodeBlock>
          )}
          <KeyValueList
            items={[
              { key: "Group", value: part.group },
              { key: "Code", value: part.sources.join("; ") },
            ]}
          />
          <div className="kp-rowx">
            <AiPath path={`parts/${part.id}`} />
          </div>
        </Card>
        {part.rules.length > 0 && (
          <Card id="part-rules" title="Rules" caption="The rules for this part, from DESIGN.md.">
            <div>
              {part.rules.map((rule) => (
                <ListRow key={rule.path} inset title={rule.heading} href={`${base}/${rule.path}`} />
              ))}
            </div>
          </Card>
        )}
      </Bento>
    </>
  )
}

export type RulePageFacts = {
  /** "rules/components/buttons"; "rules" is the list of every section. */
  path: string
  heading: string
  body: string
  /** The section above a sub-section. */
  parent?: { path: string; heading: string }
  children: { path: string; heading: string }[]
}

/** One section of the rules: its text, then its sub-sections as links. */
export function RulePage({ rule }: { rule: RulePageFacts }) {
  const base = useDesignBase()
  const top = rule.path === "rules"
  const trail = [
    { label: "Design system", href: base || "/" },
    ...(top ? [] : [{ label: "Rules", href: `${base}/rules` }]),
    ...(rule.parent ? [{ label: rule.parent.heading, href: `${base}/${rule.parent.path}` }] : []),
  ]
  return (
    <>
      <PageHeader title={rule.heading} subtitle={top ? "The design rules, from DESIGN.md. Open one section." : undefined} trail={trail} />
      <Bento columns={2} className="kp-ds kp-part">
        {rule.body && (
          <Card data-bento="full">
            <Prose text={rule.body} label={rule.heading} />
          </Card>
        )}
        {rule.children.length > 0 && (
          <Card id="sections" title={top ? "Sections" : "In this section"} data-bento="full">
            <div>
              {rule.children.map((child) => (
                <ListRow key={child.path} inset title={child.heading} href={`${base}/${child.path}`} />
              ))}
            </div>
          </Card>
        )}
      </Bento>
      <div className="kp-rowx kp-part">
        <AiPath path={rule.path} />
      </div>
    </>
  )
}
