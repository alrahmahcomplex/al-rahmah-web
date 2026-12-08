import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const stubs = vi.hoisted(() => ({ signIn: vi.fn(), reset: vi.fn(), reveal: vi.fn(() => false), token: "XXXX.DUMMY.TOKEN.XXXX" }))

vi.mock("@/app/auth/actions", () => ({ signIn: stubs.signIn }))

// Turnstile's widget, as far as the form sees it: the hidden token field it
// adds, empty while the check is still running, its reset, and reveal, which
// says whether the check is showing its own message.
vi.mock("@/components/turnstile-widget", async () => {
  const { useImperativeHandle } = await import("react")
  return {
    TurnstileWidget: ({ action, ref }: { action: string; ref?: React.Ref<{ reset(): void; reveal(): boolean }> }) => {
      useImperativeHandle(ref, () => ({ reset: stubs.reset, reveal: stubs.reveal }))
      return <input type="hidden" name="cf-turnstile-response" data-action={action} value={stubs.token} readOnly />
    },
  }
})

import { LoginForm } from "@/app/auth/login-form"

beforeEach(() => {
  stubs.signIn.mockReset().mockResolvedValue({ error: "invalid-credentials" })
  stubs.reset.mockReset()
  stubs.reveal.mockReset().mockReturnValue(false)
  stubs.token = "XXXX.DUMMY.TOKEN.XXXX"
})

async function submit(email: string, password: string, button: string) {
  for (const [label, value] of [
    [/^(Email or mobile number|Barua pepe au namba ya simu)$/, email],
    [/^(Password|Nenosiri)$/, password],
  ] as const) {
    await userEvent.clear(screen.getByLabelText(label))
    await userEvent.type(screen.getByLabelText(label), value)
  }
  await userEvent.click(screen.getByRole("button", { name: button }))
}

describe("the one sign-in form", () => {

  it("shows an outlined link to the other host when signed in on the wrong host (#539)", async () => {
    stubs.signIn.mockResolvedValue({ error: "wrong-host", expected: "agents" })
    render(<LoginForm language="en" notice={null} />)

    await submit("amina@example.test", "right-password", "Log In")

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("This account holds a Discount code. Your pages are now at agents.alrahmahcomplex.or.tz.")
    const link = screen.getByRole("link", { name: "Go to your pages" })
    expect(link).toHaveAttribute("href", "https://agents.alrahmahcomplex.or.tz/auth?from=moved")
    expect(link).toHaveClass("kit-ghost")
  })

  it("sends nothing while the security check has no token, and says to wait", async () => {
    stubs.token = ""
    render(<LoginForm language="sw" notice={null} />)

    await submit("neema@example.test", "a-password", "Ingia")

    expect(await screen.findByRole("alert")).toHaveTextContent("Subiri ukaguzi wa usalama ukamilike, kisha uingie.")
    expect(stubs.signIn).not.toHaveBeenCalled()
    expect(stubs.reset).not.toHaveBeenCalled()
  })

  // A value attribute can be read by injected CSS (attribute selectors) or a
  // browser extension, so the typed password must live only in the box (#278).
  it("never copies the typed password into the box's value attribute", async () => {
    stubs.signIn.mockResolvedValue({ error: "check-failed" })
    render(<LoginForm language="en" notice={null} />)
    const password = screen.getByLabelText("Password")

    await userEvent.type(password, "secret-password")
    expect(password.getAttribute("value") ?? "").toBe("")
    await userEvent.click(screen.getByRole("button", { name: "Show password" }))
    expect(password.getAttribute("value") ?? "").toBe("")

    await submit("someone@example.test", "secret-password", "Log In")
    await screen.findByRole("alert")
    expect(password).toHaveValue("secret-password")
    expect(password.getAttribute("value") ?? "").toBe("")
  })

  it("shows a refused security check as a check message, not a wrong password, and gets a fresh token", async () => {
    stubs.signIn.mockResolvedValue({ error: "check-failed" })
    render(<LoginForm language="en" notice={null} />)

    await submit("neema@example.test", "a-password", "Log In")

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("The security check didn't finish. Try again.")
    expect(alert).not.toHaveTextContent("captcha_failed")
    expect(alert).not.toHaveTextContent("Wrong email, mobile number or password.")
    expect(stubs.reset).toHaveBeenCalledTimes(1)
  })
})
