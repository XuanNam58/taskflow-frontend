# Auth Refresh and Session End Implementation Plan

> **For agentic workers:** this plan follows the project's teaching protocol (`CLAUDE.md`). The user writes the code and the tests; the assistant reviews each task. Do not fill in implementation bodies unless the user asks. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A logged-in user stays logged in while the refresh cookie is valid, is sent to `/login` with a reason when the session really ends, can log out, and cannot open `/` without a session.

**Architecture:** `AuthStore` gains `logout()`, `clearSession()` and a deduplicated `refreshAccessToken()`; it still has no `Router`. `authInterceptor` gains error handling: refresh-and-retry on `AUTH_003`, session end on `AUTH_002`, `AUTH_007` or a failed refresh, gated by `isAuthenticated()`. A functional `authGuard` protects `''`; `Login` reads `reason` and `returnUrl` from query params through component input binding.

**Tech Stack:** Angular 22.1 (standalone, `@Service()`, signals, Signal Forms, functional interceptors and guards), RxJS (`catchError`, `from`, `switchMap`, `throwError`), Vitest via `ng test`, `HttpTestingController`.

**Spec:** `docs/superpowers/specs/2026-11-26-auth-refresh-design.md`. Read its **Decisions** section once before Task 1; each task below points at the section it implements.

## Global Constraints

- Backend contract unchanged. `POST /api/auth/logout`: no body, needs the access token and the cookie, returns `204`.
- `AuthStore` never injects `Router`. Navigation lives in the interceptor, `authGuard`, `Login` and `Home`.
- The interceptor ends a session only when `store.isAuthenticated()` is `true` and the URL is not under `/api/auth/`.
- The interceptor always rethrows the **original** `HttpErrorResponse`, never the refresh error. A failed retry rethrows its own error.
- The interceptor never sends the access token to `/api/auth/login` or `/api/auth/refresh`: the backend rejects an expired Bearer token even on public endpoints.
- `inject()` is called synchronously at the top of the interceptor and the guard, never inside a callback (`NG0203`).
- Relative URLs (`/api/...`). Singletons use `@Service()` and `inject()`. No `standalone: true`, no explicit `OnPush`.
- No `any`. Native control flow. Must pass AXE / WCAG AA (real `<button>`, visible text, status messages in `role="status"`).
- Test command: `npx ng test --watch=false --include <file> --reporters=verbose`. Full suite: `npx ng test --watch=false`.
- A new test is only trusted after it has been seen red for the right reason. Break one thing at a time.
- Commits: `type(scope): message`, stage files by name (never `git add .`). Branch `feat/auth-refresh`.
- Deadline rule (roadmap): if not merged by 16 Dec, skip Task 4 and ship Tasks 1–3 + 5.

## File map

| File | Change | Task |
|---|---|---|
| `src/app/auth/auth-api.ts` | add `logout()` | 1 |
| `src/app/auth/auth-store.ts` + `.spec.ts` | `logout()` (1), `clearSession()` (3), `refreshAccessToken()` and `logout()` awaiting it (4) | 1, 3, 4 |
| `src/app/home/home.ts`, `home.html`, `home.spec.ts` | Logout button (1); remove the logged-out branch (2) | 1, 2 |
| `src/app/auth/auth-guard.ts` + `.spec.ts` | new (`npx ng generate guard auth/auth`; functional and `CanActivate` are the defaults) | 2 |
| `src/app/app.routes.ts` | `canActivate: [authGuard]` on `''` | 2 |
| `src/app/app.config.ts` | `provideRouter(routes, withComponentInputBinding())` | 2 |
| `src/app/auth/login/login.ts`, `login.html`, `login.spec.ts` | `returnUrl` + `isSafe` (2); `reason` message (3) | 2, 3 |
| `src/app/auth/auth-interceptor.ts` + `.spec.ts` | session end (3); refresh and retry (4) | 3, 4 |

Expected suite size: 15 now → 18 after Task 1 → 23 after Task 2 → 31 after Task 3 → 40 after Task 4 → 42 after the fix found in Task 5.

---

### Task 1: Logout

**Mental model.** Logout has two halves: the server forgets the refresh token (and clears the cookie), and the browser forgets the access token and user. The second half must happen even when the first fails, otherwise a user who clicked Logout still looks logged in. That is `try { await api } catch { } finally { clear }` — or just `catch` and clear after it. The button lives in `Home`, which then navigates; the store does not know about routes.

