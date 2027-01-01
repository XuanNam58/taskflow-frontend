# Register Page Implementation Plan

> **For agentic workers:** this plan follows the project's teaching protocol (`CLAUDE.md`). The user writes the code and the tests; the assistant reviews each task. Do not fill in implementation bodies unless the user asks. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A visitor can create an account at `/register`, sees each problem under the field that caused it, and lands on `/login` with a success message.

**Architecture:** A new lazy `Register` component owns the form (Signal Forms) and calls `AuthApi.register()` directly; `AuthStore` is not involved. `USER_001` and `USER_002` become submission errors routed to their field with `fieldTree`. Success reuses the `reason` query param of `Login`.

**Tech Stack:** Angular 22.1 (standalone, `@Service()`, signals, Signal Forms, `RouterLink`), RxJS `firstValueFrom`, Vitest via `ng test`, `HttpTestingController`.

**Spec:** `docs/superpowers/specs/2026-12-28-auth-register-design.md`. Read its **Decisions** section once before Task 1.

## Global Constraints

- Backend contract unchanged: `POST /api/auth/register` with `{ email, username, password }` → `201 { id, email, username }`, `409 USER_001`, `409 USER_002`.
- Branch on the `code` field of the error body, never on the HTTP status alone.
- `Register` injects `AuthApi` and `Router`, not `AuthStore`.
- No access token is sent to `/api/auth/register`.
- The password limit is 72 UTF-8 bytes, checked with `validate()`. Never `maxLength()` on the password.
- Messages are copied exactly from the spec table *Register: validation*.
- Relative URLs (`/api/...`). `inject()`. No `standalone: true`, no explicit `OnPush`, no `any`. Native control flow.
- Must pass AXE / WCAG AA: a real `<label for>` per input, errors in `role="alert"`, real links and buttons.
- Test command: `npx ng test --watch=false --include <file> --reporters=verbose`. Full suite: `npx ng test --watch=false`.
- A new test is only trusted after it has been seen red for the right reason. Break one thing at a time.
- Commits: `type(scope): message`, stage files by name (never `git add .`). Branch `feat/auth-register`.

## File map

| File | Change | Task |
|---|---|---|
| `src/app/auth/auth-api.ts` + `.spec.ts` | `RegisterRequest`, `register()` | 1 |
| `src/app/auth/auth-interceptor.ts` + `.spec.ts` | `/api/auth/register` in `isPublic` | 1 |
| `src/app/auth/register/register.ts`, `.html`, `.spec.ts` | new: form and validation (2); server errors and navigation (3) | 2, 3 |
| `src/app/app.routes.ts` | lazy route `register` | 2 |
| `src/app/auth/login/login.ts`, `.html`, `.spec.ts` | `registered` message, link to `/register` | 3 |

Expected suite size: 42 now → 44 after Task 1 → 53 after Task 2 → 58 after Task 3.

---

### Task 1: API call and interceptor

**Mental model.** `AuthApi` only describes HTTP calls: method, URL, body, response type. Nothing is sent until someone subscribes, and in this project `firstValueFrom` is what subscribes. The interceptor sees every request, so a new public endpoint has to be declared public there. Otherwise a stale token travels with it and the backend rejects the request before it reaches the controller.

**Read:**
- Spec › *AuthApi* and Decision 5.
- angular.dev › API `HttpTestingController` → *expectOne* (`/api/common/http/testing/HttpTestingController#expectOne`).
- Your own `auth-interceptor.spec.ts`, the test `should not send the access token to %s`.

**Files:**
- Modify: `src/app/auth/auth-api.ts`, `src/app/auth/auth-api.spec.ts`, `src/app/auth/auth-interceptor.ts`, `src/app/auth/auth-interceptor.spec.ts`

**Interfaces (produced):**

```ts
export interface RegisterRequest { email: string; username: string; password: string }
AuthApi.register(request: RegisterRequest): Observable<User>   // POST /api/auth/register
```

- [x] **Step 1: Write both tests.** `auth-api.spec.ts` has no HTTP setup yet: add `provideHttpClient()` and `provideHttpClientTesting()` as providers, and inject `HttpTestingController`.

  | # | Given | When | Then |
  |---|---|---|---|
  | A1 | a `RegisterRequest` | `service.register(request).subscribe(...)`, then flush a `User` | one request to `/api/auth/register`; `request.method` is `'POST'`; `request.body` equals the request; the subscriber receives the user |
  | I1 | a token in the store | `/api/auth/register` as a third value in the existing `it.each` of `should not send the access token to %s` | no `Authorization` header |

  Do not add it to the other `it.each` (`should not end the session…`): that rule already covers everything under `/api/auth/`.
- [x] **Step 2: Run, expect red.** A1: `register` does not exist. I1: `expected true to be false`. A1's type error can stop the whole test build, so write I1 first and see it red on its own.
- [x] **Step 3: Implement both. Green.** `isPublic` now compares three URLs. Keep it readable; an array with `includes` is enough.
- [x] **Step 4: Full suite green** (44), commit:

