import { beforeEach, describe, expect, it, vi } from "vitest"

const jar = vi.hoisted(() => ({
  values: new Map<string, string>(),
  set: vi.fn(),
}))

const navigation = vi.hoisted(() => ({ redirect: vi.fn() }))

vi.mock("next/navigation", () => ({ redirect: navigation.redirect, RedirectType: { replace: "replace", push: "push" } }))
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.values.has(name) ? { name, value: jar.values.get(name) } : undefined),
    set: jar.set,
  }),
}))

import { setLanguage } from "@/app/actions/language"

beforeEach(() => {
  jar.values.clear()
  jar.set.mockReset()
  navigation.redirect.mockReset()
})

function choose(lang: string, returnTo?: string) {
  const formData = new FormData()
  formData.set("lang", lang)
  if (returnTo !== undefined) formData.set("return_to", returnTo)
  return formData
}

describe("setLanguage", () => {
  it.each(["https://example.com/", "//example.com", "/auth", "/by-language/en"])("won't return to %s", async (returnTo) => {
    await setLanguage(choose("en", returnTo))

    expect(jar.set).toHaveBeenCalled()
    expect(navigation.redirect).not.toHaveBeenCalled()
  })
})
