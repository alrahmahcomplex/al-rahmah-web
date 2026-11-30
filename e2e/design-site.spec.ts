import { randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"

import { DESIGN_PASSWORD, openDesign } from "./design"
import { expect, test } from "./staff-test"

// The design site (prototype v6): the lock screen, the Design system page's
// sections in the sidebar and its search, Connect an AI, llms.txt and the MCP
// server. Locally it is /design; design.alrahmahcomplex.or.tz serves the same
// pages at its root (tests/unit/design-site-hosts.test.ts). Each test gives
// its own address in x-real-ip, so the wrong-password limit counts it alone.

const asAddress = (page: Page) => page.setExtraHTTPHeaders({ "x-real-ip": `10.${randomUUID()}` })

test.describe("the lock screen", () => {
  test("asks for the password, says when it is wrong, opens the page in place, and locks again", async ({ page }) => {
    await asAddress(page)
    await page.goto("/design/connect")
    const password = page.getByRole("textbox", { name: "Password" })
    await expect(page.getByRole("heading", { name: "Design system", exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Connect an AI" })).toHaveCount(0)

    await page.getByRole("button", { name: "Open" }).click()
    await expect(password).toHaveAccessibleDescription("Enter the password.")

    await password.fill("not the password")
    await page.getByRole("button", { name: "Show password" }).click()
    await expect(password).toHaveAttribute("type", "text")
    await expect(page.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true")
    await page.getByRole("button", { name: "Open" }).click()
    await expect(password).toHaveAccessibleDescription("That password isn’t right. Check it and try again.")
    await expect(password).toHaveAttribute("aria-invalid", "true")

    await password.fill(DESIGN_PASSWORD)
    await page.getByRole("button", { name: "Open" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Connect an AI" })).toBeVisible()
    await expect(page).toHaveURL(/\/design\/connect$/)

    // The browser stays open: another design page opens straight away.
    await page.goto("/design")
    await expect(page.getByRole("heading", { level: 1, name: "Design system" })).toBeVisible()

    await page.getByRole("banner").getByRole("button", { name: /Open.*For 30 days/ }).click()
    await page.getByRole("button", { name: "Lock this browser" }).click()
    await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible()
  })
})

test.describe("the design docs", () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test("the start page gives the rules, then every part as a link to its own page", async ({ page }) => {
    await openDesign(page)
    await expect(page.getByRole("heading", { level: 1, name: "Design system" })).toBeVisible()
    const rules = page.getByRole("region", { name: "Rules" })
    await expect(rules.getByRole("link", { name: /Use only kit parts/ })).toBeVisible()
    // No part is drawn here: the page is a list.
    await expect(page.getByRole("region", { name: "Password field" })).toHaveCount(0)

    await page.getByRole("region", { name: "Inputs" }).getByRole("link", { name: "Password field" }).click()
    await expect(page).toHaveURL(/\/design\/parts\/password-field$/)
    await expect(page.getByRole("heading", { level: 1, name: "Password field" })).toBeVisible()
  })

  test("a part's page shows that part alone, how to import it, and its rules", async ({ page }) => {
    await openDesign(page, "/design/parts/password-field")
    await expect(page).toHaveTitle("Password field · Al-Rahmah Complex")
    const card = page.getByRole("region", { name: "Password field" })
    const field = card.getByRole("textbox", { name: "Example password, filled" })
    await expect(field).toHaveAttribute("type", "password")
    await card.getByRole("button", { name: "Show password" }).last().click()
    await expect(field).toHaveAttribute("type", "text")
    await card.getByRole("button", { name: "Hide password" }).click()
    await expect(field).toHaveAttribute("type", "password")
    // No other part is on the page.
    await expect(page.getByRole("region", { name: "Colour" })).toHaveCount(0)

    await expect(page.getByRole("region", { name: "Use it" })).toContainText('import { PasswordField } from "@/components/kit"')
    await expect(page.getByRole("region", { name: "Use it" })).toContainText("parts/password-field")
    await page.getByRole("region", { name: "Rules" }).getByRole("link", { name: "Inputs" }).click()
    await expect(page).toHaveURL(/\/design\/rules\/components\/inputs$/)
    await expect(page.getByRole("heading", { level: 1, name: "Inputs" })).toBeVisible()
  })

  test("the sidebar lists the parts as pages, marks the one on screen and opens its group", async ({ page }) => {
    await openDesign(page, "/design/parts/timeline")
    const sidebar = page.getByRole("complementary", { name: "Sidebar" })
    await expect(sidebar.getByRole("link", { name: "Design system" })).toHaveAttribute("aria-current", "page")
    await expect(sidebar.getByRole("button", { name: "Layout and lists" })).toHaveAttribute("aria-expanded", "true")
    await expect(sidebar.getByRole("link", { name: "Timeline" })).toHaveAttribute("aria-current", "page")

    await sidebar.getByRole("button", { name: "Inputs" }).click()
    await expect(sidebar.getByRole("button", { name: "Inputs" })).toHaveAttribute("aria-expanded", "true")
    await expect(sidebar.getByRole("button", { name: "Layout and lists" })).toHaveAttribute("aria-expanded", "false")
    await sidebar.getByRole("link", { name: /Password field/ }).click()
    await expect(page).toHaveURL(/\/design\/parts\/password-field$/)
    await expect(sidebar.getByRole("link", { name: /Password field/ })).toHaveAttribute("aria-current", "page")
    await expect(sidebar.locator(".ns-sub-link[aria-current]")).toHaveCount(1)

    // The chevron folds the list away.
    await sidebar.getByRole("button", { name: "Design system sections" }).click()
    await expect(sidebar.getByRole("link", { name: /Password field/ })).toHaveCount(0)
  })

  test("the rules open by section, from the list down to one sub-section", async ({ page }) => {
    await openDesign(page, "/design/rules")
    await expect(page.getByRole("heading", { level: 1, name: "Rules" })).toBeVisible()
    const sidebar = page.getByRole("complementary", { name: "Sidebar" })
    await expect(sidebar.getByRole("link", { name: "Rules" })).toHaveAttribute("aria-current", "page")
    await page.getByRole("region", { name: "Sections" }).getByRole("link", { name: "Components" }).click()
    await expect(page).toHaveURL(/\/design\/rules\/components$/)
    await expect(page.getByText("The Kit First Rule.")).toBeVisible()
    await page.getByRole("region", { name: "In this section" }).getByRole("link", { name: "Buttons" }).click()
    await expect(page).toHaveURL(/\/design\/rules\/components\/buttons$/)
    await expect(page.getByRole("heading", { level: 1, name: "Buttons" })).toBeVisible()
    // The page before it is a link in the title's line.
    await page.getByRole("link", { name: "Components", exact: true }).click()
    await expect(page).toHaveURL(/\/design\/rules\/components$/)
  })

  test("the search narrows the parts on the start page, and opens it from another page", async ({ page }) => {
    await openDesign(page)
    const search = page.getByRole("searchbox", { name: "Search the design system" })
    await search.fill("password")
    await expect(page.getByRole("link", { name: /Password field/ }).last()).toBeVisible()
    await expect(page.getByRole("region", { name: "Foundations" })).toHaveCount(0)
    await expect(page.getByRole("region", { name: "Rules" })).toHaveCount(0)
    await search.fill("nothing-is-called-this")
    await expect(page.getByText("No part matches")).toBeVisible()
    await search.fill("")
    await expect(page.getByRole("region", { name: "Foundations" })).toBeVisible()

    await openDesign(page, "/design/parts/timeline")
    await page.getByRole("searchbox", { name: "Search the design system" }).fill("toast")
    await expect(page).toHaveURL(/\/design$/)
    await expect(page.getByRole("region", { name: "Feedback" }).getByRole("link", { name: /Toast/ })).toBeVisible()
  })

  test("a page of the docs is locked like every design page", async ({ page }) => {
    await page.goto("/design/parts/buttons")
    await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible()
    await expect(page.getByRole("region", { name: "Buttons" })).toHaveCount(0)
    await page.goto("/design/rules/components/buttons")
    await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible()
    await expect(page.getByText("ShuleFasta")).toHaveCount(0)
  })
})

test.describe("Connect an AI", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] })

  test("shows the password as dots, and the copy buttons copy the real one", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await openDesign(page, "/design/connect")
    await expect(page.getByRole("heading", { level: 1, name: "Connect an AI" })).toBeVisible()
    await expect(page.getByText(DESIGN_PASSWORD)).toHaveCount(0)

    await page.getByRole("button", { name: "Copy link" }).click()
    // Off design.alrahmahcomplex.or.tz the link names the app's own address, which answers here.
    const link = `http://localhost:3100/design-api/llms?key=${encodeURIComponent(DESIGN_PASSWORD)}`
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(link)
    expect((await page.request.get(link, { headers: { "x-real-ip": `10.${randomUUID()}` } })).status()).toBe(200)

    await page.getByRole("tab", { name: "Codex" }).click()
    await page.getByRole("button", { name: "Copy settings", exact: true }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(`Authorization = "Bearer ${DESIGN_PASSWORD}"`)

    // Antigravity's settings file names the address serverUrl.
    await page.getByRole("tab", { name: "Antigravity" }).click()
    await expect(page.getByRole("tabpanel", { name: "Antigravity" })).toContainText("~/.gemini/config/mcp_config.json")
    await page.getByRole("button", { name: "Copy settings", exact: true }).click()
    // The copy is written a moment after the press: wait for Antigravity's settings, not Codex's from above.
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("serverUrl")
    const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText())) as { mcpServers: Record<string, { serverUrl: string; headers: Record<string, string> }> }
    expect(copied.mcpServers["alrahmah-design"]).toEqual({ serverUrl: "http://localhost:3100/design-api/mcp", headers: { Authorization: `Bearer ${DESIGN_PASSWORD}` } })

    // Any other agent's settings sit under the tabs, with a copy button of their own.
    await page.getByRole("button", { name: "Copy settings for another agent" }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('"url": "http://localhost:3100/design-api/mcp"')
    // The copy holds the real password, where the page shows dots.
    const other = JSON.parse(await page.evaluate(() => navigator.clipboard.readText())) as Record<string, { url: string; headers: Record<string, string> }>
    expect(other["alrahmah-design"]).toEqual({ url: "http://localhost:3100/design-api/mcp", headers: { Authorization: `Bearer ${DESIGN_PASSWORD}` } })
  })

  test("a part pressed in the sidebar here opens that part's page", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openDesign(page, "/design/connect")
    await expect(page.locator('[data-shell="new"][data-live]')).toBeVisible()
    const sidebar = page.getByRole("complementary", { name: "Sidebar" })
    // No part is on this page, so none is marked.
    await expect(sidebar.locator('.ns-sub-link[aria-current]')).toHaveCount(0)
    await sidebar.getByRole("button", { name: "Inputs" }).click()
    await sidebar.getByRole("link", { name: /Password field/ }).click()
    await expect(page).toHaveURL(/\/design\/parts\/password-field$/)
    await expect(page.getByRole("region", { name: "Password field" })).toBeVisible()
    await expect(sidebar.getByRole("link", { name: /Password field/ })).toHaveAttribute("aria-current", "page")
  })
})

