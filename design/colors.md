## Colors

- The tokens are `--gf-*` custom properties in `app/tokens.css`. The root layout loads them on every page.
- `app/globals.css` maps them to Tailwind utilities (`bg-gf-whisper`, `text-gf-indigo`, `shadow-gf-card`, `bg-gf-wash`).
- It also keeps Tailwind's `blue-*` and `orange-*` scales. Rahmah Indigo is `blue-600`. Sunrise Orange is `orange-500`.
- Use a token. Do not write a new hex value.
- `scripts/design-lint.mjs` fails CI on a hex value or a Tailwind palette colour (`bg-blue-600`, `text-white`, `var(--color-blue-600)`) in `components/kit/`, `components/icons/`, `components/guided-form/`, `components/brand/`, the design site or a staff route, and on upright Exo anywhere.
