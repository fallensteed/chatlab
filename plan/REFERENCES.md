# Examples to learn from, per piece

Rules for using this list are in the `reference-study` skill. Budget: at most 8 sources in
Phase 1, at most 2 fetches per source, findings written once to `plan/REFERENCES-notes.md`.

Licence column: **reuse** means code may be adapted with attribution in `NOTICE`.
**ideas only** means read the documentation and concepts, never copy code.

URLs are given only where they were checked during planning. For the rest, find the
project's official documentation page and record the URL in the notes file.

| Piece | Example | Licence | What to take from it |
| --- | --- | --- | --- |
| Realtime sync | Zulip events system: https://zulip.readthedocs.io/en/latest/subsystems/events-system.html | Apache-2.0, reuse | Per-client event queue, clients acknowledge with a last event id, how to resume after a disconnect |
| Realtime sync | Matrix client-server spec, sync section (spec.matrix.org) | Apache-2.0 spec, reuse of ideas | Sync tokens and gap filling; note what federation adds that we do not need |
| Server architecture | Zulip architecture overview: https://zulip.readthedocs.io/en/latest/overview/architecture-overview.html | Apache-2.0, reuse | Split between request handling and connection holding; why blocking work stays out of the connection process |
| Data model: servers, channels, roles | Stoat (formerly Revolt), https://github.com/stoatchat | AGPL-3.0, ideas only | Entity list for a server/channel/role product; read docs and schema descriptions only |
| Permissions | Discord developer documentation, Permissions topic | Public docs, ideas only | Role hierarchy, per-channel overrides, deny-wins resolution order. We start simpler: fixed roles |
| Permissions (contrast) | Matrix power levels (matrix.org docs) | Apache-2.0 | Why numeric levels per room are hard to administer; avoid |
| OIDC sign-in | Keycloak and Authentik official docs: OIDC client setup, claims, logout | Docs | Redirect URIs, required claims, group or role claims for admin mapping, back-channel logout |
| OIDC for native apps | RFC 8252: https://www.rfc-editor.org/rfc/rfc8252 | IETF | System browser, PKCE, redirect URI forms (Phase 8) |
| Sessions and web security | OWASP ASVS and OWASP cheat sheets (session management, CSRF, logging) | CC BY-SA docs, ideas only | Cookie flags, timeouts, CSRF defence, what to log |
| File storage | Zulip file upload backend docs; AWS S3 presigned URL docs | Apache-2.0; docs | Presigned upload and download, authorisation before presign, key layout |
| Web client | Element Web, https://github.com/element-hq (AGPL-3.0, ideas only); Zulip web (Apache-2.0) | see left | Timeline windowing, unread markers, optimistic send and reconcile |
| Accessibility | W3C WAI-ARIA Authoring Practices (feed, listbox, dialog patterns) | W3C docs | Keyboard and screen reader behaviour for timeline, lists, dialogs |
| Mobile client | Mattermost mobile, https://github.com/mattermost/mattermost-mobile | Apache-2.0, reuse | React Native project layout, network layer, how local data is wiped on account removal |
| Mobile security | OWASP MASVS, https://mas.owasp.org | CC BY-SA docs, ideas only | Storage, crypto, platform and auth controls to test against |
| Admin and audit | Mattermost and Zulip admin documentation | Docs, ideas only | Which admin actions exist per level, what an audit log records |
| Container hardening | DoD Container Hardening Guide (dl.dod.cyber.mil) and Kubernetes Pod Security Standards (kubernetes.io) | Public docs | Non-root, read-only root file system, dropped capabilities, restricted profile |
| Quality pipeline | SonarQube Community Build docs (docs.sonarsource.com): JavaScript/TypeScript coverage import, quality gates, Web API | Docs | LCOV import, gate conditions on overall code, API calls for gate status and issues |
| Test strategy | Zulip testing documentation (zulip.readthedocs.io, testing section) | Apache-2.0 | How a chat server tests realtime behaviour and keeps coverage high |

## Things already settled during planning (do not re-research)
- MinIO's community edition was put in maintenance mode in December 2025 and later
  archived. Do not use it. For the dev object store pick a maintained one; SeaweedFS is
  Apache-2.0, Garage is AGPL-3.0 (acceptable as a dev-only container, see ADR-010).
- SonarQube needs `vm.max_map_count` at 524288 or more and `fs.file-max` at 131072 or
  more on the host. The owner sets these once as root. The image tag for the free
  edition is `sonarqube:community`.
- Matrix, Synapse and Tuwunel were evaluated and rejected for this project (ADR-001).