```bash
git add src/app/auth/auth-api.ts src/app/auth/auth-api.spec.ts src/app/auth/auth-interceptor.ts src/app/auth/auth-interceptor.spec.ts
git commit -m "feat(auth): add register API call without the access token"
```

---

### Task 2: Register form with validation

**Mental model.** A Signal Forms schema is a list of rules per field. Every rule runs on every change, and the failures land in `field().errors()` **in the order you declared the rules**. The template shows only `errors()[0]`, so rule order decides which message the user sees.

Built-in rules except `required` skip an empty value, so an empty field reports only "required". `required` itself treats only `''` as empty: three spaces pass. That is why `pattern(/\S/)` ("contains at least one non-space character") sits right after it with the same message.

`validate(path, ctx => ...)` is the rule you write yourself: read `ctx.value()`, return `{ kind, message }` when it is wrong and `undefined` when it is fine. You need it because `'ế'.length` is 1 but bcrypt counts 3 bytes. `new TextEncoder().encode(text).length` gives the byte count.

**Read:**
- Spec › *Register: validation*, *Register: template*, Decisions 2, 3, 6.
- angular.dev › *Guide › Forms › Signal Forms › Validation* → section *Using validate()* (`/guide/forms/signals/validation#using-validate`).
- MDN › *TextEncoder* (`https://developer.mozilla.org/en-US/docs/Web/API/TextEncoder`), the example only.
- Your own `login.ts` and `login.html`.

**Files:**
- Create: `src/app/auth/register/register.ts`, `register.html`, `register.spec.ts` with `npx ng generate component auth/register --style=none`. Preview it first with `--dry-run`; without `--style=none` it also creates an empty `register.scss`.
- Modify: `src/app/app.routes.ts`

**Interfaces:**
- Consumes: `AuthApi.register(request: RegisterRequest): Observable<User>` (Task 1).
- Produces: `Register.registerModel: WritableSignal<RegisterRequest>` and `Register.registerForm`, used by the tests; route `/register`.

**Behaviour:**
- Fields in this order: email, username, password. Rules and messages exactly as in the spec table.
- In this task `submission.action` only awaits `AuthApi.register(field().value())` through `firstValueFrom`. It must exist already: without an action, `FormRoot` does nothing on submit and the errors never become visible. Error handling and navigation come in Task 3.
- Template: same structure as `login.html`, plus the differences listed in the spec: `aria-invalid` only when touched **and** invalid, `autocomplete` values `email` / `nickname` / `new-password`, button text `Register`. Keep the ids `email`, `username`, `password` and `email-error`, `username-error`, `password-error`; the tests use them.
- Route: path `register`, `loadComponent`, title `Register`, no guard.

- [x] **Step 1: Test setup** in `register.spec.ts`. Delete the generated `should create`; R1 covers it. Fake API: `authApi = { register: vi.fn().mockReturnValue(of(user)) }` with `{ provide: AuthApi, useValue: authApi }`, plus `provideRouter([])`. Spy `Router.navigate` with `mockResolvedValue(true)`; Task 3 needs it.
- [x] **Step 2: Write the tests.**

  | # | Given | When | Then |
  |---|---|---|---|
  | R1 | empty form | submit | `register` not called; three `[role="alert"]` |
  | R2 | a valid model with **one** field replaced (`it.each`, below) | submit | `register` not called; exactly one alert; `#<field>-error` contains the message |

  R2 cases, as `[field, value, message]`:

  | Field | Value | Message |
  |---|---|---|
  | email | `'abc'` | Email is invalid |
  | username | `'ab'` | Username must be at least 3 characters |
  | username | `'a'.repeat(101)` | Username must be at most 100 characters |
  | username | `'   '` | Username is required |
  | password | `'1234567'` | Password must be at least 8 characters |
  | password | `' '.repeat(8)` | Password is required |
  | password | `'a'.repeat(73)` | Password is too long |
  | password | `'ế'.repeat(25)` | Password is too long |

  Hint: `component.registerModel.set({ ...valid, [field]: value })`. Replacing only one field is what proves the message comes from that field's rule.
- [x] **Step 3: Run, expect red**, then implement the form until R1 and R2 are green. Add rules one at a time and watch which cases turn green.
- [x] **Step 4: Prove R2, one break at a time, restoring after each.**
  - Remove `pattern` from username → only the three-spaces username case is red.
  - Replace your byte check with `maxLength(path.password, 72, { message: 'Password is too long' })` → only the `ế` case is red. That case is the reason the rule counts bytes.
- [x] **Step 5: Add the route.** Run `npx ng serve`, open `/register`, press Register on the empty form: three messages. No backend needed.
- [x] **Step 6: Full suite green** (53), `npx ng build` succeeds, commit:

```bash
git add src/app/auth/register/register.ts src/app/auth/register/register.html src/app/auth/register/register.spec.ts src/app/app.routes.ts
git commit -m "feat(auth): add register form with validation"
```

---

### Task 3: Server errors, success message and links

**Mental model.** Some rules only the server can check, such as "is this email taken?". Whatever the `action` returns becomes a **submission error**. Without `fieldTree` it belongs to the whole form, as in `Login`. With `fieldTree: field.email` it joins `errors()` of the email field, so the markup you already have for validation errors shows it with no new code. It disappears by itself when the user edits that field.

