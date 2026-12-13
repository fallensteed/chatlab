# UI system

Rules: `.claude/skills/ui-system`. Tokens: `apps/web/src/styles/tokens.css` (the only place
raw colour, size, shadow or timing values are written). Screens: `screens.md`.
Direction was set with the official `frontend-design` plugin (Phase 1) and is fixed here;
screens follow this file and do not re-open it.

## Direction
A quiet instrument panel for long sessions. Cool blue-grey neutrals, one steel-blue accent,
no gradients, no decoration. System font stack only (no third-party fonts, ADR-006 spirit:
everything is served by Chatlab). Structure carries meaning: the **lock** (violet
`--color-private` plus a padlock icon and the words "Private channel") is the one
distinctive mark and is used only for private channels. Unread is shown by weight and a
count badge, never colour alone. Dark is a true theme (`data-theme="dark"`, or the system
preference when no theme is set), not an inversion; the toggle lives in memory only.

## Tokens
Every token below exists in `tokens.css` (light in `:root`, dark in `[data-theme='dark']`
and in the `prefers-color-scheme` block).

| Group | Tokens |
| --- | --- |
| Surface | `--color-surface-rail`, `-sidebar`, `-base`, `-raised`, `-hover`, `-selected`, `-skeleton`; `--color-overlay-scrim` |
| Text | `--color-text-primary`, `-secondary`, `-muted`, `-on-accent`, `-link` |
| Accent and status | `--color-accent`, `--color-accent-hover`, `--color-danger`, `--color-danger-surface`, `--color-success`, `--color-warning`, `--color-warning-surface`, `--color-private` |
| Lines | `--color-border-subtle` (decorative), `--color-border-control` (controls), `--color-focus-ring` |
| Spacing | `--space-1` 4 px, `-2` 8, `-3` 12, `-4` 16, `-5` 24, `-6` 32, `-7` 48 |
| Radius | `--radius-sm` 4 px (inputs, badges), `--radius-md` 8 (popovers, dialogs), `--radius-pill` |
| Type | `--font-sans`, `--font-mono` (code only), `--text-xs` 12, `-sm` 13, `-md` 15 (body), `-lg` 18, `-xl` 22, `-2xl` 28; `--leading-tight` 1.25, `--leading-normal` 1.5; `--weight-regular` 400, `-medium` 500, `-bold` 650 |
| Shadow | `--shadow-popover`, `--shadow-dialog` (nothing else has a shadow) |
| Focus | `--focus-ring-width`, `--focus-ring-offset` |
| Motion | `--duration-fast`, `--duration-normal`, `--easing-standard` (durations are 0 under reduced motion) |
| Layout | `--size-rail` 68 px, `--size-sidebar` 256, `--size-detail` 320, `--size-timeline-max` 832, `--size-control` 36, `--size-touch` 44; `--breakpoint-note` (documentation only; media queries use 48rem and 80rem) |
| Stacking | `--layer-sticky`, `--layer-popover`, `--layer-dialog`, `--layer-toast` |

Type scale roles: page title `-xl` bold; section title `-lg` medium; body, messages, inputs
`-md`; secondary lines, timestamps `-sm`; badges and captions `-xs` (never below 12 px).
Message and form text lines stay under 75 characters (`--size-timeline-max`). Sizes are
rem, so browser text zoom to 200% reflows without clipping.

## Contrast
Computed with the WCAG relative-luminance formula over every text token on every surface.
Smallest ratio of each token across all six surfaces (smallest on the surfaces it is
actually used on, sidebar, base and raised, in brackets). AA needs 4.5 for text and 3 for
controls and focus.

| Token | Light | Dark |
| --- | --- | --- |
| text-primary | 12.2 (14.4) | 9.9 (12.1) |
| text-secondary | 6.0 (7.1) | 6.3 (7.7) |
| text-muted | 4.7 (5.6) | 5.2 (6.3) |
| text-link | 5.6 (6.6) | 6.5 (7.9) |
| accent as text or icon | 5.2 (6.2) | 5.6 (6.8) |
| danger | 4.9 (5.9) | 5.9 (7.2) |
| success | 4.8 (5.6) | 6.5 (8.0) |
| warning | 4.8 (5.7) | 6.3 (7.7) |
| private (lock) | 6.3 (7.4) | 6.2 (7.6) |

| Pair | Light | Dark |
| --- | --- | --- |
| text-on-accent on accent (buttons) | 6.8 | 8.5 |
| text-on-accent on accent-hover | 9.4 | 10.3 |
| danger on danger-surface (banners) | 5.6 | 7.4 |
| warning on warning-surface (banners) | 5.6 | 7.5 |
| border-control on sidebar, base, raised | 3.4 to 4.0 | 3.5 to 4.2 |
| focus-ring on any surface | 5.0 to 6.0 | 6.9 to 8.4 |

`--color-border-control` is only for inputs, checkboxes and buttons on sidebar, base or
raised surfaces, never on hover or selected rows (it falls under 3 there). `--color-border-subtle`
is decoration and never the only cue that a control exists. The ratios are re-run whenever
a token value changes; the check script lives in the card history (P1-C7) and the numbers
above must be updated with it.

