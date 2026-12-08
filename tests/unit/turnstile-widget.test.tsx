import { act, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

type RenderOptions = Record<string, unknown> & {
  callback?: () => void
  "before-interactive-callback"?: () => void
  "error-callback"?: (code: string) => boolean
  "unsupported-callback"?: () => void
  "expired-callback"?: () => void
}

function fakeTurnstile() {
  return {
    render: vi.fn<(container: HTMLElement, options: RenderOptions) => string>(() => "widget-1"),
    reset: vi.fn(),
    remove: vi.fn(),
  }
}

let turnstile: ReturnType<typeof fakeTurnstile>

async function loadWidget() {
  return (await import("@/components/turnstile-widget")).TurnstileWidget
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA")
  turnstile = fakeTurnstile()
  Object.assign(window, { turnstile })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (window as { turnstile?: unknown }).turnstile
  document.querySelectorAll("script").forEach((script) => script.remove())
})

function lastOptions() {
  return turnstile.render.mock.calls.at(-1)![1]
}

describe("TurnstileWidget", () => {
  it("renders a managed widget that shows only when Cloudflare needs a click", async () => {
    const TurnstileWidget = await loadWidget()
    render(<TurnstileWidget action="admission" language="en" />)

    await waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(1))
    expect(lastOptions()).toMatchObject({
      sitekey: "1x00000000000000000000AA",
      action: "admission",
      theme: "auto",
      appearance: "interaction-only",
      language: "en",
    })
    // Managed mode is the widget's own setting in Cloudflare; the page never
    // asks for execute-on-demand.
    expect(lastOptions()).not.toHaveProperty("execution")
  })

  // The agent sign-up's quiet check (owner, prototype v5): the form says what
  // the check is doing itself, and Run the check again draws it anew.
  it("reports what the check is doing, with the token once there is one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const TurnstileWidget = await loadWidget()
    const onStatus = vi.fn()
    render(<TurnstileWidget action="agent" language="en" quiet onStatus={onStatus} />)
    await waitFor(() => expect(turnstile.render).toHaveBeenCalled())
    expect(onStatus).toHaveBeenLastCalledWith("checking", null)

    act(() => (lastOptions().callback as unknown as (token: string) => void)("token-1"))
    expect(onStatus).toHaveBeenLastCalledWith("ready", "token-1")
    act(() => lastOptions()["expired-callback"]!())
    expect(onStatus).toHaveBeenLastCalledWith("checking", null)
    act(() => lastOptions()["before-interactive-callback"]!())
    expect(onStatus).toHaveBeenLastCalledWith("needsClick", null)
    act(() => {
      lastOptions()["error-callback"]!("300030")
      lastOptions()["error-callback"]!("300030")
    })
    expect(onStatus).toHaveBeenLastCalledWith("failed", null)
  })

  it("loads the script again on a later mount when it loaded without defining turnstile", async () => {
    delete (window as { turnstile?: unknown }).turnstile
    vi.spyOn(console, "error").mockImplementation(() => {})
    const TurnstileWidget = await loadWidget()
    const first = render(<TurnstileWidget action="admission" language="sw" />)

    await act(async () => {
      document.querySelector(`script[src="${SCRIPT_SRC}"]`)!.dispatchEvent(new Event("load"))
    })
    expect(document.querySelectorAll(`script[src="${SCRIPT_SRC}"]`)).toHaveLength(0)
    expect(screen.getByRole("alert")).toHaveTextContent("Ukaguzi wa usalama haukuweza kufunguka.")
    first.unmount()

    render(<TurnstileWidget action="admission" language="sw" />)
    const retry = document.querySelectorAll(`script[src="${SCRIPT_SRC}"]`)
    expect(retry).toHaveLength(1)

    Object.assign(window, { turnstile })
    act(() => {
      retry[0].dispatchEvent(new Event("load"))
    })

    await waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(1))
  })
})
