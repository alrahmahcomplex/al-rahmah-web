"use client"

import { useId, useState } from "react"

import { BrandTopBar, type BadgeVariant } from "@/components/brand"
import { BottomSheet, CodePicker, Icon, InfoButton, LiveCountPill, OfferNote, OfferPill, PriceAnchor, Reveal, SwitchRow, type CodeOption } from "@/components/guided-form"
import { Button, Card, ChipButtons } from "@/components/kit"
import type { Language } from "@/lib/language"

// The public pages' parts that had no card (#508): the brand top bar, the
// guided form's bottom sheet, the code picker, the offer and price parts, and
// the switch row with its fold. Each is the live component with fixture data.

/** The brand top bar in either badge, with its menu. A pick here changes the demo, never the visitor's language cookie. */
export function BrandTopBarCard() {
  const [language, setLanguage] = useState<Language>("en")
  const [variant, setVariant] = useState<BadgeVariant>("schools")
  return (
    <Card id="brand-top-bar" title="Brand top bar" data-bento="full">
      <p className="kp-spec">
        Above the card on the public form pages: the round logo linking to alrahmahcomplex.or.tz, the indigo badge, and the Menu. The Menu holds Kiswahili | English
        and, on a page with a form, the red clear-the-form item, which opens the page&apos;s Start over sheet. The badge says AL-RAHMAH SCHOOLS for parents and AL-RAHMAH
        COMPLEX for code holders.
      </p>
      <ChipButtons
        label="Badge"
        options={[
          { value: "schools", label: "Parents" },
          { value: "complex", label: "Code holders" },
        ]}
        value={variant}
        onChange={(value) => setVariant(value === "complex" ? "complex" : "schools")}
      />
      {/* Room under the bar for the open Menu, which opens over the page below it. */}
      <div style={{ minHeight: 330 }}>
        <BrandTopBar variant={variant} language={language} onLanguage={setLanguage} onClearForm={() => {}} />
      </div>
    </Card>
  )
}

/** The public pages' bottom sheet, opened by its button. */
export function BottomSheetCard() {
  const [open, setOpen] = useState(false)
  return (
    <Card id="bottom-sheet" title="Bottom sheet on the public pages">
      <p className="kp-spec">
        The Admission form’s sheet: it slides up over a frosted indigo backdrop, its title takes focus and Tab stays inside. Escape, the backdrop and the round close
        button close it, and focus goes back to the button that opened it. Staff pages use the kit Sheet.
      </p>
      <Button variant="ghost" size="small" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>
        Open the sheet
      </Button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="What the offer means" closeLabel="Close">
        <p className="m-0 text-sm leading-[1.45] text-slate-800">With a Discount code the first term’s fee is lower. The office checks the code before the fee is set.</p>
      </BottomSheet>
    </Card>
  )
}

const CODES: CodeOption[] = [
  { kind: "promo", code: "EID-2026", detail: "Promo code · Eid offer" },
  { kind: "promo", code: "OPEN-DAY", detail: "Promo code · Open day" },
  { kind: "agent", code: "BJN-402", detail: "HALIMA SEFU" },
  { kind: "agent", code: "AAN-132", detail: "SALUM KHAMIS OMARY" },
  { kind: "agent", code: "MWK-218", detail: "ZAINABU MSHAMU" },
]

/** The Discount code box with its list, as staff check-in uses it. */
export function CodePickerCard() {
  const id = useId()
  const [code, setCode] = useState("")
  return (
    <Card id="code-picker" title="Code picker">
      <p className="kp-spec">
        The code box as it is, with an arrow that opens every listed code under a search box: Promo codes first, then agents’ codes, each A to Z. A faint completion
        follows the first code the typed letters begin; Tab, or → at the end, takes it. A code typed by hand still works.
      </p>
      <CodePicker id={id} value={code} onValueChange={setCode} options={CODES} placeholder="Discount code, e.g. ABC-123" aria-label="Discount code" />
    </Card>
  )
}

/** The Admission form's offer and price parts. */
export function OfferPriceCard() {
  const [count, setCount] = useState(128)
  return (
    <Card id="offer-price" title="Offer and price">
      <p className="kp-spec">On the Admission form only. Each line is true: the offer’s end date and the count come from the school, never made up.</p>
      <OfferNote title="Offer ends 31 January">The first term’s fee is lower with a Discount code.</OfferNote>
      <OfferPill className="self-start" onClick={() => {}}>
        Limited-time offer
      </OfferPill>
      <PriceAnchor fullLabel="Without a code" fullAmount="TZS 50,000" codeLabel="With a code" saving="Save TZS 10,000" was={{ from: "50,000", to: "40,000" }} />
      <p className="m-0 text-sm leading-[1.45] text-slate-800">
        <InfoButton label="What the offer means" onClick={() => {}} />
        TZS 40,000 with the code.
      </p>
      <LiveCountPill bumpKey={count}>{count} applications</LiveCountPill>
      <Button variant="ghost" size="small" style={{ alignSelf: "flex-start" }} onClick={() => setCount((n) => n + 1)}>
        Add one
      </Button>
    </Card>
  )
}

/** The public forms' switch row and the fold it opens. */
export function SwitchRowCard() {
  const id = useId()
  const [on, setOn] = useState(false)
  return (
    <Card id="switch-row" title="Switch row and Reveal">
      <p className="kp-spec">
        A whole-row switch for the public forms, the track and knob on the left, tinted Lavender Whisper while on. Reveal folds a part open and shut; shut, Tab skips
        it.
      </p>
      <SwitchRow id={id} label="The father is the custodian" detail="JUMA SALIM MRISHO" checked={on} onCheckedChange={setOn} />
      <Reveal open={!on}>
        <p className="kp-spec">The custodian’s questions open here while the switch is off.</p>
      </Reveal>
    </Card>
  )
}

/** The guided form's own icons: the kit's set with both lines in the text colour, for the public forms. */
export function GuidedIcons() {
  return (
    <div className="kp-rowx" data-icons="guided">
      {(["user", "phone", "clock", "globe", "trash"] as const).map((name) => (
        <span key={name}>
          <Icon name={name} />
          <small>{name}</small>
        </span>
      ))}
      <span>
        <Icon name="plus" small />
        <small>small</small>
      </span>
    </div>
  )
}
