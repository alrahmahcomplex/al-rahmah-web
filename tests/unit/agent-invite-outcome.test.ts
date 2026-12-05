import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { approvedWithInvite, approvedWithSms, emailOutcome, inviteOutcome } from "@/app/staff/agents/invite-outcome"

const AGENT = { fullName: "Neema Juma", code: "NEEMA-01" }

describe("sending an invite", () => {
  it("says where it went, or that it was resent", () => {
    expect(inviteOutcome({ ok: true, data: { email: "neema@example.test", resend: false } })).toEqual({
      status: "sent",
      message: "Invite sent to neema@example.test.",
    })
    expect(inviteOutcome({ ok: true, data: { email: "neema@example.test", resend: true } })).toEqual({
      status: "sent",
      message: "Invite sent again to neema@example.test.",
    })
  })

  it("says why it wasn't sent", () => {
    expect(inviteOutcome({ ok: false, error: { kind: "rate-limited" } }).message).toBe("Invite not sent: the hourly email limit is reached. Resend later.")
    expect(inviteOutcome({ ok: false, error: { kind: "access-off" } }).message).toBe("Invite not sent: agent access is off. Turn it on first.")
    expect(inviteOutcome({ ok: false, error: { kind: "other-error", code: "boom" } }).message).toBe(
      "Invite not sent: the email service gave an error. Resend in a moment.",
    )
  })
})

describe("approving with the invite", () => {
  it("says the invite went", () => {
    expect(approvedWithInvite(AGENT, { ok: true, data: { email: "neema@example.test", resend: false } })).toEqual({
      status: "approved",
      message: "Neema Juma (NEEMA-01) is Approved. Invite sent to neema@example.test.",
      inviteSent: true,
    })
  })

  it("still approves when the email fails, and says why", () => {
    expect(approvedWithInvite(AGENT, { ok: false, error: { kind: "smtp-error" } })).toEqual({
      status: "approved",
      message: "Approved. Invite not sent: the email service refused it. Resend in a moment.",
      inviteSent: false,
    })
  })

  it("says nothing about an invite for an agent with no email", () => {
    expect(approvedWithInvite(AGENT, { ok: false, error: { kind: "no-email" } })).toEqual({
      status: "approved",
      message: "Neema Juma (NEEMA-01) is Approved. Add their email to send the invite.",
      inviteSent: false,
    })
  })
})

describe("approving a new agent who signed up by mobile", () => {
  it("says the SMS went, to the mobile as the Agents screen shows it", () => {
    expect(approvedWithSms(AGENT, { ok: true, data: { kind: "sent", phone: "+255712345123" } })).toEqual({
      status: "approved",
      message: "Neema Juma (NEEMA-01) is Approved. SMS sent to +255 712 345 123.",
      inviteSent: false,
    })
  })

  it("still approves when the SMS can't go, says why and warns the Manager to tell them", () => {
    expect(approvedWithSms(AGENT, { ok: false, error: "budget-reached" })).toEqual({
      status: "approved",
      message: "Approved. SMS not sent: today's SMS limit is reached. Tell them yourself, by WhatsApp or a call.",
      inviteSent: false,
      smsMissed: true,
    })
    expect(approvedWithSms(AGENT, { ok: false, error: "access-off" }).message).toBe(
      "Approved. SMS not sent: agent access is off. Tell them yourself, by WhatsApp or a call.",
    )
    expect(approvedWithSms(AGENT, { ok: false, error: "not-sent" }).message).toBe(
      "Approved. SMS not sent: the SMS service gave an error. Tell them yourself, by WhatsApp or a call.",
    )
  })

  it("words an agent with no email and no mobile login as before", () => {
    expect(approvedWithSms(AGENT, { ok: true, data: { kind: "none" } })).toEqual(approvedWithInvite(AGENT, { ok: false, error: { kind: "no-email" } }))
  })
})

describe("editing an email", () => {
  it("names another agent holding the address, and nobody else", () => {
    expect(
      emailOutcome({ ok: false, error: { kind: "email-taken", email: "juma@example.test", agent: { name: "Juma Agent", code: "JUMA-02" } } }).message,
    ).toBe("This email belongs to agent Juma Agent (JUMA-02).")
    expect(emailOutcome({ ok: false, error: { kind: "email-taken", email: "asha@example.test", agent: null } }).message).toBe(
      "asha@example.test is already in use at Al-Rahmah. Use another email.",
    )
  })

  it("asks for the invite once the email is saved", () => {
    expect(emailOutcome({ ok: true, data: { email: "new@example.test", previousEmail: null } })).toEqual({
      status: "saved",
      message: "Email saved. Send the invite when you're ready.",
    })
  })

  it("says only the agent can change a joined agent's email (owner decision 41)", () => {
    expect(emailOutcome({ ok: false, error: { kind: "already-joined" } })).toEqual({
      status: "refused",
      message: "They have already set a password. Only the agent can change this now.",
    })
  })
})
