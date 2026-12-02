import { readFileSync } from "node:fs"
import { join } from "node:path"

import { act, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { Checkbox, DateField, DateTimeField, Disclosure, FilePicker, RoundButton, Select, Sheet, Switch, Tabs, TextArea } from "@/components/kit"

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

describe("Select", () => {
  const options = [
    { value: "", label: "Anyone" },
    { value: "a1", label: "Asha" },
  ]

  it("posts its value from a form, the empty string as a real choice", () => {
    const form = inForm(<Select id="who" name="who" defaultValue="" options={options} aria-label="Who" />)
    expect(posted(form)).toEqual({ who: "" })
    const button = screen.getByRole("combobox", { name: "Who" })
    expect(button).toHaveTextContent("Anyone")
    expect(button).not.toHaveAttribute("data-empty")
  })

  it("shows the placeholder only when no option has the value", () => {
    render(<Select aria-label="Reason" placeholder="Choose a reason" options={[{ value: "x", label: "X" }]} value="" onValueChange={() => {}} />)
    const button = screen.getByRole("combobox", { name: "Reason" })
    expect(button).toHaveTextContent("Choose a reason")
    expect(button).toHaveAttribute("data-empty", "")
  })

  it("required with nothing chosen: the form is held, the pill turns invalid and takes focus; the caller's invalid wins", () => {
    const form = inForm(
      <>
        <Select aria-label="Payment type" name="type" required placeholder="Choose a type" options={options.slice(1)} />
        <Select aria-label="Reason" name="reason" required options={options.slice(1)} invalid={false} />
      </>,
    )
    const pill = screen.getByRole("combobox", { name: "Payment type" })
    expect(pill).toHaveAttribute("aria-required", "true")
    expect(pill).not.toHaveAttribute("aria-invalid")
    act(() => {
      form.reportValidity()
    })
    expect(pill).toHaveAttribute("aria-invalid", "true")
    expect(pill).toHaveFocus()
    expect(screen.getByRole("combobox", { name: "Reason" })).not.toHaveAttribute("aria-invalid")
  })

  it("is named by a label for its id and marks itself invalid", () => {
    render(
      <>
        <label htmlFor="t">Payment type</label>
        <Select id="t" options={options} value="a1" onValueChange={() => {}} invalid aria-describedby="t-err" />
        <p id="t-err">Choose one.</p>
      </>,
    )
    const button = screen.getByRole("combobox", { name: "Payment type" })
    expect(button).toHaveAttribute("aria-invalid", "true")
    expect(button).toHaveAccessibleDescription("Choose one.")
    expect(button).toHaveTextContent("Asha")
  })
})

describe("DateField", () => {
  const WRONG_DATE = "Type the date as day/month/year, for example 25/09/2026."

  it("posts YYYY-MM-DD uncontrolled, and reads a pasted year-first date", () => {
    const form = inForm(
      <>
        <label htmlFor="from">From</label>
        <DateField id="from" name="from" defaultValue="2026-09-05" />
      </>,
    )
    const input = screen.getByLabelText("From")
    expect(input).toHaveValue("05/09/2026")
    expect(posted(form)).toEqual({ from: "2026-09-05" })
    fireEvent.change(input, { target: { value: "1/10/2026" } })
    expect(posted(form)).toEqual({ from: "2026-10-01" })
    fireEvent.change(input, { target: { value: "2027-01-11" } })
    expect(posted(form)).toEqual({ from: "2027-01-11" })
    fireEvent.blur(input)
    expect(input).toHaveValue("11/01/2027")
    // Cleared, it is a true empty again.
    fireEvent.change(input, { target: { value: "" } })
    expect(posted(form)).toEqual({ from: "" })
    expect(form.checkValidity()).toBe(true)
  })

  it("never posts unreadable text as no date: the form is invalid and the post is not a date", () => {
    const form = inForm(<DateField aria-label="Ends on" name="ends_on" />)
    const input = screen.getByLabelText("Ends on") as HTMLInputElement
    for (const text of ["31/02/2026", "2027-13-01", "tomorrow", "12/11/20"]) {
      fireEvent.change(input, { target: { value: text } })
      expect(form.checkValidity(), text).toBe(false)
      expect(input.validationMessage, text).toBe(WRONG_DATE)
      expect(posted(form).ends_on, text).toBe(`unreadable:${text}`)
    }
    fireEvent.change(input, { target: { value: " " } })
    expect(form.checkValidity()).toBe(true)
  })

  it("answers the browser's invalid event with its own line and focus, never the bubble", () => {
    const form = inForm(
      <>
        <label htmlFor="d">Payment date</label>
        <DateField id="d" name="paid_on" aria-describedby="d-hint" />
        <p id="d-hint">Today or earlier.</p>
      </>,
    )
    const input = screen.getByLabelText("Payment date")
    fireEvent.change(input, { target: { value: "31/02/2026" } })
    // Only once the person leaves the field, or the form is checked, does the line show.
    expect(screen.queryByText(WRONG_DATE)).toBeNull()
    let bubble = true
    input.addEventListener("invalid", (event) => {
      bubble = !event.defaultPrevented
    })
    act(() => {
      form.reportValidity()
    })
    expect(bubble).toBe(false)
    expect(input).toHaveFocus()
    expect(screen.getByText(WRONG_DATE).closest("[role=alert]")).not.toBeNull()
    expect(input).toHaveAttribute("aria-invalid", "true")
    expect(input).toHaveAccessibleDescription(`Today or earlier. ${WRONG_DATE}`)
  })

  it("stops a noValidate form's submit before React sees it, for a controlled field too", () => {
    const saved = vi.fn()
    function PromoSheet() {
      const [endsOn, setEndsOn] = useState("2026-11-30")
      return (
        <form
          noValidate
          data-testid="form"
          onSubmit={(event) => {
            event.preventDefault()
            saved(endsOn || null)
          }}
        >
          <label htmlFor="ends">Ends on</label>
          <DateField id="ends" value={endsOn} onChange={setEndsOn} />
        </form>
      )
    }
    render(<PromoSheet />)
    const form = screen.getByTestId("form")
    const input = screen.getByLabelText("Ends on")
    fireEvent.change(input, { target: { value: "31/11/2026" } })
    let reached = true
    act(() => {
      reached = fireEvent.submit(form)
    })
    expect(reached).toBe(false)
    expect(saved).not.toHaveBeenCalled()
    expect(screen.getByText(WRONG_DATE)).toBeInTheDocument()

    fireEvent.change(input, { target: { value: "" } })
    fireEvent.submit(form)
    expect(saved).toHaveBeenLastCalledWith(null)
    fireEvent.change(input, { target: { value: "30/11/2026" } })
    fireEvent.submit(form)
    expect(saved).toHaveBeenLastCalledWith("2026-11-30")
  })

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

  it("opens a closed fold-open section around a field that stops the submit", () => {
    render(
      <form noValidate data-testid="form" onSubmit={(event) => event.preventDefault()}>
        <Disclosure variant="boxed" label="More options">
          <label htmlFor="ends">Ends on</label>
          <DateField id="ends" name="ends_on" />
        </Disclosure>
      </form>,
    )
    const toggle = screen.getByRole("button", { name: "More options" })
    fireEvent.click(toggle)
    fireEvent.change(screen.getByLabelText("Ends on"), { target: { value: "tomorrow" } })
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    act(() => {
      fireEvent.submit(screen.getByTestId("form"))
    })
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText(WRONG_DATE)).toBeInTheDocument()
  })

  it("renders no alert while there is no message", () => {
    inForm(
      <>
        <DateField aria-label="From" name="from" />
        <DateField aria-label="To" name="to" />
        <DateTimeField name="at" />
      </>,
    )
    expect(screen.queryAllByRole("alert")).toEqual([])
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

  it("puts the first value back when its form is reset", () => {
    const form = inForm(<DateField aria-label="From" name="from" defaultValue="2026-09-05" />)
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "01/01/2026" } })
    act(() => form.reset())
    expect(screen.getByLabelText("From")).toHaveValue("05/09/2026")
    expect(posted(form)).toEqual({ from: "2026-09-05" })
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

  it("on a form reset, a controlled field shows its parent's value, so what posts is what the parent holds", () => {
    render(
      <form data-testid="form">
        <DateTimeField name="at" value="2026-11-12T14:30" onChange={() => {}} />
        <DateField aria-label="Due" name="due" value="2026-11-20" onChange={() => {}} />
      </form>,
    )
    const form = screen.getByTestId("form") as HTMLFormElement
    fireEvent.change(screen.getByLabelText("Due"), { target: { value: "01/01/2026" } })
    fireEvent.change(screen.getByLabelText("Time, 24-hour clock"), { target: { value: "08:00" } })
    act(() => form.reset())
    expect(screen.getByLabelText("Due")).toHaveValue("20/11/2026")
    expect(screen.getByLabelText("Time, 24-hour clock")).toHaveValue("14:30")
    expect(posted(form)).toEqual({ at: "2026-11-12T14:30", due: "2026-11-20" })
  })

  it("calls onChange with the joined value and says when a half cannot be read", () => {
    const onChange = vi.fn()
    render(<DateTimeField id="at" value="2026-11-12T14:30" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "13/11/2026" } })
    expect(onChange).toHaveBeenLastCalledWith("2026-11-13T14:30", { unreadable: false })
    fireEvent.change(screen.getByLabelText("Time, 24-hour clock"), { target: { value: "0805" } })
    // The typed date stands though the parent kept its value, as a native input would.
    expect(onChange).toHaveBeenLastCalledWith("2026-11-13T08:05", { unreadable: false })
    fireEvent.change(screen.getByLabelText("Time, 24-hour clock"), { target: { value: "99" } })
    expect(onChange).toHaveBeenLastCalledWith("", { unreadable: true })
  })
})

