import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { FatherNameBoxes, formatCode, PersonNameBoxes, StudentNameBoxes, typeInNameBox } from "@/components/guided-form"
import { pageWindow } from "@/components/kit"

// The parts the owner picked on prototype v38 (#402): what the name boxes and
// the code box do to typing, and how the tabs, the pages and the accordion
// answer the keyboard. Screenshots in the PR cover the look.

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; scroll?: boolean }) => {
    const attributes: Record<string, unknown> = { ...props }
    delete attributes.scroll
    return (
      <a href={href} {...attributes}>
        {children}
      </a>
    )
  },
}))

const LABELS = { first: "First name", middle: "Middle name", last: "Last name" }
const posted = (form: HTMLFormElement) => Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]))
const box = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement

describe("typeInNameBox", () => {
  const keys = ["a", "b", "c"] as const
  const none = { a: "", b: "", c: "" }

  it("ends a box at a space and moves on", () => {
    expect(typeInNameBox(keys, none, 0, "amina ")).toEqual({ values: { ...none, a: "AMINA" }, focus: 1 })
  })

  it("spreads a pasted full name across the boxes, the last keeping its spaces", () => {
    expect(typeInNameBox(keys, none, 0, "Amina Juma Bin Salim")).toEqual({ values: { a: "AMINA", b: "JUMA", c: "BIN SALIM" }, focus: 2 })
  })

  it("puts what follows a space in front of what the next box holds", () => {
    expect(typeInNameBox(keys, { a: "", b: "SALIM", c: "" }, 0, "AMINA JUMA")).toEqual({ values: { a: "AMINA", b: "JUMA", c: "SALIM" }, focus: 2 })
  })
})

describe("the single-box rules", () => {
  it("puts the hyphen between three letters and a digit, and drops one typed again", () => {
    expect(formatCode("aan132")).toBe("AAN-132")
    expect(formatCode("AAN")).toBe("AAN")
    expect(formatCode("aan1")).toBe("AAN-1")
    expect(formatCode("aa n-1 3 2 9")).toBe("AAN-1329")
    expect(formatCode("aan--132")).toBe("AAN-132")
    expect(formatCode("AAN--")).toBe("AAN-")
    expect(formatCode("abc1234")).toBe("ABC-1234")
    // Not for one or two letters, which no agent code has.
    expect(formatCode("jd123")).toBe("JD123")
    // Never more than 20 characters, the hyphen included.
    expect(formatCode("ABC" + "1".repeat(17))).toBe("ABC-" + "1".repeat(16))
  })

  it("keeps any other code as typed, Promo codes included, up to 20 characters", () => {
    for (const promo of ["MWAKASEGE", "KARIBU2026", "SAVE10", "2026", "RAMADHAN25", "ABCD12", "AS-135", "$AVE", "A!A", "EID-2026", "50%OFF"]) {
      expect(formatCode(promo)).toBe(promo)
    }
    expect(formatCode("karibu 2026")).toBe("KARIBU2026")
    expect(formatCode("mama.salma")).toBe("MAMA.SALMA")
    expect(formatCode("A".repeat(25))).toBe("A".repeat(20))
  })
})

describe("PersonNameBoxes", () => {

  it("Enter moves to the next box instead of sending the form", async () => {
    const user = userEvent.setup()
    const sent = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={sent}>
        <PersonNameBoxes labels={LABELS} />
      </form>,
    )
    await user.click(box("First name"))
    await user.keyboard("ASHA{Enter}")
    expect(box("Middle name")).toHaveFocus()
    expect(sent).not.toHaveBeenCalled()
  })
})

describe("StudentNameBoxes and FatherNameBoxes", () => {
  it("runs from the student's box into the father's group and posts the contract's names", async () => {
    const user = userEvent.setup()
    render(
      <form data-testid="form">
        <StudentNameBoxes labels={{ ...LABELS, student: "Student’s name", father: "Father’s name" }} />
      </form>,
    )
    const father = screen.getByRole("group", { name: "Father’s name" })
    expect(father).toContainElement(box("First name"))
    await user.click(box("Student’s name"))
    await user.keyboard("neema omari juma hassan")
    expect(posted(screen.getByTestId("form"))).toEqual({ firstName: "NEEMA", fatherFirst: "OMARI", fatherMiddle: "JUMA", fatherLast: "HASSAN" })
  })

  it("posts under the caller's names when given", () => {
    render(
      <form data-testid="form">
        <FatherNameBoxes labels={LABELS} names={{ fatherFirst: "s0[fatherFirst]" }} defaultValue={{ fatherFirst: "OMARI" }} />
      </form>,
    )
    expect(posted(screen.getByTestId("form"))).toEqual({ "s0[fatherFirst]": "OMARI", fatherMiddle: "", fatherLast: "" })
  })
})

describe("Pagination", () => {
  it("shows seven places at most, the first and last page always", () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5])
    expect(pageWindow(3, 12)).toEqual([1, 2, 3, 4, 5, "gap", 12])
    expect(pageWindow(6, 12)).toEqual([1, "gap", 5, 6, 7, "gap", 12])
    expect(pageWindow(12, 12)).toEqual([1, "gap", 8, 9, 10, 11, 12])
  })
})