**Read:**
- Spec › *Units › AuthStore* and *Home* (`docs/superpowers/specs/2026-11-26-auth-refresh-design.md`, search "### AuthStore").
- angular.dev › *Guide › Testing › Component testing scenarios* → section *triggerEventHandler* (`/guide/testing/components-scenarios#triggereventhandler`). You may click with `button.click()` instead; the section shows why both work.
- Your own `auth-store.spec.ts` test 2 for the `rejects`/`resolves` pattern.

**Files:**
- Modify: `src/app/auth/auth-api.ts`, `src/app/auth/auth-store.ts`, `src/app/auth/auth-store.spec.ts`, `src/app/home/home.ts`, `src/app/home/home.html`, `src/app/home/home.spec.ts`

**Interfaces (produced):**

```ts
AuthApi.logout(): Observable<void>      // POST /api/auth/logout, body null
AuthStore.logout(): Promise<void>       // never rejects; token and user are null afterwards
```

**Behaviour:**
- `AuthStore.logout`: call `AuthApi.logout()`; whether it succeeds or fails, set token and user to `null`; resolve.
- `Home`: a `<button type="button">` with text `Logout`, shown in the logged-in branch. On click: `await authStore.logout()`, then `router.navigate(['/login'])`. **Keep** the `@else` login link in this task; Task 2 removes it once the guard exists.

