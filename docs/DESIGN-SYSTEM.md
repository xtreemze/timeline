# Lūm design system

Status: foundation, 2026-12-14. Lūm stays a Lit and vanilla-TypeScript app. There is no React and no component SDK dependency; shadcn/ui and Radix are design references only (accessible patterns, token naming), not packages.

## Tokens

`site/design/tokens.json` is the single source of truth for colour roles (light and dark), shadow and radius. `node scripts/build-design-tokens.mjs` (`pnpm design:tokens`) generates `site/design/tokens.css`; `pnpm check:design` fails if it is stale. Never edit `tokens.css` by hand, and never redeclare `--ink`, `--paper`, `--accent` and the other roles in a component stylesheet.

- Text and surface roles: `ink`, `muted`, `paper`, `paper-2`, `panel`, `line`, `line-strong`, `accent`, `danger`, `success`, `focus`, `story`.
- Chips: a leading icon or dot is centred on the round left end, half the chip's height from the left. `site/design/components.css` does this for every chip; a context sets only `--chip-size` and `--chip-lead`, never padding or radius. `tests/browser/chip-icon-alignment.spec.ts` measures it.
- Type scale: `--text-2xs` 11px, `--text-xs` 12px, `--text-sm` 14px, `--text-md` 16px, `--text-lg` 20px, `--text-xl` 24px. Running text and anything a person reads for more than a line is 14px or larger; 11 and 12 are for labels, counts, captions and chips only. Never write a literal `font-size` in `rem` or `px`; `tests/design-scale-usage.test.mjs` fails on one (fluid `clamp()` display sizes, `em` and the standalone print, presentation, hosted and embed surfaces are exempt). Lit components pass a fallback, `var(--text-sm, 0.875rem)`, because an embed may load them without the tokens.
- Chip sizes: `--size-chip-s` 24px (inline facts), `--size-chip-m` 32px (default, story chips, composer chips), `--size-chip-l` 44px (touch targets). Set `--chip-size` to one of them, never a number.
- Gutter: `--size-gutter` is 16px. Every sheet, panel and menu insets its content by it, so titles, fields and cards share one left edge. A header inside a sheet that already pads its content adds no inset of its own.
- Close: one control, `.workspace-icon-button` with the `close` icon, 44px, no border. Sheets, readers, the browser, the methodology panel and the suggest dialog all use it; do not add a text "Close" or a bordered square.
- Scrolling strips: a strip that scrolls sideways (story strip, tab lists, the phone dock) fades at an edge with more content (`.scroll-fade-x` in `site/design/components.css`), so a cut-off item reads as "scroll".
- Icons: one icon, one meaning. The same glyph is never used for two commands that sit near each other (fit to content and full screen, open and save).
- Depth roles: `shade` tints drop shadows, `scrim` darkens what is behind a dialog or under text on a photo. Both are used through `color-mix(in srgb, var(--shade) 14%, transparent)`.
- No raw colours: `tests/design-token-usage.test.mjs` fails on a hex, `rgb()` or `hsl()` literal in any stylesheet or Lit component style, and on a `var(--x)` with no fallback that nothing defines. Do not write a hex fallback for a token (`var(--ink, #191714)`): it hides a missing token and drifts from the palette. The few files that define their own palette are listed in that test.
- Scheme: follows `prefers-color-scheme`; `:root[data-theme="light" | "dark"]` forces a scheme (used by Storybook and QA).
- Contrast: `tests/design-tokens.test.mjs` fails if any text role drops below WCAG AA (4.5:1) on `paper`, `paper-2` or `panel` in either scheme.
- Change a value in `tokens.json`, regenerate, and the app, Storybook and Tailwind utilities all follow.

## Typefaces

Two typefaces ship with Lūm in `site/fonts/` (both SIL OFL, licences beside them) and are declared in `site/design/fonts.css`. Use the tokens, never a family name; `tests/bundled-fonts.test.mjs` checks this.

- `--font-figure`: Monaspace Krypton, for dates, times, coordinates, event titles and map labels. Fixed choice (Carlos, 23 Dec 2026). It is shipped unmodified because its licence reserves the name, so do not subset it.
- `--font-ui`: Atkinson Hyperlegible Next, for everything else. It was drawn so that I, l and 1, or O and 0, cannot be confused, which matters when names and case numbers are read at 10 to 12px, and its slashed zero and open shapes match Krypton's.
- Tailwind's `font-sans` and `font-mono` map to these two.
- Exceptions: print uses a serif, the hosted sign-in page and the embeds use the host's fonts, because they are delivered without Lūm's files.

## Tailwind

Tailwind v4 is wired through `@tailwindcss/vite`. `styles.css` imports only the theme and utilities layers, with no Preflight, so the existing 11k lines of CSS are not reset. Utilities are available and map to the tokens: `bg-paper`, `bg-panel`, `text-ink`, `text-muted`, `border-line`, `bg-accent`, `rounded-lum`, plus the default spacing, breakpoint and type scales.

- Use utilities for new layout and spacing; keep component-specific behaviour in the component.
- Never use a fixed colour in a utility (`bg-white`, `text-gray-500`). Use token names so dark mode works.
- Inside Lit shadow DOM, utilities do not apply. Read tokens through `var(--ink)` and the existing `--composer-*`, `--media-viewer-*` and `--luum-embed-*` hooks.

## Components

Components are Lit custom elements with properties, events, slots, CSS custom properties and CSS parts. Reusable ones live in `site/components/reusable/` and stay domain-neutral (see [REUSABLE-LIT-COMPONENTS.md](REUSABLE-LIT-COMPONENTS.md)). Rules:

