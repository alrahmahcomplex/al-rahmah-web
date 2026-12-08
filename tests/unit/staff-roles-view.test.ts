import { describe, expect, it } from "vitest"

import { roleView, type Viewer } from "@/app/staff/roles/view"
import type { StaffAndRoles } from "@/lib/services/staff-admin"

// The roles as Staff and roles reads them: the Administrator manages the
// Manager, the Manager manages Admissions Staff (#241).
const DATA: StaffAndRoles = {
  permissions: [],
  roles: [
    { id: "admin", name: "Administrator", permissions: ["leads.view"], retired: false, activeHolders: 1, manages: ["manager"] },
    { id: "manager", name: "Admissions Manager", permissions: ["leads.view"], retired: false, activeHolders: 2, manages: ["staff"] },
    { id: "staff", name: "Admissions Staff", permissions: ["leads.view", "leads.edit"], retired: false, activeHolders: 2, manages: [] },
    { id: "accountant", name: "Accountant", permissions: ["payments.view"], retired: false, activeHolders: 1, manages: [] },
    { id: "receptionist", name: "Receptionist", permissions: ["leads.view"], retired: true, activeHolders: 0, manages: [] },
  ],
  staff: [
    { id: "me", name: "Amina Juma", email: "amina@example.test", roleId: "manager", active: true, invited: false },
    { id: "other", name: "Baraka Said", email: "baraka@example.test", roleId: "manager", active: true, invited: false },
    { id: "rehema", name: "Rehema Ali", email: "rehema@example.test", roleId: "staff", active: true, invited: false },
    { id: "juma", name: "Juma Ali", email: "juma@example.test", roleId: "staff", active: true, invited: true },
    { id: "neema", name: "Neema Mushi", email: "neema@example.test", roleId: "accountant", active: true, invited: false },
    { id: "salma", name: "Salma Kombo", email: "salma@example.test", roleId: "receptionist", active: false, invited: false },
  ],
}

const SUPER_ADMIN: Viewer = { id: "sa", superAdmin: true, managedRoleIds: [] }
const ADMINISTRATOR: Viewer = { id: "boss", superAdmin: false, managedRoleIds: ["manager"] }

describe("roleView for the Super Admin", () => {

  it("blocks retiring a role active staff hold, naming them, and allows it once only deactivated staff hold it", () => {
    expect(roleView(DATA, "accountant", SUPER_ADMIN)!.retireBlocked).toBe(
      "Accountant is still held by Neema Mushi. Move them to another role first.",
    )
    const data: StaffAndRoles = { ...DATA, staff: DATA.staff.map((s) => (s.id === "neema" ? { ...s, active: false } : s)) }
    expect(roleView(data, "accountant", SUPER_ADMIN)).toMatchObject({ editable: true, retireBlocked: null })
  })
})

describe("roleView for a role with a managed set", () => {

  it("lets an Administrator manage a fellow Manager, but not themselves", () => {
    const data: StaffAndRoles = {
      ...DATA,
      staff: [...DATA.staff, { id: "boss", name: "Zuhura Bakari", email: "zuhura@example.test", roleId: "admin", active: true, invited: false }],
    }
    const other = roleView(data, "manager", ADMINISTRATOR)!.people.find((p) => p.id === "other")!
    expect(other).toMatchObject({ managesStaff: true, moveTargets: [], deactivateBlocked: null })

    const own = roleView(data, "admin", { ...ADMINISTRATOR, managedRoleIds: ["manager", "admin"] })!.people[0]
    expect(own).toMatchObject({
      isYou: true,
      moveBlocked: "You can't change your own role. The Super Admin, or someone whose role manages yours, has to do it.",
      deactivateBlocked: "You can't deactivate yourself.",
    })
  })
})
