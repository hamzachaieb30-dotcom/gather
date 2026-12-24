# GATHER — sports community website (redesign)

A polished, welcoming one-page site for **GATHER**, the local sports community in Msaken, Tunisia.
Open `index.html` directly in a browser — no build step or server needed. Everything is local.

## What is in this folder

| File | Purpose |
| --- | --- |
| `index.html` | Page markup: opening film, hero, sports accordion, weekly games, how it works, hosting form, footer, login dialog, event sheet (details + chats). |
| `assets/styles.css` | All styling: design tokens, layout, responsive breakpoints (desktop → tablet → phone), RTL support, the 3D motion layer (tilt, parallax, reveals), join menu, event sheet & chat, reduced-motion rules. |
| `assets/i18n.js` | EN / FR / AR dictionaries (`window.I18N`). |
| `assets/app.js` | Intro sequence, language switcher, sports accordion, event filters, join menu (party size) & waitlist, event details sheet, demo group/host chat, host form, login dialog, nav behaviour, 3D motion layer (pointer depth, tilt + glare, magnetic buttons, scroll reveals/parallax). |
| `assets/fonts.css` | The original embedded fonts (Big Shoulders, Figtree, Fraunces, Kufi, Naskh Sans), carried over unchanged. Fraunces is no longer referenced by the stylesheet. |
| `assets/*.jpg` | Photography used across the page (see credits below). |
| `gather.html` | Optional **single-file build**: the whole site (CSS, fonts, scripts, all 11 photos) inlined into one self-contained, downloadable HTML file. Works offline anywhere, no folder needed. |

## Highlights

- **Opening film** — about 2 seconds: football → padel → basketball → running & cycling photos flash past, then the last frame becomes the collage pill of the GATHER logo. No balls, just fast cuts with a light flash. A **Skip intro** button (or `Esc`) is always available; skipped automatically for visitors who prefer reduced motion.
- **Elongated GA—THER wordmark** kept on every screen size, with a clean plain **GATHER** wordmark (no dot) in the nav, footer, intro and login art. On phones it stacks as GA / full-width pill / THER. The pill is a live collage of people playing football, padel, basketball and running. The **Find a game** and **Host a game** buttons sit centred directly under the wordmark, with the "Free to join · No membership needed" note beneath them.
- **Readable navigation** — a soft frosted bar sits over the page while scrolling, with a sliding underline for the section in view. On phones it becomes an opaque drop-down panel with the language switcher inside.
- **Three separate login paths** — Member, Host, Moderator — each with its own icon, description, hint and post-login panel. Demo only: the account is saved in `localStorage` (`gather-user`), never sent anywhere. Validation messages are translated and announced.
- **Weekly games** — five sample listings; click **Join** to choose how many people are coming, leave the game, or join the waitlist when a game is full. Spots, progress bar and the "Results" counter update instantly.
- **Join as a group** — on any open game, pressing *Join* opens a small menu ("How many joining?") listing *Just me · 1 place* up to as many places as are left (12 shown at once, the list scrolls for larger games). Choosing a number books that many places at once; the card shows a "You're in · N" pill and the button turns to "You're in" (a full game keeps its one-tap *Join waitlist*). Pressing it again releases every place you booked. The menu is keyboard-navigable (↑ ↓ ← →, Home End, number keys 1–9 jump straight to that party size, Enter, Esc) and closes on outside click, scroll or resize.
- **Event details, group chat & host chat** — a slim action strip under every card (sample and organizer-created games alike):
  - **Details** opens the event sheet with the sport, title, when, host, place, places left, your booking status and an "About this event" description (each sample game has its own text; custom games show their description or a friendly "no details yet" note).
  - **Join event chat** appears as soon as you are in a game (it pulses once to draw the eye) and opens a group conversation with the organizer and other players; once opened it becomes **Open event chat**. The group is only offered after joining.
  - **Chat with host** is always available and opens a private one-to-one chat with that game's organizer.
  - Chats are a front-end demo: a welcome from the host (and other players when the game has them) is followed by your messages with a short "is typing…" indicator and an automatic reply. Everything is stored in this browser (`gather-chats`) and restored on reload; message text is inserted as plain text, never HTML.
  - The sheet works like the login dialog: focus moves into it, `Tab` stays inside, `Esc`/backdrop/× close it and return focus to the button you came from. On phones it becomes a bottom sheet.
