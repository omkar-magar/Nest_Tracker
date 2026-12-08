# CLAUDE.md

Nest Tracker Co-Living: the public marketing website for one PG in Hinjewadi Phase 1, Pune (monthly/daily PG beds, 1BHK flat, lodge rooms, Airbnb-style stay). Plain React 18 (JSX, no TypeScript) + Vite 6 + Tailwind v4 + react-router-dom. Supabase backend (see docs/setup.md): public site, customer/staff/admin dashboards, demo payments, three PWAs. Without Supabase env vars the public pages fall back to static content in `src/data/site.js`.

The brand was renamed from YOLO Nest on 2026-12-09 (internal `yolo.*` storage keys and demo emails keep the old name). This repo used to hold an earlier Nest_Tracker stay-management app (FastAPI backend + TS frontend). That code was removed; it lives in git history and in the stash `pre-yolo-nest: uncommitted Nest_Tracker work`. Don't bring any of it back unless the developer asks.

## Where things are
| Path | Role |
|---|---|
| `src/data/site.js` | **all editable content**: `brand` (name, tagline, phone, address, map query), `heroImages`, `amenities`, `categories`, `rooms`, `nearby` |
| `src/App.jsx` | routes (public, `/account`, `/staff`, `/admin`), layouts; pages in `src/pages/` |
| `src/components/Navbar.jsx` | sticky header; links scroll to section ids |
| `src/components/Hero.jsx` | hero heading, expanding amenity panels, `NearbyMap` |
| `src/components/NearbyMap.jsx` | animated SVG map; routes keyed by place `icon`, CSS inlined in the file |
| `src/components/Img.jsx` | lazy `<img>` with fallback: given src, then same name as `.jpg`, then a gradient placeholder |
| `src/index.css` | Tailwind import + brand colours in `@theme` |
| `src/pages/manage/` | PG-management console at `/admin` (owner, manager, sales): beds, tenants, billing, expenses, complaints, enquiries, sales, employees, reports, settings; shared UI in `src/components/manage/`, data calls in `src/services/manage.js`. See docs/pg-management.md |
| `supabase/migrations/2026112100000*` | PG-management schema, RLS and RPCs (roles, properties, billing, complaints, sales, payroll, reports, scheduled jobs) |
| `public/images/` | `hero/`, `background/`, `rooms/<room-id>.webp`, `categories/<id>.jpg` (empty), `360/<room-id>.jpg` (`chill-cafe-area.jpg` added; shown with `pannellum`), `logo.png` |

## Commands
```bash
npm install
npm run dev       # http://localhost:5174
npm run build     # outputs dist/
npm run preview
npm test           # Vitest + Testing Library; all tests live in tests/
npm run test:db    # SQL tests: every migration in an in-process Postgres (PGlite), tests/db/
```
Tests are in `tests/` only (`*.test.js(x)`; mocks in `tests/helpers/`, Supabase and auth are mocked, no network or `.env` needed). Add a test there when you add or change behaviour. No linter or formatter is set up; don't add them unless asked. This machine has little free RAM: don't set a large `NODE_OPTIONS` heap.

## Conventions
- Content changes go in `src/data/site.js`, not in components. Keep the comments there that tell the client where image files go.
- Colours: use the theme names only: `navy`, `gold`, `sun`, `gold-deep`, `cream` (plus Tailwind `slate-*` for muted text). Change a brand colour in `@theme`, never with hex in a component. Exception: `NearbyMap`'s inline CSS.
- Font is Poppins (loaded in `index.html`), set as `font-sans`.
- Images: prefer `.webp`; use `Img` for content photos so missing files degrade gracefully. Room photos are named after the room `id`.
- Styling: Tailwind utility classes inline, rounded-2xl cards with `border-navy/10`, pill buttons (`rounded-full`). Container is `mx-auto max-w-6xl px-4`.
- Code style: function components, 2-space indent, single quotes, no semicolons, short comments only where something is non-obvious.
- Every section needs an `id` matching the Navbar link and `scroll-mt-16` so it clears the sticky header.
- Must work at 390px width, keep visible focus (`focus-visible`), meaningful `alt` text, and 4.5:1 text contrast.
- Business logic lives in `src/services/` and in `supabase/migrations/` (RLS + RPCs); keep components thin. Payments go through `src/services/payments` only; see docs/payments.md.
- Data loading: public data (catalogue, amenities, reviews) goes through `useQuery` / `src/lib/queryCache.js`; anything user-specific or admin goes through `useAsync` and is never cached across users. A function that changes beds, rooms or reviews must `invalidate('catalog')` / `invalidate('reviews')` (see `src/services/api.js`). Lists that grow (customers, bills, payments) are paged or capped in the query, not in the component. Signed-in pages are `lazy()` in `App.jsx`; a 360 viewer must be lazy too and import its own CSS.
- Prices in `rooms` are demo values and `nearby` distances are `'x'` placeholders: don't invent real ones; ask the developer.

## Commits
- Author is the repo-local git user (`git config --local user.name`). **Never** add Claude as author or co-author, and no `Co-Authored-By` or "Generated with" lines.
- Small, focused commits with short plain messages, e.g. `add rooms gallery`, `fix navbar on mobile`.
- Never commit `node_modules/`, `dist/` or `.env` files.
- Commit only when the developer asks, except for the deploy step below.

## Deploying (standing approval)
After finishing a change and getting tests + build green, go live without asking, so the developer sees it on their side:
1. Apply any new migrations to hosted Supabase first: load `.env.local` (`set -a && . ./.env.local; set +a`), run `npx --yes supabase@3.2.0 db push --remote --dry-run`, check it lists only the new files, then the same command with `--yes`.
2. Commit the change (rules above), push the working branch, then fast-forward `main` (`git push origin <branch>:main`); Vercel deploys production from `main`.
3. Check the live site picked it up and tell the developer to hard-reload (Ctrl+Shift+R).
Stop and ask instead if tests fail, the dry run shows unexpected migrations, `main` can't fast-forward, or a migration drops/rewrites data.
