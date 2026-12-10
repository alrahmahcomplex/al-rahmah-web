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

// Copies a PNG picture. False when the browser refuses or can't copy a
// picture at all; the caller says what happens then (the Class picture saves it).
export async function copyPicture(picture: Blob): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })])
    return true
  } catch {
    return false
  }
}