- **Organizer event builder** — at the bottom of the *Host a game* section: publish a game in **any sport** (type or pick one — tennis, basketball, swimming, hiking, Arabic names, anything). New sports automatically get their own filter chip, the event goes live at the top of *This week*, and saved events persist in the browser (`gather-custom-events`, up to 12). Logged-in hosts have their name and email prefilled.
- **Sports panels** — four photo panels; collapsed panels show the name reading bottom-to-top with a plus button; opening one expands it and reveals a shortcut that filters the games list.
- **Depth & motion** — a lightweight 3D layer built into the same CSS and JavaScript (no libraries):
  - the hero wordmark, logo pill, meta rows and subtle background glows lean toward the cursor with a soft lag; the pill tilts in perspective, floats gently when idle, and its collage photos drift inside it;
  - scrolling out of the hero plays a layered exit: GA and THER drift apart and lift, the pill tips back and recedes, the meta row, the centred hero buttons and the footer row lift and dissolve, while the background softens for a cross-dissolve into the next section;
  - event cards, how-it-works steps, sport panels and the organizer builder tilt toward the pointer with a soft light spot that follows it; the active sport photo drifts with both pointer and scroll, and numerals, icons and step badges move on their own depth plane for a few extra pixels of parallax;
  - buttons, chips and the login button drift a few pixels toward the cursor (magnetic lean) and lift on hover;
  - section headings rise in from depth and cards glide up as they scroll into view; across the sports list, weekly games, dark *How it works* / *Host* bands and the footer, headings lead, supporting copy lags and inner layers slide at different rates, while a thin reading-progress hairline grows along the bottom of the nav; the footer brand and link columns reveal in a short staggered sequence;
  - the login dialog and event sheet open with a slight 3D lift, and touch screens get press feedback instead of hover tilt.
  - Everything is progressive enhancement: only `transform`, `translate`, `scale`, `opacity` and custom properties are written (inside `requestAnimationFrame`, passive listeners), the static page is untouched without JS, and `prefers-reduced-motion: reduce` switches all of it off.
- **EN / FR / AR** — Arabic switches the whole page to right-to-left typography, with logical CSS properties used throughout. The choice is remembered (`gather-lang`).

## Editing

