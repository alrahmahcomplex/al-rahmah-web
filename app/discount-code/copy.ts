import type { AgentField } from "@/lib/agent-registration"
import { tzs } from "@/lib/format"
import type { Language } from "@/lib/language"

import type { DiscountCodeMessage } from "./outcome"

// The Discount code page's words, in Swahili and English. The page is for
// people the school wants to bring in families. It never calls them agents:
// the code is a Discount code, Code ya Punguzo. The finish screen's button
// and notes are the owner's words (#497): they name the Marketing Office,
// which confirms a code, and "the students you referred". The sign-up
// outcomes' Swahili is the owner's wording (#193); the owner checked the
// Swahili of the #497 sentences.

// The answers that keep the form, other than the checks before sending.
type SignUpMessage = Exclude<DiscountCodeMessage, "rate-limited" | "check-failed" | "unavailable">

type Copy = {
  // The page title: the tab, and the sr-only h1 above the form.
  title: string
  // Takes the discount as written ("TZS 10,000"), or null when it couldn't be
  // read, and then names no figure.
  intro: (discount: string | null) => string
  // The progress bar's two groups: you (name, phone, WhatsApp), then the code
  // (email, "Do you already have one?", the code, the review).
  groups: { you: string; code: string }
  back: string
  startOver: string
  // Start over with answers asks first, in a sheet (v38).
  startOverSheet: { title: string; body: string; warning: string; yes: string; no: string; close: string }
  // The toasts: an empty form, a cleared one, and a new form from the finished screen.
  nothingToClear: string
  clearedToast: string
  newFormToast: string
  // The progress line read to screen readers.
  progress: (group: string, step: number, of: number) => string
  progressDone: string
  // The progress line on the finished screen.
  progressFinished: string
  next: string
  // The questions, one at a time; the short labels name the folded answers.
  nameQuestion: string
  nameHint: string
  // The three name boxes' placeholders, which are also their labels.
  names: { first: string; middle: string; last: string }
  fullName: string
  phoneQuestion: string
  phone: string
  phoneHint: string
  whatsappDifferent: string
  whatsapp: string
  email: string
  emailQuestion: string
  emailHint: string
  hasCode: string
  hasCodeHint: string
  yes: string
  no: string
  code: string
  // The one folded Discount code row (prototype v5, W1 and W2): its label, and the answer for no code.
  codeRow: string
  none: string
  codeHint: string
  codePlaceholder: string
  reviewQuestion: string
  reviewHint: string
  // The review's note: a new code starts with these initials; a claimed one is matched to the phone.
  // Around the initials, which the page shows in bold.
  newCodeNote: { before: string; after: string }
  // O-N61 (#503 slice 4d-b): the note's ending in self-confirm's order, where
  // the choice of how to sign in comes before the code.
  newCodeNoteAtEnd: string
  claimNote: string
  // O-N62: on a waiting code's page, for a new agent who signed in by mobile.
  mobileWaitNote: string
  // The two-word links on the folded answers.
  change: { name: string; phone: string; email: string; hasCode: string; code: string }
  signInPrompt: string
  signIn: string
  optional: string
  // Send for a new code, and for a code the person already has.
  send: string
  sendClaim: string
  sending: string
  problems: Record<AgentField | "phone_unreadable" | "code_unreadable", string>
  messages: Record<SignUpMessage, string>
  checkPending: string
  rateLimited: string
  checkFailed: string
  unavailable: string
  doneTitle: string
  // The finished screen's title after a claim on an existing code.
  claimDoneTitle: string
  linkLabel: string
  copy: string
  copied: string
  copyFailed: string
  share: string
  // The three ready-made share messages (#497): to a parent (the finish
  // screen's too), to a group, and short. `discount` is the code's amount off
  // the interview fee now, written "TZS 10,000", or null to name no figure.
  shareText: (code: string, link: string, discount: string | null) => string
  shareGroupText: (code: string, link: string, discount: string | null) => string
  shareShortText: (code: string, link: string, discount: string | null) => string
  confirmNote: string
  // On a new code's done page: where the set-password email will go.
  emailNote: (email: string) => string
  // On a claimed code's done page.
  claimDoneNote: string
  call: string
  // The finished screen's main button, to the students page.
  seeStudents: string
}

