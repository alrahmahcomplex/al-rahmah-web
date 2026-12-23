## Components

- All of these are built once and shared.
- Parent pages and staff pages import the same components.
- A screen never restyles a kit part in place.

**The Kit First Rule.** Build every screen and prototype, staff and public, only from the design kit: `components/kit`, the guided form's parts (`components/guided-form`), the icons (`components/icons`), the illustrations (`components/illustrations`) and the brand parts (`components/brand`). If the kit does not have a part yet, or a kit part does not fit, ask the owner first. A part is, for example, a field variant, a button, a card, a banner, an empty state, an icon or an illustration. With a yes, add the new part, or change the kit part itself, in this order:

1. Ask the owner first, and draw nothing until they agree. Then the prototype draws the new or changed part on its Design system page, in every state, and then on the screens that use it. The owner approves both (AGENTS.md, UI and UX changes).
2. The build adds or updates the part in the kit and shows it on the design site (design.alrahmahcomplex.or.tz, `/design` locally; it was `/staff/kit`) in every state, on a page of its own. The part gets its entry in `lib/design-site/catalog.ts`, in the rule files (`design/`) and in the kit's README. The catalogue feeds the part's page, the sidebar, llms.txt and the MCP server. A test fails when a kit file belongs to no part.
3. Only then does a screen use it.

- Nobody makes a new part, or a variation of a kit part, unless the owner explicitly tells you to. A prototype uses the kit's parts as they are; it is not a place for new ones.
- A small change to a kit part, such as a heading removed or a button swapped, is a change to the kit part: ask the owner first. With a yes, change the kit part itself through the prototype; never a one-off copy.
- A screen never draws its own version of a part.
- A screen never keeps a one-off copy of a part.
- A screen never changes a kit part's look (colour, size, corners, lines, motion) in its own CSS.
- The screen owns only the layout around the parts: grids, gaps and order.
- The owner set this rule on 21 November 2026, and made asking first a hard rule on 23 December 2026.
- Parts built before it that sit outside the kit are listed in #508. Each moves into the kit through a prototype the owner approves, not as a side effect of other work.
