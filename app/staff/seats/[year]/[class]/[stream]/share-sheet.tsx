"use client"

import { useEffect, useState } from "react"

import { Button, ChipButtons, ClassPicture, classPictureImage, MessageBox, Note, Section, Sheet, TextLink, toast, type SeatCounts, type SeatInfo } from "@/components/kit"
import { classPictureWords } from "@/lib/class-picture"
import type { Language } from "@/lib/languages"
import { classMessage } from "@/lib/seat-map"
import { WHATSAPP_TOO_LONG } from "@/lib/whatsapp"

import { shareClassPicture } from "../../../share-class"

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "sw", label: "Kiswahili" },
]

/**
 * The share sheet of the stream page (#581, prototype "Class Seat Map" v23):
 * the Class picture and the ready message, English first with a Kiswahili
 * switch, then Share the class. The picture holds Admission Numbers only.
 */
export function ShareClassSheet({
  open,
  onOpenChange,
  year,
  title,
  short,
  desks,
  counts,
  day,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  year: number
  title: string
  short: string
  desks: SeatInfo[]
  counts: SeatCounts
  day: string
}) {
  const [language, setLanguage] = useState<Language>("en")
  // A changed message per language; none until the person types.
  const [edits, setEdits] = useState<Partial<Record<Language, string>>>({})
  const [busy, setBusy] = useState(false)
  // The drawn picture, once the sheet has put it on screen.
  const [picture, setPicture] = useState<SVGSVGElement | null>(null)
  // The picture as a PNG, made while the sheet is open and made again when
  // what it shows changes, so Share the class hands it over inside the click
  // (a share or a copy needs the click). `made` names what it shows.
  // A blob of null: the picture could not be made.
  const [image, setImage] = useState<{ made: string; blob: Blob | null } | null>(null)

  const suggested = classMessage({ title, year, counts }, language)
  const message = edits[language] ?? suggested
  const words = classPictureWords({ title, seats: counts.seats, empty: counts.empty, year, day }, language)
  const made = JSON.stringify([language, words, desks])
  // Counts the tries after a failed picture, so a click on Share makes it again.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!open || !picture) return
    let current = true
    classPictureImage(picture).then(
      (blob) => current && setImage({ made, blob }),
      (error) => {
        console.error("Could not make the class picture", error)
        if (current) setImage({ made, blob: null })
      },
    )
    return () => {
      current = false
    }
  }, [open, picture, made, attempt])

  // Share waits for the picture of what is on screen, so the click hands it
  // over at once: a share or a copy is allowed only right after the click.
  const ready = image?.made === made ? image.blob : null
  const failed = image?.made === made && image.blob === null

  async function share() {
    if (!ready) {
      // The picture failed: say so and make it again, for the next click.
      toast("Couldn’t share the class. Try again.", { tone: "bad" })
      setImage(null)
      setAttempt((n) => n + 1)
      return
    }
    setBusy(true)
    try {
      const outcome = await shareClassPicture({ picture: ready, fileName: `${short.toLowerCase().replace(/\s+/g, "-")}-${year}.png`, message })
      if (outcome === "copied") toast("Picture copied. Paste it in the chat.", { tone: "good" })
      if (outcome === "saved") toast("Picture saved. Attach it in the chat.", { tone: "good" })
      if (outcome === "too_long") toast(WHATSAPP_TOO_LONG, { tone: "bad" })
    } catch (error) {
      console.error("Could not share the class", error)
      toast("Couldn’t share the class. Try again.", { tone: "bad" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      busy={busy}
      placement="side"
      title={`Share ${short}`}
      hint="Check the picture and the message. You choose who gets them in WhatsApp."
      closeLabel="Close"
      foot={
        <>
          <Button size="wide" icon="chat" pending={busy} disabled={!ready && !failed} onClick={share}>
            Share the class
          </Button>
          <Button variant="ghost" size="wide" aria-disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="sm-share-body">
        <Section title="Picture">
          <ClassPicture ref={setPicture} seats={desks} words={words} />
        </Section>
        <Section title="Message">
          <div className="sm-share-msg">
            <ChipButtons label="Language" options={LANGUAGES} value={language} onChange={(value) => setLanguage(value as Language)} />
            <MessageBox
              id="sm-message"
              aria-label="Message"
              lang={language}
              value={message}
              onChange={(value) => setEdits((all) => ({ ...all, [language]: value === suggested ? undefined : value }))}
              copyLabel="Copy the message"
              copiedMessage="Message copied"
              copyFailedMessage="Couldn’t copy. The message is selected: press Ctrl+C."
            />
            {edits[language] !== undefined && (
              <TextLink className="sm-reset" onClick={() => setEdits((all) => ({ ...all, [language]: undefined }))}>
                Reset message
              </TextLink>
            )}
          </div>
        </Section>
        <Note>The picture shows Admission Numbers only. No names leave the school.</Note>
      </div>
    </Sheet>
  )
}
