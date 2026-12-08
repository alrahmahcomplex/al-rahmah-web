import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import Link from "next/link"
import { beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({
  addRole: vi.fn(),
  correctStaffMemberName: vi.fn(),
  deactivateStaffMember: vi.fn(),
  inviteStaffMember: vi.fn(),
  moveStaffMember: vi.fn(),
  reactivateRoleNow: vi.fn(),
  reactivateStaffMember: vi.fn(),
  renameRoleTo: vi.fn(),
  resendStaffInvite: vi.fn(),
  retireRoleNow: vi.fn(),
  saveRole: vi.fn(),
  declineAccess: vi.fn(),
  sendStaffResetLink: vi.fn(),
}))
vi.mock("@/app/staff/roles/actions", () => actions)
const push = vi.hoisted(() => vi.fn())
// Leaving with unsaved changes replaces the page's history copy; both count as going there.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: push }) }))
import { RolePane } from "@/app/staff/roles/role-pane"
import type { PersonView, RoleView } from "@/app/staff/roles/view"
import type { WaitingAccessRequest } from "@/lib/services/access-requests"
import type { PermissionOption } from "@/lib/services/staff-admin"

// The redesign (#331) restyled every control on Staff and roles. These
// check that each one still calls the same server action with the same
// arguments, and asks first where it asked before.

const PERMISSIONS: PermissionOption[] = [
  { name: "leads.view", label: "View applicants and their history" },
  { name: "payments.record", label: "Record payments and maintain fees" },
]

const person = (overrides: Partial<PersonView>): PersonView => ({
  id: "p-1",
  name: "Asha Fixture",
  email: "asha@example.test",
  active: true,
  status: "Active",
  canResendInvite: false,
  canSendReset: true,
  isYou: false,
  managesStaff: false,
  moveTargets: [
    { id: "r-acc", name: "Accountant", managesStaff: false },
    { id: "r-boss", name: "Head Office", managesStaff: true },
  ],
  moveBlocked: null,
  deactivateBlocked: null,
  reactivateBlocked: null,
  ...overrides,
})

const ROLE: RoleView = {
  id: "r-man",
  name: "Admissions Manager",
  permissions: ["leads.view"],
  retired: false,
  activeHolders: 2,
  manages: ["r-staff"],
  isYours: false,
  canEditRoles: true,
  editable: true,
  canEditPermissions: true,
  permissionsEditable: true,
  managed: true,
  managesStaff: true,
  managesNames: ["Admissions Staff"],
  managedOptions: [
    { id: "r-staff", name: "Admissions Staff", checked: true, retired: false },
    { id: "r-acc", name: "Accountant", checked: false, retired: false },
  ],
  retireBlocked: null,
  inviteBlocked: null,
  subtitle: "Select what this role can do, then press Save changes. Everyone in the role gets the change on their next click.",
  people: [
    person({}),
    person({ id: "p-2", name: "Baraka Lead", email: "baraka@example.test", managesStaff: true }),
    person({ id: "p-3", name: "Chausiku Gone", email: "chausiku@example.test", active: false, status: "Deactivated", canSendReset: false }),
    person({ id: "p-4", name: "Dua Invited", email: "dua@example.test", status: "Invited", canResendInvite: true, canSendReset: false }),
  ],
}

const OK = { ok: true, message: "Done." }

function renderPane(
  role: RoleView = ROLE,
  permissions: PermissionOption[] = PERMISSIONS,
  children: React.ReactNode = null,
  requests: readonly WaitingAccessRequest[] = [],
) {
  return render(
    <RolePane role={role} permissions={permissions} requests={requests}>
      {children}
    </RolePane>,
  )
}

const saveBar = () => screen.queryByRole("region", { name: "Unsaved changes" })

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(OK)
  push.mockReset()
})