describe("the named date (owner 2 Dec 2026)", () => {
  it("draws the icon and the name inside the box, and the name is the input's label", () => {
    const form = inForm(<DateField name="paid_on" label="Paid on" defaultValue="2026-12-02" />)
    const input = screen.getByLabelText("Paid on")
    expect(input).toHaveValue("02/12/2026")
    expect(posted(form)).toEqual({ paid_on: "2026-12-02" })
    const box = input.closest(".kit-date")
    expect(box).toHaveAttribute("data-named")
    expect(box?.querySelector("svg.gf-ic")).not.toBeNull()
  })

  it("changes nothing without a label", () => {
    inForm(<DateField name="paid_on" aria-label="Payment date" />)
    const box = screen.getByLabelText("Payment date").closest(".kit-date")
    expect(box).not.toHaveAttribute("data-named")
    expect(box?.querySelector("label")).toBeNull()
  })

  it("is named by other elements' ids, as in a FieldTable", () => {
    render(
      <>
        <span id="row">First</span>
        <span id="col">Due date</span>
        <DateField aria-labelledby="row col" />
      </>,
    )
    expect(screen.getByRole("textbox", { name: "First Due date" })).toBeInTheDocument()
  })

  it("with a time, names the pair and the date by its label, and the time as before", () => {
    const form = inForm(<DateTimeField name="at" label="When" icon="clock" defaultValue="2026-12-02T09:30" />)
    const group = screen.getByRole("group", { name: "When" })
    expect(group).toContainElement(screen.getByRole("textbox", { name: "When" }))
    expect(screen.getByRole("textbox", { name: "Time, 24-hour clock" })).toHaveValue("09:30")
    expect(posted(form)).toEqual({ at: "2026-12-02T09:30" })
  })

  it("keeps a caller's own group name over the label", () => {
    render(
      <>
        <span id="g">Contacted at</span>
        <DateTimeField label="When" aria-labelledby="g" />
      </>,
    )
    expect(screen.getByRole("group", { name: "Contacted at" })).toBeInTheDocument()
    expect(screen.getByRole("textbox", { name: "When" })).toBeInTheDocument()
  })

  it("on a phone hides the name from view without display: none, so it still names the input", () => {
    const css = readFileSync(join(process.cwd(), "components/kit/kit.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    const phone = [...css.matchAll(/@media \(max-width: 520px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n")
    const label = [...phone.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, selectors]) => selectors.includes(".kit-date[data-named] > label"))
    expect(label.length).toBeGreaterThan(0)
    for (const [, , body] of label) {
      expect(body).not.toMatch(/display:\s*none|visibility:\s*hidden/)
      expect(body).toMatch(/clip-path:\s*inset\(50%\)/)
    }
  })

  it("keeps a FieldTable's corner cell in the table on a phone, so each heading names its own column", () => {
    const css = readFileSync(join(process.cwd(), "components/kit/kit.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    const corner = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, selectors]) => selectors.includes(".kit-ft-corner"))
    expect(corner.length).toBeGreaterThan(0)
    for (const [, , body] of corner) expect(body).not.toMatch(/display:\s*none|visibility:\s*hidden/)
  })

  it("keeps the icon's padding rule as weak as a plain .kit-fieldwrap > .kit-field, so a screen's own padding (Home's check-in bar) still wins", () => {
    const css = readFileSync(join(process.cwd(), "components/kit/kit.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    const icon = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, , body]) => /padding-inline:\s*48px/.test(body)).map(([, selector]) => selector.trim())
    expect(icon).toEqual([".kit-fieldwrap > :where(.gf-ic) ~ .kit-field"])
  })
})

describe("TextArea", () => {
  it("posts its text, keeps maxLength and marks itself invalid", () => {
    const form = inForm(<TextArea aria-label="Note" name="note" defaultValue="Hello" maxLength={500} invalid />)
    const area = screen.getByRole("textbox", { name: "Note" })
    expect(area).toHaveAttribute("maxlength", "500")
    expect(area).toHaveAttribute("aria-invalid", "true")
    expect(posted(form)).toEqual({ note: "Hello" })
  })
})

describe("Checkbox and Switch", () => {
  it("posts a ticked box with its form and toggles from its row", () => {
    const form = inForm(
      <>
        <Checkbox name="a" label="Pre-Form One programme" hint="Its fee is charged on its own." />
        <Checkbox name="b" label="Has a sibling" defaultChecked />
      </>,
    )
    expect(posted(form)).toEqual({ b: "on" })
    const a = screen.getByRole("checkbox", { name: "Pre-Form One programme" })
    expect(a).toHaveAccessibleDescription("Its fee is charged on its own.")
    fireEvent.click(screen.getByText("Pre-Form One programme"))
    expect(a).toBeChecked()
    expect(posted(form)).toEqual({ a: "on", b: "on" })
  })

  it("is named by a label placed elsewhere and works controlled", () => {
    const onCheckedChange = vi.fn()
    render(
      <>
        <label htmlFor="perm">Record payments</label>
        <Checkbox id="perm" checked={false} onCheckedChange={onCheckedChange} aria-describedby="perm-hint" />
        <p id="perm-hint">Money in.</p>
      </>,
    )
    const box = screen.getByRole("checkbox", { name: "Record payments" })
    expect(box).toHaveAccessibleDescription("Money in.")
    fireEvent.click(box)
    expect(onCheckedChange).toHaveBeenCalledWith(true)
  })

  it("draws a switch with role switch", () => {
    render(<Switch label="Example switch, on" defaultChecked />)
    expect(screen.getByRole("switch", { name: "Example switch, on" })).toBeChecked()
  })
})

describe("Tabs", () => {
  it("is a named nav of links, the current one marked, with children after the tabs", () => {
    render(
      <Tabs label="Agent status" tabs={[{ label: "Active (12)", href: "/a" }, { label: "Archived (3)", href: "/a?s=archived" }]} current="/a">
        <a href="/a">Clear search</a>
      </Tabs>,
    )
    const nav = screen.getByRole("navigation", { name: "Agent status" })
    expect(screen.getByRole("link", { name: "Active (12)" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Archived (3)" })).not.toHaveAttribute("aria-current")
    expect(nav.lastElementChild).toHaveTextContent("Clear search")
  })
})

describe("Disclosure", () => {
  it("folds open and shut, with closed content inert, and opens from outside", () => {
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Show the error
          </button>
          <Disclosure variant="boxed" label="More options" open={open}>
            <input aria-label="Ends on" />
          </Disclosure>
        </>
      )
    }
    render(<Host />)
    const toggle = screen.getByRole("button", { name: "More options" })
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(panel.firstElementChild).toHaveAttribute("inert")
    fireEvent.click(screen.getByRole("button", { name: "Show the error" }))
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(panel.firstElementChild).not.toHaveAttribute("inert")
    // The person can still fold it after.
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "false")
  })
})

describe("FilePicker", () => {
  it("keeps a real, labelled file input in its form and shows the chosen file's name", () => {
    const form = inForm(
      <>
        <label htmlFor="csv">CSV file</label>
        <FilePicker id="csv" name="file" accept=".csv,text/csv" required title="Drop the CSV here or choose a file" chooseLabel="Choose file" />
      </>,
    )
    const input = screen.getByLabelText("CSV file") as HTMLInputElement
    // Only the input carries the label, so a spec's getByLabel("CSV file") finds one control.
    expect(screen.getAllByLabelText(/CSV file/)).toHaveLength(1)
    expect(input).toHaveAttribute("type", "file")
    expect(input).toHaveAttribute("name", "file")
    expect(input).toHaveAttribute("accept", ".csv,text/csv")
    expect(input).toBeRequired()
    expect(input.form).toBe(form)
    const file = new File(["name\n"], "agents.csv", { type: "text/csv" })
    fireEvent.change(input, { target: { files: [file] } })
    expect(screen.getByText("agents.csv")).toBeInTheDocument()
  })
})

describe("RoundButton on", () => {
  it("keeps its name and marks the on state", () => {
    render(<RoundButton icon="filter" label="Filter Visited applicants" on />)
    const button = screen.getByRole("button", { name: "Filter Visited applicants" })
    expect(button).toHaveAttribute("data-on", "")
    expect(button).toHaveAttribute("data-icon-host", "")
    expect(button.querySelector(".gf-ic-detail")).not.toBeNull()
  })
})

describe("Sheet hintId", () => {
  it("gives the hint the id a field can point at", () => {
    render(
      <Sheet open onOpenChange={() => {}} title="New agent" hint="Their code is made from the name." hintId="sheet-hint" closeLabel="Close">
        <input aria-label="Name" aria-describedby="sheet-hint" />
      </Sheet>,
    )
    expect(document.getElementById("sheet-hint")).toHaveTextContent("Their code is made from the name.")
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription("Their code is made from the name.")
    expect(screen.getByRole("dialog", { name: "New agent" })).toHaveAccessibleDescription("Their code is made from the name.")
  })
})

// jsdom has no layout, so the 44px touch target is read from the rule that draws it.
describe("round button touch target", () => {
  const css = readFileSync(join(process.cwd(), "components/kit/kit.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
  // The last `inset` of any rule whose selector list names `<selector>::after`, as the cascade applies it.
  const inset = (selector: string) => {
    let found: number | null = null
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const names = selectors.split(",").map((part) => part.trim())
      const value = /inset:\s*-(\d+)px/.exec(body)
      if (names.includes(`${selector}::after`) && value) found = Number(value[1])
    }
    return found
  }

  it.each([
    [`.kit-round[data-size="40"]`, 40],
    [`.kit-round[data-size="36"]`, 36],
    [".kit-round.kit-cal-arrow", 34],
  ])("%s reaches 44px with its invisible ring", (selector, size) => {
    const ring = inset(selector)
    expect(ring, selector).not.toBeNull()
    expect(size + 2 * ring!).toBeGreaterThanOrEqual(44)
  })
})

// Greptile, PR #379: three edges of required and disabled fields.
describe("required and disabled edges", () => {
  it("a required date holding only spaces stays empty, so the form is still held", () => {
    const form = inForm(<DateField aria-label="Due" name="due" required />)
    const input = screen.getByLabelText("Due")
    fireEvent.change(input, { target: { value: "   " } })
    expect(input).toHaveValue("")
    expect(form.checkValidity()).toBe(false)
    expect(posted(form)).toEqual({ due: "" })
  })

  it("a form reset clears a required list's invalid look", () => {
    const form = inForm(<Select aria-label="Payment type" name="type" required options={[{ value: "full", label: "Full payment" }]} />)
    const pill = screen.getByRole("combobox", { name: "Payment type" })
    act(() => {
      form.reportValidity()
    })
    expect(pill).toHaveAttribute("aria-invalid", "true")
    act(() => form.reset())
    expect(pill).not.toHaveAttribute("aria-invalid")
  })

  // jsdom has no DataTransfer and its file input takes only a real FileList: both are stood in for,
  // so a drop the part accepts really reaches onFileChange, and the disabled case fails on its assertion.
  function dropFile(disabled: boolean) {
    vi.stubGlobal(
      "DataTransfer",
      class {
        list: File[] = []
        items = { add: (file: File) => this.list.push(file) }
        get files() {
          return this.list
        }
      },
    )
    const onFileChange = vi.fn()
    const { unmount } = render(
      <fieldset disabled={disabled}>
        <FilePicker name="file" title="Drop the CSV here or choose a file" chooseLabel="Choose file" inputLabel="CSV file" onFileChange={onFileChange} />
      </fieldset>,
    )
    const input = screen.getByLabelText("CSV file") as HTMLInputElement
    let files: unknown = null
    Object.defineProperty(input, "files", { configurable: true, get: () => files, set: (next) => (files = next) })
    const area = screen.getByText("Drop the CSV here or choose a file").closest("div")!
    fireEvent.drop(area, { dataTransfer: { files: [new File(["x"], "a.csv", { type: "text/csv" })] } })
    const shown = screen.queryByText("a.csv") !== null
    unmount()
    vi.unstubAllGlobals()
    return { onFileChange, shown }
  }

  it("a file dropped on an area inside a disabled fieldset is not taken; on an enabled one it is", () => {
    const enabled = dropFile(false)
    expect(enabled.onFileChange).toHaveBeenCalledTimes(1)
    expect(enabled.shown).toBe(true)
    const disabled = dropFile(true)
    expect(disabled.onFileChange).not.toHaveBeenCalled()
    expect(disabled.shown).toBe(false)
  })
})
