import { describe, expect, it } from "vitest"

import { impliedChanges, PERMISSIONS, RESERVED_PERMISSIONS } from "@/lib/permissions"
import { ROLE_TEMPLATES, roleTemplate, templateLinks } from "@/lib/role-templates"

// The five templates the Super Admin creates roles from (#241).

describe("the role templates", () => {
  it("name only permissions from lib/permissions.ts, never a reserved one, each once", () => {
    for (const template of ROLE_TEMPLATES) {
      for (const permission of template.permissions) {
        expect(PERMISSIONS, template.name).toContain(permission)
        expect(RESERVED_PERMISSIONS, template.name).not.toContain(permission)
      }
      expect(new Set(template.permissions).size, template.name).toBe(template.permissions.length)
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

  it("leaves out a role that already manages the new role's manager, however far down (#615)", () => {
    // A custom tree: Admissions Staff manages a role that manages the Administrator.
    const tree = [
      ...roles.filter((role) => role.id !== "manager"),
      { id: "middle", name: "Middle", retired: false, manages: ["admin"] },
    ].map((role) => (role.id === "staff" ? { ...role, manages: ["middle"] } : role))
    expect(templateLinks(roleTemplate("Admissions Manager")!, tree)).toEqual({ manages: [], managedBy: ["admin"] })
  })
})

describe("impliedChanges (#244)", () => {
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
})
