# Refresh on AUTH_003, session-end handling, logout and authGuard

- Date: 2026-11-26
- Status: implemented 2026-12-27; 42 tests; browser check passed
- Repository: `taskflow-frontend` (no backend change)
- Builds on: `2026-10-04-auth-store-design.md`
- Reviewed: design debated twice with Gemini 4 (`gemini-4-hydrogen-high`); two design defects found and fixed (see Decisions)

## Goal

A logged-in user stays logged in while the refresh cookie is valid, is sent to `/login` with a reason when the
session really ends, can log out, and cannot open a protected page without a session.

## Before this slice

- `AuthStore` holds the access token in memory and `currentUser`; `isAuthenticated = currentUser() !== null`.
- `restoreSession()` runs in `provideAppInitializer` and never rejects.
- `authInterceptor` only attaches `Authorization: Bearer <token>`. Any 401 reaches the caller unchanged.
- Access tokens live 15 minutes. After that every request fails with `401 AUTH_003` until reload.
- `Home` at `''` shows the username or a link to `/login`. There is no logout and no guard.

Backend contract (unchanged):

| Response | Source | Meaning |
|---|---|---|
| `401 AUTH_002` | any authenticated endpoint | access token invalid |
| `401 AUTH_003` | any authenticated endpoint | access token expired |
| `401 AUTH_004` | `/refresh`, `/logout` | refresh cookie missing or invalid |
| `401 AUTH_005` | `/refresh` | refresh token expired |
| `401 AUTH_006` | `/refresh` | refresh token revoked (rotation: a replayed cookie gets this) |
| `403 AUTH_007` | `/login`, `/refresh` | account disabled |

`POST /api/auth/logout`: no body, needs the access token **and** the cookie, returns `204` and clears the cookie.

## Scope

| In this slice | Later |
|---|---|
| Refresh on `AUTH_003` with a single in-flight refresh, retry once | Proactive refresh before expiry |
| Session end on `AUTH_002`, `AUTH_007`, failed refresh → `/login?reason=` | Multi-tab session sync |
| Logout of the current device | `logout-all` |
| `authGuard` on `''` with `returnUrl` | Guest guard on `/login` |

## Decisions

1. **One spec, easy tasks first.** If the slice is not merged by 16 Dec (roadmap rule), task 4 (refresh) is cut.
   The date passed; the user chose to build task 4 anyway.
2. **Single in-flight refresh as a shared `Promise` in `AuthStore`.** Rotation makes a second concurrent
   `/refresh` fail with `AUTH_006` and log the user out wrongly. Rejected: the RxJS `BehaviorSubject` + flag pattern
   (state outside the store, harder to test); proactive refresh from the JWT `exp` (still needs the reactive path).
3. **The store has no `Router`.** Navigation lives in the interceptor, `Login` and `Home`.
4. **The interceptor ends a session only when one exists** (`isAuthenticated()` is `true`). Found by Gemini, round 1:
   `me()` calls `/api/users/me`, not `/api/auth/*`, so without this gate a failing `me()` during `login()` or
   `restoreSession()` would redirect while the store is still handling it. The same gate makes concurrent failures
   redirect once: the first clears the session, the rest see `false`.
5. **`refreshAccessToken()` rejects without clearing the session; the interceptor clears it.** Found by Gemini,
   round 2: if the store cleared first, the gate in decision 4 would already be `false` and the user would never
   reach `/login`.
6. **`logout()` always clears local state**, even when the API call fails. A user who clicks Logout must end up
   logged out locally.
7. Rejected: a `sessionEpoch` counter against refresh/logout races (Gemini). The realistic race, logout while a
   refresh is pending, is covered by `logout()` awaiting that refresh. The remaining race is a known limitation.

## Units

| File | Change |
|---|---|
| `AuthApi` | add `logout(): Observable<void>` → `POST /api/auth/logout`, body `null` |
| `AuthStore` | add `logout()`, `refreshAccessToken()`, `clearSession()`; `restoreSession()` reuses `refreshAccessToken()` |
| `authInterceptor` | add error handling (below) |
| `authGuard` (new, `src/app/auth/auth-guard.ts`) | `CanActivateFn` |
| `Login` | read `reason` and `returnUrl` query params; show the reason; navigate to a safe `returnUrl` |
| `Home` | Logout button; the logged-out branch is removed once the guard exists |
| `app.routes.ts` | `''` gets `canActivate: [authGuard]` |
| `app.config.ts` | `provideRouter(routes, withComponentInputBinding())` |

