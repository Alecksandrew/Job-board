# trampo. — Design System (Tailwind CSS v4)

Source of truth: Figma `trampo. / 01 Foundations` (`24:113`), `02 Components` (`24:118`), and `03 Main components` (`24:121`). 100% CSS-first configuration.

| File              | Contents                                                                |
| ----------------- | ----------------------------------------------------------------------- |
| `theme.css`       | Primitives (`:root`), semantic tokens (`:root` / `.dark`), `@theme` map |
| `utilities.css`   | 12 `type-*` presets, `focus-ring*`, `chamfer-*`, `container-layout`     |
| `base.css`        | Base styles (`body`, borders, `:focus-visible`, selection, scheme)      |
| `../lib/utils.ts` | `cn()` — `clsx` + `tailwind-merge` aware of all custom design tokens    |

## Colors (switch automatically via `.dark`)

Warm paper/charcoal neutrals and brand orange form ~95% of the UI. Functional status colors are reserved strictly for validation, feedback, and status badges.

| Role           | Tailwind Utilities                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| Backgrounds    | `bg-canvas` · `bg-surface` · `bg-surface-active` · `bg-subtle`                                               |
| Borders        | `border-border` (global default) · `border-border-strong` · `border-border-control` · `border-focus`         |
| Text           | `text-fg` · `text-fg-secondary` · `text-fg-muted` · `text-accent-text` · `text-error`                        |
| Brand & Action | `bg-accent` + `text-on-accent` · `bg-accent-soft` + `border-accent-soft-stroke` · `bg-action-hover/pressed/disabled` |
| Error / Danger | `text-status-error` · `bg-status-error` · `bg-status-error-hover` · `bg-status-error-soft` · `border-status-error-stroke` |
| Success        | `text-status-success` · `bg-status-success-soft` · `border-status-success-stroke`                            |
| Warning        | `text-status-warning` · `bg-status-warning-soft` · `border-status-warning-stroke`                            |
| Info           | `text-status-info` · `bg-status-info-soft` · `border-status-info-stroke`                                     |
| Overlay        | `bg-scrim` · `shadow-modal`                                                                                  |

Default Tailwind palettes (`slate`, `red`, etc.) are intentionally cleared (`--color-*: initial`). Opacity modifiers still work (`bg-accent/10`). Raw primitives (`--neutral-0..1000`, `--orange-10..100`, `--red/green/amber/blue-10..100`) live in `:root` and are intentionally hidden from utility pickers.

## Typography (4 px line-height grid)

Fonts: `font-display` (Space Grotesk) · `font-sans` (IBM Plex Sans, default) · `font-mono` (IBM Plex Mono).

| Preset            | Spec                                   | Usage                                    |
| ----------------- | -------------------------------------- | ---------------------------------------- |
| `type-display`    | Space Grotesk `36/44` Bold `-2.5%`     | Hero headlines                           |
| `type-heading-lg` | Space Grotesk `28/36` Bold `-2%`       | Page titles (H1)                         |
| `type-heading-md` | Space Grotesk `20/28` Bold `-1.5%`     | Wordmark, section headers (H2), modals   |
| `type-heading-sm` | Space Grotesk `16/24` Bold `-1%`       | Card titles, subsections (H3)            |
| `type-body`       | IBM Plex Sans `16/24` Regular          | Editorial body copy                      |
| `type-body-sm`    | IBM Plex Sans `14/20` Regular          | Compact UI copy, inputs, descriptions    |
| `type-label`      | IBM Plex Sans `14/20` Medium           | Form labels, radio/checkbox/switch       |
| `type-action`     | IBM Plex Sans `14/20` SemiBold         | Buttons, interactive triggers            |
| `type-caption`    | IBM Plex Sans `12/16` Medium           | Helper text, validation errors           |
| `type-data`       | IBM Plex Mono `14/20` SemiBold `tnum`  | Salaries, counts, metrics                |
| `type-metadata`   | IBM Plex Mono `12/16` Regular          | Timestamps, technical metadata           |
| `type-tag`        | IBM Plex Mono `11/16` SemiBold `+6%`   | Uppercase kickers, status badges         |

## Geometry, Focus & Layout

- **Corners:** `rounded-none` (`0 px`) by default (`--radius-*: initial`); `rounded-full` (`999 px`) is the documented exception for Radio controls.
- **Control height:** `h-control` (`44 px`) shared across buttons and text fields for flush alignment.
- **Focus rings:** `focus-ring` (`2 px` offset + `2 px` outer focus outline) and `focus-ring-error` (crimson red).
- **Elevation:** `shadow-modal` over `bg-scrim`.
- **Layout:** `container-layout` (`1280 px` max, `20 / 40 / 104 px` gutters), `max-w-content` (`1072 px`), `h-header` (`72 px`).
- **Theme:** `<html class="dark">` activates Dark Mode; remove the class for Light Mode.