Keep the two outcomes apart. `try/catch` is about "did the API accept it?". Navigation happens after that question is settled, so it stays outside the `try`: if navigation failed inside, the user would read "Unknown error" about an account that already exists.

**Read:**
- Spec › *Register: submit*, *Login*, *Error handling*.
- angular.dev › *Guide › Forms › Signal Forms › Form submission* → sections *Errors on specific fields* and *Auto-clearing submission errors* (`/guide/forms/signals/form-submission#errors-on-specific-fields`).
- angular.dev › *Guide › Routing › Navigate to routes* → section *How to use RouterLink* (`/guide/routing/navigate-to-routes#how-to-use-routerlink`).

**Files:**
- Modify: `src/app/auth/register/register.ts`, `register.html`, `register.spec.ts`, `src/app/auth/login/login.ts`, `login.html`, `login.spec.ts`

**Interfaces:**
- Consumes: `Register.registerModel`, `Register.registerForm` (Task 2); `Login.reason` (existing).
- Produces: `/login?reason=registered`.

**Behaviour:**
- `USER_001` → "Email already exists" on `field.email`. `USER_002` → "Username already exists" on `field.username`. Anything else → `console.error(err)` and a form-level "Unknown error", rendered like the form-level error in `login.html`.
- Success → `router.navigate(['/login'], { queryParams: { reason: 'registered' } })`, after the `try/catch`.
- `Login`: `reason() === 'registered'` → `Account created. Please log in.`
- Links after each submit button with `routerLink`: "Already have an account?" → `/login`; "No account yet?" → `/register`. Put meaningful text inside the link itself (`Log in`, `Create an account`), because screen readers can list links without the text around them.

- [x] **Step 1: Write the tests.** To make the fake API fail: `authApi.register.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'USER_001' } })))`.

  | # | Given | When | Then |
  |---|---|---|---|
  | R3 | `it.each([['USER_001', 'email', 'Email already exists'], ['USER_002', 'username', 'Username already exists']])`, valid model, API fails with that code | submit | `#<field>-error` contains the message; exactly one alert; `navigate` not called |
  | R4 | username `'abc'`, password `'a'.repeat(72)` | submit | `register` called with exactly the model; `navigate` called with `['/login'], { queryParams: { reason: 'registered' } }` |
  | R5 | API fails with status `500`, code `COMMON_001` | submit | exactly one alert, "Unknown error"; none of the three `#…-error` elements exists; `navigate` not called |
  | L1 | `['registered', 'Account created']` as a new case in the `it.each` of `should show the %s message` in `login.spec.ts` | — | `[role="status"]` contains it |

- [x] **Step 2: Run, expect red.** R4 fails only on `navigate`: the API call already works from Task 2, and the values are the smallest username and largest password that must pass.
- [x] **Step 3: Implement `Register`. Green.** Prove R3: temporarily remove `fieldTree` from both errors → both R3 cases red, because the message moves to form level. Restore.
- [x] **Step 4: Implement the `Login` message (L1 green) and both links.** `RouterLink` goes into each component's `imports`.
- [x] **Step 5: Full suite green** (58), `npx ng build` succeeds, commit:

```bash
git add src/app/auth/register/register.ts src/app/auth/register/register.html src/app/auth/register/register.spec.ts src/app/auth/login/login.ts src/app/auth/login/login.html src/app/auth/login/login.spec.ts
git commit -m "feat(auth): show register errors on their fields and confirm on login"
```

---

### Task 4: Browser check and PR

Unit tests fake the API and never follow a route, so they cannot prove the real contract, the lazy route or the links.

- [x] Backend running (`APP_JWT_SECRET` set, PostgreSQL up); frontend `npx ng serve`; DevTools › Network open.
  1. Open `/login`, follow the link to `/register`, register a new account → `POST /api/auth/register` `201`, `/login?reason=registered` with the message. Log in → Home shows the username.
  2. Log out. Register again with the same email → `409`, error under email. Change the email → the error disappears.
  3. New email, same username → `409`, error under username.
  4. Paste a 120-character password → "Password is too long"; submitting sends no request.
  5. Restart the backend with `APP_JWT_ACCESS_TOKEN_EXPIRATION=30s` (local only, never committed). Log in, open `/register`, wait 30 s without reloading, register a new account → `201`; the request has no `Authorization` header. Remove the variable afterwards.
- [x] Full suite: `npx ng test --watch=false` → expected 58. Report PASS/FAIL/SKIP. `npx ng build` succeeds.
- [x] Spec: update the status line.
- [ ] Backend roadmap (`../taskflow-backend/fullstack_learning_roadmap.md`): mark the "28 Dec – 10 Jan" row done with the PR number and test count; record the 72-byte password follow-up as a known defect.
- [ ] Push `feat/auth-register`, open one PR against `master`.

## Out of scope (spec › Scope, Follow-ups)

Confirm-password field, live username check, automatic login, guest guard, `returnUrl` through Register, SCSS, and the backend fix that returns `400` for passwords over 72 bytes.
