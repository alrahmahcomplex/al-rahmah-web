import { expect, test } from "@playwright/test"

import { admissionYears } from "../lib/admission-form"
import {
  expectQuestion,
  family,
  fillForm,
  nameBox,
  openQuestion,
  PHONE_WIDTH,
  send,
  setLanguageCookie,
  WORDS,
  type Lang,
} from "./admission-form"

// The public Admission form on a phone, against local Supabase with
// Turnstile's always-pass test keys.

test.use({ viewport: PHONE_WIDTH })

const nextYear = String(admissionYears()[1])

for (const lang of ["sw"] as Lang[]) {
  test("applies for one student end to end in Swahili", async ({ page, context }) => {
    const t = WORDS[lang]
    const who = family()
    await setLanguageCookie(context, lang)
    await page.goto("/apply")
    await expect(page.getByRole("main")).toHaveAttribute("lang", lang)
    await expect(page.getByText("AL-RAHMAH SCHOOLS")).toBeVisible()
    await expectQuestion(page, t.studentName)

    await fillForm(page, lang, who, nextYear)
    // The folded answers are the review.
    await expect(page.getByText(who.parent, { exact: true })).toBeVisible()
    await expect(page.getByText(`STD 3 · ${nextYear} · ${t.boarding}`)).toBeVisible()

    await send(page, lang)
    await expect(page.getByRole("heading", { name: t.done })).toBeVisible()
    await expect(page.getByText(lang === "sw" ? "Namba ya Udahili" : "Admission Number", { exact: true })).toBeVisible()
    await expect(page.getByText(/^ADMSN-\d{5}$/)).toBeVisible()
    await expect(page.getByText(who.child, { exact: true })).toBeVisible()
    // The number also goes by SMS to the phone on the form.
    const shownPhone = `${who.phone.slice(0, 4)} ${who.phone.slice(4, 7)} ${who.phone.slice(7)}`
    await expect(page.getByText(lang === "sw" ? "Tunakutumia namba hii kwa SMS kwenda" : "We're also sending it by SMS to")).toContainText(shownPhone)
    await expect(page.getByRole("link", { name: "+255 673 526 644" })).toHaveAttribute("href", "tel:+255673526644")

    await page.getByRole("button", { name: t.again }).click()
    await expectQuestion(page, t.studentName)
    await expect(nameBox(page, lang)).toHaveValue("")
  })
}

test("a phone the school can't read sends the parent back to it", async ({ page, context }) => {
  const who = { ...family(), phone: "12345" }
  await setLanguageCookie(context, "sw")
  await page.goto("/apply")
  await fillForm(page, "sw", who, nextYear)
  await send(page, "sw")

  await expectQuestion(page, WORDS.sw.phone)
  await expect(openQuestion(page).getByText(/Hatukuweza kusoma namba hii ya simu/)).toBeVisible()
  await expect(openQuestion(page).getByLabel(WORDS.sw.phone)).toHaveValue("12345")
})
