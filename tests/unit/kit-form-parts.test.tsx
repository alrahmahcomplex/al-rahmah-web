

import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { DateField, DateTimeField } from "@/components/kit"

// The kit's form parts (#358): what each one posts from a plain form, and
// how it keeps a controlled value. The browser tests on /staff/kit cover the
// popups and the keyboard; screenshots in the PR cover the look.

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; scroll?: boolean }) => {
    // next/link's scroll is not an attribute of <a>.
    const attributes: Record<string, unknown> = { ...props }
    delete attributes.scroll
    return (
      <a href={href} {...attributes}>
        {children}
      </a>
    )
  },
}))

const posted = (form: HTMLFormElement) => Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]))

function inForm(ui: React.ReactNode) {
  render(<form data-testid="form">{ui}</form>)
  return screen.getByTestId("form") as HTMLFormElement
}

describe("DateField", () => {

  it("never holds its form back once it is disabled", () => {
    const saved = vi.fn()
    function Host() {
      const [none, setNone] = useState(false)
      return (
        <form noValidate data-testid="form" onSubmit={(event) => (event.preventDefault(), saved())}>
          <DateField aria-label="Ends on" name="ends_on" disabled={none} />
          <button type="button" onClick={() => setNone(true)}>
            No end date
          </button>
        </form>
      )
    }
    render(<Host />)
    fireEvent.change(screen.getByLabelText("Ends on"), { target: { value: "31/11/20" } })
    fireEvent.submit(screen.getByTestId("form"))
    expect(saved).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "No end date" }))
    fireEvent.submit(screen.getByTestId("form"))
    expect(saved).toHaveBeenCalledTimes(1)
  })

  it("tells a controlled caller empty from unreadable, and keeps half-typed text", () => {
    const seen: [string, boolean][] = []
    function Host() {
      const [value, setValue] = useState("2026-11-12")
      return (
        <>
          <label htmlFor="d">Due</label>
          <DateField
            id="d"
            value={value}
            onChange={(next, { unreadable }) => {
              seen.push([next, unreadable])
              setValue(next)
            }}
          />
          <button type="button" onClick={() => setValue("")}>
            Clear
          </button>
        </>
      )
    }
    render(<Host />)
    const input = screen.getByLabelText("Due")
    expect(input).toHaveValue("12/11/2026")
    fireEvent.change(input, { target: { value: "12/11/20" } })
    expect(input).toHaveValue("12/11/20")
    fireEvent.change(input, { target: { value: "5/1/2027" } })
    fireEvent.blur(input)
    expect(input).toHaveValue("05/01/2027")
    fireEvent.change(input, { target: { value: "" } })
    expect(seen).toEqual([
      ["", true],
      ["2027-01-05", false],
      ["", false],
    ])
    fireEvent.change(input, { target: { value: "05/01/2027" } })
    fireEvent.click(screen.getByRole("button", { name: "Clear" }))
    expect(input).toHaveValue("")
  })
})

describe("DateTimeField", () => {
  const WRONG_DATE = "Type the date as day/month/year, for example 25/09/2026."
  const WRONG_TIME = "Type the time as hours:minutes, for example 14:30."

  it("posts the datetime-local format, and blocks a wrong or missing half with that half's sentence", () => {
    const form = inForm(<DateTimeField name="at" defaultValue="2026-11-12T14:30" />)
    expect(posted(form)).toEqual({ at: "2026-11-12T14:30" })
    const date = screen.getByLabelText("Date")
    const time = screen.getByLabelText("Time, 24-hour clock") as HTMLInputElement
    fireEvent.change(time, { target: { value: "930" } })
    expect(posted(form)).toEqual({ at: "2026-11-12T09:30" })
    fireEvent.blur(time)
    expect(time).toHaveValue("09:30")

    fireEvent.change(time, { target: { value: "25:00" } })
    fireEvent.blur(time)
    expect(form.checkValidity()).toBe(false)
    expect(posted(form).at).toBe("unreadable:12/11/2026T25:00")
    expect(screen.getByText(WRONG_TIME)).toBeInTheDocument()
    expect(screen.queryByText(WRONG_DATE)).toBeNull()

    // A date without a time: the time's sentence.
    fireEvent.change(time, { target: { value: "" } })
    fireEvent.blur(time)
    expect(form.checkValidity()).toBe(false)
    expect(time.validationMessage).toBe(WRONG_TIME)
    expect(screen.getByText(WRONG_TIME)).toBeInTheDocument()

    // A time without a date: the date's sentence.
    fireEvent.change(time, { target: { value: "08:00" } })
    fireEvent.change(date, { target: { value: "" } })
    fireEvent.blur(date)
    expect(form.checkValidity()).toBe(false)
    expect(screen.getByText(WRONG_DATE)).toBeInTheDocument()
    expect(screen.queryByText(WRONG_TIME)).toBeNull()

    // Both empty is a true empty.
    fireEvent.change(time, { target: { value: "" } })
    expect(form.checkValidity()).toBe(true)
    expect(posted(form)).toEqual({ at: "" })
  })

  it("keeps both halves when a parent holding the value sends back the empty value of a half-typed edit", () => {
    const seen: [string, boolean][] = []
    function Host() {
      const [at, setAt] = useState("2026-11-12T14:30")
      return (
        <form data-testid="form">
          <label htmlFor="when">When</label>
          <DateTimeField
            id="when"
            name="at"
            value={at}
            onChange={(next, { unreadable }) => {
              seen.push([next, unreadable])
              setAt(next)
            }}
          />
        </form>
      )
    }
    render(<Host />)
    const form = screen.getByTestId("form") as HTMLFormElement
    // A caller's own label names the date.
    const date = screen.getByLabelText("When")
    const time = screen.getByLabelText("Time, 24-hour clock")
    fireEvent.change(date, { target: { value: "12/11/20" } })
    expect(time).toHaveValue("14:30")
    expect(form.checkValidity()).toBe(false)
    fireEvent.change(date, { target: { value: "13/11/2026" } })
    expect(posted(form)).toEqual({ at: "2026-11-13T14:30" })
    fireEvent.change(time, { target: { value: "9" } })
    expect(date).toHaveValue("13/11/2026")
    expect(posted(form).at).toBe("unreadable:13/11/2026T9")
    fireEvent.change(time, { target: { value: "0915" } })
    expect(posted(form)).toEqual({ at: "2026-11-13T09:15" })
    expect(seen).toEqual([
      ["", true],
      ["2026-11-13T14:30", false],
      ["", true],
      ["2026-11-13T09:15", false],
    ])
  })
})
