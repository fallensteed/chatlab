# Single sign-in setup (Keycloak and Authentik)

Chatlab signs in through OpenID Connect only. Any provider works if it gives the ID token
the claims below and accepts the redirect URI exactly.

## What Chatlab needs from the provider
- Authorization code flow with PKCE method `S256`; a confidential client (client secret).
- Redirect URI, exactly: `<PUBLIC_ORIGIN>/api/auth/callback` (dev: `http://127.0.0.1:15173/api/auth/callback`).
- Scopes: `openid profile email` plus one that adds the groups claim.
- ID token claims: `name`, `preferred_username`, `email`, and `groups` (a list of group names).

## Environment variables (apps/server/src/config.ts)
| Variable | Meaning |
| --- | --- |
| `OIDC_ISSUER` | Issuer URL (dev: `http://127.0.0.1:19080/realms/chatlab`) |
| `OIDC_CLIENT_ID` | Client id (dev: `chatlab`) |
| `OIDC_CLIENT_SECRET` | Client secret; keep it in `.env.local` only |
| `PUBLIC_ORIGIN` | Origin users open in the browser |
| `APP_ADMIN_CLAIM`, `APP_ADMIN_CLAIM_VALUE` | Users whose claim holds this value are app admins (dev: `groups`, `chatlab-admins`) |
| `APP_ADMIN_SUBJECTS` | Comma-separated subjects that are app admins regardless of claims |

App-admin status is recomputed at every sign-in, so removing someone from the group takes
effect at their next sign-in.

## Keycloak
1. Create a realm, then a client with Client authentication on and only Standard flow enabled.
2. Set the valid redirect URI exactly as above; leave web origins empty.
3. Under Advanced, set Proof Key for Code Exchange method to `S256`.
4. Add a client scope `groups` with a Group Membership mapper (claim name `groups`, full
   path off, add to ID token) and make it a default scope of the client.
5. Create a group (dev: `chatlab-admins`) and put app admins in it.
6. Copy the client secret from the Credentials tab into `OIDC_CLIENT_SECRET`.

## Authentik
1. Create an OAuth2/OpenID provider with client type Confidential and a strict redirect URI as above.
2. Scopes: `openid`, `profile`, `email`, plus a scope mapping that returns `groups` as a list
   of group names (the default `groups` mapping may need adding to the provider).
3. Create an application using the provider; the issuer is shown on the provider page
   (`<authentik>/application/o/<slug>/`).
4. Put app admins in a group and set `APP_ADMIN_CLAIM_VALUE` to its name.

## Dev Keycloak
`./scripts/dev.sh up keycloak` starts `chatlab-keycloak` on 127.0.0.1:19080 with the realm
from `dev/keycloak/chatlab-realm.template.json`. Passwords and the client secret are
generated into `.env.local` (mode 0600) on first run. Users: `alice` (app admin), `bob`,
`carol`; read their passwords from `.env.local`. Delete the container and
`/srv/local/chatlab-data/volumes/keycloak` to re-import after a template change.