- [x] **Step 1: Store tests first** in `auth-store.spec.ts`. Add `logout: vi.fn()` to the `authApi` mock. To start from a logged-in state, run a successful `store.login(...)` first (reuse test 1's setup).

  | # | Given | When | Then |
  |---|---|---|---|
  | S1 | logged in; `logout` → `of(undefined)` | `await store.logout()` | `authApi.logout` called once; `accessToken()` `null`; `currentUser()` `null` |
  | S2 | logged in; `logout` → `throwError(() => new HttpErrorResponse({ status: 0 }))` | `store.logout()` | resolves (`await expect(...).resolves.toBeUndefined()`); token and user `null` |

- [x] **Step 2: Run, expect red** (`store.logout is not a function`). Add `AuthApi.logout()` and `AuthStore.logout()`. Run, expect green.
- [x] **Step 3: Prove S2.** Temporarily remove your `catch` → S2 red, S1 still green. Restore.
- [x] **Step 4: Home test.** In `home.spec.ts`, replace the real store with a fake: `authStore = { currentUser: signal<User | null>(user), logout: vi.fn().mockResolvedValue(undefined) }` and `{ provide: AuthStore, useValue: authStore }`, keep `provideRouter([])`, spy `navigate` the same way as `login.spec.ts`.

  | # | Given | When | Then |
  |---|---|---|---|
  | H1 | `currentUser` is a user | click the `Logout` button, `await fixture.whenStable()` | `authStore.logout` called; `navigate` called with `['/login']` |

  Hint: find the button with `fixture.nativeElement.querySelector('button')`. If the assertion on `navigate` runs before the `await` inside your click handler finishes, `whenStable()` is what waits for it.
- [x] **Step 5: Run, expect red** (no button). Implement the button and handler. Green.
- [x] **Step 6: Full suite green** (18), then commit:

```bash
git add src/app/auth/auth-api.ts src/app/auth/auth-store.ts src/app/auth/auth-store.spec.ts src/app/home/home.ts src/app/home/home.html src/app/home/home.spec.ts
git commit -m "feat(auth): log out from Home"
```

---

### Task 2: authGuard and returnUrl

**Mental model.** A functional guard is a function the router calls before activating a route. It returns `true` (go on) or a `UrlTree` (go there instead). Returning a `UrlTree` is better than calling `router.navigate()` inside the guard, because the router cancels the current navigation and starts the new one cleanly. The guard runs after `provideAppInitializer`, so `restoreSession()` has already settled and `isAuthenticated()` is final.

`withComponentInputBinding()` makes the router copy route params and **query params** into component `input()`s of the same name. `/login?returnUrl=%2Ftasks` sets `returnUrl()` to `'/tasks'`. Unit tests do not go through the router, so they set the input directly with `fixture.componentRef.setInput(...)`; only the browser check proves the `app.config.ts` wiring.

`returnUrl` comes from the URL, so an attacker can craft it. `isSafe` keeps redirects inside this app.

**Read:**
- Spec › *authGuard*, *Login* (search "### authGuard").
- angular.dev › *Guide › Routing › Control route access with guards* → sections *CanActivate* and *Route guard return types* (`/guide/routing/route-guards#canactivate`, `#route-guard-return-types`).
- angular.dev › API `withComponentInputBinding` → *Usage Notes* (`/api/router/withComponentInputBinding#usage-notes`).
- angular.dev › *Guide › Routing › Navigate to routes* → section *router.navigateByUrl()* (`/guide/routing/navigate-to-routes`).

**Files:**
- Create: `src/app/auth/auth-guard.ts`, `src/app/auth/auth-guard.spec.ts` (`npx ng generate guard auth/auth`; functional `CanActivate` is the default; it creates `auth-guard.ts` exporting `authGuard`)
- Modify: `src/app/app.routes.ts`, `src/app/app.config.ts`, `src/app/auth/login/login.ts`, `src/app/auth/login/login.spec.ts`, `src/app/home/home.html`, `src/app/home/home.spec.ts` if needed

**Interfaces:**
- Consumes: `AuthStore.isAuthenticated: Signal<boolean>`.
- Produces:

```ts
export const authGuard: CanActivateFn   // (route, state) => true | UrlTree for /login?returnUrl=<state.url>
Login.returnUrl = input<string>()       // query param
// in login.ts, not exported unless you want to test it directly:
function isSafe(url: string | undefined): url is string
```

**Behaviour:**
- `authGuard`: `isAuthenticated()` → `true`; otherwise `router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } })`.
- `isSafe(u)`: `u` is a string, starts with `/`, does not start with `//`, `/\` or `/login`.
- `Login` after a successful login: `router.navigateByUrl(isSafe(returnUrl) ? returnUrl : '/')`. `navigate(['/'])` is gone.
- `Home`: remove the `@else` branch; the guard guarantees a user.

- [x] **Step 1: Guard tests** in `auth-guard.spec.ts`. Fake store `{ isAuthenticated: signal(false) }`, `provideRouter([])`. Call the guard inside an injection context: `TestBed.runInInjectionContext(() => authGuard(route, state))`, with `const route = {} as ActivatedRouteSnapshot` and `const state = { url: '/tasks' } as RouterStateSnapshot`.

  | # | Given | Then |
  |---|---|---|
  | G1 | `isAuthenticated` `true` | result is `true` |
  | G2 | `isAuthenticated` `false` | result is a `UrlTree`; `TestBed.inject(Router).serializeUrl(result)` equals `'/login?returnUrl=%2Ftasks'` |

- [x] **Step 2: Red, implement, green.** Add the route guard and `withComponentInputBinding()`.
- [x] **Step 3: Login tests.** Change the spy from `navigate` to `navigateByUrl`. Update the existing "navigate home" test to expect `navigateByUrl('/')`. Then:

  | # | Given | When | Then |
  |---|---|---|---|
  | L2 | `setInput('returnUrl', '/tasks')`, login resolves | submit valid form | `navigateByUrl` called with `'/tasks'` |
  | L3 | `it.each(['//evil.com', '/login?reason=expired'])` as `returnUrl`, login resolves | submit valid form | `navigateByUrl` called with `'/'` |

  Hint: `fixture.componentRef.setInput('returnUrl', value)` then `await fixture.whenStable()` before submitting.
- [x] **Step 4: Red, implement, green.** Prove L3: temporarily make `isSafe` return `true` always → both L3 cases red. Restore.
- [x] **Step 5: Remove Home's `@else` branch.** `RouterLink` may become unused in `home.ts` imports; remove it if so.
- [x] **Step 6: Full suite green** (23), `npx ng build` succeeds, commit:

```bash
git add src/app/auth/auth-guard.ts src/app/auth/auth-guard.spec.ts src/app/app.routes.ts src/app/app.config.ts src/app/auth/login/login.ts src/app/auth/login/login.spec.ts src/app/home/home.ts src/app/home/home.html src/app/home/home.spec.ts
git commit -m "feat(auth): guard Home and return to the requested page after login"
```

---

### Task 3: Session end on AUTH_002 and AUTH_007

**Mental model.** Until now the interceptor only changed the outgoing request. Now it also watches the response: `next(req)` returns an Observable of the response, and `.pipe(catchError(err => ...))` runs when that Observable errors. Inside `catchError` you must return an Observable: `throwError(() => err)` passes the original error on to the caller, so `Login`, `restoreSession()` and future screens still see it.

Two guards on every redirect (spec Decisions 4): only when a session exists, and never for `/api/auth/*`. The first matters because `me()` goes through the interceptor during `login()` and `restoreSession()`, when `currentUser` is still `null` — the store handles those errors itself. It also makes concurrent failures redirect once: the first one calls `clearSession()`, the rest see `false`.

Structure this so Task 4 plugs in: put the session-end logic in one small function inside the interceptor file, e.g. `endSession(code)`; Task 4 calls it again from the refresh path.

**Read:**
- Spec › *Interceptor*, parts B and C, and *Scope rules* (search "### Interceptor").
- angular.dev › *Guide › HTTP › Making requests* → section *Handling request failure* (`/guide/http/making-requests#handling-request-failure`).
- angular.dev › *Guide › HTTP › Test requests* → section *Testing an Interceptor* (`/guide/http/testing#testing-an-interceptor`).
- rxjs.dev › API `catchError` (`https://rxjs.dev/api/operators/catchError`) — the first example only.

**Files:**
- Modify: `src/app/auth/auth-store.ts`, `src/app/auth/auth-interceptor.ts`, `src/app/auth/auth-interceptor.spec.ts`, `src/app/auth/login/login.ts`, `src/app/auth/login/login.html`, `src/app/auth/login/login.spec.ts`

**Interfaces:**
- Produces: `AuthStore.clearSession(): void` (token and user to `null`, no API call), `Login.reason = input<string>()`.
- Error code of a failed request: `err instanceof HttpErrorResponse ? err.error?.code : undefined`.

**Behaviour (spec parts B and C, without refresh):**
- `401 AUTH_002` or `403 AUTH_007`, store authenticated, URL not starting with `/api/auth/` → `store.clearSession()`, `router.navigate(['/login'], { queryParams: { reason, returnUrl: router.url } })` with `reason` `'disabled'` for `AUTH_007`, else `'expired'`. Then rethrow the original error.
- Anything else → rethrow unchanged.
- `Login`: `reason() === 'expired'` → `Your session has expired. Please log in again.`; `'disabled'` → `Your account has been disabled.`; shown in `<p role="status">` above the form; any other value shows nothing. A `computed()` mapping `reason` to the message keeps the template simple.

- [x] **Step 1: `clearSession()`** in the store. One line each for token and user. (No dedicated test: every interceptor test below asserts it is called, and Task 4 relies on it.)
- [x] **Step 2: Interceptor tests** in a **new** `describe('session end', ...)` block in `auth-interceptor.spec.ts`, with its own `beforeEach` and providers. The existing `describe` keeps the real store.

  Fake store, so the interceptor can be tested without a real login:
  ```ts
  const isAuthenticated = signal(true);
  const store = {
    accessToken: signal<string | null>('old'),
    isAuthenticated,
    clearSession: vi.fn(() => isAuthenticated.set(false)),
  };
  ```
  Providers: `provideHttpClient(withInterceptors([authInterceptor]))`, `provideHttpClientTesting()`, `provideRouter([])`, `{ provide: AuthStore, useValue: store }`. Spy `navigate` (`mockResolvedValue(true)`) and stub the current URL: `vi.spyOn(router, 'url', 'get').mockReturnValue('/tasks')` (`url` is a getter, hence the third argument).

  Send a request and keep its error: `httpClient.get('/api/tasks').subscribe({ error: (e) => (caught = e) })`. Answer it with an error body: `httpTesting.expectOne('/api/tasks').flush({ code: 'AUTH_002' }, { status: 401, statusText: 'Unauthorized' })`.

  | # | Given | Then |
  |---|---|---|
  | I4 | authenticated; `/api/tasks` → `401 AUTH_002` | `clearSession` called; `navigate` called with `['/login'], { queryParams: { reason: 'expired', returnUrl: '/tasks' } }`; `caught` is the `HttpErrorResponse` with `error.code` `'AUTH_002'` |
  | I5 | authenticated; `/api/tasks` → `403 AUTH_007` | `navigate` with `reason: 'disabled'` |
  | I6 | `it.each(['/api/auth/login', '/api/auth/refresh'])` → `401 AUTH_002` | `clearSession` and `navigate` not called; error still reaches the subscriber |
  | I7 | `isAuthenticated.set(false)`; `/api/tasks` → `401 AUTH_002` | `navigate` not called |
  | I10 | authenticated; two requests `/api/a` and `/api/b`, both → `401 AUTH_002` | `navigate` called **once** |

- [x] **Step 3: Red, implement, green.** Prove I7: temporarily drop the `isAuthenticated()` condition → I7 and I10 red. Restore.
- [x] **Step 4: Login reason test.**

  | # | Given | Then |
  |---|---|---|
  | L1 | `it.each([['expired', 'Your session has expired'], ['disabled', 'Your account has been disabled']])`: `setInput('reason', value)`, `whenStable()` | `[role="status"]` text contains the message |

  The existing tests count `[role="alert"]`; a `role="status"` element does not change those counts.
- [x] **Step 5: Red, implement, green. Full suite green** (31), commit:

```bash
git add src/app/auth/auth-store.ts src/app/auth/auth-interceptor.ts src/app/auth/auth-interceptor.spec.ts src/app/auth/login/login.ts src/app/auth/login/login.html src/app/auth/login/login.spec.ts
git commit -m "feat(auth): end the session on AUTH_002 and AUTH_007"
```

---

### Task 4: Refresh on AUTH_003 (cut first if late)

**Mental model.** Two problems, two places.

*Deduplication lives in the store.* Three requests can expire together. Each asks the store for a new token; only the first starts `/refresh`, the others get **the same Promise**. When it settles, `refreshing` goes back to `null` so a later expiry can refresh again. The backend rotates the cookie on every refresh, so a second concurrent `/refresh` would carry the old cookie and fail with `AUTH_006`.

*Retry lives in the interceptor.* On `AUTH_003` it turns the Promise into an Observable with `from(...)`, then `switchMap`s to `next(...)` with the new token. `next(...)` passes the request on to the rest of the chain, not back through this interceptor, so a retry that fails with 401 cannot refresh a second time. Its own `catchError` ends the session.

`refreshAccessToken()` rejects **without** clearing state (spec Decision 5). If it cleared first, `isAuthenticated()` would already be `false` when the interceptor checks it, and the user would never reach `/login`.

**Read:**
- Spec › *Interceptor* part A and *AuthStore* (search "### AuthStore"); Decisions 2, 5, 7.
- rxjs.dev › API `from` (`https://rxjs.dev/api/index/function/from`) and `switchMap` (`https://rxjs.dev/api/operators/switchMap`) — first example of each.
- MDN › *Nullish coalescing assignment (`??=`)* (`https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Nullish_coalescing_assignment`).

**Files:**
- Modify: `src/app/auth/auth-store.ts`, `src/app/auth/auth-store.spec.ts`, `src/app/auth/auth-interceptor.ts`, `src/app/auth/auth-interceptor.spec.ts`

**Interfaces (produced):**

```ts
AuthStore.refreshAccessToken(): Promise<string>   // shared while in flight; rejects with the original error, state untouched
```

**Behaviour:**
- `refreshAccessToken`: `refreshing ??=` an async function that awaits `AuthApi.refresh()`, sets the token, returns it; `finally` resets `refreshing` to `null`.
- `restoreSession`: replace its own `refresh()` call with `refreshAccessToken()`. Its `catch` already clears.
- `logout`: before calling the API, `await` a pending `refreshing`, ignoring its outcome (`.catch(() => {})`).
- Interceptor part A: `401 AUTH_003`, URL not `/api/auth/login` or `/api/auth/refresh` → refresh, re-send with the new `Bearer`. If the refresh rejects (a `catchError` placed **before** `switchMap`, so it sees only refresh errors) → `endSession(code of the refresh error)` and rethrow the **original** `AUTH_003` error. If the retried request fails (a `catchError` on `next(...)` **inside** `switchMap`): 401 → end the session with `reason: 'expired'`; `403 AUTH_007` → `reason: 'disabled'`; anything else leaves the session alone. Rethrow the retry's error.

- [x] **Step 1: Store tests.** Hold `refresh` open with a `Subject` so two calls overlap: `const pending = new Subject<AccessTokenResponse>(); authApi.refresh.mockReturnValue(pending)`; later `pending.next({ accessToken: 'new' }); pending.complete()`.

  | # | Given | When | Then |
  |---|---|---|---|
  | S3 | `refresh` held open | `p1 = store.refreshAccessToken(); p2 = store.refreshAccessToken();` then release | `authApi.refresh` called once; `await p1` and `await p2` both `'new'`; `accessToken()` `'new'` |
  | S4 | logged in; `refresh` → `throwError(() => new HttpErrorResponse({ status: 401, error: { code: 'AUTH_005' } }))` | `store.refreshAccessToken()` | rejects with that error; `currentUser()` is **still** the user |
  | S5 | `refresh` held open, `logout` → `of(undefined)` | `out = store.logout()`; `await Promise.resolve()`; check; release; `await out` | before release `authApi.logout` not called; after, called once; `accessToken()` `null` |

  Existing restore tests 3, 4, 4b must stay green after `restoreSession` switches to `refreshAccessToken()`.
- [x] **Step 2: Red, implement, green.** Prove S3: temporarily replace `??=` with `=` → S3 red. Restore.
- [x] **Step 3: Interceptor tests** in the `session end` block, or a new `describe('refresh', ...)` with the same setup. Add `refreshAccessToken: vi.fn()` to the fake store. After flushing the first `401`, the retry is sent only after the Promise settles: `await new Promise((resolve) => setTimeout(resolve))` before `expectOne` (same reason as in Task 2 of the previous slice).

  | # | Given | Then |
  |---|---|---|
  | I1 | `refreshAccessToken` → `'new'`; `/api/tasks` → `401 AUTH_003` | a second `/api/tasks` request has `Authorization: Bearer new`; flushing it with data delivers the data to the subscriber |
  | I2 | as I1, retried request → `401 AUTH_003` again | `refreshAccessToken` called **once**; `clearSession` called; `navigate` with `reason: 'expired'` |
  | I3 | `refreshAccessToken` rejects with `401 AUTH_005` | `clearSession`; `navigate` with `reason: 'expired'`; `caught.error.code` is `'AUTH_003'` (the original) |
  | I8 | `/api/auth/logout` → `401 AUTH_003`, `refreshAccessToken` → `'new'` | the logout request is re-sent with `Bearer new` |
  | I9 | `refreshAccessToken` rejects with `403 AUTH_007` | `navigate` with `reason: 'disabled'` |
  | I11 | as I1, retried request → `500` | `clearSession` and `navigate` not called; `caught.status` is `500` |
  | I12 | token in the store; `it.each`: `/api/auth/login`, `/api/auth/refresh` | the request has no `Authorization` header (added after the browser check) |

- [x] **Step 4: Red, implement, green.** Prove I2: temporarily remove the `catchError` inside `switchMap` → I2 fails (the session is not ended). Restore.
- [x] **Step 5: Full suite green** (40), commit:

```bash
git add src/app/auth/auth-store.ts src/app/auth/auth-store.spec.ts src/app/auth/auth-interceptor.ts src/app/auth/auth-interceptor.spec.ts
git commit -m "feat(auth): refresh the access token once on AUTH_003 and retry"
```

---

### Task 5: Browser check and PR

Unit tests set inputs directly and fake the store, so they cannot prove the `app.config.ts` wiring or the real cookie flow.

- [x] Backend running; frontend `npx ng serve`; DevTools open (Network, Application › Cookies).
  1. Logged out, open `/` → URL becomes `/login?returnUrl=%2F`. Log in → back on `/`.
  2. Open `/login?reason=disabled` → the disabled message. `/login?reason=expired` → the expired message.
  3. Click Logout → `/login`; `POST /api/auth/logout` `204`; `refresh_token` gone from Cookies. Reload, then open `/` → redirected to `/login?returnUrl=%2F` (the session did not come back).
  4. *(Task 4 only)* Restart the backend with a short access token: in IntelliJ's run configuration add the environment variable `APP_JWT_ACCESS_TOKEN_EXPIRATION=30s` (local only, never committed). Log in, wait 30 s without reloading (a reload goes through `restoreSession`, not the `AUTH_003` path), then click Logout. Network: `POST /api/auth/logout` `401 AUTH_003`, one `POST /api/auth/refresh` `200`, `POST /api/auth/logout` again `204`. Remove the variable afterwards.
- [x] Full suite: `npx ng test --watch=false` → expected 42 (31 if Task 4 was cut). Report PASS/FAIL/SKIP. `npx ng build` succeeds.
- [x] Spec: update the status line; if Task 4 was cut, move it to *Scope › Later*.
- [ ] Backend roadmap (`../taskflow-backend/fullstack_learning_roadmap.md`): mark the "26 Nov – 9 Dec" row done with the frontend PR number and the test count.
- [ ] Push `feat/auth-refresh`, open one PR against `master`.

## Out of scope (spec › Scope, Known limitations)

Proactive refresh, multi-tab sync, `logout-all`, guest guard on `/login`, startup timeout, `AUTH_007` message on the login form itself, the refresh-during-logout race.
