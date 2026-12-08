// Copies `text`. False when the browser refuses (no permission, an old in-app
// browser, a page not in focus); the caller says what happens then.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
