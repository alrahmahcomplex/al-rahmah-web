### Lists and pages
- A long list's filters, search, sort, page and open row live in its address, written with `replaceState`, so a shared or saved address shows the same list. Opening a row puts it in the address, so a reload opens the same sheet.
- A filter that loads a new page keeps the latest pick ticked while the page loads, even when an earlier pick's page arrives first.
- A search's results list (`SearchResults` in the kit) keeps the active row in view as the arrows move, with 8px of space above and below. Only the list scrolls, never the page.
- `pageAfter(changes, page)` from `lib/list-board.ts` picks the page after a change. A new search or filter starts at page 1. Opening a row or sorting keeps the page. A change that names its page goes there.
- `useRememberedRows(savedRows)` from the kit gives the rows per page this computer last picked in a Rows chip, kept in a cookie. The page reads the cookie for the first paint and passes it in as `savedRows`. `remember(next, show)` stores the pick, moves the list with `show`, then updates every list on the page.
- `scrollStageToTop()` from the kit takes the stage back to the top when a list turns a page.
- `<ScrollToAnchor />` from the kit brings the element the address's #anchor names into view once the page is drawn, as the top bar search opens a band, a class or a person.
- `useInBrowser()` from the kit is false in the server's HTML and true once the page runs in the browser. Use it for a part that needs `window` and must match the server's first paint.