- **Events** live in `index.html` inside `<ul id="list">`: each `<li class="ev" data-s="football|padel|running|cycling" data-cap="14" data-taken="11">`. Titles and descriptions are translation keys (`e1t`, `e1d`, …) in `assets/i18n.js`. Extra detail-sheet text for the five sample events lives under `e1x`…`e5x` (about), `eh1`…`eh5` (host) and `pl1`…`pl5` (place); the mapping is `STATIC_META` in `assets/app.js` (the order matches the five `<li>` elements in `index.html`). Chat seed lines are the `chatSeed*` / `chatAuto*` / `chatM1`…`chatM3` keys.
- **Chat demo data**: every chat is keyed by the event's `data-eid` (`g1`…`g5` for sample games, the generated id for custom games) inside one `localStorage` entry, `gather-chats`. Delete that key (or clear site data) to reset conversations. There is no server — replies are simulated with a `setTimeout` in `assets/app.js`.
- **Text & translations**: `data-i18n="key"` on any element, `data-i18n-attr="attribute:key"` for attributes (labels, placeholders, alt text). Add the same key to the `en`, `fr` and `ar` blocks in `assets/i18n.js`.
- **Colours, fonts, radii, shadows**: the `:root` block at the top of `assets/styles.css`.
- **Intro timing**: `SHOT_LEN` (four cuts), `MORPH_DUR`, `REVEAL_DUR` in `assets/app.js`. `gather.html` is a snapshot: after editing the source files, rebuild it (re-inline CSS, scripts, fonts and base64 photos).
- **3D motion layer**: CSS lives in the `3D MOTION LAYER` block near the bottom of `assets/styles.css` (custom properties `--tx`/`--ty`/`--gx`/`--gy` for tilt + glare, `--hx`/`--hy`/`--hp`/`--hpf` for the hero, `--sp` for section parallax, `--hd` for the mobile parallax depth factor, `--amx`/`--amy`/`--syp` for the ambient glows, `--page-p` for the nav hairline, `--mgx`/`--mgy` for magnetic buttons, `--rvd` for reveal stagger). The matching JavaScript is the `3D MOTION LAYER` section in `assets/app.js`; the `.rv` / `.rv-card` reveal classes are added at boot only when motion is allowed. Hero scroll-out works through `--hp` (0 → 1 as the hero leaves) and `--hpf` (smoothed fade), and the `.hero.live` class gates every cursor/depth transform so the hero rests in its plain state until the intro hands off. `--sp` (-1 … 1 around the viewport centre) is written only on `.sports`, `.events`, `.how`, `.host-sec` and `.foot`; their headings, copy, grids, icons and decorative pseudo-elements read it in CSS, and `--hd` trims the travel to about 40% on small screens. On `prefers-reduced-motion: reduce`, no motion classes or custom properties are applied and the reduced-motion block removes every new `translate`/`transform`/animation explicitly.
- **Fonts**: display = Big Shoulders (Arabic: Kufi), body = Figtree (Arabic: Naskh Sans) — all embedded in `assets/fonts.css`. Every piece of copy outside the two display faces uses the body face: there is no serif/italic accent face in use.
- **Hero wordmark sizing**: `--fs` on `.word` uses the original `min(23vh, 14.8vw, 228px)` clamp (tuned for Big Shoulders) plus a width guard of `(100vw - 2 * var(--gut)) / 6.2` so the single-row GA—THER lockup always fits between the gutters; the phone layout (≤ 720px) uses the stacked GA / pill / THER design instead.

## Accessibility notes

- Skip link, landmark elements, one `h1`, labelled sections, visible focus rings, `inert` background while the intro or dialog is open, focus trap + `Esc` in the login dialog, `aria-pressed` on toggles, `aria-expanded` on the accordion and menu, live regions for the results counter and host form.
- The **join menu** behaves like a menu button (`aria-haspopup`, `aria-expanded`, `role="menu"` / `role="menuitem"`): opening moves focus to the first option, arrow keys (also flipped for RTL) / `Home` / `End` move through the choices, typing a number focuses that party size, `Esc` closes and returns focus to *Join*, and each option is a 44 px touch target. On RTL pages the menu aligns to the logical end of the button and flips its animation.
- The **event sheet** is a labelled modal dialog (`role="dialog"`, `aria-modal="true"`): focus moves to the chat input (or the sheet itself for details), `Tab`/`Shift+Tab` cycle inside, `Esc` closes the sheet before anything else, the page behind is `inert`, and focus returns to the action button that opened it. Chat logs are `role="log"` with polite live announcements for the typing indicator; all message content is rendered as text. Language changes while the sheet is open re-render its labels in place.
- Motion respects `prefers-reduced-motion: reduce`: the intro, reveals, hero scroll-out, pill float, parallax, tilt, glows and magnetic effects are switched off, leaving every element static, visible and fully usable. Touch screens skip hover-only effects (the hero scroll-out, scroll-linked planes and reveals still run) and get active-press feedback; small screens use reduced parallax travel; `@media print` keeps all revealed content visible on paper.

## Photo credits

All photographs are from [Pexels](https://www.pexels.com) and used under the [Pexels License](https://www.pexels.com/license/) (free to use, attribution not required — listed here as a courtesy):

| File | Pexels photo ID |
| --- | --- |
| `bg-texture.jpg` | 12464170 |
| `hero-football.jpg` | 31533172 |
| `hero-padel.jpg` | 38413157 |
| `hero-basketball.jpg` | 5384612 |
| `hero-running.jpg` | 36717054 |
| `intro-soccer.jpg` | 38039938 |
| `login-art.jpg` | 8693795 |
| `sport-football.jpg` | 38024060 |
| `sport-padel.jpg` | 38223408 |
| `sport-running.jpg` | 18408902 |
| `sport-cycling.jpg` | 5807627 |

Icons are hand-drawn inline SVG in `index.html`.
