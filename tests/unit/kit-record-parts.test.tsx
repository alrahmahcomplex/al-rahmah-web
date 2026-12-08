import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it } from "vitest"

import { NamedField, ValueList } from "@/components/kit"
import { matchValues, toggleAll, toggleValue } from "@/components/kit/value-list"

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

  it("keeps picks in the list's order and drops values no longer in the column", () => {
    expect(toggleValue(["A", "B", "C"], ["C", "Z"], "A")).toEqual(["A", "C"])
    expect(toggleAll(["A", "B", "C"], ["A"], ["B", "C"])).toBeNull()
  })
})

describe("the named field for words and the locked field", () => {

  it("keeps a locked box read-only, reachable, and described by its reason", () => {
    render(<NamedField id="code" name="Code" icon="tag" value="KLM-058" locked="3 applicants carry this code, so it stays." aria-describedby="other" />)
    const input = screen.getByRole("textbox", { name: "Code" })
    expect(input).toHaveAttribute("readonly")
    expect(input).not.toBeDisabled()
    expect(input).toHaveAccessibleDescription(/3 applicants carry this code, so it stays\./)
    expect(input.getAttribute("aria-describedby")).toBe("other code-why")
  })
})
