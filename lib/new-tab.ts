// A send that ends in WhatsApp opens its tab inside the click, so no pop-up
// blocker stops it, and points it at the link once the server answers.

// The empty tab, opened inside the click. WhatsApp gets no handle back on
// this page. Null when the browser blocked it anyway.
export function openBlankTab(): Window | null {
  const tab = window.open("", "_blank")
  if (tab) tab.opener = null
  return tab
}

// Points the tab at `url`. False when there is no tab to point (blocked, or
// closed by the person meanwhile); the caller decides what to show then.
export function sendTab(tab: Window | null, url: string): boolean {
  if (!tab || tab.closed) return false
  tab.location.href = url
  return true
}
