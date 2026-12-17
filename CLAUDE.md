# Recall: instructions for Claude

Recall is Sir's learning headquarters: a static site on GitHub Pages (labelerguy.github.io/Recall). No build step.

## When Sir says "I want to learn X" or "make a Recall deck for Y"
1. Create `decks/<topic>-<deck>.json`:
   ```json
   { "title": "Deck name", "cards": [ { "front": "...", "back": "..." } ] }
   ```
   - Multi-part answers: put one `Label: value` per line in `back` (e.g. `Name: ...`, `Date: ...`). Recall scores each part separately.
   - Picture on the front: add `"wiki": ["Wikipedia_Article_Title"]` (live image) or `"image": "https://..."`, plus `"search": "name"` for the backup search link. Use a front that doesn't give the answer away.
   - Progress is keyed to the card's front (plus its picture). Adding, removing or reordering cards is safe; rewording a front resets that card.
   - Keep each card to one fact or one tightly linked set. Short definitions Sir can memorize, not paragraphs.
2. Add or update the topic in `topics.json`: `id`, `title`, `kind` ("Class" or "Personal"), `exam` (YYYY-MM-DD or null), `decks` (file names).
3. Every fact on a card must be checked. For class material, use Sir's own course material first. Flag anything you couldn't verify instead of guessing.
4. Commit and push to `main`. Pages redeploys in about a minute.

## Rules for changing how Recall teaches
Any new study rule needs a peer-reviewed primary study with a comparison group, read in full text or official abstract. Add it to `RESEARCH.md` with citation, design, result, and verification status before shipping it. No blogs, Wikipedia, or social media as sources.

## The coach (`coach.js`)
The charcoal dot in the header. Each tip is a rule function that returns `{ key, prio, title, body, src, action }`. A tip must point to an entry already in `RESEARCH.md` and be listed in its coach table; if it needs a new study, that study goes through the rule above first. `app.js` reports each screen with `coachSee(ctx)` and logs study events with `ev()`.

## Design
One sheet of soft, matte, off-white material with a living blue light inside it. The light is the one memorable thing; everything around it stays quiet. No orange, no second accent.

- **Color** (tokens in `style.css`): surface `#E0E4E1` for page and cards alike, highlight `#F0F1EF` top left, shadow `#B8C0BA` bottom right. Ink `#1B201E`, muted text `#5A635E` and nothing lighter. Blue text and icons `#0046A0` only. Missed `#9A372D`, Got it `#1F6444`. Cyan and aqua fail contrast as text; they live in the light only.
- **Material**: raised = touchable or a container; inset = fields, tracks, wells, pressed. Pressing sinks. Three elevations (`--e1` to `--e3`) and two insets (`--in1`, `--in2`), all with the same layers so they animate into each other. Shadows are large and wide, never tight and gray.
- **Shapes carry meaning**: topics are tubes, decks are bowls, sessions are tracks, the next exam is a dial. Finished topics lie down as low pills. Don't ship a grid of identical rounded cards.
- **Type**: Manrope for everything (self-hosted in `fonts/`), tabular figures, key numbers large, labels small, 14px minimum, 4.5:1 contrast, 44px targets.
- **The light** (`aura.js`): one small offscreen WebGL canvas (domain-warped noise, never loops) drawn into every `<canvas class="aura" data-aura="rim|fill|level|track|blob">`. It lives outside `#app` and picks up new screens by itself. Use it only for progress, the primary action or the current focus, three windows per screen at most (`data-lit`); other vessels hold still, quiet liquid. Text never sits on it: the primary button (`keyBtn`) is a raised cap with light around its edge. Reactions go through `light('stir'|'bloom'|'swell'|'sink'|'flood')`. No WebGL falls back to blurred CSS blobs; reduced motion shows one still frame.
- **Motion**: springs (`--spring`, `--glide`), 150 to 250ms for small things, under 400ms for screens. State changes first, motion follows: never put a timeout between an input and its result. Finished cards fly off in `#ghosts` while the next one is already live. `morph(key, render)` grows a tile into its screen when both carry the same `data-vt`. No fade-up on everything, hover lift, parallax, confetti or custom cursors.

Check 390x844 and 1440x900 before shipping. Bump `?v=N` on every changed file in `index.html`.