### AuthStore

```
methods (added)
  logout(): Promise<void>               never rejects
  refreshAccessToken(): Promise<string> shared while in flight
  clearSession(): void                  token and user to null, no API call

private
  refreshing: Promise<string> | null
```

- `refreshAccessToken()`: if `refreshing` is set, return it. Otherwise start `AuthApi.refresh()`, set the token on
  success and resolve with it, reject with the original error on failure **without clearing state**, and reset
  `refreshing` to `null` when settled.
- `logout()`: await a pending `refreshing` (ignoring its outcome), call `AuthApi.logout()`, then `clearSession()`
  whether the call succeeded or not.
- `restoreSession()`: `refreshAccessToken()`, then `me()`; any error → `clearSession()`, never rejects.

### Interceptor

`inject(AuthStore)` and `inject(Router)` are called synchronously at the top of the function. Calling `inject()`
inside `catchError` throws `NG0203`.

```
send request with the current token (no token for /api/auth/login and /api/auth/refresh)
on error:
  A. 401 AUTH_003, URL is not /api/auth/login or /api/auth/refresh
       → store.refreshAccessToken()
       → re-send once with the new token through next(...)
       → if the refresh rejects: session end, reason from the refresh error
  B. session end = refresh rejected | retried request got 401 | 401 AUTH_002 | 403 AUTH_007
       if store.isAuthenticated() and URL is not under /api/auth/:
         store.clearSession()
         router.navigate(['/login'], { queryParams: { reason, returnUrl: router.url } })
       rethrow the ORIGINAL error, never the refresh error; a failed retry rethrows its own error
  C. anything else → rethrow unchanged
reason = 'disabled' when the code is AUTH_007 (also when it came from the refresh), else 'expired'
```

No "already retried" flag is needed: `next(...)` passes the request on to the rest of the chain, not back through
this interceptor, so a failed retry cannot trigger a second refresh.

Scope rules:
- No `Authorization` header on `/api/auth/login` and `/api/auth/refresh`. The backend's `JwtAuthenticationFilter` rejects
  a bad Bearer token on public endpoints too, so an expired token would make `/refresh` fail before the cookie is
  read. Found in the browser check; the unit tests missed it because they fake `refreshAccessToken`.
- No refresh for `/api/auth/login` and `/api/auth/refresh` (a refresh of `/refresh` would loop).
- No redirect for anything under `/api/auth/`. Its callers handle those errors; on startup `AUTH_004` means "not
  logged in", not "session expired".
- `/api/auth/logout` **is** refreshed and retried on `AUTH_003`. Otherwise an expired access token makes logout fail,
  the cookie survives, and the next reload logs the user back in.

### authGuard

```ts
isAuthenticated() ? true : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } })
```

The guard runs after the app initializer, so `restoreSession()` has already settled.

### Login

- `reason = input<string>()` and `returnUrl = input<string>()`, bound from query params by `withComponentInputBinding()`.
- `reason === 'expired'` → "Your session has expired. Please log in again."
  `reason === 'disabled'` → "Your account has been disabled."
  Shown in an element with `role="status"`. Unknown values show nothing.
- After login: `router.navigateByUrl(isSafe(returnUrl) ? returnUrl : '/')`.
- `isSafe(u)`: a string that starts with `/`, does not start with `//` or `/\`, and does not start with `/login`.
  This blocks open redirects (`//evil.com`) and a bounce back to the login page.

### Home

A `<button type="button">Logout</button>`: `await store.logout()`, then `router.navigate(['/login'])`.

## Error handling

| Case | Result |
|---|---|
| Access token expires during use | one `/refresh`, the request is retried, the user notices nothing |
| Three requests expire at once | one `/refresh`, all three retried |
| Refresh cookie expired or revoked | `/login?reason=expired&returnUrl=…` |
| Account disabled (`AUTH_007` from a request or the refresh) | `/login?reason=disabled&returnUrl=…` |
| Retried request gets 401 again | no second refresh; treated as session end |
| `me()` fails inside `login()` or `restoreSession()` | no redirect; the store handles it as before |
| Logout with an expired access token | refreshed, then logout retried; cookie cleared |
| Logout API fails (network) | local state cleared anyway |
| Not logged in, opens `/` | `/login?returnUrl=%2F` |
| `returnUrl=//evil.com` | after login, navigate to `/` |

## Known limitations

- If `POST /logout` fails on the network, the cookie survives and a reload logs the user back in.
- A request that gets `AUTH_003` while `logout()` is calling the API starts a new refresh. No current screen sends
  requests during logout; revisit in the Workspace slice.
