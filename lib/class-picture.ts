import type { ClassPictureWords } from "@/components/kit/class-picture"
import type { Language } from "@/lib/languages"

// The Class picture's words in English and Kiswahili (#581, prototype
// "Class Seat Map" v23, the texts in `T`). Parents see these, so they say
// "Al-Rahmah Schools". The closing line names the admission year.

const MONTHS: Record<Language, readonly string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  sw: ["Januari", "Februari", "Machi", "Aprili", "Mei", "Juni", "Julai", "Agosti", "Septemba", "Oktoba", "Novemba", "Desemba"],
}

/** "2026-11-30" as 30 Nov 2026, or 30 Novemba 2026 in Kiswahili. */
export function pictureDay(day: string, language: Language): string {
  const [year, month, date] = day.split("-").map(Number)
  return `${date} ${MONTHS[language][month - 1]} ${year}`
}

export type ClassPictureFacts = {
  /** The stream's name, such as "FORM 1 C (Boys)". */
  title: string
  seats: number
  empty: number
  /** The admission year the seats are for. */
  year: number
  /** The day the picture shows, as YYYY-MM-DD in Tanzania. */
  day: string
}

/** "40 seats · 7 empty", or "Nafasi 40 · 7 ziko wazi". */
export function seatsLine(seats: number, empty: number, language: Language): string {
  return language === "sw" ? `Nafasi ${seats} · ${empty} ziko wazi` : `${seats} seats · ${empty} empty`
}

export function classPictureWords(facts: ClassPictureFacts, language: Language): ClassPictureWords {
  const seats = seatsLine(facts.seats, facts.empty, language)
  const day = pictureDay(facts.day, language)
  if (language === "sw") {
    return {
      school: "Shule za Al-Rahmah",
      title: facts.title,
      line: `${seats} · Hadi ${day}`,
      front: "Mbele ya darasa",
      key: ["Wazi", "Mwanafunzi wetu", "Imeshikwa", "Imechukuliwa", "Imelipiwa yote"],
      safe: "Ni nafasi yenye kufuli tu ndiyo iliyo salama.",
      foot: ["Lipa ada ya shule na funga nafasi ya mtoto wako leo.", `Nafasi za madarasa ya ${facts.year} zinajaa haraka.`],
      footSize: 33,
      label: `${facts.title}, ${seats}`,
    }
  }
  return {
    school: "Al-Rahmah Schools",
    title: facts.title,
    line: `${seats} · As of ${day}`,
    front: "Front of the class",
    key: ["Empty", "Occupied", "Booked", "Taken", "Fully paid"],
    safe: "Only a seat with a padlock is safe.",
    foot: ["Pay the school fee and lock your child’s seat today.", `${facts.year} class seats are filling up fast.`],
    label: `${facts.title}, ${seats}`,
  }
}
