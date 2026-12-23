import type { CSSProperties, ReactNode, Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { Illustration } from "@/components/illustrations"
import { cn } from "@/lib/utils"

import "./kit.css"
import "./list-tools.css"

/**
 * Nothing to show (DESIGN.md, States): a line illustration at 150px, a title
 * saying why, a line saying how to get something back, and at most one
 * action, or the two text links that clear a search list (`clear`: Clear
 * the search, Clear filters). It stands where the list would be, inside the same card. `search`
 * when nothing matches, `done` when nothing is due, `inbox` when no request
 * waits, `oops` for a failure shown with Try again, `locked` for no access
 * (use NoAccess, which brings its words and button), `notfound` for a page
 * that does not exist. `heading` makes the title the page's h1 or an h2,
 * in the same look, when the state is all the page holds. `size="line"` is
 * the title alone as one 14px Slate Soft line, for a place too small for a
 * picture: the bell, a search's no match under its box.
 */
export function EmptyState({
  title,
  hint,
  action,
  clear,
  illustration = "search",
  heading,
  size,
  align,
  role,
  className,
}: {
  title: ReactNode
  hint?: ReactNode
  action?: ReactNode
  /** The text links that undo a list's search and filters, side by side and wrapping; a falsy entry draws nothing. In place of `action`, which wins when both are given. */
  clear?: ReactNode[]
  illustration?: "search" | "done" | "inbox" | "oops" | "locked" | "notfound"
  heading?: 1 | 2
  /** `line`: the title alone, one quiet line, no picture. */
  size?: "line"
  /** A `line` centred, such as the quiet line under a table ("2 more in a school you can't see"). */
  align?: "center"
  /** `status` for a line that changes while it shows, such as Loading… */
  role?: "status"
  className?: string
}) {
  if (size === "line")
    return (
      <p role={role} className={cn("kit-empty-line", className)} data-align={align}>
        {title}
      </p>
    )
  const clears = clear?.filter(Boolean) ?? []
  const Title = heading === 1 ? "h1" : heading === 2 ? "h2" : "b"
  return (
    <div className={cn("kit-empty", className)}>
      <Illustration name={illustration} size={150} />
      <Title className="kit-empty-title">{title}</Title>
      {hint && <p>{hint}</p>}
      {action && <div className="kit-empty-act">{action}</div>}
      {!action && clears.length > 0 && (
        <div className="kit-empty-act">
          <span className="kit-empty-clear">{clears}</span>
        </div>
      )}
    </div>
  )
}

/**
 * Waiting inside a task ("Finding the family…"): a moving line illustration at
 * 170px over one line, announced politely. `finding` while a record loads,
 * `sending` for longer work such as a batch.
 */
export function LoadingState({ label, illustration = "finding", className }: { label: ReactNode; illustration?: "finding" | "sending"; className?: string }) {
  return (
    <div role="status" className={cn("kit-loading", className)}>
      <Illustration name={illustration} size={170} />
      <p>{label}</p>
    </div>
  )
}

/**
 * Waiting for one part of a sheet or form ("Reading the record…"): a quiet
 * 14px line where the part will be, announced politely. LoadingState is for a
 * whole task.
 */
export function LoadingLine({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p role="status" className={cn("kit-loadline", className)}>
      {children}
    </p>
  )
}

/**
 * The finish mark (DESIGN.md, Finish): the live Admission form's 84px green
 * circle, which draws itself, then the tick, left to right. Give it to
 * `rainConfetti` and the confetti bursts from its centre once the tick ends.
 * Under reduced motion it is drawn at once. Decorative.
 */
export function FinishMark({ className, ref }: { className?: string; ref?: Ref<HTMLSpanElement> }) {
  return (
    <span ref={ref} className={cn("kit-mark", className)} aria-hidden="true">
      <svg viewBox="0 0 84 84" width="84" height="84" focusable="false">
        <circle cx="42" cy="42" r="40" />
        <path className="kit-mark-tick" d="M26 43l11 11 21-23" />
      </svg>
    </span>
  )
}

/**
 * An icon in a 64px Lavender Whisper disc, the icon 28px and indigo
 * (FinishedState's `mark`; the agent sign-up's steps, as the approved v58
 * drew them). `featured` turns its detail orange, as on a result that is not
 * a success. `step` puts it above a step's title, 4px closer to it than the
 * stack's own gap: the Discount code's self-confirm steps and the lock card.
 * Decorative: the title names the step.
 */
export function IconDisc({ name, featured, step, className, ref }: { name: IconName; featured?: boolean; step?: boolean; className?: string; ref?: Ref<HTMLSpanElement> }) {
  return (
    <span ref={ref} className={cn("kit-disc", className)} data-step={step ? "" : undefined} aria-hidden="true">
      <Icon name={name} size={24} featured={featured} />
    </span>
  )
}

/**
 * One result row. `action` sits at its right, such as a Copy text link;
 * `tag` sits 5px under the label, such as Check in's Registered for
 * interview.
 */
export type FinishedResult = { label: ReactNode; value: ReactNode; action?: ReactNode; tag?: ReactNode }

function ResultLabel({ result }: { result: FinishedResult }) {
  if (!result.tag) return <span>{result.label}</span>
  return (
    <span>
      <span className="kit-nums-tagged">
        <span>{result.label}</span>
        {result.tag}
      </span>
    </span>
  )
}

/**
 * A finished task, inside its TaskCard: the finish mark, a title saying what
 * happened, a hint saying what to do next, the results (each Admission Number
 * on a Lavender Whisper row), then `children`: notes and the next actions,
 * 16px apart. `mark` swaps the finish mark for a 64px Lavender Whisper disc
 * holding a featured icon, for a result that is not a success ("Your code is
 * paused"); `picture` swaps it for a 150px line illustration, as
 * EmptyState's (the expired staff invite). `level` makes the title the page's h1 when the result is all the
 * page holds. `markRef` gives the mark to `rainConfetti`; `titleRef` lets
 * the form move focus to the title. `mark="none"` leaves the mark out (the
 * agents' code waiting, after the first visit); with no `title` it holds only
 * its children, such as a note and the office's number. `role="alert"` reads
 * a result that is not a success out at once.
 *
 * `resultsLook="stacked"` puts each label over its value at 24px, with room
 * for an `action` (the Admission form's numbers, each with Copy); `rise`
 * brings the rows in one after another once the mark has drawn (520ms, then
 * 90ms each). Reduced motion shows them at once.
 */
export function FinishedState({
  title,
  hint,
  results,
  resultsLook = "row",
  rise,
  mark,
  picture,
  level = 2,
  role,
  titleId,
  titleRef,
  markRef,
  className,
  children,
}: {
  title?: ReactNode
  hint?: ReactNode
  results?: FinishedResult[]
  resultsLook?: "row" | "stacked"
  rise?: boolean
  /** An icon on a disc in place of the finish mark. */
  mark?: IconName | "none"
  /** A 150px line illustration in place of the finish mark; `markRef` then has nothing to hold. */
  picture?: "notfound" | "oops" | "locked"
  level?: 1 | 2
  role?: "alert" | "status"
  /** The title takes focus (tabIndex -1) so the result is read out when the form gives way to it. */
  titleId?: string
  titleRef?: Ref<HTMLHeadingElement>
  markRef?: Ref<HTMLSpanElement>
  className?: string
  children?: ReactNode
}) {
  const Title = level === 1 ? "h1" : "h2"
  return (
    <div role={role} className={cn("kit-done", className)}>
      {picture ? (
        <Illustration name={picture} size={150} className="kit-done-pic" />
      ) : mark === "none" ? null : mark ? (
        <IconDisc ref={markRef} name={mark} featured />
      ) : (
        <FinishMark ref={markRef} />
      )}
      {title !== undefined && (
        <Title ref={titleRef} id={titleId} tabIndex={-1} className="kit-done-title">
          {title}
        </Title>
      )}
      {hint && <p className="kit-done-hint">{hint}</p>}
      {results && results.length > 0 && (
        <ul className="kit-nums" data-look={resultsLook === "stacked" ? "stacked" : undefined}>
          {results.map((result, i) => (
            <li key={i} data-rise={rise ? "" : undefined} style={rise ? ({ animationDelay: `${520 + i * 90}ms` } as CSSProperties) : undefined}>
              {resultsLook === "stacked" ? (
                <span className="kit-nums-text">
                  <ResultLabel result={result} />
                  <b data-result-value="">{result.value}</b>
                </span>
              ) : (
                <>
                  <ResultLabel result={result} />
                  <b data-result-value="">{result.value}</b>
                </>
              )}
              {result.action}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  )
}

/** The Back pill while a sub-page opens: its 86 by 40 pill, 14px above the header, as BackPill. */
export function SkeletonBackPill() {
  return <SkeletonBlock width={86} height={40} shape="pill" className="kit-skel-backpill" />
}

/**
 * One skeleton block for a page's loading.tsx, at the real size and corner
 * of what it stands for. Skeleton Lavender with a sheen running across it
 * (#510); still under reduced motion. Wrap the blocks in an element with
 * role="status" that names what is loading (SkeletonPage). A size left out
 * comes from `className`, so a page's CSS can size a block per screen width.
 */
export function SkeletonBlock({
  width,
  height,
  shape = "line",
  reading,
  className,
}: {
  width?: CSSProperties["width"]
  height?: CSSProperties["height"]
  /** `line` 8px corners, `pill` for buttons and fields, `card` 24px corners. */
  shape?: "line" | "pill" | "card"
  /** At most 48rem wide, as a `Card reading` it stands for (an applicant's History). */
  reading?: boolean
  className?: string
}) {
  return <span aria-hidden="true" className={cn("kit-bone", reading && "kit-card-reading", className)} data-shape={shape === "line" ? undefined : shape} style={{ width, height }} />
}

/** A section title (`SectionTitle`) while it loads: a 20px block with the title's 8px under it. Reports' Dashboard heading. */
export function SkeletonSectionTitle({ width }: { width: CSSProperties["width"] }) {
  return <SkeletonBlock width={width} height={20} className="kit-sec-title" />
}

/** A box in a list's row of tools while it loads. */
export type SkeletonToolBox = "search" | "year" | "class" | "date" | "status" | "filter"

/**
 * One box of a list's row of tools (`ToolsRow`) while it loads, at the box's
 * own width: `search` takes the room the others leave, `year` the Enrollment
 * year box, `class` the Class box, `date` the date choice, `status` the Status
 * box (Marketing Agents), `filter` the round Filter.
 */
export function SkeletonTool({ box }: { box: SkeletonToolBox }) {
  if (box === "search") return <SkeletonBlock height={44} shape="pill" />
  if (box === "filter") return <SkeletonBlock width={44} height={44} shape="pill" />
  return <SkeletonBlock height={44} shape="pill" className={`kit-skel-${box}`} />
}

/**
 * A card's rows while they load: `rows` blocks of `height`, 10px apart, 12px
 * under the card's title (Loading: "the same blocks fill a card while its
 * part loads"). Used on one screen: Home's Activity log.
 */
export function SkeletonRows({ rows = 4, height = 44 }: { rows?: number; height?: number }) {
  return (
    <div className="kit-skel-rows">
      {Array.from({ length: rows }, (_, i) => (
        <SkeletonBlock key={i} height={height} />
      ))}
    </div>
  )
}

/**
 * A guided task's card while it loads: one card block in the task's 640px
 * centred column, where GuidedTask puts its card. Used on one screen:
 * Register students.
 */
export function SkeletonGuided({ height }: { height: number }) {
  return (
    <div className="kit-guided">
      <SkeletonBlock height={height} shape="card" />
    </div>
  )
}

/**
 * A side sheet's record while it loads (#508 step 1): blocks where the
 * name, its line, the details and the button will be. The same on every
 * sheet that opens a record, in place of a picture.
 */
export function SheetSkeleton({ label, rows = 5 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" className="kit-sheetwait">
      <span className="sr-only">{label}</span>
      <SkeletonBlock width="60%" height={22} />
      <SkeletonBlock width="40%" height={14} />
      <div className="kit-sheetwait-kv">
        {Array.from({ length: rows * 2 }, (_, index) => (
          <SkeletonBlock key={index} height={14} />
        ))}
      </div>
      <SkeletonBlock height={44} shape="pill" />
    </div>
  )
}

/**
 * A page's loading.tsx: the role="status" box that names what is loading,
 * around the page's blocks. Give it the page's own layout class (and put the
 * blocks in the page's own boxes) so the blocks sit where the page's parts
 * will, at every screen width (#510).
 */
export function SkeletonPage({
  label,
  className,
  fill,
  stack,
  sub,
  children,
}: {
  label: string
  className?: string
  /** The page fills the stage (`data-stage-fill` in the shell), as Staff and roles does: its last block takes the height left, as the shell gives the real page's. */
  fill?: boolean
  /** The blocks stand 18px apart, as the page's own PageStack. */
  stack?: boolean
  /** A sub-page's skeleton, laid out as SubPage. */
  sub?: boolean
  children: ReactNode
}) {
  return (
    <div role="status" aria-busy="true" className={cn(stack && "kit-pagestack", sub && "kit-subpage", fill && "kit-skel-fill", className)} data-stage-fill={fill ? "" : undefined}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}

/**
 * A list page while it opens (Interviews, Applicants, Re-applications,
 * Marketing Agents): the header, the row of tools, the table's card and the
 * count under it, in the page's own boxes. The tools are the search,
 * Enrollment year, Class, the date and Filter at their own widths; with
 * `status`, the search, the Status box and Filter; or `tabs`, the search and
 * one pill width each (the Unreviewed and Reviewed pills). `foot` sizes the
 * count line.
 */
export function SkeletonList({
  label,
  title,
  count,
  subtitle,
  actions,
  status,
  tabs,
  table = 640,
  foot = { width: 240, height: 20 },
}: {
  label: string
  title: CSSProperties["width"]
  count?: boolean
  subtitle?: CSSProperties["width"]
  /** The header's small buttons, one width each. */
  actions?: readonly CSSProperties["width"][]
  /** The Status box in place of the Enrollment year, Class and date boxes (Marketing Agents). */
  status?: boolean
  tabs?: readonly CSSProperties["width"][]
  /** The table card's height. */
  table?: number
  foot?: { width: CSSProperties["width"]; height: number }
}) {
  return (
    <SkeletonPage label={label}>
      <SkeletonHeader title={title} count={count} subtitle={subtitle} actions={actions} actionHeight={36} />
      <div className="kit-pagestack">
        <div className="kit-tools-row">
          {tabs ? (
            <>
              <SkeletonTool box="search" />
              <div className="kit-tools">
                {tabs.map((width, index) => (
                  <SkeletonBlock key={index} width={width} height={36} shape="pill" />
                ))}
              </div>
            </>
          ) : (
            (status ? STATUS_TOOLS : LIST_TOOLS).map((box) => <SkeletonTool key={box} box={box} />)
          )}
        </div>
        <SkeletonBlock height={table} shape="card" />
        <div className="kit-lfoot">
          <SkeletonBlock width={foot.width} height={foot.height} />
        </div>
      </div>
    </SkeletonPage>
  )
}

const LIST_TOOLS: readonly SkeletonToolBox[] = ["search", "year", "class", "date", "filter"]
const STATUS_TOOLS: readonly SkeletonToolBox[] = ["search", "status", "filter"]

/**
 * PageHeader's blocks, inside PageHeader's own boxes (`kit-ph`), so they take
 * its spacing and its phone layout. `title`, `subtitle`, `trail` and each of
 * `actions` are widths; `actionHeight` is 36 for small buttons. A width can
 * be a CSS length such as "min(36rem, 100%)".
 */
export function SkeletonHeader({
  title = 220,
  count,
  back,
  trail,
  subtitle,
  chips,
  actions,
  more,
  actionHeight = 44,
  flush,
}: {
  title?: CSSProperties["width"]
  /** The count pill after the title, as on a list page. */
  count?: boolean
  /** The 40px Round Back before the title. */
  back?: boolean
  /** The earlier page before the title ("Interviews ›"). */
  trail?: CSSProperties["width"]
  /** The subtitle's width, or one width per line when it takes two. */
  subtitle?: CSSProperties["width"] | readonly CSSProperties["width"][]
  /** A subtitle of chips instead, one width per chip. */
  chips?: readonly CSSProperties["width"][]
  actions?: readonly CSSProperties["width"][]
  /** The page's round More button, as `PageHeader more`. */
  more?: boolean
  actionHeight?: 36 | 44
  /** No space under it, as its page's `PageHeader flush`. */
  flush?: boolean
}) {
  return (
    <header className="kit-ph" data-flush={flush ? "" : undefined} data-act={more ? "more" : undefined}>
      <div>
        <div className="kit-ph-line">
          {back && <SkeletonBlock width={40} height={40} shape="pill" />}
          {trail !== undefined && <SkeletonBlock width={trail} className="kit-skel-title" />}
          <SkeletonBlock width={title} className="kit-skel-title" />
          {count && <SkeletonBlock shape="pill" className="kit-skel-count" />}
        </div>
      </div>
      {subtitle !== undefined && (
        <p className="kit-ph-sub">
          {(Array.isArray(subtitle) ? subtitle : [subtitle]).map((width, index) => (
            <SkeletonBlock key={index} width={width} height={16} className="kit-skel-sub" />
          ))}
        </p>
      )}
      {chips && chips.length > 0 && (
        <p className="kit-ph-sub">
          <span className="kit-skel-chips">
            {chips.map((width, index) => (
              <SkeletonBlock key={index} width={width} height={24} shape="pill" />
            ))}
          </span>
        </p>
      )}
      {(more || (actions && actions.length > 0)) && (
        <div className="kit-ph-act">
          {more && <SkeletonBlock width={44} height={44} shape="pill" />}
          {actions?.map((width, index) => (
            <SkeletonBlock key={index} width={width} height={actionHeight} shape="pill" />
          ))}
        </div>
      )}
    </header>
  )
}
