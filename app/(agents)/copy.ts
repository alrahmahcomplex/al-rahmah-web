import { ACCOUNT_COPY } from "@/app/discount-code/account-copy"
import { COPY as DISCOUNT_COPY, discountWords } from "@/app/discount-code/copy"
import { firstName, MAX_SHOWN, PAGE_SIZE, RESULT_SW, shownFrom, stepFrom, STUDENTS_COPY } from "@/app/discount-code/students/copy"
import type { Language } from "@/lib/language"
import type { AgentStudentStatus, ReminderStep } from "@/lib/services/agent-students"
import type { InterviewResult } from "@/lib/services/interviews"

export { ACCOUNT_COPY, DISCOUNT_COPY, discountWords, firstName, MAX_SHOWN, PAGE_SIZE, shownFrom, stepFrom, STUDENTS_COPY }

// Copy specific to the agents app (#539, prototype v5, A-N1..A-N27). Never
// says "agent" or "Wakala". Reuses STUDENTS_COPY, DISCOUNT_COPY and
// ACCOUNT_COPY for everything shared with the Discount code pages.

type AgentsCopy = {
  navHome: string
  navStudents: string
  codeTitle: string
  menu: string
  language: string
  back: string
  topSearch: string
  // The top bar search's own words (#508 step 5).
  search: {
    clear: string
    emptyHint: string
    failedTitle: string
    failedHint: string
    openIn: string
    words: { label: string; waiting: string; more: (count: number) => string; move: string; open: string; close: string }
  }
  filter: string
  resultsFor: string
  profileTitle: string
  fullName: string
  mobile: string
  classLabel: string
  interviewLabel: string
  changedLabel: string
  resultValue: (outcome: InterviewResult, score: number) => string
  remindLine: Record<ReminderStep, string>
  remindPage: string
  stepNow: string
  copySms: string
  smsCopied: string
  outQuestion: string
  outBody: string
  stay: string
  allApplied: string
  shareWa: string
  newsTitle: string
  noNews: string
  ago: (days: number) => string
  notFoundTitle: string
  notFoundHint: string
  backToStudents: string
  // The admission-year view (prototype 93qdTgmXvcfSSBWa8Pw13G v3, 28 Nov 2026).
  yearLabel: string
  yearHint: (count: number, current: boolean) => string
  earlier: string
  earlierCaption: string
  yearRowCaption: (count: number, enrolled: number) => string
  pastNote: (year: number, current: number) => string
  backToYear: (year: number) => string
  emptyYear: (year: number) => string
  emptyYearHome: (year: number) => string
  allYears: string
}

