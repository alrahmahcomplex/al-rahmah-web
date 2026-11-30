### Loading
- **Opening a staff page:** the page's `loading.tsx` draws its own outline in still Lavender Whisper blocks at the real sizes and corners (`SkeletonBlock` from `components/kit`). `LogoLoader` (`components/brand/logo-loader.tsx`) shows after 300ms where the page title starts. Blocks do not pulse or shimmer.
- **Waiting inside a task** (such as finding a family by Admission Number): the `finding` illustration at 170px (`sending` for longer work) over one Slate Soft 600 line ("Finding the family…"), centred with 90px above and below, `role="status"`.
- **A pressed button:** it changes its label in the same frame and is disabled until the action answers. A button never turns into a spinner alone.