- No multi-tab sync, no `logout-all`, no startup timeout.
- Logging in to a disabled account (`403 AUTH_007` from `/login`) still shows "Unknown error" in `Login`, as today.

## Tests

27 new tests (counting `it.each` cases); suite from 15 to 42.

Error-handling tests for the interceptor use a **fake `AuthStore`**: `accessToken` and `isAuthenticated` as
signals, `refreshAccessToken` and `clearSession` as `vi.fn()`; the fake `clearSession` sets `isAuthenticated` to
`false`. Concurrent-refresh deduplication is a store behaviour and is tested in the store. The two existing
interceptor tests keep the real store.

`AuthStore` (fake `AuthApi`):
- S1. `logout()` succeeds → `AuthApi.logout` called; token and user `null`.
- S2. `logout()` when the API fails → resolves; token and user `null`.
- S3. Two concurrent `refreshAccessToken()` → `AuthApi.refresh` called once; both resolve to the same token.
- S4. `refreshAccessToken()` fails → rejects with the original error; state is not cleared by the store.
- S5. `logout()` while a refresh is pending → `AuthApi.logout` called only after the refresh settles; token `null` at the end.

`authInterceptor` (`HttpTestingController`, fake store, spy on `Router.navigate`, `Router.url` stubbed):
- I1. `401 AUTH_003` → `refreshAccessToken` called; request re-sent with `Bearer <new>`.
- I2. Retried request gets 401 again → no second refresh; `clearSession`; `reason=expired`.
- I3. Refresh rejects with `AUTH_005` → `clearSession`; `reason=expired`; the original `AUTH_003` error is rethrown.
- I4. `401 AUTH_002` → `clearSession`; `reason=expired`; `returnUrl` is the current URL.
- I5. `403 AUTH_007` → `reason=disabled`.
- I6. 401 from `/api/auth/login` and from `/api/auth/refresh` (`it.each`) → no refresh, no navigation.
- I7. `401 AUTH_002` while not authenticated → no navigation.
- I8. `/api/auth/logout` gets `AUTH_003` → refreshed and retried.
- I9. Refresh rejects with `403 AUTH_007` → `reason=disabled`.
- I10. Two concurrent `401 AUTH_002` → `navigate` called once.
- I11. Retried request gets 500 → session kept, no navigation; the 500 reaches the caller.
- I12. `/api/auth/login` and `/api/auth/refresh` (`it.each`) with a token in the store → no `Authorization` header.

`authGuard`:
- G1. Authenticated → `true`.
- G2. Not authenticated → `UrlTree` for `/login?returnUrl=<url>`.

`Login`:
- L1. `reason` `expired` and `disabled` (`it.each`) → the matching message.
- L2. Safe `returnUrl` → `navigateByUrl` with it.
- L3. `//evil.com` and `/login?reason=expired` (`it.each`) → `navigateByUrl('/')`.
- The existing "navigate home" test changes to `navigateByUrl('/')`.

`Home`:
- H1. Clicking Logout → `store.logout()`, then `navigate(['/login'])`.

Browser check (task 5), because unit tests set inputs directly and cannot prove `withComponentInputBinding()` in
`app.config.ts`:
1. Logged out, open `/` → `/login?returnUrl=%2F`; log in → back on `/`.
2. Open `/login?reason=disabled` → the disabled message.
3. Logout → `/login`; `POST /api/auth/logout` `204`; the `refresh_token` cookie is gone; reload stays logged out.
4. With a short access-token lifetime on the backend (local config only, not committed): wait for expiry, click
   Logout → `/logout` `401 AUTH_003`, one `/refresh` `200`, `/logout` retried `204`.

## Order of work

1. Logout: `AuthApi.logout`, `AuthStore.logout` (without awaiting a refresh), `Home` button. Keep Home's logged-out
   branch. Tests S1, S2, H1.
2. Guard and `returnUrl`: `authGuard`, route, `withComponentInputBinding()`, `Login` `returnUrl` and `isSafe`, remove
   Home's logged-out branch. Tests G1, G2, L2, L3, existing Login test updated.
3. Session end: `clearSession()`, interceptor parts B and C, `Login` `reason`. Tests I4–I7, I10, L1.
4. Refresh: `refreshAccessToken()`, `restoreSession()` reuses it, `logout()` awaits a pending refresh, interceptor
   part A. Tests S3–S5, I1–I3, I8, I9, I11, I12.
5. Browser check, full suite, build, PR.
