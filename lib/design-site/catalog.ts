// The design system's parts, in the groups and order the design site shows
// them (design site, prototype v6). One list for the parts' pages, the
// sidebar, llms.txt and the MCP server, so they cannot drift apart. A part
// added to the kit gets its entry here and its card in
// app/design/_kit/kit-page.tsx (DESIGN.md, The Kit First Rule): the card is
// the part's page, and the docs read the part's example, components and CSS
// from it (lib/design-site/docs.ts). The Behaviours group holds the shared
// helpers a screen calls rather than draws, each run live on its card.

export type PartGroup =
  | "Foundations"
  | "Actions"
  | "Inputs"
  | "Forms and steps"
  | "Layout and lists"
  | "Feedback"
  | "Overlays"
  | "App parts"
  | "Behaviours"

export type Part = {
  /** The card's id on the page, and the part's name for the MCP server. */
  id: string
  /** The card's title. */
  title: string
  group: PartGroup
  /** One line on what it is for. */
  summary: string
  /** Its code, from the repository root. */
  files: readonly string[]
  /** The rule sections that hold its rules, by heading ("Buttons" is design/components/buttons.md). */
  rules: readonly string[]
  /** Its code is its files as they are, never cut down to the components its example draws (the shell, whose example draws only BrandLockup). */
  whole?: boolean
}

export const PART_GROUPS: readonly PartGroup[] = [
  "Foundations",
  "Actions",
  "Inputs",
  "Forms and steps",
  "Layout and lists",
  "Feedback",
  "Overlays",
  "App parts",
  "Behaviours",
]

const KIT = (name: string) => `components/kit/${name}`
const FORM = (name: string) => `components/guided-form/${name}`