test.describe("llms.txt and the MCP server", () => {
  const address = () => ({ "x-real-ip": `10.${randomUUID()}` })

  test("llms.txt needs the password in the link, then gives the start page, one page by its path, or a search", async ({ request }) => {
    const refused = await request.get("/design-api/llms", { headers: address() })
    expect(refused.status()).toBe(401)

    const page = await request.get(`/design-api/llms?key=${encodeURIComponent(DESIGN_PASSWORD)}`, { headers: address() })
    expect(page.status()).toBe(200)
    expect(page.headers()["content-type"]).toContain("text/plain")
    const text = await page.text()
    expect(text).toContain("# Al-Rahmah Complex design kit")
    expect(text).toContain("- parts: ")
    // The start page says how a link opens the paths it names.
    expect(text).toContain("/design-api/llms?key=<the same password>&path=<path>")
    // Small: the start page, not the whole design system.
    expect(text.length).toBeLessThan(2000)

    const key = encodeURIComponent(DESIGN_PASSWORD)
    const part = await request.get(`/design-api/llms?key=${key}&path=parts/code-block`, { headers: address() })
    expect(await part.text()).toContain('import { CodeBlock } from "@/components/kit"')
    const code = await request.get(`/design-api/llms?key=${key}&path=parts/code-block/code`, { headers: address() })
    expect(await code.text()).toContain("export function CodeBlock")
    const found = await request.get(`/design-api/llms?key=${key}&find=kit+first`, { headers: address() })
    expect(await found.text()).toContain("- rules/components: The Kit First Rule.")
    const missing = await request.get(`/design-api/llms?key=${key}&path=parts/rocket`, { headers: address() })
    expect(missing.status()).toBe(404)
  })

  test("the MCP server needs the password in a header, then answers JSON-RPC", async ({ request }) => {
    const rpc = (body: unknown, auth = true) =>
      request.post("/design-api/mcp", { headers: { ...address(), ...(auth ? { Authorization: `Bearer ${DESIGN_PASSWORD}` } : {}) }, data: body })

    expect((await rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, false)).status()).toBe(401)

    const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } })
    expect(await init.json()).toMatchObject({ result: { serverInfo: { name: "alrahmah-design" } } })
    expect((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status()).toBe(202)

    // On the server as it is deployed, the docs read the code from the files that travel with the function.
    const call = (args: Record<string, string>) => rpc({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "kit", arguments: args } }).then((reply) => reply.json())
    expect((await call({})).result.content[0].text).toContain("# Al-Rahmah Complex design kit")
    const part = (await call({ path: "parts/buttons" })).result.content[0].text
    expect(part).toContain('import { Button, RoundButton } from "@/components/kit"')
    expect(part).toContain("- parts/buttons/example: ")
    expect((await call({ path: "parts/buttons/code/button" })).result.content[0].text).toContain("export function Button")
    expect((await call({ path: "parts/buttons/example" })).result.content[0].text).toContain("function ButtonsCard()")

    expect((await request.get("/design-api/mcp")).status()).toBe(405)
  })
})
