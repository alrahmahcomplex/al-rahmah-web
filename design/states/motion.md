### Motion
- The table gives the timing of each motion.
- The illustration bob, confetti, the sidebar label roll and the progress bubbles are described with their components.
- Durations come from the `--gf-*` tokens.

| Moment | Motion |
|---|---|
| Page change | Each block of the page rises 10px and fades in over 460ms. Top-level blocks start 0, 50, 100 and 140ms in. Blocks inside a narrow column or a grid start 0, 70, 130 and 180ms in. The shell's page column carries `data-rise="page"`; a page marks such a column or grid `data-rise="group"` (`components/kit/rise.css`). |
| Hover and colour | 280ms on `cubic-bezier(0.16, 1, 0.3, 1)` (`--gf-ease-out`). |
| Press | Scale 0.92 (round), 0.96 (pill), 0.98 (row) in 140ms. |
| Question folds | 300ms (`--gf-fold`) on the ease-out curve. |
| Sidebar fold and drawer | 460ms; the drawer 420ms. |
| Sheet | 320ms. Popover 180ms. Toast 280ms. |
| Skeleton sheen | A pale light crosses each skeleton block, repeating every 1.7s (`--gf-t-sheen`), linear. |
| Progress group finishes | The bar closes in 420ms. The light runs for 1.1s after 120ms. The mark waits 380ms, then its outline circle (faint Green Tint body) draws in 420ms and its tick in 260ms from the left end, with no filled disc (decision 88). Under reduced motion the finished mark shows at once. The number cheers for 720ms. |

**The Reduced Motion Rule.** Under `prefers-reduced-motion: reduce` the tokens collapse (fast 1ms, medium 120ms, slow 160ms, fold 0ms, fade 120ms, sidebar 1ms). The page rise, label roll, illustration bob, number cheer, bubbles, confetti and the skeleton sheen are off. Sheets fade in place and do not slide. Every new animation adds its reduced-motion rule in the same change.

- The `motion` library (pinned at 14.6.0) loads only through `MotionProvider` (`components/kit/motion-provider.tsx`) in the staff layout, with `MotionConfig reducedMotion="user"`.
- CSS transitions do the rest.
- No parallax, no page-load choreography beyond the rise, no 3D.
