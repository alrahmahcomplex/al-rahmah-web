### The page wash
- Every page body sits on a lavender wash.
- The staff look reads `--gf-wash`: `linear-gradient(135deg, #f6f5fd 0%, rgb(224 220 249 / 0.35) 45%, #fff 100%)`, 30% fainter since prototype v38.
- On staff screens the wash fills the stage (see Layout), not the white frame around it.
- The public pages take `--gf-public-wash`: the stronger `#f2f0fc` through half Mist at 135°, fixed while the page scrolls, through `PublicPage` or `PUBLIC_WASH` (components/brand/brand-card.tsx). The sign-in pages, the landing page, 404, 500 and the Discount code pages read it; the Admission form moves to it in #508 step 8.