## Focus
Every interactive element shows `outline: var(--focus-ring-width) solid
var(--color-focus-ring)` with `outline-offset: var(--focus-ring-offset)` on `:focus-visible`.
Never `outline: none` without this replacement. Dialogs trap focus, move it to the first
field or the title on open, and return it to the opener on close. Skip link "Skip to
messages" is the first focusable element. Targets are at least `--size-control` high on
desktop and `--size-touch` below 48rem.

## Layout
Four regions in a CSS grid: server rail (`--size-rail`), channel list (`--size-sidebar`),
timeline (fluid, content capped at `--size-timeline-max`), optional detail panel
(`--size-detail`, members or thread, never required).
- 80rem and wider: all four visible.
- 48rem to 80rem: rail and channel list visible; detail panel overlays the timeline.
- Below 48rem (360 px phone): one region at a time. The rail and channel list form a
  drawer opened by a "Channels" button in the timeline header; selecting a channel closes
  it. The composer stays pinned at the bottom.
Landmarks: `nav` "Servers" (rail), `nav` "Channels", `main` (timeline), `aside` (detail).

## Components
Reuse before adding. Each is typed and presentational; data hooks sit beside the screen.
New components are appended here in the same change that adds them.

| Component | Purpose | Notes |
| --- | --- | --- |
| `AppShell` | skeleton, sign-in or shell grid (header, `nav` Servers, `nav` Channels, `main`) | state in `session.ts`, in memory |
| `SignInScreen` | sign-in link plus reason line (ended, failed, disabled, unavailable) | `screens/signin/` |
| `Button` | primary, secondary, danger, quiet | busy state sets `aria-busy`, keeps width (busy not yet built) |
| `IconButton` | icon only | requires a visible-on-hover and accessible name |
| `TextField`, `TextArea`, `Select`, `Checkbox`, `RadioGroup` | form controls | label always visible; error text linked by `aria-describedby` |
| `Dialog` | modal | focus trap, Escape closes, labelled by title |
| `ConfirmDialog` | destructive confirm | names the object; danger button right |
| `Menu` | action menu | real `button` trigger, arrow keys |
| `Tabs` | settings sections | arrow keys, `tablist` roles |
| `Badge` | unread count, role name | count over 99 shows "99+"; has text alternative |
| `LockIcon` | private marker | always paired with text or an accessible name "Private channel" |
| `Avatar` | initials on token colours | decorative, name beside it |
| `Skeleton` | loading placeholder | same size as final content; no shimmer under reduced motion |
| `EmptyState` | says what to do next | one sentence, one action |
| `ErrorState` | plain words and Retry | shows `requestId` small; `role="alert"` |
| `NoPermission` | page-level denial | explains who can do it; no retry |
| `ConnectionBanner` | reconnecting, offline | `role="status"`; "Reconnecting. Messages will load when back." |
| `Toast` | confirmations | `role="status"`, 6 s, never the only error report |
| `AuditTable` | server and app activity | paged DataTable: when, who, action, target id; no name lookups |
| `FormActions` | form footer: error line, Cancel, submit | busy sets `aria-busy`; built in P3-C7 |
| `ChannelList`, `ChannelItem` | rail items with lock and unread | see `screens.md` |
| `MemberPicker` | search and add a person to a channel | combobox over `member.list` |
| `Timeline`, `MessageItem`, `Composer` | messages | see `screens.md` |
| `AttachmentChips`, `AttachmentRow`, `ImagePreview` | composer files, message files, in-memory image preview | see `screens.md` section 4 |

## States (every data screen)
Loading: skeleton of the final layout, no layout jump, `aria-busy` on the region. Empty:
one line plus the action that fills it (hidden when the action is not allowed; then the
line says who can). Error: plain cause from the error `code` (never raw `message` of an
unknown code), Retry button, request id. No permission: `NoPermission`, reached when a
route answers `FORBIDDEN`; a `NOT_FOUND` renders the same as a missing page ("This
channel does not exist or you cannot see it"), which for private channels must not
reveal which. Offline: `ConnectionBanner` and a disabled composer with a reason.

## Behaviour rules
- State is in memory. No localStorage, sessionStorage, IndexedDB, Cache API, service
  worker or script-written cookies (ADR-006); the lint rule stays on. Theme, drafts and
  last channel reset on reload; the URL carries the selected server and channel.
- Optimistic send: pending message shows muted with "Sending"; on the server answer it is
  replaced by the real one; on failure it stays with "Not sent. Retry or Discard".
- Times use `Intl.DateTimeFormat` in the viewer's locale; the server sends UTC.
- The timeline is `role="log"` with `aria-live="polite"`; new messages never move focus.
  Scroll sticks to the bottom only when the reader is already there; otherwise a "New
  messages" button appears.
- One shell-level socket subscribes to every readable channel so unread badges rise
  everywhere; server events refetch the server and channel lists, and losing the open
  server or channel navigates to `/`.
- Text for each screen lives in one `strings.ts` beside it, ready for translation.
- No third-party fonts, scripts or analytics.
