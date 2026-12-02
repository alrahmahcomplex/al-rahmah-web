// The GSM 03.38 alphabet a basic phone shows, which keeps an SMS at 160
// characters (153 a part once joined). Extension characters cost two septets
// (an escape plus the character). Anything else needs UCS-2, 70 a part.
// Pure: no I/O, so it runs anywhere, tests included.

const GSM7_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
)
const GSM7_EXTENSION = new Set("\f^{}\\[~]|€")

// The text's length in GSM-7 septets, or null if it needs another encoding.
export function gsm7Length(text: string): number | null {
  let length = 0
  for (const char of text) {
    if (GSM7_BASIC.has(char)) length += 1
    else if (GSM7_EXTENSION.has(char)) length += 2
    else return null
  }
  return length
}

// A name as an SMS carries it: letters, spaces, apostrophes and hyphens only,
// on one line, accents dropped, curly apostrophes and dashes straightened.
// Names can come from the public form, so a "name" never carries digits or
// links into an SMS sent under the school's name, nor a character that makes
// the SMS cost more. A name with nothing left comes back empty.
export function gsm7Name(name: string): string {
  return [...name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[‘’`´]/g, "'").replace(/[‐‑‒–—―]/g, "-")]
    .filter((char) => /[\p{L}\s'-]/u.test(char) && gsm7Length(char) !== null)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
}
