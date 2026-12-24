# Icon rules

Lūm has one icon language: the shared semantic icon set in `src/presentation/semantic-icons.ts`, drawn by `site/event-presentation.ts`. These rules keep it uniform.

## One vocabulary

The whole application, every case file and every example use this one icon set. A file does not bring its own glyphs and the app does not keep a second set for a particular case: if a concept is missing, a general glyph is added here, named for the thing and not for the case that needed it, so the next file can reuse it. Provenance (who says it) and reliability are never icons; text and flags carry them.

### Core vocabulary

The general set (`CORE_SEMANTIC_ICONS`).

- Things and people: `person`, `group`, `child`, `parent`, `organization`, `authority`, `court`, `object`, `vehicle`, `train`, `ship`, `home`.
- Evidence and records: `evidence`, `note`, `newspaper`, `media`, `statement`, `message`, `call`, `search`, `view`, `question`, `flag`, `decision`, `milestone`, `relation`.
- Events: `danger`, `coffin`, `detention`, `disguise`, `protection`, `flight`, `money`, `clock`, `road`, `gate`.
- Places: `place`, `room`, `kitchen`, `forest`, `meadow`, `garden`, `field`, `tower`, `well`, `market`, `castle`, `city`, `town`, `village`, `airport`, `region`.

Everyday words resolve to these through aliases, so an author may write the plain word: `government`, `police` and `ministry` give `authority`; `tribunal` and `judge` give `court`; `killing` and `death` give `coffin`; `kidnapping` and `arrest` give `detention`; `threat` gives `danger`; `fraud` gives `disguise`; `complaint` and `testimony` give `statement`; `email` and `letter` give `message`; `phone` gives `call`; `car` gives `vehicle`, `railway` gives `train`, and `ferry` gives `ship`; `payment` gives `money`; `asylum` gives `protection`; `deadline` gives `clock`; `hypothesis` gives `question`; `finding` gives `flag`.

### Place kinds

A place record names its kind in `attributes.kind` (a plain noun such as `country`, `city`, `town`, `village`, `airport`, `house`) and its map marker shows the matching glyph from this set: `country`, `region` and `state` give `region`; `city` and `capital` give `city`; `town` and `municipality` give `town`; `village` gives `village`; `airport` gives `airport`; `house` and `residence` give `home`. An authored `icon` on the place wins over the kind, and a place with an unknown or missing kind keeps the `place` pin. The kind lives in the place record, never in the name.

### Story set

The fairy-tale glyphs (`pig`, `wolf`, `crown`, `beanstalk` and the rest of `LEGACY_STORY_ICONS`) belong to the sample stories. They stay registered so existing files render, but pickers and the composer offer only the core vocabulary, and no new glyph joins this set.

### Naming

An icon is named with one lowercase noun for the kind of thing shown: `court`, not `justice` or `trial-icon`; `coffin`, not `death-event`. It names the kind of entity or event, never a case (`kidnapping` is an alias, `detention` is the glyph). Keep one glyph per meaning: do not draw a second glyph for something an alias already reaches.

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

## Small-size review

- Start with a familiar silhouette and one distinguishing cue. Remove details that do not help distinguish the glyph at its smallest actual size. Compare close alternatives side by side (for travel: road, car, train, ship and flight), in monochrome and without labels first.
- Check 16 CSS px at normal zoom and 1× density before judging the large version. Also check the rendered glyph at 48 px, with the shared 1, 2 and 3 grid-unit strokes, on both theme backgrounds. At 16 px and the default stroke, aim for at least 1 CSS px of open space between unrelated strokes: a 4-unit centerline gap on the 24-unit grid gives about 1.33 CSS px. This is a review heuristic, not a reason to separate strokes that intentionally join.
- Balance the visible ink and surrounding space against neighboring glyphs. Optical centering can differ from geometric centering. Use size or position to tune balance without giving a single glyph a special stroke weight. If a distinction still needs explanation, use a visible label; give icon-only controls an accessible action name. Do not equate glyph size with target size.
- In case authoring, choose from this shared set and match what the record actually describes. Use a generic route glyph or text if the mode is unspecified. An icon never supplies missing facts or distinguishes alleged, corroborated and adjudicated claims; the record's text and evidence-status treatment do that. Request any reusable additions here rather than drawing a case-only variant.

Further reading: [Apple Human Interface Guidelines: Icons](https://developer.apple.com/design/human-interface-guidelines/icons) on recognizability and optical centering; [IBM Design Language: UI icons](https://www.ibm.com/design/language/iconography/ui-icons/usage/) on small sizes and alignment.

## Preserve Lūm’s drawing style

Use the existing neighbors as the reference rather than importing another pack. The flat page of `note`, the clipped corner of `evidence`, the envelope flap of `message`, and the tail of `statement` give each outline a structural cue. Repeat that vocabulary of simple shapes, short interior marks and generous clear space. For `newspaper`, the turned side is part of the sheet’s outline, not a second object or status badge; two short rules suggest print. Use it for an explicitly identified newspaper or clipping, not for every article, photo or report. The label still carries attribution and evidentiary status.

Compare with neighboring shapes at their actual surface size. Compact timeline moments can render at 12 CSS px, so test there as well as at the 16 px baseline; if the distinction fails, retain the text instead of adding finer marks.
