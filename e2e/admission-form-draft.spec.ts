import { expect, test } from "@playwright/test"
import { answerGender, expectQuestion, family, fillParent, nameBox, openQuestion, PHONE_WIDTH, send, toSend, setLanguageCookie, WORDS } from "./admission-form"

// The Admission form's history entries and its sessionStorage draft (#255):
// the phone's Back and Forward move between questions, a reload keeps the
// entries and reopens the question the parent was on, and a confirmed send
// leaves nothing behind. Also the top bar with the phone's text made large.

test.use({ viewport: PHONE_WIDTH })

const t = WORDS.sw
const genderQ = /ni mvulana au msichana\?$/

test.beforeEach(async ({ context }) => {
  await setLanguageCookie(context, "sw")
})

test("Back, Forward and reload keep every entry, and a confirmed send clears them", async ({ page }) => {
  const who = family()
  const ref = `MJ-${who.phone.slice(-6)}`
  const own = who.child.split(" ")[0]
  await page.goto(`/apply?ref=${ref}`)
  await nameBox(page, "sw").fill(who.childTyped)
  await openQuestion(page).getByRole("button", { name: t.continue }).click()
  await expectQuestion(page, genderQ)
  await expect(page).toHaveURL(`/apply?ref=${ref}&q=gender-1`)

  await page.goBack()
  await expectQuestion(page, t.studentName)
  await expect(page).toHaveURL(`/apply?ref=${ref}`)
  await expect(nameBox(page, "sw")).toHaveValue(own)

  await page.goForward()
  await expectQuestion(page, genderQ)

  await page.reload()
  await expectQuestion(page, genderQ)
  await expect(page.getByText(who.child, { exact: true }).first()).toBeVisible()

  // The form's own Back steps back through history, so Forward still works.
  await page.getByRole("button", { name: t.back }).click()
  await expectQuestion(page, t.studentName)
  await expect(nameBox(page, "sw")).toHaveValue(own)
  await page.goForward()
  await expectQuestion(page, genderQ)

  await page.getByRole("button", { name: t.back }).click()
  await openQuestion(page).getByRole("button", { name: t.continue }).click()
  await answerGender(page, "sw")
  await openQuestion(page).getByRole("button", { name: t.chooseOther }).click()
  await page.getByRole("dialog", { name: t.sheetTitle }).getByRole("button", { name: "STD 3", exact: true }).click()
  await openQuestion(page).getByText(t.boarding, { exact: true }).click()
  await openQuestion(page).getByRole("button", { name: t.noMore }).click()
  await fillParent(page, "sw", who)

  // The parent clears the link's code; a reload of the same link keeps that.
  const code = openQuestion(page).getByLabel(t.codeLabel)
  await expect(code).toHaveValue(ref)
  await code.fill("")
  await page.reload()
  await expectQuestion(page, t.haveCode)
  await expect(openQuestion(page).getByLabel(t.codeLabel)).toHaveValue("")

  await toSend(page, "sw")
  await send(page, "sw")
  await expect(page.getByRole("heading", { name: t.done })).toBeVisible()
  expect(await page.evaluate(() => Object.keys(window.sessionStorage).filter((key) => key !== "kit:page-trail").length)).toBe(0)

  await page.reload()
  await expectQuestion(page, t.studentName)
  await expect(nameBox(page, "sw")).toHaveValue("")
})