describe("Staff and roles controls", () => {

  it("keeps every selection when the save is refused or the connection drops", async () => {
    const user = userEvent.setup()
    actions.saveRole.mockResolvedValueOnce({ ok: false, message: "The change could not be saved. Try again in a moment." })
    renderPane()
    await user.click(screen.getByRole("checkbox", { name: "Record payments and maintain fees" }))
    await user.click(within(saveBar()!).getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(screen.getByTestId("role-outcome")).toHaveTextContent("Nothing was saved."))
    expect(screen.getByTestId("role-outcome")).toHaveTextContent("Your 1 change is still shown below. Press Save changes to try again.")
    expect(screen.getByRole("checkbox", { name: "Record payments and maintain fees" })).toBeChecked()
    expect(within(saveBar()!).getByText("1 change not saved")).toBeInTheDocument()

    actions.saveRole.mockRejectedValueOnce(new Error("network"))
    await user.click(await within(saveBar()!).findByRole("button", { name: "Save changes" }))
    await waitFor(() =>
      expect(screen.getByTestId("role-outcome")).toHaveTextContent("The connection dropped before the changes reached the database."),
    )
    expect(saveBar()).not.toBeNull()
  })

  it("asks before leaving with unsaved changes: keep editing, or leave without saving", async () => {
    const user = userEvent.setup()
    renderPane(ROLE, PERMISSIONS, <Link href="/staff/home">Home</Link>)

    // Nothing changed: the link is left alone.
    const home = screen.getByRole("link", { name: "Home" })
    home.addEventListener("click", (event) => event.preventDefault())
    await user.click(home)
    expect(screen.queryByRole("dialog", { name: "Save your changes to Admissions Manager?" })).toBeNull()

    await user.click(screen.getByRole("checkbox", { name: "Record payments and maintain fees" }))
    await user.click(home)
    let sheet = await screen.findByRole("dialog", { name: "Save your changes to Admissions Manager?" })
    expect(sheet).toHaveAccessibleDescription(
      "You made 1 change and haven't saved it. If you leave without saving, it goes back to how it was.",
    )
    await user.click(within(sheet).getByRole("button", { name: "Keep editing" }))
    expect(screen.getByRole("checkbox", { name: "Record payments and maintain fees" })).toBeChecked()
    expect(push).not.toHaveBeenCalled()

    await user.click(home)
    sheet = await screen.findByRole("dialog", { name: "Save your changes to Admissions Manager?" })
    await user.click(within(sheet).getByRole("button", { name: "Leave without saving" }))
    expect(push).toHaveBeenCalledWith("/staff/home")
    expect(actions.saveRole).not.toHaveBeenCalled()
  })
})

describe("Access requests on Staff and roles (#619)", () => {
  const REQUEST: WaitingAccessRequest = {
    id: "q-1",
    staffId: "p-1",
    name: "ZAINABU MSHAMU",
    roleId: "r-man",
    page: "applicants",
    needs: ["payments.record"],
    askedAt: new Date().toISOString(),
  }

  it("offers no Add for a permission the reader can't give, or on a retired role", () => {
    renderPane(ROLE, PERMISSIONS, null, [{ ...REQUEST, needs: ["reports.view"] }])
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull()
    expect(screen.queryByText("Selected below. Press Save changes.")).toBeNull()
    expect(screen.getByRole("button", { name: "Decline" })).toBeEnabled()
    renderPane({ ...ROLE, retired: true, editable: false, permissionsEditable: false }, PERMISSIONS, null, [REQUEST])
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull()
  })
})

describe("Which school’s data (#622)", () => {
  const PRIMARY = { name: "school.primary", label: "Access primary school data" } as const

  it("shows a head only the school they can give, and leaves the section out when they can give neither", () => {
    renderPane({ ...ROLE, permissions: ["leads.view", "school.secondary"], canEditRoles: false }, [PRIMARY])
    const schools = screen.getByRole("group", { name: "Which school’s data" })
    expect(within(schools).getAllByRole("checkbox")).toEqual([within(schools).getByRole("checkbox", { name: "Access primary school data" })])
    expect(within(schools).queryByText(/can’t see any school’s data/)).toBeNull()

    renderPane({ ...ROLE, permissions: ["leads.view"], canEditRoles: false }, [{ name: "payments.record", label: "Record payments and maintain fees" }])
    expect(screen.getAllByRole("group", { name: "Which school’s data" })).toHaveLength(1)
  })
})