- Mobile first. Touch targets are at least 44px. Touch, drag and zoom are first-class, never hover-only.
- Icons follow [ICON-RULES.md](ICON-RULES.md): outline only, one uniform style.
- No component hard-codes a colour without a contrasting text colour.
- Register a project-specific subclass rather than claiming a global element name.

## Storybook

`pnpm storybook` serves the catalogue on port 6006; `pnpm build:storybook` writes `dist-storybook/`. Stories live in `site/ui/stories/*.stories.ts`, use only neutral sample data (this repo is public, so never case or family data), and include a toolbar light/dark switch and phone and tablet viewports. The a11y addon runs axe on each story. `tests/storybook-policy.test.mjs` fails when a reusable component has no story.

## Quality gates

Before handing UI work over:

1. `pnpm check` (includes the token and Storybook policy tests) and `pnpm check:design`.
2. `pnpm build:storybook` succeeds with no a11y errors.
3. Look at the changed stories or screens in dark and light at 390px width.
4. For timeline and graph changes, test dense-event dragging on a phone viewport, and check contrast and overlap.
5. New panels are added to `READING_CHROME` in `tests/browser/colour-scheme-contrast.spec.ts`.

## UI SDK (behaviour layer)

Decision (Carlos, 14 Dec 2026, issue #1232): the headless [UI SDK](https://ui-sdk.dev) (`@ui-sdk/core`, Apache-2.0, beta, pinned exactly) is the preferred behaviour layer for interaction primitives, adopted where it reduces complexity. It supplies behaviour (focus, keys, popups, announcements); styling stays with the tokens and Tailwind above, and domain state, command dispatch and the timeline/globe gestures stay in Lūm.

- **Pilot (composer):** `announce` from `@ui-sdk/core` now tells screen readers how many suggestions match and what was added or removed. The wording is pure and unit-tested in `composer-announcements.ts`; the live region is covered by `tests/browser/reusable-lit-components.spec.ts`.
- **Scope (Carlos, 23 Dec 2026):** use it throughout Lūm, not only where convenient. Parts that stay custom say why here.
- **Tabs:** `site/ui/lum-tabs.ts` defines `lum-tabs`, `lum-tabs-list`, `lum-tab` (wraps a native button) and `lum-tabs-panel` with `createParts` from `@ui-sdk/web`. Every tab set uses them; style the selected tab with `[aria-selected="true"]`, never an `is-active` class. `tests/browser/ui-sdk-tabs.spec.ts` holds the keyboard contract. List controller methods in the root's `api`, or `element.api` is empty.
- **Menu:** `site/ui/lum-menu.ts` defines `lum-menu`, `lum-menu-trigger`, `lum-menu-content`, `lum-menu-item` (wraps a native button or link, which keeps its own click listener and `hidden`) and `lum-menu-group`. The SDK places the menu, so the host sets only its size and look. `tests/browser/project-menu-a11y.spec.ts` holds the contract.
- **Calendar:** `site/date-range-picker.ts` drives the shipped `ui-calendar` and `ui-popover` elements for years 1 to 9999. Use shipped `ui-*` elements when Lūm adds only classes; define `lum-*` parts when it needs its own tags or targets. `tests/browser/date-range-calendar.spec.ts` holds the contract.
- **Dialogs:** the edit request sheet, import review and account dialog use the shipped `ui-dialog` elements. The SDK keeps focus inside, closes on Escape or a press outside, and returns focus. Name a dialog with `ui-dialog-title`: the SDK removes a hand-written `aria-labelledby` from the content. Import review turns off closing by a press outside, because that would discard the imported file. `tests/browser/ui-sdk-dialogs.spec.ts` holds the contract.
- **Popovers:** the layout options (`site/world/world-layout-inspector.ts`) use `ui-popover`, which keeps the panel on screen when the window changes. `tests/browser/ui-sdk-layout-options.spec.ts` holds the contract.
- **Stays custom:** the trays for grouped events and relationships (`showMembersTray` in `site/timeline-view.ts`) place themselves clear of event cards. The SDK avoids only the window's edges.
- **Suggestion list:** `site/components/reusable/composer.ts` renders the shipped `ui-combobox` elements inside its shadow root. The SDK owns roles, ids, the highlight, scrolling, placement and closing. Lūm adds Space to choose, Home and End, the wheel and the `composer-*` events. `tests/browser/reusable-lit-components.spec.ts` and `composer-async.spec.ts` hold the contract.
- **Stays custom:** the occurrence composer (`site/components/occurrence-composer.ts`). Its field is a sentence, not a value: suggestions depend on the caret, Enter completes a part or commits the event, and Left and Right change the interpretation. The SDK combobox replaces the whole text with one choice.
- **Stays native:** the media viewer (`site/components/media-explorer.ts`) is built on demand as a native modal `<dialog>`, which already gives it the browser's top layer, focus containment and Escape.
- **Form errors:** `site/ui/form-error.ts` marks the field at fault, links the form's message to it and clears both when the person changes it. The editor forms show one message per form, while the SDK's field shows one per field, so this small helper stays custom.
- **Not dialogs:** the browser sheet, investigation workspace and occurrence reader leave the map usable behind them and own the back gesture, so they stay non-modal surfaces.
- **Stays custom:** `TimelineView.renderFocus` in `site/timeline-view.ts` still builds Context/Evidence tabs by hand, but nothing calls it. Remove it rather than migrate it.
- Use `@ui-sdk/core` behaviours through thin Lit adapters; `@ui-sdk/web` elements also work inside a shadow root (the composer and the edit request sheet use them there), with a browser test for each.
