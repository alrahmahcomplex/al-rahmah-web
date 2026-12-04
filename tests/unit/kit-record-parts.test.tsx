import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { KeyFacts, NamedField, StickyTools, ValueList, ValuePanel } from "@/components/kit"
import { distinctValues, matchValues, toggleAll, toggleValue } from "@/components/kit/value-list"

// Kit parts for the Marketing Agents build (#666 decisions 24–27): what each
// part does with what it is given. Screenshots in the PR cover the look.

const NINE = ["SHO-041", "ABC-002", "KLM-058", "ZNM-012", "HSJ-007", "BRK-023", "LOH-030", "KAM-018", "MJN-044"]

function List({ values, start = null }: { values: string[]; start?: string[] | null }) {
  const [value, setValue] = useState<string[] | null>(start)
  return (
    <>
      <ValueList label="Code" values={values} value={value} onChange={setValue} />
      <output data-testid="picked">{value === null ? "all" : value.join(",")}</output>
    </>
  )
}

const picked = () => screen.getByTestId("picked").textContent
const box = (name: string) => screen.getByRole("checkbox", { name })

describe("the tick-box value list", () => {
  it("lists each value once, numbers by size and words A to Z", () => {
    expect(distinctValues(["Form 10", "form 2", "Form 2", "ABC"])).toEqual(["ABC", "form 2", "Form 2", "Form 10"])
    expect(distinctValues(["b", "a", "b"])).toEqual(["a", "b"])
  })

  it("starts with every value ticked, and goes back to all once every value is ticked again", () => {
    render(<List values={["B", "A", "A"]} />)
    expect(screen.getAllByRole("checkbox").map((b) => b.textContent)).toEqual(["Select all", "A", "B"])
    expect(box("Select all")).toHaveAttribute("aria-checked", "true")
    fireEvent.click(box("A"))
    expect(picked()).toBe("B")
    expect(box("Select all")).toHaveAttribute("aria-checked", "mixed")
    fireEvent.click(box("A"))
    expect(picked()).toBe("all")
  })

  it("clears every value with Select all, and ticks them all back", () => {
    render(<List values={["A", "B"]} />)
    fireEvent.click(box("Select all"))
    expect(picked()).toBe("")
    expect(box("Select all")).toHaveAttribute("aria-checked", "false")
    fireEvent.click(box("Select all"))
    expect(picked()).toBe("all")
  })

  it("has no search box with 8 values, and one with 9", () => {
    const { unmount } = render(<List values={NINE.slice(0, 8)} />)
    expect(screen.queryByRole("searchbox")).toBeNull()
    unmount()
    render(<List values={NINE} />)
    expect(screen.getByRole("searchbox", { name: "Search the Code list" })).toBeInTheDocument()
  })

  it("narrows to what matches, and Select all shown ticks or clears only those", () => {
    render(<List values={NINE} />)
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "k" } })
    expect(screen.getAllByRole("checkbox").map((b) => b.textContent)).toEqual(["Select all shown", "BRK-023", "KAM-018", "KLM-058"])
    fireEvent.click(box("Select all shown"))
    expect(picked()?.split(",").sort()).toEqual(NINE.filter((v) => !v.includes("K")).sort())
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing" } })
    expect(screen.getByText("Nothing matches.")).toBeInTheDocument()
  })

  it("matches typed figures across spaces and signs, and words in any case or accent", () => {
    expect(matchValues(["+255 712 345 678", "+255 754 000 111"], "0712 345")).toEqual(["+255 712 345 678"])
    expect(matchValues(["0712 345 678", "0754 000 111"], "+255 712")).toEqual(["0712 345 678"])
    expect(matchValues(["HSJ-007", "TZS 100,000"], "2557")).toEqual([])
    expect(matchValues(["Zawadi", "Zaïna"], "ZAI")).toEqual(["Zaïna"])
    expect(matchValues(["SHO-041", "SKO-041"], "sho-0")).toEqual(["SHO-041"])
  })

  it("matches figures exactly as typed, so leading zeros count", () => {
    expect(matchValues(["SHO-041", "ABC-141", "ABC-410", "TZS 41,000"], "041")).toEqual(["SHO-041"])
    expect(matchValues(["HSJ-007", "ABC-070", "XYZ-017"], "007")).toEqual(["HSJ-007"])
  })

  it("in its panel, resets to every value and closes on Done", () => {
    const done = vi.fn()
    function Panel() {
      const [value, setValue] = useState<string[] | null>(["A"])
      return (
        <>
          <ValuePanel label="Code" values={["A", "B"]} value={value} onChange={setValue} clearLabel="Show every code" onDone={done} />
          <output data-testid="picked">{value === null ? "all" : value.join(",")}</output>
        </>
      )
    }
    render(<Panel />)
    expect(picked()).toBe("A")
    fireEvent.click(screen.getByRole("button", { name: "Show every code" }))
    expect(picked()).toBe("all")
    expect(screen.getByRole("button", { name: "Show every code" })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(done).toHaveBeenCalledOnce()
  })

  it("keeps picks in the list's order and drops values no longer in the column", () => {
    expect(toggleValue(["A", "B", "C"], ["C", "Z"], "A")).toEqual(["A", "C"])
    expect(toggleAll(["A", "B", "C"], ["A"], ["B", "C"])).toBeNull()
  })
})

