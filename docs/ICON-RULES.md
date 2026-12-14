# Icon rules

Lūm has one icon language: the shared semantic icon set in `src/presentation/semantic-icons.ts`, drawn by `site/event-presentation.ts`. These rules keep it uniform.

## Outline only

- Every glyph is a set of stroked paths on a 24 by 24 grid. Glyph paths are never filled; `fill="none"` on every glyph group.
- A solid shape belongs to the container (a card tile, a map marker body), never to the glyph. The glyph is drawn on top in the container's foreground colour.
- Round line caps and round joins everywhere. A dot is a zero-length stroke (`M9 9h.01`), not a filled circle.
- Keep a 1-unit margin inside the grid so the stroke is not clipped.

## Stroke

- The stroke width is variable, from 1 to 3 grid units, and defaults to 2 (`ICON_STROKE_WIDTH`).
- Set it with the `strokeWidth` option of `createIcon` (clamped to the range). Stylesheets never override `stroke-width` on `.semantic-icon`; the weight comes from the attribute so every renderer agrees.
- All icons shown together use the same width. Do not give one icon a different weight to make it stand out; use colour or size instead.
- A glyph scaled inside a marker scales its stroke with it, so the weight ratio stays the same.

## Single icons first

- One concept, one glyph. Choose the icon that matches the entity or event kind; do not add a second icon to explain the first.
- A second icon, a badge or an overlay is not allowed to differ in fill or outline from the first. If a second mark is needed, it is another outline glyph of the same weight.
- Status, certainty and precision are shown with text, dashes or the flag chips, not by stacking icons.

## Double icons

A glyph may draw two things only when one thing cannot carry the meaning. The whole list is `PAIRED_SEMANTIC_ICONS`:

- `group`: several people. One figure would read as a single person.
- `parent`: a person with a child. The relation between the two is the meaning.
- `relation`: two nodes joined by a link. The link between them is the meaning.

Adding to this list needs the same justification here. Keep the list to six icons or fewer.

## Checklist

Before adding or changing an icon:

1. Is it stroked paths only, in the 24 by 24 grid, with round caps and joins?
2. Does it look right at stroke widths 1, 2 and 3, and at 16 px and 48 px?
3. Is it one glyph, or on the justified double-icon list?
4. Does it sit well in dark and light colour schemes (it takes its colour from the container)?
5. Is its name a noun for the thing shown, registered in `SEMANTIC_ICON_NAMES`, with a label?
6. Do `tests/semantic-icons.test.mjs` and `tests/semantic-icon-rules.test.mjs` pass?
