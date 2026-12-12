---
name: ui-system
description: Rules for Chatlab's web interface, covering design tokens, components, accessibility, states and the no-storage rule. Use when designing or building any screen or component.
---

# Web interface rules

## One system
- All colours, spacing, radii, type sizes and shadows come from tokens in
  `apps/web/src/styles/tokens.css`. No raw values in components.
- Light and dark themes are two sets of the same tokens.
- Reuse a component before creating one. New components are listed in `docs/ui-system.md`.
- Layout: server rail, channel list, timeline, optional detail panel. It must work from a
  1280 pixel laptop down to a 360 pixel phone browser.

## States
Every screen and data component handles: loading (skeleton, no layout jump), empty (says
what to do next), error (plain words and a retry), no permission, and offline or
reconnecting for realtime views.

## Accessibility (WCAG 2.2 AA)
- Everything works by keyboard; focus is always visible; focus moves sensibly when dialogs
  open and close.
- Text contrast at least 4.5:1; controls and focus rings at least 3:1. Record ratios with the tokens.
- Real elements first (`button`, `nav`, `ul`), ARIA only where no element exists.
- The timeline announces new messages politely and never steals focus.
- Respect reduced-motion and text zoom to 200%.

## Behaviour
- State lives in memory. No localStorage, sessionStorage, IndexedDB, Cache API, service
  worker or JavaScript-written cookies (ADR-006). The lint rule must stay on.
- A page reload fetches again from the server; design for that to be fast.
- Optimistic updates are reconciled with the server's answer and rolled back visibly on failure.
- Dates and times are shown in the viewer's locale; the server sends UTC.
- No third-party fonts, scripts or analytics. Everything is served by Chatlab.

## Building
- Components are small, typed and presentational where possible; data hooks live beside them.
- Tests use Testing Library queries by role and label, which also proves the labels exist.
- User-visible text sits in one place per screen, ready for later translation.