export const COPY: Record<Language, Copy> = {
  sw: {
    title: "Code ya Punguzo",
    intro: (discount) =>
      `Shiriki Code yako ya Punguzo na familia unazozifahamu. Familia itakayoitumia itapata punguzo${discount ? ` la ${discount}` : ""} kwenye ada ya usaili, Ofisi ya Masoko itakapothibitisha code yako.`,
    groups: { you: "Wewe", code: "Code" },
    back: "Rudi",
    startOver: "Anza upya",
    startOverSheet: {
      title: "Uanze upya?",
      body: "Kila ulichoandika kwenye fomu hii kitafutwa.",
      warning: "Hili haliwezi kurudishwa. Utaanza tena kutoka swali la kwanza.",
      yes: "Ndiyo, futa fomu",
      no: "Hapana, acha majibu yangu",
      close: "Funga",
    },
    nothingToClear: "Hakuna cha kufuta bado. Fomu iko tupu.",
    clearedToast: "Fomu imeanza upya.",
    newFormToast: "Fomu mpya iko tayari.",
    progress: (group, step, of) => `${group}: hatua ${step} kati ya ${of}`,
    progressDone: "Kila kitu kimejazwa. Hakiki kisha utume.",
    progressFinished: "Imetumwa.",
    next: "Endelea",
    nameQuestion: "Unaitwa nani?",
    nameHint: "Majina yote matatu. Code yako ya Punguzo inatengenezwa kwa herufi zao za kwanza.",
    names: { first: "Jina la kwanza", middle: "Jina la kati", last: "Jina la mwisho" },
    fullName: "Jina lako kamili",
    phoneQuestion: "Namba yako ya simu?",
    phone: "Namba ya simu",
    phoneHint: "Mfano: 0712 345 678",
    whatsappDifferent: "Namba yangu ya WhatsApp ni tofauti",
    whatsapp: "Namba ya WhatsApp",
    email: "Barua pepe",
    emailQuestion: "Barua pepe yako?",
    emailHint: "Utapokea barua pepe ya kuweka nenosiri hapa.",
    hasCode: "Tayari una code?",
    hasCodeHint: "Una code lakini bado hujapokea barua pepe ya kuweka nenosiri? Chagua Ndiyo.",
    yes: "Ndiyo",
    no: "Hapana",
    code: "Code yako ya Punguzo",
    codeRow: "Code ya Punguzo",
    none: "Hakuna",
    codeHint: "Iandike kama ulivyopewa, mfano ABC-123.",
    codePlaceholder: "Code ya Punguzo, mfano ABC-123",
    reviewQuestion: "Hakiki kisha utume",
    reviewHint: "Gusa Badilisha kurekebisha chochote.",
    newCodeNote: {
      before: "Code yako ya Punguzo itaanza na ",
      after: ", herufi za kwanza za majina yako matatu. Utaiona code yote kwenye ukurasa unaofuata.",
    },
    newCodeNoteAtEnd: ", herufi za kwanza za majina yako matatu. Utaiona code yote mwishoni.",
    claimNote: "Tunalinganisha code hii na namba yako ya simu au majina yako. Kisha Ofisi ya Masoko inaithibitisha.",
    mobileWaitNote: "Ofisi ya Masoko ikithibitisha code yako, ingia kwa namba yako ya simu na nenosiri hili kuona wanafunzi uliowaleta.",
    change: { name: "Badilisha Jina", phone: "Badilisha Namba", email: "Badilisha Barua pepe", hasCode: "Badilisha Jibu", code: "Badilisha Code" },
    signInPrompt: "Umeshaweka nenosiri?",
    signIn: "Ingia",
    optional: "si lazima",
    send: "Pata Code ya Punguzo",
    sendClaim: "Tuma",
    sending: "Inatuma…",
    problems: {
      full_name: "Andika majina yako yote matatu. Code yako ya Punguzo inatengenezwa kutokana nayo.",
      phone: "Andika namba yako ya simu.",
      phone_unreadable: "Hatukuweza kusoma namba hii ya simu. Iandike kama 0712 345 678 au +255 712 345 678.",
      whatsapp: "Hatukuweza kusoma namba hii ya WhatsApp. Iandike kama 0712 345 678, au iache wazi.",
      email: "Andika barua pepe yako, mfano jina@mfano.com.",
      code: "Andika code yako kama ulivyopewa, mfano ABC-123.",
      code_unreadable: "Hatukuweza kusoma code hii. Iandike kama ulivyopewa, mfano ABC-123.",
    },
    messages: {
      "code-needed": "Namba hii tayari ina Code ya Punguzo. Weka alama kwenye 'Tayari una code?' na uiandike, au piga simu ofisini.",
      "phone-mismatch": "Hatukuweza kulinganisha code na namba hii. Zihakiki, au piga simu ofisini.",
      "name-mismatch": "Hatukuweza kulinganisha code na majina yako. Yahakiki, au piga simu ofisini.",
      "no-match": "Hatukupata code hii. Ihakiki, au piga simu ofisini.",
      "claim-waiting": "Tumepokea ombi lako; Ofisi ya Masoko itathibitisha.",
      invited: "Tumekutumia barua pepe. Angalia spam, au tumia 'Tuma kiungo kipya'.",
      joined: "Tayari una akaunti. Ingia.",
      "email-unusable": "Barua pepe hii haiwezi kutumika. Tumia nyingine au piga simu ofisini.",
      "access-off": "Huduma hii imesimamishwa kwa muda.",
      // O-N28 (#503 self-confirm).
      "self-confirm-locked": "Kwa usalama, tumesimamisha namba za kuthibitisha za code hii. Jaribu tena baada ya dakika 30.",
    },
    checkPending: "Subiri ukaguzi wa usalama ukamilike, kisha utume.",
    rateLimited: "Umejaribu mara nyingi mno. Subiri dakika chache kisha ujaribu tena. Majibu yako bado yapo.",
    checkFailed: "Ukaguzi wa usalama haukukamilika. Jaribu tena. Majibu yako bado yapo.",
    unavailable: "Hatukuweza kukupatia code kwa sasa. Majibu yako bado yapo; jaribu tena baada ya muda mfupi.",
    doneTitle: "Code yako ya Punguzo",
    claimDoneTitle: "Ombi limepokelewa",
    linkLabel: "Kiungo chako",
    copy: "Nakili kiungo",
    copied: "Kiungo kimenakiliwa",
    copyFailed: "Hatukuweza kunakili. Bonyeza kiungo kwa muda kisha ukinakili.",
    share: "Shiriki kwenye WhatsApp",
    shareText: (code, link, discount) =>
      `Jaza fomu ya udahili ya Al-Rahmah Complex kupitia kiungo hiki. Code yangu ya Punguzo, ${code}, itakuwa imeshajazwa${discount ? ` na inakupa punguzo la ${discount} kwenye ada ya usaili` : ""}: ${link}`,
    shareGroupText: (code, link, discount) =>
      `Wazazi, udahili wa Al-Rahmah Complex uko wazi. Jazeni fomu kupitia kiungo hiki; Code ya Punguzo ${code} itakuwa imeshajazwa${discount ? ` na inatoa punguzo la ${discount} kwenye ada ya usaili` : ""}: ${link}`,
    shareShortText: (code, link, discount) =>
      `Al-Rahmah Complex: jaza fomu hapa, code ${code}${discount ? ` (punguzo ${discount})` : ""}: ${link}`,
    confirmNote:
      "Punguzo litaanza kufanya kazi Ofisi ya Masoko itakapothibitisha code yako, na itawasiliana nawe. Unaweza kuanza kushiriki code na kiungo sasa hivi.",
    emailNote: (email) =>
      `Ofisi ya Masoko itakapothibitisha code yako, utapokea barua pepe ya kuweka nenosiri kwenye ${email}. Ikichelewa, angalia spam.`,
    claimDoneNote:
      "Ofisi ya Masoko itathibitisha barua pepe yako, kisha utapokea barua pepe ya kuweka nenosiri. Ikichelewa, angalia spam.",
    call: "Una swali? Piga simu ofisi ya udahili",
    seeStudents: "Ona Wanafunzi Niliowaleta",
  },
  en: {
    title: "Discount code",
    intro: (discount) =>
      `Share your Discount code with families you know. Families who use it get ${discount ? `${discount} off` : "a discount on"} the interview fee once the Marketing Office confirms your code.`,
    groups: { you: "You", code: "Code" },
    back: "Back",
    startOver: "Start over",
    startOverSheet: {
      title: "Start over?",
      body: "Everything typed on this form will be cleared.",
      warning: "This can’t be undone. You start again from the first question.",
      yes: "Yes, clear the form",
      no: "No, keep my answers",
      close: "Close",
    },
    nothingToClear: "Nothing to clear yet. The form is empty.",
    clearedToast: "The form has started over.",
    newFormToast: "A new form is ready.",
    progress: (group, step, of) => `${group}: step ${step} of ${of}`,
    progressDone: "Everything is filled in. Check, then send.",
    progressFinished: "Sent.",
    next: "Continue",
    nameQuestion: "What's your name?",
    nameHint: "All three names. Your Discount code is made from their first letters.",
    names: { first: "First name", middle: "Middle name", last: "Last name" },
    fullName: "Your full name",
    phoneQuestion: "Your phone number?",
    phone: "Phone number",
    phoneHint: "For example: 0712 345 678",
    whatsappDifferent: "My WhatsApp number is different",
    whatsapp: "WhatsApp number",
    email: "Email",
    emailQuestion: "Your email?",
    emailHint: "We send the email to set your password here.",
    hasCode: "Do you already have a Discount code?",
    hasCodeHint: "You have a code but haven’t had the email to set your password yet? Choose Yes.",
    yes: "Yes",
    no: "No",
    code: "Your Discount code",
    codeRow: "Discount code",
    none: "None",
    codeHint: "Type it as you were given it, for example ABC-123.",
    codePlaceholder: "Discount code, e.g. ABC-123",
    reviewQuestion: "Check, then send",
    reviewHint: "Tap Change to fix anything.",
    newCodeNote: {
      before: "Your Discount code will start with ",
      after: ", the first letters of your three names. You see the whole code on the next screen.",
    },
    newCodeNoteAtEnd: ", the first letters of your three names. You see the whole code at the end.",
    claimNote: "We match this code to your phone number or your names. The Marketing Office then confirms it.",
    mobileWaitNote: "Once the Marketing Office confirms your code, sign in with your mobile number and this password to see the students you referred.",
    change: { name: "Change Name", phone: "Change Number", email: "Change Email", hasCode: "Change Answer", code: "Change Code" },
    signInPrompt: "Already set a password?",
    signIn: "Sign in",
    optional: "optional",
    send: "Get Discount code",
    sendClaim: "Send",
    sending: "Sending…",
    problems: {
      full_name: "Type all three of your names. Your Discount code is made from them.",
      phone: "Enter your phone number.",
      phone_unreadable: "We couldn't read that phone number. Write it like 0712 345 678 or +255 712 345 678.",
      whatsapp: "We couldn't read that WhatsApp number. Write it like 0712 345 678, or leave it empty.",
      email: "Enter your email, for example name@example.com.",
      code: "Type your code as you were given it, for example ABC-123.",
      code_unreadable: "We couldn't read that code. Type it as you were given it, for example ABC-123.",
    },
    messages: {
      "code-needed":
        "This number already has a Discount code. Answer Yes to 'Do you already have a Discount code?' and type it, or call the office.",
      "phone-mismatch": "We couldn't match the code with this number. Check both, or call the office.",
      "name-mismatch": "We couldn't match the code with your names. Check both, or call the office.",
      "no-match": "We couldn't find this code. Check it, or call the office.",
      "claim-waiting": "We have your request; the Marketing Office will confirm it.",
      invited: "We have sent you an email. Check spam, or use 'Send a new link'.",
      joined: "You already have an account. Sign in.",
      "email-unusable": "This email can't be used. Use another or call the office.",
      "access-off": "This service is paused for now.",
      "self-confirm-locked": "For safety, we've stopped confirmation numbers for this code. Try again in 30 minutes.",
    },
    checkPending: "Wait a moment for the security check to finish, then send.",
    rateLimited: "Too many tries. Wait a few minutes, then try again. Everything you typed is still here.",
    checkFailed: "The security check didn't finish. Try again. Everything you typed is still here.",
    unavailable: "We couldn't give you a code just now. Everything you typed is still here; try again in a moment.",
    doneTitle: "Your Discount code",
    claimDoneTitle: "Request received",
    linkLabel: "Your link",
    copy: "Copy link",
    copied: "Link copied",
    copyFailed: "We couldn't copy it. Press and hold the link to copy it.",
    share: "Share on WhatsApp",
    shareText: (code, link, discount) =>
      `Apply to Al-Rahmah Complex through this link. My Discount code ${code} will already be filled in${discount ? ` and takes ${discount} off the interview fee` : ""}: ${link}`,
    shareGroupText: (code, link, discount) =>
      `Parents, admissions at Al-Rahmah Complex are open. Fill in the form through this link; Discount code ${code} will already be filled in${discount ? ` and takes ${discount} off the interview fee` : ""}: ${link}`,
    shareShortText: (code, link, discount) =>
      `Al-Rahmah Complex: apply here, code ${code}${discount ? ` (${discount} off)` : ""}: ${link}`,
    confirmNote:
      "The discount starts once the Marketing Office confirms your code, and they'll contact you. You can start sharing your code and link now.",
    emailNote: (email) =>
      `Once the Marketing Office confirms your code, you'll get an email at ${email} to set your password. If it's slow to arrive, check spam.`,
    claimDoneNote:
      "The Marketing Office will confirm your email, then you'll get an email to set your password. If it's slow to arrive, check spam.",
    call: "Questions? Call the admissions office",
    seeStudents: "See my Referred Students",
  },
}

// An amount off as the school writes it ("TZS 10,000"), or null for none, so
// a message names no figure.
export function discountWords(amount: number | null | undefined): string | null {
  return amount && amount > 0 ? tzs(amount) : null
}
