import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { impliedChanges, PERMISSION_NEEDS, PERMISSIONS, RESERVED_PERMISSIONS, type Permission } from "@/lib/permissions"
import { ROLE_TEMPLATES, roleTemplate, templateLinks } from "@/lib/role-templates"

// The five templates the Super Admin creates roles from (#241).

describe("the role templates", () => {
  it("are the five the owner named, in order", () => {
    expect(ROLE_TEMPLATES.map((t) => t.name)).toEqual([
      "Admissions Staff",
      "Admissions Manager",
      "Accountant",
      "Head Accountant",
      "Administrator",
    ])
  })

  it("name only permissions from lib/permissions.ts, never a reserved one, each once", () => {
    for (const template of ROLE_TEMPLATES) {
      for (const permission of template.permissions) {
        expect(PERMISSIONS, template.name).toContain(permission)
        expect(RESERVED_PERMISSIONS, template.name).not.toContain(permission)
      }
      expect(new Set(template.permissions).size, template.name).toBe(template.permissions.length)
    }
  })

  it("hold leads.view wherever they hold reports.view, and every other permission a held one needs (#244)", () => {
    expect(PERMISSION_NEEDS).toEqual({
      "reports.view": "leads.view",
      "discount_codes.manage": "leads.view",
      "leads.import": "leads.create",
      "leads.export": "leads.view",
      "visits.record": "payments.view",
      "current_students.manage": "leads.view",
      "leads.assign": "leads.view",
    })
    for (const template of ROLE_TEMPLATES) {
      for (const [dependent, needed] of Object.entries(PERMISSION_NEEDS) as [Permission, Permission][]) {
        if (template.permissions.includes(dependent)) expect(template.permissions, template.name).toContain(needed)
      }
    }
  })

  it("hold both schools wherever they view applicants or payments (#615)", () => {
    for (const template of ROLE_TEMPLATES) {
      const views = template.permissions.some((p) => p === "leads.view" || p === "payments.view")
      expect(template.permissions.includes("school.primary"), template.name).toBe(views)
      expect(template.permissions.includes("school.secondary"), template.name).toBe(views)
    }
  })

  it("manage only other templates", () => {
    const names = ROLE_TEMPLATES.map((t) => t.name)
    for (const template of ROLE_TEMPLATES) {
      for (const managed of template.manages) {
        expect(names, template.name).toContain(managed)
        expect(managed, template.name).not.toBe(template.name)
      }
    }
  })

  it("give each managing template the set the owner decided", () => {
    expect(Object.fromEntries(ROLE_TEMPLATES.map((t) => [t.name, t.manages]))).toEqual({
      "Admissions Staff": [],
      "Admissions Manager": ["Admissions Staff"],
      Accountant: [],
      "Head Accountant": ["Accountant"],
      Administrator: ["Admissions Manager", "Head Accountant"],
    })
  })

  it("match the three roles the local seed recreates", () => {
    const seed = readFileSync("supabase/seeds/00_base.sql", "utf8")
    for (const name of ["Admissions Staff", "Admissions Manager", "Accountant"]) {
      const row = new RegExp(`'${name}', array\\[([^\\]]*)\\]`).exec(seed)
      expect(row, name).not.toBeNull()
      const seeded = [...row![1].matchAll(/'([^']+)'/g)].map((match) => match[1]).sort()
      expect(seeded, name).toEqual([...roleTemplate(name)!.permissions].sort())
    }
  })
})

describe("templateLinks", () => {
  const roles = [
    { id: "staff", name: "Admissions Staff", retired: false },
    { id: "manager", name: "admissions manager", retired: false },
    { id: "accountant", name: "Accountant", retired: true },
    { id: "admin", name: "Administrator", retired: false },
  ]

  it("manages the current roles named in the template, and joins the sets of the current roles whose template manages it", () => {
    expect(templateLinks(roleTemplate("Admissions Manager")!, roles)).toEqual({ manages: ["staff"], managedBy: ["admin"] })
    expect(templateLinks(roleTemplate("Admissions Staff")!, roles)).toEqual({ manages: [], managedBy: ["manager"] })
  })

  it("leaves out a role another role already manages (#615)", () => {
    const managed = roles.map((role) => (role.id === "staff" ? { ...role, managed: true } : role))
    expect(templateLinks(roleTemplate("Admissions Manager")!, managed)).toEqual({ manages: [], managedBy: ["admin"] })
  })

  it("leaves out a role that already manages the new role's manager, however far down (#615)", () => {
    // A custom tree: Admissions Staff manages a role that manages the Administrator.
    const tree = [
      ...roles.filter((role) => role.id !== "manager"),
      { id: "middle", name: "Middle", retired: false, manages: ["admin"] },
    ].map((role) => (role.id === "staff" ? { ...role, manages: ["middle"] } : role))
    expect(templateLinks(roleTemplate("Admissions Manager")!, tree)).toEqual({ manages: [], managedBy: ["admin"] })
  })

  it("leaves out retired roles and roles that don't exist yet", () => {
    expect(templateLinks(roleTemplate("Head Accountant")!, roles)).toEqual({ manages: [], managedBy: ["admin"] })
    expect(templateLinks(roleTemplate("Accountant")!, roles)).toEqual({ manages: [], managedBy: [] })
  })
})

describe("impliedChanges (#244)", () => {
  it("ticking View reports also ticks View leads, unless the role holds it", () => {
    expect(impliedChanges([], "reports.view", true)).toEqual(["leads.view"])
    expect(impliedChanges(["leads.view"], "reports.view", true)).toEqual([])
  })

  it("unticking View leads also unticks View reports, when the role holds it", () => {
    expect(impliedChanges(["leads.view", "reports.view"], "leads.view", false)).toEqual(["reports.view"])
    expect(impliedChanges(["leads.view"], "leads.view", false)).toEqual([])
  })

  it("keeps the discount, import and export permissions with what each needs", () => {
    expect(impliedChanges([], "discount_codes.manage", true)).toEqual(["leads.view"])
    expect(impliedChanges([], "leads.export", true)).toEqual(["leads.view"])
    expect(impliedChanges(["leads.view"], "leads.import", true)).toEqual(["leads.create"])
    expect(impliedChanges(["leads.create"], "leads.import", true)).toEqual([])
    expect(impliedChanges(["leads.view", "leads.export", "discount_codes.manage", "reports.view"], "leads.view", false)).toEqual([
      "reports.view",
      "discount_codes.manage",
      "leads.export",
    ])
    expect(impliedChanges(["leads.create", "leads.import"], "leads.create", false)).toEqual(["leads.import"])
  })

  it("gives the Admissions Manager the discount, import and export permissions, and no other template", () => {
    for (const template of ROLE_TEMPLATES) {
      const held = (["discount_codes.manage", "leads.import", "leads.export"] as const).filter((p) => template.permissions.includes(p))
      expect(held, template.name).toEqual(template.name === "Admissions Manager" ? ["discount_codes.manage", "leads.import", "leads.export"] : [])
    }
  })

  it("leaves every other change alone", () => {
    expect(impliedChanges(["leads.view", "reports.view"], "reports.view", false)).toEqual([])
    expect(impliedChanges([], "leads.view", true)).toEqual([])
    expect(impliedChanges(["leads.view", "reports.view"], "payments.view", false)).toEqual([])
  })
})
