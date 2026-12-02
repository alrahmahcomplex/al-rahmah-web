import { openPart } from "./design"
import { expect, test } from "./staff-test"

// The seat map's kit parts on the design site (#581, prototype "Class Seat
// Map" v23). Behaviour only; screenshots in the PR prove the look.

test("the Classroom map draws one desk a seat, as many as the stream has", async ({ page }) => {
  const card = await openPart(page, "classroom-map")
  const room = card.locator(".kit-room")
  await expect(room.getByRole("button")).toHaveCount(35)
  await expect(room.getByText("Front of the class")).toBeVisible()
  for (const size of [40, 45]) {
    await card.getByRole("button", { name: `${size} seats`, exact: true }).click()
    await expect(room.getByRole("button")).toHaveCount(size)
  }
  // A desk says its kind and number to a screen reader; a fully paid one says so.
  await expect(room.getByRole("button", { name: /^Taken, fully paid, Admission Number \d{5}$/ }).first()).toBeVisible()
  await expect(room.getByRole("button", { name: "Empty seat" }).first()).toBeVisible()
  // A desk opens a kit Popover; Escape closes it.
  const desk = room.getByRole("button", { name: /^Taken, fully paid, Admission Number \d{5}$/ }).first()
  const number = (await desk.getAttribute("aria-label"))!.slice(-5)
  await desk.click()
  const popover = page.getByRole("dialog", { name: "Taken" })
  await expect(popover).toContainText(`Admission Number ${number}`)
  await page.keyboard.press("Escape")
  await expect(popover).toHaveCount(0)
})

test("the Class picture speaks English or Kiswahili and shows Admission Numbers", async ({ page }) => {
  const card = await openPart(page, "class-picture")
  const picture = card.getByRole("img", { name: "FORM 1 C (Boys), 40 seats · 7 empty" })
  await expect(picture).toContainText("AL-RAHMAH SCHOOLS")
  await expect(picture).toContainText("Only a seat with a padlock is safe.")
  await expect(picture).toContainText(/\d{5}/)
  await card.getByRole("button", { name: "Kiswahili" }).click()
  const picha = card.getByRole("img", { name: "FORM 1 C (Boys), Nafasi 40 · 7 ziko wazi" })
  await expect(picha).toContainText("SHULE ZA AL-RAHMAH")
  await expect(picha).toContainText("Ni nafasi yenye kufuli tu ndiyo iliyo salama.")
})

test("a stream in the Stream table is a link to its page", async ({ page }) => {
  const card = await openPart(page, "stream-table")
  const rows = card.getByRole("list", { name: "FORM 1 streams" }).getByRole("listitem")
  await expect(rows).toHaveCount(3)
  await expect(rows.first().getByRole("link", { name: "FORM 1 A" })).toBeVisible()
})
