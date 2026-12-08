import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

// lib/office.ts is server-only, which vitest can't load. Stand in a different
// number, so the test shows the page takes the phone from that constant.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/lib/office", () => ({ OFFICE_PHONE: "+255 700 000 001" }))
// The page reads nothing from the request: its language comes from the
// language state it was built for. Any read of the cookies fails this test.
vi.mock("next/headers", () => ({
  cookies: () => {
    throw new Error("the home page must not read the request")
  },
}))
// The home page must render with Supabase down: any use of a Supabase client
// fails this test.
vi.mock("@/utils/supabase/server", () => ({
  createClient: () => {
    throw new Error("the home page must not read Supabase")
  },
}))

import HomePage from "@/app/by-language/[state]/page"
import type { LanguageState } from "@/lib/language-state"

async function renderHome(state: LanguageState = "first") {
  render(await HomePage({ params: Promise.resolve({ state }) }))
}

describe("the home page", () => {
  it("speaks Swahili to a visitor who has not chosen a language", async () => {
    await renderHome()

    expect(screen.getByRole("main")).toHaveAttribute("lang", "sw")
    expect(screen.getByRole("heading", { level: 1, name: "Al-Rahmah Complex" })).toBeInTheDocument()
    expect(screen.getByRole("img", { name: "Al-Rahmah Logo" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Omba sasa" })).toHaveAttribute("href", "/apply")
    expect(screen.getByText(/maadili ya Kiislamu/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Kiswahili" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "false")
  })
})
