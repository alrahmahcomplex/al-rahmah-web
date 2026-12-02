import { PERMISSION_NEEDS, type Permission } from "@/lib/permissions"

// Staff and roles' side of access requests (#619): what someone who manages
// a role may give it, and how a waiting request reads on its card.

const TANZANIA = "Africa/Dar_es_Salaam"

const SCHOOLS: readonly Permission[] = ["school.primary", "school.secondary"]
const BRING_SCHOOLS: readonly Permission[] = ["leads.view", "payments.view"]

// The permissions someone may give `role`: those their own role holds,
// leaving out a box that would select or clear one it doesn't
// (PERMISSION_NEEDS); the role keeps the boxes left out. Until part 7, a role
// with no school that gets applicants or payments gets both schools too, so
// those boxes need both schools. The Super Admin gives every permission. The
// database checks the saved set.
export function givablePermissions(
  shown: readonly Permission[],
  viewer: { superAdmin: boolean; permissions: readonly Permission[] },
  role: readonly Permission[],
): Permission[] {
  if (viewer.superAdmin) return [...shown]
  const holds = (permission: Permission) => viewer.permissions.includes(permission)
  const givesSchools = role.some((p) => SCHOOLS.includes(p)) || SCHOOLS.every(holds)
  return shown.filter((permission) => {
    const needed = PERMISSION_NEEDS[permission]
    const bringsSchools = BRING_SCHOOLS.includes(permission) || (needed !== undefined && BRING_SCHOOLS.includes(needed))
    const clears = role.filter((held) => PERMISSION_NEEDS[held] === permission)
    return holds(permission) && (!needed || holds(needed)) && clears.every(holds) && (givesSchools || !bringsSchools)
  })
}

// "today 09:14", or "2 Dec 09:14" for an earlier day, in Tanzania time.
export function askedWhen(at: string, now: Date = new Date()): string {
  const day = (date: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: TANZANIA, year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
  const asked = new Date(at)
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: TANZANIA, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(asked)
  if (day(asked) === day(now)) return `today ${clock}`
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: TANZANIA, day: "numeric", month: "short" }).format(asked)
  return `${date} ${clock}`
}

// The Add buttons a request's card shows: what it asks for that the role's
// boxes don't show selected yet and the reader can give, in the order the
// boxes are listed. `selected` when every permission it asks for is selected.
export function requestAdds(
  needs: readonly Permission[],
  shown: readonly Permission[],
  givable: readonly Permission[],
): { adds: Permission[]; selected: boolean } {
  return {
    adds: givable.filter((permission) => needs.includes(permission) && !shown.includes(permission)),
    selected: needs.every((permission) => shown.includes(permission)),
  }
}
