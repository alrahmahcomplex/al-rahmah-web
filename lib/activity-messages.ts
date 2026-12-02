import { SCHOOL_CONTACTS, schoolLevelOf, smsSegments } from "@/lib/result-messages"
import type { Relationship } from "@/lib/services/leads"
import { WHATSAPP_TEXT_MAX_LENGTH } from "@/lib/whatsapp"

// The two messages the Activity log sends (prototype HVYEGfBB17CBXUgsa3Byps
// v2, approved by the owner on 2026-12-02): asking the parents for proof of a
// Sibling request (#432) and announcing a paid school fee in the parents'
// group (#433). Pure: no I/O. A wording change is a code change with the
// owner's approval and gets a new id, as the result messages do; the database
// records the id each send carried.

export const SIBLING_PROOF_TEMPLATES = Object.freeze({
  whatsapp_sibling_proof_v1: `Assalaam Alaykum {parent_name},

Ombi la *punguzo la ndugu (10%)* kwa *{student_name}*{sibling_part} linasubiri uamuzi wa Meneja wa Udahili.

Ili tuweze kulikamilisha, tunahitaji *uthibitisho wa undugu* wa watoto hawa.

- *Tafadhali leta:* vyeti vya kuzaliwa vya watoto wote wawili, au nyaraka nyingine zinazoonyesha kuwa ni ndugu
- *Mahali:* Ofisi ya Udahili, Al-Rahmah Schools
- *Namba ya Udahili:* {admission_number}

Kwa maswali, tafadhali wasiliana nasi kupitia {school_phone}.

Asante kwa ushirikiano wako.

_Ofisi ya Udahili, Al-Rahmah Schools_`,
  sms_sibling_proof_v1:
    "Assalaam Alaykum {parent_name}. Ili kukamilisha ombi la punguzo la ndugu (10%) la {student_name}, tafadhali leta ofisini vyeti vya kuzaliwa vya watoto wote wawili au uthibitisho mwingine wa undugu. Namba ya Udahili: {admission_number}. Simu: {school_phone}. - Ofisi ya Udahili",
})

export type SiblingProofTemplateId = keyof typeof SIBLING_PROOF_TEMPLATES

export const FEE_ANNOUNCEMENT_TEMPLATE_ID = "fee_announcement_v1"

// Draft A of #433, with no emojis (owner, 2026-12-02). Name and class only:
// never the amount, the year or the stream.
export const FEE_ANNOUNCEMENT_TEMPLATE = `Assalaam Alaykum wazazi na walezi wapendwa,

*Hongera na Karibu {student_name}!*

Tuna furaha kuwajulisha kwamba ada ya shule ya *{student_name}* (*{class}*) imelipwa. Tunamkaribisha {first_name} kwa mikono miwili katika familia ya Al-Rahmah Schools!

Asanteni kwa kuichagua na kuiamini Al-Rahmah Schools.

AL-RAHMAH SCHOOLS
Always The Best`

export type SiblingProofInput = {
  parentName: string
  relationship: Relationship | null
  studentName: string
  /** The child the request says this one is a sibling of, when the request names one. */
  siblingName: string | null
  admissionNumber: string
  className: string
}

export type SiblingProofMessages = {
  whatsapp: { templateId: "whatsapp_sibling_proof_v1"; text: string; fits: boolean }
  sms: { templateId: "sms_sibling_proof_v1"; text: string; gsm7: boolean; segments: number }
  /** The school's own office number by level (owner, 2026-12-02), as the result messages give it. */
  schoolPhone: string
}

/** "Bw. JUMA SAID" for a father, "Bi. …" for a mother, the name alone for anyone else. */
export function greetingName(name: string, relationship: Relationship | null): string {
  const clean = oneLine(name)
  if (relationship === "Father") return `Bw. ${clean}`
  if (relationship === "Mother") return `Bi. ${clean}`
  return clean
}

/** Both messages asking the parents for proof that the children are siblings. */
export function renderSiblingProof(input: SiblingProofInput): SiblingProofMessages {
  const schoolPhone = SCHOOL_CONTACTS[schoolLevelOf(input.className)].phone
  const values: Record<string, string> = {
    parent_name: greetingName(input.parentName, input.relationship),
    student_name: oneLine(input.studentName),
    sibling_part: input.siblingName ? ` na ndugu yake *${oneLine(input.siblingName)}*` : "",
    admission_number: input.admissionNumber,
    school_phone: schoolPhone,
  }
  const whatsapp = fill(SIBLING_PROOF_TEMPLATES.whatsapp_sibling_proof_v1, values)
  const sms = fill(SIBLING_PROOF_TEMPLATES.sms_sibling_proof_v1, values)
  return {
    whatsapp: { templateId: "whatsapp_sibling_proof_v1", text: whatsapp, fits: whatsapp.length <= WHATSAPP_TEXT_MAX_LENGTH },
    sms: { templateId: "sms_sibling_proof_v1", text: sms, ...smsSegments(sms) },
    schoolPhone,
  }
}

/** The welcome for the parents' group, from the child's name and class. */
export function renderFeeAnnouncement(input: { studentName: string; className: string }): string {
  const name = oneLine(input.studentName)
  const first = name.split(" ")[0] ?? name
  return fill(FEE_ANNOUNCEMENT_TEMPLATE, {
    student_name: name,
    class: input.className,
    // "SALMA" reads "Salma" in the sentence, as the approved draft shows it.
    first_name: first.charAt(0).toUpperCase() + first.slice(1).toLowerCase(),
  })
}

// One pass with a function replacer, so a `$` or a `{…}` inside a name is
// copied as typed and never read as a placeholder.
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, key: string) => values[key] ?? placeholder)
}

// A name on one line: a line break typed into it can't start a line of its own.
function oneLine(name: string): string {
  return name.replace(/\s+/g, " ").trim()
}