describe("the key facts strip", () => {
  it("names each fact over its value, at most four", () => {
    render(
      <KeyFacts
        facts={[
          { name: "Code", value: "SKO-041", code: true, action: <button type="button">Copy</button> },
          { name: "Mobile", value: "0712 345 678", href: "tel:+255712345678" },
          { name: "Interview discount", value: "TZS 50,000", note: "Standard" },
          { name: "Account", value: "After approval", quiet: true },
          { name: "Fifth", value: "never shown" },
        ]}
      />,
    )
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Code", "Mobile", "Interview discount", "Account"])
    expect(screen.getByRole("link", { name: "0712 345 678" })).toHaveAttribute("href", "tel:+255712345678")
    expect(screen.getByText("Standard")).toBeInTheDocument()
    // The action follows the code, beside it, not inside the code's own box.
    expect(screen.getByRole("button", { name: "Copy" }).previousElementSibling).toHaveTextContent("SKO-041")
    expect(screen.queryByText("never shown")).toBeNull()
  })
})

describe("the named field for words and the locked field", () => {
  it("names a words box by its label", () => {
    render(<NamedField id="n" name="Full name" icon="user" words defaultValue="SALUM KHAMIS OMARY" />)
    expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("SALUM KHAMIS OMARY")
  })

  it("keeps a locked box read-only, reachable, and described by its reason", () => {
    render(<NamedField id="code" name="Code" icon="tag" value="KLM-058" locked="3 applicants carry this code, so it stays." aria-describedby="other" />)
    const input = screen.getByRole("textbox", { name: "Code" })
    expect(input).toHaveAttribute("readonly")
    expect(input).not.toBeDisabled()
    expect(input).toHaveAccessibleDescription(/3 applicants carry this code, so it stays\./)
    expect(input.getAttribute("aria-describedby")).toBe("other code-why")
  })
})

describe("the stuck toolbar's room for the folded plus", () => {
  it("gives the room between the toolbar's right edge and the stage's as --kit-stage-r", () => {
    const box = (left: number, right: number) => ({ left, right, top: 0, bottom: 40, width: right - left, height: 40, x: left, y: 0, toJSON: () => ({}) })
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("ns-stage")) return box(240, 1366) as DOMRect
      if (this.classList.contains("kit-stick")) return box(280, 1310) as DOMRect
      return box(0, 1400) as DOMRect
    })
    const { container } = render(
      <div className="ns-stage">
        <div data-stage-scroll="">
          <StickyTools>tools</StickyTools>
        </div>
      </div>,
    )
    expect((container.querySelector(".kit-stick") as HTMLElement).style.getPropertyValue("--kit-stage-r")).toBe("56px")
    spy.mockRestore()
  })
})
