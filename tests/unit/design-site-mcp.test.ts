// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const { answer, answerBody, TOOLS } = await import("@/lib/design-site/mcp")
const { openDoc, svgMarkup, withLinkHelp } = await import("@/lib/design-site/docs")
const { ICONS } = await import("@/components/icons/registry")

// The design site's MCP server (lib/design-site/mcp.ts) and llms.txt give the
// design docs a small page at a time. These run against this checkout.

const call = (args: Record<string, unknown> = {}, name = "kit") => answer({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } })
const textOf = (reply: Awaited<ReturnType<typeof answer>>) => (reply?.result as { content: { text: string }[] }).content[0].text
const failed = (reply: Awaited<ReturnType<typeof answer>>) => (reply?.result as { isError: boolean }).isError

describe("the MCP server", () => {
  it("introduces itself, answering in the client's protocol version when it knows it", async () => {
    const reply = await answer({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } } })
    expect(reply?.result).toMatchObject({ protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "alrahmah-design" } })
    const unknown = await answer({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } })
    expect(unknown?.result).toMatchObject({ protocolVersion: "2025-06-18" })
  })

  it("lists one small read-only tool, so an agent's context stays empty until it designs", async () => {
    const reply = await answer({ jsonrpc: "2.0", id: 3, method: "tools/list" })
    const tools = (reply?.result as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] }).tools
    expect(tools.map((t) => t.name)).toEqual(["kit"])
    expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true)
    expect(TOOLS).toHaveLength(1)
    // What every session pays before it asks anything: the tool list and the server's instructions.
    expect(JSON.stringify(reply?.result).length).toBeLessThan(700)
    const hello = await answer({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
    expect((hello?.result as { instructions: string }).instructions.length).toBeLessThan(200)
  })

  it("opens the start page with no arguments: the rules, then the lists to open next", async () => {
    const start = textOf(await call())
    expect(start).toMatch(/^# Al-Rahmah Complex design kit/)
    expect(start).toContain("1. Use only kit parts.")
    for (const path of ["parts", "rules", "tokens", "icons"]) expect(start).toContain(`- ${path}: `)
    expect(textOf(await call({ path: "" }))).toBe(start)
  })

  it("opens a part as a small page, then its code alone, cut out of the files it shares", async () => {
    expect(textOf(await call({ path: "parts" }))).toContain("Actions: buttons, button-states, folding-button, back-button, go-back-or-home, chip-buttons")
    const part = textOf(await call({ path: "parts/password-field" }))
    expect(part).toMatch(/^# Password field/)
    expect(part).toContain('import { PasswordField } from "@/components/kit"')
    expect(part).toContain("- parts/password-field/code: ")
    expect(part).toContain("- rules/components/inputs: ")
    expect(part).not.toContain("export function")
    const code = textOf(await call({ path: "parts/password-field/code" }))
    expect(code).toContain("export function PasswordField")
    expect(code).toContain(".kit-pass-eye")
    // kit.css holds every part's rules; only this part's come back.
    expect(code).not.toContain(".kit-sheet")
    expect(code).not.toContain(".kit-tbl")
  })

  it("takes a path however it is written, and names near pages for one that is not there", async () => {
    expect(textOf(await call({ path: " /Parts/Buttons/ " }))).toMatch(/^# Buttons/)
    const missing = await call({ path: "parts/button" })
    expect(failed(missing)).toBe(true)
    expect(textOf(missing)).toContain('No page at "parts/button".')
    expect(textOf(missing)).toContain("- parts/buttons: ")
    expect(failed(await call({ path: "rocket/launch" }))).toBe(true)
  })

  it("opens the rules by section, the tokens and one icon", async () => {
    expect(textOf(await call({ path: "rules" }))).toContain("- rules/components: buttons, inputs,")
    expect(textOf(await call({ path: "rules/components/buttons" }))).toMatch(/^## Buttons/)
    expect(textOf(await call({ path: "rules/components" }))).toContain("**The Kit First Rule.**")
    const names = textOf(await call({ path: "tokens" }))
    expect(names).toContain("--gf-indigo,")
    expect(names).not.toContain("#0900bb")
    expect(textOf(await call({ path: "tokens/values" }))).toContain("--gf-indigo: #0900bb")
    const icons = textOf(await call({ path: "icons" }))
    expect(icons).toContain("eye-off")
    expect(icons).not.toContain("<svg")
    expect(textOf(await call({ path: "icons/eye" }))).toContain('<g class="gf-ic-detail"><circle cx="12" cy="12" r="3"></circle></g>')
    expect(svgMarkup(ICONS.smscode.detail)).toContain('stroke-width="0.75"')
  })

  it("finds pages by words: a part, a named rule, a token", async () => {
    expect(textOf(await call({ find: "date" }))).toContain("- parts/date-choice: Date choice.")
    expect(textOf(await call({ find: "kit first" }))).toContain("- rules/components: The Kit First Rule.")
    expect(textOf(await call({ find: "indigo night" }))).toContain("- tokens/values: --gf-indigo-night: ")
    expect(textOf(await call({ find: "zzzz" }))).toContain('Nothing matches "zzzz".')
    expect(failed(await call({ find: "date" }))).toBe(false)
  })

  it("answers nothing to a notification, an error to an unknown method or tool", async () => {
    expect(await answer({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull()
    expect((await answer({ jsonrpc: "2.0", id: 4, method: "resources/list" }))?.error?.code).toBe(-32601)
    expect((await call({}, "delete_everything"))?.error?.code).toBe(-32602)
    expect((await answer({ hello: "world" }))?.error?.code).toBe(-32600)
  })

  it("answers a batch, leaving out its notifications", async () => {
    const replies = await answerBody([
      { jsonrpc: "2.0", id: 5, method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
    ])
    expect(replies).toEqual([{ jsonrpc: "2.0", id: 5, result: {} }])
    expect(await answerBody([{ jsonrpc: "2.0", method: "notifications/initialized" }])).toBeNull()
  })
})

describe("a page that cannot be read", () => {
  // Whatever the test does, the next one gets the real tool and the real console back.
  afterEach(() => vi.restoreAllMocks())

  // A rule file missing from a deployment makes the docs throw: the call says so in its own answer.
  it("is that call's error in the answer's own shape, and the rest of a batch still answers", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(TOOLS[0], "run").mockRejectedValueOnce(new Error("The rule file design/colors.md is missing or empty"))
    const replies = (await answerBody([
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "kit", arguments: { path: "rules/colors" } } },
      { jsonrpc: "2.0", id: 2, method: "ping" },
    ])) as NonNullable<Awaited<ReturnType<typeof answer>>>[]
    expect(replies).toHaveLength(2)
    expect(failed(replies[0])).toBe(true)
    expect(textOf(replies[0])).toContain("could not be read")
    // The caller is told nothing of the server's own files: that goes to the log.
    expect(textOf(replies[0])).not.toContain("design/colors.md")
    expect(replies[1]).toMatchObject({ id: 2, result: {} })
    expect(logged).toHaveBeenCalledOnce()
  })
})

describe("llms.txt", () => {
  it("says on the start page how a link opens a path, on design.alrahmahcomplex.or.tz and off it", async () => {
    const start = (await openDoc(""))!.text
    const live = withLinkHelp(start, "https://design.alrahmahcomplex.or.tz")
    expect(live).toContain("# Al-Rahmah Complex design kit")
    expect(live).toContain("https://design.alrahmahcomplex.or.tz/llms.txt?key=<the same password>&path=<path>")
    const local = withLinkHelp(start, "http://localhost:3100")
    expect(local).toContain("http://localhost:3100/design-api/llms?key=<the same password>&path=<path>")
    expect(local).not.toContain("localhost:3100/llms.txt")
  })
})
