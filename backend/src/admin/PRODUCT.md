# Product

<!-- impeccable:product-schema 1 -->

Scope: the live-operations admin dashboard served by the backend at `/admin`. The game itself is out of scope.

## Platform

web

## Users

The game's developers and its lead, all technical. They are comfortable with content ids and version pins such as `ev-LG_season_001@3`, SHA hashes and raw JSON, and want them visible. Used on desktop; phones only need to not break.

## Product Purpose

Run the live game without a deploy: schedule, edit, stop and repeat timed events (LTEs), check event content and rewards before it ships, inspect and adjust player accounts, set remote config values, and run remote-config experiments. Success means an operator sees what is live, what is next and what is broken at a glance, and can act on it with low risk of a mistake.

## Constraints

- Server-rendered HTML from TypeScript templates (`views/`), one stylesheet and one small script under `assets/`. No front-end framework or build step for pages. The one exception is the JSON editor dialog: `editor/jsonEditor.ts` (CodeMirror) is prebundled into the committed `assets/editor.js` with `npm run admin:editor` and loaded on first use. Rebuild it after editing the source.
- Forms post to the server with a CSRF token; edits are revision-checked. Destructive actions (stop, cancel, discard) must stay deliberate.
- Times are stored in UTC and shown in the operator's local zone alongside UTC.
- The route logic and data are developed in parallel by another agent; the look is changed through the templates and stylesheet.
