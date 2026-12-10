### The design site (design.alrahmahcomplex.or.tz)
The design system has its own site (prototype v6, owner, 27 Nov 2026). The shell is every site's signature, so the site sits in the same frame.

- **Docs:** the site is docs (owner, 29 Nov 2026): small pages, not one long page, written for an AI first and a person second.
- **Sidebar:** three pages under the group Pages: Design system, Rules, Connect an AI. Every part is under the Design system row, in its group, as a link to its own page.
- **Design system page:** the start. The rules for every screen as link rows, then a card per group with its parts as link rows.
- **A part's page:** the part's card alone. Then a card "Use it": the import in a code block, the group, where the code is, the path for an AI in a code chip. Then a card "Rules" with link rows to its rules.
- **Rules:** lists DESIGN.md's sections. Each section and sub-section is a page, with the pages before it as links in its title's line.
- **For an AI:** the same pages go to an AI as text, one at a time, through `llms.txt` and the MCP server's one tool (`lib/design-site/docs.ts`).
- **Top bar:** the toggle, a search that narrows the parts on the start page, and a pill in the person's place. The pill reads "Open · For 30 days": a 30px indigo circle with the lock (white, its detail light orange). It opens a popover to lock the browser. No bell.
- **Before the password:** the bare shell. The brand in the top bar, nothing else. The lock screen's task card is in the middle of the stage: the step icon with the lock, the title, the password field, a wide Go button "Open" (`LockCard`).
- **Language:** English only.
- **Routing:** every page is static. The routing layer shows the lock screen until the browser gives the password (`lib/site-hosts.ts`).
