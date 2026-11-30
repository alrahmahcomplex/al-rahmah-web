## Components

- All of these are built once and shared.
- Parent pages and staff pages import the same components.
- A staff screen never restyles a shadcn default in place.

**The Kit First Rule.** Build every screen, staff and public, only from the design kit: `components/kit`, the guided form's parts (`components/guided-form`), the icons (`components/icons`), the illustrations (`components/illustrations`) and the brand parts (`components/brand`). If the kit does not have a part yet, add it to the kit first. A part is, for example, a field variant, a button, a card, a banner, an empty state, an icon or an illustration. Add it in this order:

1. The prototype draws the part on its Design system page, in every state, and then on the screens that use it. The owner approves both (AGENTS.md, UI and UX changes).
2. The build adds the part to the kit and shows it on the design site (design.alrahmahcomplex.or.tz, `/design` locally; it was `/staff/kit`) in every state, on a page of its own. The part gets its entry in `lib/design-site/catalog.ts`, in the rule files (`design/`) and in the kit's README. The catalogue feeds the part's page, the sidebar, llms.txt and the MCP server. A test fails when a kit file belongs to no part.
3. Only then does a screen use it.

- A screen never draws its own version of a part.
- A screen never keeps a one-off copy of a part.
- A screen never changes a kit part's look (colour, size, corners, lines, motion) in its own CSS.
- The screen owns only the layout around the parts: grids, gaps and order.
- The owner set this rule on 21 November 2026.
- Parts built before it that sit outside the kit are listed in #508. Each moves into the kit through a prototype the owner approves, not as a side effect of other work.