export const AGENTS_COPY: Record<Language, AgentsCopy> = {
  sw: {
    navHome: "Nyumbani",
    navStudents: "Wanafunzi",
    codeTitle: "Code ya Punguzo",
    menu: "Menyu",
    language: "Lugha",
    back: "Rudi",
    topSearch: "Tafuta mwanafunzi",
    search: {
      clear: "Futa utafutaji",
      emptyHint: "Angalia herufi, au andika sehemu ya jina.",
      failedTitle: "Utafutaji haukufanikiwa.",
      failedHint: "Jaribu tena baada ya muda mfupi.",
      openIn: "Fungua kwenye Wanafunzi",
      words: { label: "Matokeo ya utafutaji", waiting: "Inatafuta…", more: (count) => `Onyesha ${count} zaidi`, move: "sogeza", open: "fungua", close: "funga" },
    },
    filter: "Chuja",
    resultsFor: "Matokeo ya",
    profileTitle: "Wasifu wako",
    fullName: "Jina kamili",
    mobile: "Namba ya simu",
    classLabel: "Darasa",
    interviewLabel: "Usaili",
    changedLabel: "Imebadilika mwisho",
    resultValue: (outcome, score) => `${RESULT_SW[outcome]} · alama ${score}%`,
    remindLine: {
      Applied: "Mkumbushe mzazi kuhusu usaili.",
      Visited: "Mkumbushe mzazi kuhusu usaili.",
      Interviewed: "Mkumbushe mzazi amalize kujiunga.",
    },
    remindPage: "Wanaweza kukumbushwa",
    stepNow: "Hatua ya sasa",
    copySms: "Nakili ujumbe wa SMS",
    smsCopied: "Ujumbe umenakiliwa. Utume kwa SMS kutoka simu yako.",
    outQuestion: "Utoke kwenye akaunti?",
    outBody: "Utaingia tena kwa namba yako au barua pepe na nenosiri.",
    stay: "Baki",
    allApplied: "Waliojisajili wote",
    shareWa: "Shiriki code kwenye WhatsApp",
    newsTitle: "Mabadiliko mapya",
    noNews: "Hakuna mabadiliko mapya katika siku 7 zilizopita.",
    ago: (days) => (days <= 0 ? "Leo" : days === 1 ? "Jana" : `Siku ${days} zilizopita`),
    notFoundTitle: "Mwanafunzi huyu hajapatikana",
    notFoundHint: "Huenda kiungo si sahihi au hakihusu orodha yako.",
    backToStudents: "Rudi kwa wanafunzi",
    yearLabel: "Mwaka wa udahili",
    yearHint: (count, current) => `${current ? "sasa · " : ""}${count === 1 ? "mwanafunzi 1" : `wanafunzi ${count}`}`,
    earlier: "Miaka iliyopita",
    earlierCaption: "Wanafunzi wa udahili uliopita, kila mwaka peke yake.",
    yearRowCaption: (count, enrolled) => `${count === 1 ? "mwanafunzi 1" : `wanafunzi ${count}`} · ${enrolled} wamejiunga`,
    pastNote: (year, current) => `Hawa ni wanafunzi wa udahili wa ${year}. Wanafunzi wa sasa ni wa ${current}.`,
    backToYear: (year) => `Rudi ${year}`,
    emptyYear: (year) => `Bado hakuna mwanafunzi wa udahili wa ${year}. Udahili huu ulianza 1 Juni. Wanafunzi wa miaka iliyopita wako chini.`,
    emptyYearHome: (year) => `Bado hakuna mwanafunzi wa udahili wa ${year}. Udahili huu ulianza 1 Juni.`,
    allYears: "miaka yote",
  },
  en: {
    navHome: "Home",
    navStudents: "Students",
    codeTitle: "Discount code",
    menu: "Menu",
    language: "Language",
    back: "Back",
    topSearch: "Search a student",
    search: {
      clear: "Clear the search",
      emptyHint: "Check the spelling, or try part of a name.",
      failedTitle: "The search could not be run.",
      failedHint: "Try again in a moment.",
      openIn: "Open in Students",
      words: { label: "Search results", waiting: "Searching…", more: (count) => `Show ${count} more`, move: "move", open: "open", close: "close" },
    },
    filter: "Filter",
    resultsFor: "Results for",
    profileTitle: "Your profile",
    fullName: "Full name",
    mobile: "Mobile number",
    classLabel: "Class",
    interviewLabel: "Interview",
    changedLabel: "Last change",
    resultValue: (outcome, score) => `${outcome} · score ${score}%`,
    remindLine: {
      Applied: "Remind the family about the interview.",
      Visited: "Remind the family about the interview.",
      Interviewed: "Remind the family to finish enrolment.",
    },
    remindPage: "Could use a reminder",
    stepNow: "Step now",
    copySms: "Copy the SMS message",
    smsCopied: "Message copied. Send it by SMS from your phone.",
    outQuestion: "Sign out?",
    outBody: "You will sign in again with your mobile number or email and password.",
    stay: "Stay",
    allApplied: "All who applied",
    shareWa: "Share your code on WhatsApp",
    newsTitle: "What’s new",
    noNews: "No changes in the last 7 days.",
    ago: (days) => (days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`),
    notFoundTitle: "Student not found",
    notFoundHint: "That link may be wrong or not on your list.",
    backToStudents: "Back to students",
    yearLabel: "Admission year",
    yearHint: (count, current) => `${current ? "now · " : ""}${count === 1 ? "1 student" : `${count} students`}`,
    earlier: "Earlier years",
    earlierCaption: "Students from past admissions, one year at a time.",
    yearRowCaption: (count, enrolled) => `${count === 1 ? "1 student" : `${count} students`} · ${enrolled} enrolled`,
    pastNote: (year, current) => `These are your ${year} admissions students. Your current students are ${current}.`,
    backToYear: (year) => `Back to ${year}`,
    emptyYear: (year) => `No students for ${year} admissions yet. They opened on 1 June. Earlier years are below.`,
    emptyYearHome: (year) => `No students for ${year} admissions yet. They opened on 1 June.`,
    allYears: "all years",
  },
}

export const PROGRESS_STEPS: readonly AgentStudentStatus[] = ["Applied", "Visited", "Interviewed", "Enrolled"]