export const PARTS: readonly Part[] = [
  // Foundations
  { id: "colour", title: "Colour", group: "Foundations", summary: "Rahmah Indigo, Sunrise Orange, the lavenders, slate text and the status tints, as --gf-* tokens.", files: ["app/tokens.css"], rules: ["Primary", "Secondary", "Tertiary", "Neutral", "The page wash", "Named Rules"] },
  { id: "type", title: "Type", group: "Foundations", summary: "Exo, always italic, for headings, questions and actions; Geist for reading text and what people type, written with the kit's text classes: Body, Quiet and Small.", files: ["app/tokens.css", "app/layout.tsx"], rules: ["Hierarchy"] },
  { id: "eyebrow", title: "Eyebrow", group: "Foundations", summary: "A line above a page's first part: Exo 700 italic 13px in capitals, Sunrise Deep. Used on one screen: Home's date.", files: [KIT("page-header.tsx"), KIT("kit.css")], rules: ["Hierarchy"] },
  { id: "icons", title: "Icons", group: "Foundations", summary: "Set 1, two lines: indigo at rest, the detail orange in use. Never drawn in a page.", files: ["components/icons/icon.tsx", "components/icons/icons.css", "components/icons/registry.tsx", "components/icons/index.ts"], rules: ["Icons"] },
  { id: "illustrations", title: "Illustrations", group: "Foundations", summary: "Style C line drawings for empty, loading, working, error, no-access and not-found moments.", files: ["components/illustrations/illustration.tsx", "components/illustrations/illustrations.css", "components/illustrations/index.ts"], rules: ["Illustrations"] },

  // Actions
  { id: "buttons", title: "Buttons", group: "Actions", summary: "Go (the one orange next step), Ghost, Bad, Warn, Round and Text link, in small, wide and slim sizes. A text link on a line of its own is a 44px tap row. The Back pill goes above a sub-page.", files: [KIT("button.tsx"), KIT("kit.css")], rules: ["Buttons"] },
  { id: "button-states", title: "Button states", group: "Actions", summary: "Pending, disabled and link buttons, round buttons at each size and the quiet one, and text links, one of them at the 44px tap height; the quiet link under a sign-in error (QuietLink).", files: [KIT("button.tsx")], rules: ["Buttons"] },
  { id: "button-row", title: "Rows of buttons", group: "Actions", summary: "Buttons side by side 8px apart, wrapping and left-aligned; text links 14px across; centred only under a centred form. The applicant record's forms, Fee schedule, Seats' import and a seat's links, Home's Ask for proof.", files: [KIT("page-layout.tsx"), KIT("kit.css")], rules: ["Buttons"] },
  { id: "folding-button", title: "Folding button", group: "Actions", summary: "A page's main Go link that folds into a round orange button in the stage's corner once it scrolls away, and unfolds on the way back.", files: [KIT("folding-button.tsx"), KIT("folding-button.css")], rules: ["Buttons"] },
  { id: "back-button", title: "Back", group: "Actions", summary: "The 40px Round Back left of a page title: to the page before it in the tab when that page is ours, otherwise to the page's fallback.", files: [KIT("back-button.tsx")], rules: ["Buttons"] },
  { id: "go-back-or-home", title: "Go back, or Home", group: "Actions", summary: "The Go button of a page that does not exist: Go back to the page before it in the tab when that page is ours, otherwise Go to Home. Its hook, useCameFromApp, tells any part whether there is such a page.", files: [KIT("go-back-or-home.tsx"), KIT("use-came-from-app.ts")], rules: ["Buttons", "Empty"] },
  { id: "chip-buttons", title: "Chip buttons", group: "Actions", summary: "40px pills for many short options; pressed indigo.", files: [KIT("choices.tsx")], rules: ["Choices"] },

  // Inputs
  { id: "fields", title: "Fields", group: "Inputs", summary: "The 52px pill field with its words inside, no label above: with an icon, a unit, an error line; the named field, for a number, a date or words, and the named date; the code box in monospace capitals with its line, and a name in capitals.", files: [KIT("field.tsx"), KIT("date-field.tsx"), KIT("kit.css")], rules: ["Inputs"] },
  { id: "compact-fields", title: "Compact and search fields", group: "Inputs", summary: "The 44px compact field and the 40px top-bar search.", files: [KIT("field.tsx")], rules: ["Inputs"] },
  { id: "field-table", title: "Boxes in columns", group: "Inputs", summary: "Boxes in a grid: one heading for each column and a name at the start of each row, so no box needs a label of its own.", files: [KIT("field-table.tsx"), KIT("kit.css")], rules: ["Inputs"] },
  { id: "year-picker", title: "Year box", group: "Inputs", summary: "A compact box 8rem wide with the year centred, and a small ghost Open year beside it, in a GET form. WhatsApp groups and Fee schedule.", files: [KIT("year-picker.tsx"), KIT("field.tsx"), KIT("kit.css")], rules: ["Inputs"] },
  { id: "password-field", title: "Password field", group: "Inputs", summary: "The pill field with the lock icon and a round eye button that shows and hides the password.", files: [KIT("password-field.tsx"), KIT("kit.css")], rules: ["Inputs"] },
  { id: "locked-field", title: "Locked field", group: "Inputs", summary: "A named field that can't change: pale fill, grey value, the lock at its end and the reason under it.", files: [KIT("field.tsx"), KIT("kit.css")], rules: ["Inputs"] },
  { id: "field-hint", title: "Hint line and choice name", group: "Inputs", summary: "The quiet line under a field that says what it does, and the name over a group of choices.", files: [KIT("field-hint.tsx"), KIT("kit.css")], rules: ["Inputs"] },
  { id: "selectors", title: "Selectors", group: "Inputs", summary: "The default tile, segmented choices and choice rows.", files: [KIT("choices.tsx")], rules: ["Choices"] },
  { id: "class-picker", title: "Class picker", group: "Inputs", summary: "The class sheet's body: the levels on the sliding track, then the level's classes.", files: [KIT("class-picker.tsx")], rules: ["Choices"] },
  { id: "confirmation-number", title: "Confirmation number", group: "Inputs", summary: "Six boxes for an SMS code, with the right and wrong finish marks.", files: [FORM("confirmation-number.tsx"), FORM("confirmation-number.css")], rules: ["Inputs"] },
  { id: "last-name", title: "Last-name choice", group: "Inputs", summary: "Pick a last name from the family, or type another.", files: [FORM("controls.tsx")], rules: ["Guided form"] },
  { id: "type-ahead", title: "Type-ahead list: region and country", group: "Inputs", summary: "A searchable list for a region or a country; a country list starts each country with its flag.", files: [FORM("type-ahead-field.tsx"), FORM("type-ahead.ts")], rules: ["Guided form"] },
  { id: "two-choices", title: "Two big choices", group: "Inputs", summary: "Two large choice tiles side by side.", files: [FORM("controls.tsx")], rules: ["Choices"] },
  { id: "year-chip", title: "Year chip", group: "Inputs", summary: "The choice list as a line chip at a card's top right, as the agents' admission year on Home.", files: [KIT("select.tsx"), KIT("kit.css")], rules: ["Inputs"] },
  { id: "popover-list", title: "Choice list in a popover", group: "Inputs", summary: "A panel's filter popover of choice lists that apply at once, and a plain filter form.", files: [KIT("popover.tsx"), KIT("select.tsx")], rules: ["Menus and popovers"] },
  { id: "names-codes", title: "Names and codes", group: "Inputs", summary: "Name boxes for a person, a student, a father and a full name, the code box with its hyphen, an agent's code box, and the typing rules behind them.", files: [FORM("names.tsx"), FORM("typing.ts")], rules: ["Inputs", "Guided form"] },
  { id: "code-picker", title: "Code picker", group: "Inputs", summary: "The code box with an arrow that lists every Promo and agent code under a search box, and a faint completion of the first code the letters begin.", files: [FORM("code-picker.tsx"), FORM("code-list.ts"), FORM("guided-form.css")], rules: ["Inputs", "Guided form"] },
  { id: "form-parts", title: "Form parts on the student’s record", group: "Inputs", summary: "Tabs as links, the choice list (its chosen row lavender with indigo words and a tick), date and time fields, the calendar, checkboxes, switches, the text area, the file picker and fold-open sections.", files: [KIT("select.tsx"), KIT("date-field.tsx"), KIT("calendar.tsx"), KIT("dates.ts"), KIT("tick.tsx"), KIT("text-area.tsx"), KIT("file-picker.tsx"), KIT("disclosure.tsx"), KIT("tabs.tsx")], rules: ["Inputs", "Choices"] },
  { id: "search-field", title: "Search field with Clear", group: "Inputs", summary: "The compact field with the search icon and a round Clear; the list changes on every letter. Home's check-in bar is the labelled search bar.", files: [KIT("list-tools.tsx"), KIT("list-tools.css"), KIT("labelled-search-bar.tsx"), KIT("labelled-search-bar.css")], rules: ["Inputs"] },
  { id: "date-choice", title: "Date choice", group: "Inputs", summary: "A day to show, or any day: the Select's pill with the calendar icon, the month calendar, and the reset (Any date) and Today at its foot.", files: [KIT("list-tools.tsx")], rules: ["Inputs"] },

  // Forms and steps
  { id: "year-band", title: "Joining-year band", group: "Forms and steps", summary: "The band over a class question: the calendar icon, \"Joining in 2027\" in Indigo Night and a 44px Change Year. Register students and the Admission form.", files: [KIT("year-band.tsx"), KIT("kit.css")], rules: ["Guided form"] },
  { id: "guided-form", title: "Guided form", group: "Forms and steps", summary: "One question at a time, answers folding into summary rows, ending on the finish mark.", files: [KIT("guided-task.tsx"), FORM("stack.tsx"), FORM("controls.tsx"), FORM("guided-form.css"), FORM("README.md"), FORM("keep-in-view.ts"), FORM("motion.ts"), FORM("icons.tsx")], rules: ["Guided form"] },
  { id: "stepper", title: "Stepper: chip bar", group: "Forms and steps", summary: "The progress bar: Back, groups of chips, and the section chip.", files: [FORM("progress-bar.tsx")], rules: ["Guided form"] },
  { id: "stepper-reset", title: "Stepper: Start over on the right", group: "Forms and steps", summary: "The chip bar with Start over at its right end.", files: [FORM("progress-bar.tsx")], rules: ["Guided form"] },
  { id: "answers-change", title: "Answers with Change", group: "Forms and steps", summary: "A key-value list whose rows each take a Change action.", files: [KIT("details.tsx")], rules: ["Lists"] },
  { id: "summary-rows", title: "Summary rows", group: "Forms and steps", summary: "Folded answers: the question small on top, Change on the right, the answer underneath.", files: [FORM("stack.tsx")], rules: ["Guided form"] },
  { id: "step-track", title: "Vertical step track", group: "Forms and steps", summary: "Done steps with a green check, the current step in orange, upcoming steps muted, or Declined in its place once the steps stopped.", files: [KIT("step-track.tsx"), KIT("agents-parts.css")], rules: ["Lists"] },
  { id: "slider", title: "Slider: steps with labels", group: "Forms and steps", summary: "A range in fixed steps with a label under each.", files: [KIT("step-slider.tsx"), KIT("picked.css")], rules: ["Choices"] },
  { id: "sign-up-steps", title: "Sign-up steps", group: "Forms and steps", summary: "The agent sign-up's step discs and words.", files: [FORM("controls.tsx")], rules: ["Guided form"] },
  { id: "offer-price", title: "Offer and price", group: "Forms and steps", summary: "The Admission form's offer note and pill, the price box with the saving, the small info button and the live count pill.", files: [FORM("controls.tsx"), FORM("guided-form.css")], rules: ["Offer and price (Admission form)"] },
  { id: "switch-row", title: "Switch row and Reveal", group: "Forms and steps", summary: "The public forms' whole-row switch, and the part that folds open and shut under it.", files: [FORM("switch-row.tsx"), FORM("guided-form.css")], rules: ["Guided form"] },

  // Layout and lists
  { id: "page-header", title: "Page header", group: "Layout and lists", summary: "The page title, its subtitle and its actions; a count pill after the title, the School tag at its size, the pages before it as links, and the Round Back left of it; and a student record's own header with the initials disc and the facts line.", files: [KIT("page-header.tsx"), KIT("page-title.ts"), KIT("school-parts.css"), KIT("record-header.tsx"), KIT("record-header.css")], rules: ["Cards", "Lists"] },
  { id: "page-layout", title: "Page stack and two columns", group: "Layout and lists", summary: "A page's cards 18px apart, one under another; and a main column beside a side column, 18px apart, the side 0.9 of the width or a fixed 300px, one column under a 1000px window. The Family page, Home and the agents' Home and student page.", files: [KIT("page-layout.tsx"), KIT("kit.css")], rules: ["The staff shell (desktop, from 861px)"] },
  { id: "filter-table", title: "Filter pills and table", group: "Layout and lists", summary: "Status filter pills over a table whose rows open a record; a pill may carry a count in tabular figures.", files: [KIT("filter-pills.tsx"), KIT("table.tsx")], rules: ["Lists"] },
  { id: "table", title: "Table", group: "Layout and lists", summary: "14px rows, quiet headings, money right-aligned; fixed column widths, compact cells for eight columns or more, the empty state under the headings, headings that stick as the card's clean rounded top, the list page's name cell, a flush table inside a guided question, and rows that fold into two short lines on a phone.", files: [KIT("table.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "list-row", title: "List row", group: "Layout and lists", summary: "A row with an optional disc icon, a title over a caption cut short when it is long, and a trailing chip, button or count (under 600px a long button can go under the caption); and the If you grant it list of names, tags and lines.", files: [KIT("list-row.tsx"), KIT("kit.css"), KIT("previews.tsx"), KIT("previews.css")], rules: ["Lists"] },
  { id: "stat-card", title: "Stat card", group: "Layout and lists", summary: "A number card: icon and title, the big number, its trend and the card's graph, with a button that shows on hover.", files: [KIT("stat-card.tsx")], rules: ["Cards"] },
  { id: "spark", title: "7-day line", group: "Layout and lists", summary: "A smooth violet line through a point a day with a soft glow, a dot a day and a stronger last dot, at a stat card's foot. Used on one screen: Home's stat cards.", files: [KIT("charts.tsx"), KIT("chart-shapes.ts"), KIT("charts.css")], rules: ["Cards"] },
  { id: "chart-plot", title: "Column and line charts", group: "Layout and lists", summary: "Thin indigo columns or a glowing line on a light grid with its scale and labels, each mark's number in a tooltip; a plain line when there is nothing to count. Used on one screen: Home's chart card.", files: [KIT("charts.tsx"), KIT("chart-shapes.ts"), KIT("charts.css")], rules: ["Cards"] },
  { id: "bar-list", title: "Bar list", group: "Layout and lists", summary: "A bar a row fading in from the left with its number past its end; a quiet row lighter. Used on one screen: Home's chart card.", files: [KIT("charts.tsx"), KIT("charts.css")], rules: ["Cards"] },
  { id: "ring-chart", title: "Ring chart with its list", group: "Layout and lists", summary: "A ring of slices with round corners and the total in the middle, and its list of shades, names, numbers and shares. Used on one screen: Home's chart card.", files: [KIT("charts.tsx"), KIT("chart-shapes.ts"), KIT("charts.css")], rules: ["Cards"] },
  { id: "link-tile", title: "Link tile", group: "Layout and lists", summary: "A link in a tile: the icon in a disc, a title over a caption and a chevron; it lifts on hover. Used on one screen: Home's Quick actions.", files: [KIT("tiles.tsx"), KIT("tiles.css")], rules: ["Cards"] },
  { id: "stat-tiles", title: "Linked number tiles", group: "Layout and lists", summary: "Small linked tiles, four across: a label over a big number, green or red by tone. Used on one screen: the agents' Home.", files: [KIT("tiles.tsx"), KIT("tiles.css")], rules: ["Cards"] },
  { id: "tile-grid", title: "Count cards beside a tall table", group: "Layout and lists", summary: "A count in a card over how it is counted, and the grid that stands a tall table beside the count cards. Used on one screen: Reports.", files: [KIT("tiles.tsx"), KIT("tiles.css")], rules: ["Cards"] },
  { id: "tabs", title: "Tabs: sliding track", group: "Layout and lists", summary: "Sections of one record, one indigo pill sliding to the chosen tab.", files: [KIT("tabs.tsx"), KIT("picked.css")], rules: ["Choices"] },
  { id: "list-toolbar", title: "List toolbar", group: "Layout and lists", summary: "Search, a Select named inside its pill and as wide as its words, a chip picker, a date choice and the Filter button in one row edge to edge, staying at the top of the stage as the rows scroll; the Filtered by line under it.", files: [KIT("list-tools.tsx"), KIT("list-tools.css"), KIT("select.tsx")], rules: ["Lists"] },
  { id: "column-header", title: "Sortable column heading", group: "Layout and lists", summary: "Two small chevrons that sort a column, and a name that opens the column's filter.", files: [KIT("list-tools.tsx"), KIT("table.tsx")], rules: ["Lists"] },
  { id: "value-list", title: "Tick-box value list", group: "Layout and lists", summary: "A column's filter: every value once, sorted, a tick box before each, Select all first, and a search box once it holds more than 8.", files: [KIT("value-list.tsx"), KIT("value-list.css")], rules: ["Lists"] },
  { id: "key-facts", title: "Key facts strip", group: "Layout and lists", summary: "Up to four facts under a record page's title, each a quiet name over its value; one row wide, two by two on a phone.", files: [KIT("key-facts.tsx"), KIT("key-facts.css")], rules: ["Lists"] },
  { id: "filter-groups", title: "Filter button with groups", group: "Layout and lists", summary: "The Filter button opening a title and groups of small select chips, a hint for a group that takes several, and the reset and Done at the foot; 312px wide with 14px of room all round, like every chip popup.", files: [KIT("list-tools.tsx"), KIT("list-tools.css"), KIT("agents-parts.css")], rules: ["Menus and popovers"] },
  { id: "select-chips", title: "Small select chips", group: "Layout and lists", summary: "The forms' rounded rectangle at 36px, three across in a grid; indigo when picked, no tick, no counts.", files: [KIT("list-tools.tsx"), KIT("list-tools.css")], rules: ["Choices"] },
  { id: "chip-picker", title: "Chip picker", group: "Layout and lists", summary: "The Select's pill for a filter that takes several choices: its name left, what is picked by the arrow, opening the small select chips.", files: [KIT("list-tools.tsx"), KIT("list-tools.css")], rules: ["Menus and popovers"] },
  { id: "list-foot", title: "List foot", group: "Layout and lists", summary: "How many a list shows on the left, the rows on show in the Rows chip (25, 50 or 100 a page), and the page numbers on the right.", files: [KIT("list-foot.tsx"), KIT("list-tools.tsx"), KIT("rows.ts"), KIT("select.tsx"), KIT("pagination.tsx")], rules: ["Lists"] },
  { id: "pagination", title: "Pagination: numbered pills", group: "Layout and lists", summary: "Page links for lists longer than ten rows.", files: [KIT("pagination.tsx"), KIT("picked.css")], rules: ["Lists"] },
  { id: "scroll-bar", title: "Scrollbar", group: "Layout and lists", summary: "The app's thin, light scrollbar, outside the page or the card it scrolls; no arrows.", files: [KIT("scroll-bar.tsx"), KIT("use-scrolls.ts")], rules: ["Cards"] },
  { id: "save-bar", title: "Save bar", group: "Layout and lists", summary: "A filling card whose content scrolls inside, with the save bar as its bottom edge while changes wait.", files: [KIT("save-bar.tsx")], rules: ["Cards"] },
  { id: "cards-chips", title: "Cards and chips", group: "Layout and lists", summary: "The white card with the thin line and soft shadow, its head (title and caption left, actions top-right) and its body stacked 14px apart, with chips, notes and an outlined inset box inside, and actions that stick to its foot; a step card, a closed card and a card head for one person.", files: [KIT("card.tsx"), KIT("bento.tsx"), KIT("record-header.tsx"), KIT("record-header.css")], rules: ["Cards"] },
  { id: "filter-menu", title: "Filter menu with counts", group: "Layout and lists", summary: "A round filter button opening a radio menu with counts.", files: [KIT("filter-menu.tsx"), KIT("agents-parts.css")], rules: ["Menus and popovers"] },
  { id: "link-rows", title: "Link-row list", group: "Layout and lists", summary: "Whole rows that are links, with a chevron.", files: [KIT("list-row.tsx")], rules: ["Lists"] },
  { id: "sections-kv", title: "Sections and key-value list", group: "Layout and lists", summary: "Sections inside a card or sheet, and the key-value grid, with reason lines under a key or a value; and the boxed Before you save list.", files: [KIT("details.tsx"), KIT("previews.tsx"), KIT("previews.css")], rules: ["Lists"] },
  { id: "card-parts", title: "Card part and its heading", group: "Layout and lists", summary: "A later part of a card below a Lavender Mist line, its children 12px apart, and its Exo 15px heading.", files: [KIT("card-parts.tsx"), KIT("kit.css")], rules: ["Cards"] },
  { id: "entry-list", title: "Dated entries", group: "Layout and lists", summary: "A ruled list of entries, 11px above and below each, a Mist line between them, the date on its own quiet line. Contacts, payments and history.", files: [KIT("card-parts.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "link-box", title: "Link box", group: "Layout and lists", summary: "A saved link in full under its label, mono on Lavender Whisper, wrapping anywhere. Used on one screen: WhatsApp groups.", files: [KIT("link-box.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "compact-list", title: "Compact list", group: "Layout and lists", summary: "A short list in a sheet, a line over a quiet caption, scrolling inside past 12rem: the families a discount change moves.", files: [KIT("review-rows.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "review-rows", title: "Import check rows", group: "Layout and lists", summary: "One card a row of an uploaded sheet: the row, its tags, the reason, each value as uploaded and as saved; orange when it changed since the check.", files: [KIT("review-rows.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "contact-block", title: "Custodians", group: "Layout and lists", summary: "A person to reach with their numbers and an action, names under a quiet label, and a total on the peach band. Used on one screen: Family.", files: [KIT("record-rows.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "waiting-request", title: "Waiting request", group: "Layout and lists", summary: "A request waiting for a Manager: the Waiting tag, who asked and when, the note as written, then the buttons. Used on one screen: the applicant's record.", files: [KIT("record-rows.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "money-row", title: "Payment rows", group: "Layout and lists", summary: "A payment or refund with its amount and action at the end, struck out once it no longer counts, and the trail of changes under it. Used on one screen: the applicant's record.", files: [KIT("record-rows.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "call-row", title: "Follow-up row", group: "Layout and lists", summary: "A row to call about: the name's link covers the row, the person and their number at the end. Used on one screen: Follow-ups.", files: [KIT("list-row.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "seat-row", title: "Seat call row", group: "Layout and lists", summary: "A seat to call about: the name and its number over a caption, the latest call's chip and a button at the end; and how many a card holds after its title. Used on one screen: Follow-ups' Orange seats and Lost seats.", files: [KIT("list-row.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "ranked-list", title: "Ranked and moving lists", group: "Layout and lists", summary: "Children in order with an action at the end, the children a change moves and where they go, and things that move up a step. Used on one screen: Seats' streams.", files: [KIT("ranked-list.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "rail-card", title: "Rail beside a pane", group: "Layout and lists", summary: "A filling card of choices beside the chosen one's pane; a sideways strip on a phone. Used on one screen: Staff and roles.", files: [KIT("role-parts.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "tick-list", title: "Tick list", group: "Layout and lists", summary: "Tick boxes with their names in two columns, quiet when off, with Added or Removed and a quiet line under. Used on one screen: Staff and roles.", files: [KIT("role-parts.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "person-row", title: "People in a list", group: "Layout and lists", summary: "A person with their email, status, small buttons and why a button is off. Used on one screen: Staff and roles.", files: [KIT("role-parts.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "filter-bar", title: "Filter row with Apply", group: "Layout and lists", summary: "Filter boxes sized by their kind, aligned at their foot, that send with Apply; wrapping on a phone. Used on one screen: Audit.", files: [KIT("list-tools.tsx"), KIT("list-tools.css")], rules: ["Lists"] },
  { id: "log-list", title: "Day's log", group: "Layout and lists", summary: "A day's log in five columns with a thread between the icons; each row opens; narrow, the details go under the task. Used on one screen: Home's Activity log.", files: [KIT("log-list.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "accordion", title: "Accordion: separate cards", group: "Layout and lists", summary: "Questions that fold open, each in its own card.", files: [KIT("accordion.tsx"), KIT("picked.css")], rules: ["Lists"] },
  { id: "sibling-rows", title: "Sibling group rows", group: "Layout and lists", summary: "The Sibling group's children, one line each: name · class · status, the fee Tag on the right; a child in the other school as name and class with the padlock line; the fee rule once at the foot.", files: [KIT("sibling-rows.tsx"), KIT("school-parts.css")], rules: ["Lists"] },
  { id: "other-school-card", title: "Student in the other school", group: "Layout and lists", summary: "A Family page card for a child in a school the viewer can't see: name · class on one line and the padlock line, on Lavender Chrome with a dashed edge.", files: [KIT("school.tsx"), KIT("school-parts.css")], rules: ["Cards"] },
  { id: "timeline", title: "Timeline", group: "Layout and lists", summary: "What happened, newest first.", files: [KIT("timeline.tsx"), KIT("timeline.css")], rules: ["Lists"] },
  { id: "seat-tiles", title: "Seat tiles", group: "Layout and lists", summary: "The kinds of seat with their counts, for one stream or a whole class.", files: [KIT("seat-tiles.tsx"), KIT("seat-map.css")], rules: ["Seat map"] },
  { id: "stream-table", title: "Stream table", group: "Layout and lists", summary: "A class's streams: the name as a link over the whole row, a bar in the seat colours, the seats and how many of each kind.", files: [KIT("stream-table.tsx"), KIT("seat-map.css")], rules: ["Seat map"] },
  { id: "stream-row", title: "Stream row", group: "Layout and lists", summary: "A class's streams on Seats: the name as a link over the whole row, tags, the stream meter with its seats mark, and the count; full and over rows Red Tint.", files: [KIT("stream-rows.tsx"), KIT("seat-map.css")], rules: ["Seat map"] },
  { id: "seat-capsules", title: "Seats capsules", group: "Layout and lists", summary: "One capsule per class, the seats filled stacked from the foot; children over the seats on top in Red, with their key.", files: [KIT("seat-capsules.tsx"), KIT("seat-map.css")], rules: ["Seat map"] },
  { id: "table-figure", title: "Table figure", group: "Layout and lists", summary: "A figure in a table cell that needs attention, Red and bold.", files: [KIT("table.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "table-pick", title: "Ticking rows", group: "Layout and lists", summary: "Tick boxes before the rows that can be ticked, a heading box that ticks them all or shows a dash for some, ticked rows on Lavender Whisper, and the bar over the table with the action and Clear, or a progress bar while it works.", files: [KIT("table.tsx"), KIT("selection-bar.tsx"), KIT("tick.tsx"), KIT("kit.css")], rules: ["Lists"] },
  { id: "call-office", title: "Call the office", group: "Actions", summary: "The office's number for someone who gets stuck: a quiet 14px line, then the number as an 18px Exo call link with the phone icon. The Admission form, the agents' Home and the public pages.", files: [KIT("call-office.tsx"), "components/guided-form/controls.tsx"], rules: ["Buttons"] },
  { id: "code-text", title: "Code in a line", group: "Layout and lists", summary: "An agent's or a Promo code inside a sentence or as a value: mono 600 in Indigo, the size of its line.", files: [KIT("code-text.tsx"), KIT("kit.css")], rules: ["Chips"] },
  { id: "code-block", title: "Code block", group: "Layout and lists", summary: "A command or a few lines of settings, with a copy button.", files: [KIT("code-block.tsx"), KIT("kit.css")], rules: ["Cards"] },
  { id: "message-box", title: "Message box", group: "Inputs", summary: "A ready message to send, which the person can change, with a copy button; a fixed message shown as it will be sent; and words staff read out to a family under their Small line.", files: [KIT("message-box.tsx"), KIT("message-box.css")], rules: ["Inputs"] },

  // Feedback
  { id: "search-match", title: "Search match", group: "Feedback", summary: "The letters a search matched, marked in light orange.", files: [KIT("list-tools.tsx")], rules: ["Lists"] },
  { id: "chips", title: "Chips", group: "Feedback", summary: "Status chips for a lead's lifecycle, tags, a tag with an icon in its own colour, chips side by side 6px apart, an interview result as a tag, a status as a coloured word, and the New badge.", files: [KIT("chips.tsx")], rules: ["Chips"] },
  { id: "note", title: "Note", group: "Feedback", summary: "A tinted box that says one thing and what to do about it, with an optional bold first sentence, lines 4px apart under a bold title, a button under the words, and the list of children a change also reaches.", files: [KIT("details.tsx"), KIT("previews.tsx")], rules: ["Notes"] },
  { id: "figures", title: "Key figure and was → now", group: "Feedback", summary: "One key number or date with its label above, its tag beside and its lines under; and a value that changed, the old one and the arrow quiet, the new one bold.", files: [KIT("figures.tsx")], rules: ["Figures"] },
  { id: "price-change", title: "Price that went down", group: "Feedback", summary: "The Admission form's struck old price, a spaced arrow and the new price, in the words of its line: the one screen is the \"Have a code?\" price box.", files: [KIT("figures.tsx"), FORM("controls.tsx")], rules: ["Figures"] },
  { id: "status-line", title: "Status line", group: "Feedback", summary: "One line that says how something went: an error in red, a saved or sent message in green, a warning in orange. 14px, weight 500, a 16px icon; it stays on the page.", files: [KIT("status-line.tsx"), KIT("kit.css")], rules: ["Notes"] },
  { id: "toast", title: "Toast", group: "Feedback", summary: "One sentence at the bottom after a save or a failure.", files: [KIT("toast.tsx")], rules: ["Toasts"] },
  { id: "tooltips", title: "Tooltips: light", group: "Feedback", summary: "A short name for an icon button, on hover and keyboard focus.", files: [KIT("tooltip.tsx"), KIT("picked.css")], rules: ["Menus and popovers"] },
  { id: "empty-state", title: "Empty state", group: "Feedback", summary: "An illustration, a title and a hint when a list has nothing, with Clear the search and Clear filters when only those hide its rows; and its one-line size where a picture won't fit.", files: [KIT("states.tsx")], rules: ["Empty"] },
  { id: "no-access", title: "No access", group: "Feedback", summary: "The Empty state with the locked padlock for a page or data a role can't see: who gets the request, and Request access, Request sent or Request again; or, for a page a role can't open, who to ask and Back to Home.", files: [KIT("no-access.tsx"), KIT("states.tsx"), KIT("school-parts.css")], rules: ["Empty"] },
  { id: "loading-state", title: "Loading state", group: "Feedback", summary: "A moving illustration while a page or a batch works, and a quiet line while one part of a sheet reads.", files: [KIT("states.tsx")], rules: ["Loading"] },
  { id: "skeleton", title: "Skeleton", group: "Feedback", summary: "Lavender blocks in the page's shape while it loads, with a moving sheen; and a side sheet's record while it loads.", files: [KIT("states.tsx")], rules: ["Loading"] },
  { id: "finish", title: "Finish", group: "Feedback", summary: "The finish mark and its confetti, and the Admission form's own burst.", files: [KIT("states.tsx"), KIT("confetti.ts"), FORM("confetti.tsx")], rules: ["Finished", "Confetti"] },
  { id: "task-finished", title: "Task card and finished state", group: "Feedback", summary: "The one lifted card that holds the task, and how it ends, its title taking focus.", files: [KIT("card.tsx"), KIT("states.tsx"), KIT("use-focus-title.ts")], rules: ["Cards", "Finished"] },

  // Overlays
  { id: "sheet", title: "Sheet", group: "Overlays", summary: "A sheet from the bottom or the centre, with its head, body and foot. It stays open while it saves, its fields locked and its Cancel dimmed, and a question can have no body. Its steps row, foot count line and delete section are each used on one screen.", files: [KIT("sheet.tsx")], rules: ["Sheets and dialogs"] },
  { id: "side-sheet", title: "Side sheet", group: "Overlays", summary: "A record in a sheet from the right, with inline editors and a confirm in place (a red or orange confirm, Saving… while it saves), and a read-only view with Edit that swaps to a form in place.", files: [KIT("sheet.tsx")], rules: ["Sheets and dialogs"] },
  { id: "bottom-sheet", title: "Bottom sheet on the public pages", group: "Overlays", summary: "The public forms' sheet over a frosted indigo backdrop, with its focus trap; staff pages use the kit Sheet.", files: [FORM("bottom-sheet.tsx"), FORM("guided-form.css")], rules: ["Sheets and dialogs"] },
  { id: "popover", title: "Popover", group: "Overlays", summary: "A small panel opening from its button's corner, and the menu of actions, full-width small buttons left-aligned 6px apart; its list of rows scrolls inside it when tall.", files: [KIT("popover.tsx"), KIT("kit.css")], rules: ["Menus and popovers"] },
  { id: "search-results", title: "Search results", group: "Overlays", summary: "The popover under a search box (the top bar, Home's check-in bar): a group per page with its rows, Show N more, Open in, and the keys under them; its empty state may hold one action.", files: [KIT("search-results.tsx"), KIT("search-results.css")], rules: ["Top bar parts", "Menus and popovers"] },
  { id: "profile-row", title: "Menu profile row and profile sheet", group: "Overlays", summary: "The profile row in a menu and the sheet it opens.", files: [KIT("menu-profile-row.tsx"), KIT("agents-parts.css")], rules: ["Menus and popovers"] },

  // App parts
  { id: "shell", title: "Shell: frame, top bar and sidebar", group: "App parts", summary: "Every site's frame: the top bar in the white frame, the sidebar (open, folded to icons, a drawer on a phone) with a page's sections under its row, the logo and school name at the sidebar's top, and the outlined stage holding the page.", files: [KIT("shell/shell.tsx"), KIT("shell/shell.css"), KIT("brand-lockup.tsx"), KIT("brand-lockup.css"), KIT("shell/sidebar.tsx"), KIT("shell/sidebar-sections.tsx"), KIT("shell/sidebar-width.ts"), KIT("shell/scroll-memory.ts"), KIT("shell/bare-shell.tsx"), KIT("shell/types.ts"), KIT("shell/cookies.ts"), KIT("rise.css")], rules: ["The staff shell (desktop, from 861px)", "The sidebar", "The staff shell on a phone or small tablet (up to 860px)"], whole: true },
  { id: "bell", title: "Bell", group: "App parts", summary: "The 40px bell with the orange count on its corner while something waits, opening a wide popover; each site loads its own list.", files: [KIT("shell/top-bar.tsx"), KIT("shell/shell.css")], rules: ["Top bar parts"] },
  { id: "person-pill", title: "Person pill", group: "App parts", summary: "The signed-in person at the top bar's end: initials in an indigo disc, the name over the role, opening the account popover; an icon can take the initials' place.", files: [KIT("shell/top-bar.tsx"), KIT("shell/shell.css")], rules: ["Top bar parts"] },
  { id: "account-menu", title: "Account menu", group: "App parts", summary: "The Menu button's 270px menu: the profile row, Language and Sign out in Red, its icon too. Used on one screen: the agents app's top bar.", files: [KIT("shell/top-bar.tsx"), KIT("shell/shell.css")], rules: ["Top bar parts"] },
  { id: "top-bar-search", title: "Top bar search", group: "App parts", summary: "The staff top bar's 520px search with the key hint at rest and Clear while typing, and the plain search form of the agents app and the design site.", files: [KIT("shell/top-bar.tsx"), KIT("shell/shell.css")], rules: ["Top bar parts"] },
  { id: "avatars", title: "Avatars: soft tints", group: "App parts", summary: "Initials in soft tints, alone or stacked with a count, and a record's solid indigo disc.", files: [KIT("avatar.tsx"), KIT("picked.css")], rules: ["Top bar parts"] },
  { id: "code-chip", title: "Code chip with copy", group: "App parts", summary: "A Discount code in an outlined pill with a copy button.", files: [KIT("code-chip.tsx"), KIT("agents-parts.css")], rules: ["Chips"] },
  { id: "access-request", title: "Access request", group: "App parts", summary: "A waiting access request on Staff and roles: who asks, from where and when, an Add button for each missing permission, and Decline.", files: [KIT("access-request.tsx"), KIT("school-parts.css")], rules: ["Cards"] },
  { id: "key-hint", title: "Key hint", group: "App parts", summary: "A shortcut as small keycaps, [⇧ Shift] + [S], in the top bar search at rest.", files: [KIT("key-hint.tsx"), KIT("key-hint.css")], rules: ["Top bar parts"] },
  { id: "seat", title: "Seat", group: "App parts", summary: "A desk with the Admission Number and a chair: Empty, Occupied, Booked, Taken, and Taken with the padlock when the whole fee is paid.", files: [KIT("seat.tsx"), KIT("seat-map.css")], rules: ["Seat map"] },
  { id: "classroom-map", title: "Classroom map", group: "App parts", summary: "A room with thin walls, the door, two windows a side and the whiteboard; five rows of desks in groups, and children over the seats in an extra back row; the same on a phone, smaller.", files: [KIT("classroom-map.tsx"), KIT("classroom-door.tsx"), KIT("seat-layout.ts"), KIT("seat-map.css")], rules: ["Seat map"] },
  { id: "class-picture", title: "Class picture", group: "App parts", summary: "The image parents get, 1080 wide: logo, school pill, ISO mark, the class, the key, the classroom and the closing lines. Admission Numbers only.", files: [KIT("class-picture.tsx"), KIT("seat-map.css")], rules: ["Seat map"] },
  { id: "brand-top-bar", title: "Brand top bar", group: "App parts", summary: "The public pages' bar: the round logo, the indigo badge and the Menu with the language and the clear-the-form item.", files: ["components/brand/brand-top-bar.tsx", "components/brand/brand-menu.tsx", "components/brand/copy.ts", "components/brand/language-cookie.ts", "components/brand/index.ts"], rules: ["Brand top bar"] },
  { id: "top-bar-swap", title: "Top bar logo and back swap", group: "App parts", summary: "The round logo on Home, a Back button everywhere else.", files: [KIT("top-bar-home-or-back.tsx")], rules: ["Top bar parts"] },
  { id: "language-card", title: "Language card", group: "App parts", summary: "The full-page card that asks a family which language to use on a public form, on their first visit. Only a pick closes it.", files: ["components/brand/language-prompt.tsx"], rules: ["Brand top bar"] },

  // Behaviours: what a screen does, not how it looks. Each card runs the helper.
  { id: "money", title: "Money and counts", group: "Behaviours", summary: "formatCount, tzs, wholeTzs and counted: commas every three digits, amounts starting with TZS.", files: ["lib/format.ts"], rules: ["Formatting"] },
  { id: "dates", title: "Dates in Tanzania", group: "Behaviours", summary: "tanzaniaTime, tanzaniaDay, tanzaniaDayMonth and tanzaniaClock: a moment in Tanzania's time, whatever the computer's zone.", files: ["lib/school-calendar.ts"], rules: ["Formatting"] },
  { id: "phones", title: "Phones and initials", group: "Behaviours", summary: "spacedPhone, initials and firstLastInitials. A number that isn't +255 and nine digits stays as stored.", files: ["lib/format.ts"], rules: ["Formatting"] },
  { id: "copy", title: "Copy", group: "Behaviours", summary: "copyWithToast copies and says so in a toast, or says it could not.", files: [KIT("copy-with-toast.ts")], rules: ["Copy, share, download and drafts"] },
  { id: "whatsapp", title: "WhatsApp hand-off", group: "Behaviours", summary: "whatsAppShareHref builds the wa.me link; openBlankTab and sendTab open its tab inside the click.", files: ["lib/whatsapp.ts", "lib/new-tab.ts"], rules: ["Copy, share, download and drafts"] },
  { id: "downloads", title: "Downloads", group: "Behaviours", summary: "downloadCsv saves a CSV built in the browser, with the byte-order mark Excel needs for accents.", files: ["lib/download.ts"], rules: ["Copy, share, download and drafts"] },
  { id: "drafts", title: "Drafts", group: "Behaviours", summary: "A form's draft in the tab's storage: readTabItem, writeTabItem and removeTabItem. With storage blocked, the form works without one.", files: ["lib/tab-storage.ts"], rules: ["Copy, share, download and drafts"] },
  { id: "leave-guard", title: "Leave guard", group: "Behaviours", summary: "useLeaveGuard asks before unsaved changes are left behind: a link, the sidebar, Back or closing the tab.", files: [KIT("use-leave-guard.ts")], rules: ["Copy, share, download and drafts"] },
  { id: "list-address", title: "List state in the address", group: "Behaviours", summary: "A list's filters, search and page live in its address, written with replaceState; pageAfter picks the page after a change.", files: ["lib/list-board.ts"], rules: ["Lists and pages"] },
]

export function partsIn(group: PartGroup): Part[] {
  return PARTS.filter((part) => part.group === group)
}

/** Whether a part matches the top bar's search: its name, group, what it is for, or the files it lives in. */
export function partMatches(part: Part, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const text = [part.id, part.title, part.group, part.summary, ...part.files].join(" ").toLowerCase()
  return words.every((word) => text.includes(word))
}

export function findPart(id: string): Part | undefined {
  const wanted = id.trim().toLowerCase()
  return PARTS.find((part) => part.id === wanted || part.title.toLowerCase() === wanted)
}
