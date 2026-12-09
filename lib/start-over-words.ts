import type { StartOverWords } from "@/components/kit"
import type { Language } from "@/lib/language"

// The Start over sheet's words (#508 step 8), one copy for every guided
// form that asks before clearing: the Discount code and the Admission form.
export const START_OVER_WORDS: Record<Language, StartOverWords> = {
  sw: {
    title: "Uanze upya?",
    body: "Kila ulichoandika kwenye fomu hii kitafutwa.",
    warning: "Hili haliwezi kurudishwa. Utaanza tena kutoka swali la kwanza.",
    yes: "Ndiyo, futa fomu",
    no: "Hapana, acha majibu yangu",
    close: "Funga",
  },
  en: {
    title: "Start over?",
    body: "Everything typed on this form will be cleared.",
    warning: "This can’t be undone. You start again from the first question.",
    yes: "Yes, clear the form",
    no: "No, keep my answers",
    close: "Close",
  },
}
