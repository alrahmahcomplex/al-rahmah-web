### The staff shell (desktop, from 861px)
A white frame holds a sidebar on the left and one rounded **stage** on the right. The stage holds the page.

- **Frame:** the body is Paper. 16px side padding (or the safe-area inset if larger), 4px above the shell, 12px below.
- **Top bar:** 54px tall, in the white frame above the stage, not inside it. From the left: the sidebar toggle, the search field (`flex: 0 1 520px`), a spacer, the notification bell, the signed-in person's pill. The toggle is aligned with the stage's left edge, so it moves with the stage when the sidebar folds or resizes.
- **Stage:** fills the rest. 28px corners, the lavender wash, `overflow: hidden`. Its thin outline (`rgb(9 0 187 / 0.18)`, inset) is drawn on a layer above the content, so the border stays visible while content scrolls beneath it.
- **Page:** a scroll area inside the stage: 26px top, 40px side and 56px bottom padding. The page column is capped at 1180px, centred.
- **Scroll memory:** the stage keeps where it was scrolled for each history entry, so Back returns to the same place (`components/kit/shell/scroll-memory.ts`). The positions last until the page reloads.
- **Narrow pages:** a narrow page such as Today uses a 660px centred column. A guided form uses a 640px centred column.
- **A page that fills the stage:** its last block is marked `data-stage-fill` (Staff and roles). That block takes the stage's height down to 20px from its bottom (12px up to 860px), and its cards scroll inside. Under 480px of height the stage scrolls.
- **Grids:** a page's cards stand 18px apart, one under another (`PageStack`). Fields inside a form or a sheet keep their own 12px. A list's count and pages (`ListFoot`) straight in a `PageStack` sit 12px under its table. A `Bento` straight in it keeps the 18px (the design site's pages). A sub-page (Register students, Check in the family, Family) is a `SubPage`: its Back pill or Round Back, header and body one under another, spaced by those parts.
- **Two columns** (`Columns`): a main column and a side column, 18px apart. The side is 0.9 of the width (`minmax(0, 1.25fr) minmax(280px, 0.9fr)`), or a fixed 300px for small cards (`fixedSide`, Home). They fall to one column under a 1000px window, or when only one column has anything in it. Home's top row falls to one column under 820px of Home's own width instead (`collapse="page"`), so an open sidebar never squeezes the check-in bar; Home's chart row falls there too, as well as under the 1000px window. A row with only one part in it is full width: Register students alone, for staff who can't check families in. A list beside what it picks is `Columns rail` (Staff and roles' role rail): the list 272px wide, 16px from the detail, both as tall as the row; under 768px the list is a strip above the detail, which takes the height left.

**Outside scrollbar** (`ScrollBar`)
- The stage's native scrollbar is hidden.
- A 4.5px bar is drawn in the white gutter right of the stage: 10px outside its edge, from 72px below the top to 18px above the bottom.
- Thumb: `#cbc5f6`, at least 36px tall, Line Strong on hover and while dragged.
- Pressing the track jumps there. Dragging the thumb scrolls.
- It shows only when the page can scroll.
- It is not drawn on a touch screen (`pointer: coarse`), where the stage scrolls natively.
- A filling card gets the same bar just outside its right edge: 10px out, from 18px below its top to 18px above its bottom (Cards).
- Nothing in the app shows the browser's own scrollbar with arrows (owner, 28 Nov 2026).

**Bento grid** (`Bento`, prototype v40, Design system)
- Cards set side by side as equals use the kit's `Bento`, 14px apart.
- Every card in a row is as tall as the tallest, with its content at the top.
- A short last row fills the width. Three columns: a lone last card spans all three; of two last cards the second spans two. Two columns: a lone last card spans both.
- The columns follow the grid's own width: one, two from 580px, three from 880px.
- Two columns and a list beside a detail keep their own columns and gaps.
- Reports draws the same rule in its own grid, because its table stands beside the count cards. On wide screens the three rows of counts share the table's height, so the table ends level with the last count. From 640px to 1023px the table goes full width under the counts.
