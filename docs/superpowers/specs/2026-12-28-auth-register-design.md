# Register page

- Date: 2026-12-28
- Status: implemented 2027-01-01; 58 tests; browser check passed
- Repository: `taskflow-frontend` (the backend password limit is a separate PR, see Follow-ups)
- Builds on: `2026-11-26-auth-refresh-design.md`
- Roadmap target: merged by 10 Jan 2027

## Goal

A visitor can create an account at `/register`, sees each problem under the field that caused it, and lands on
`/login` with a success message. Required by the Phase 2 exit criteria.

## Before this slice

- `Login` is the only form. It uses Signal Forms with `submission.action` and shows server errors at form level.
- `Login` maps the `reason` query param (`expired`, `disabled`) to a `role="status"` message.
- `authInterceptor` sends no access token to `/api/auth/login` and `/api/auth/refresh` (`isPublic`).
- 42 tests.

Backend contract, `POST /api/auth/register` with `{ email, username, password }`:

| Response | Meaning |
|---|---|
| `201 { id, email, username }` | account created; no token, no cookie |
| `409 USER_001` | email already exists |
| `409 USER_002` | username already exists; checked after the email, so only one of the two is ever returned |
| `400 COMMON_002` | a validation rule failed |
| `500 COMMON_001` | anything unexpected, including a password over 72 bytes |

Backend rules: email `@NotBlank @Email`; username `@NotBlank`, 3–100; password `@NotBlank`, 8–100.

## Scope

| In this slice | Later |
|---|---|
| `Register` component, route `/register`, client validation | Confirm-password field, strength meter |
| `USER_001` and `USER_002` under their fields | Live "is this username taken" check |
| Success message on `/login`, links between the two pages | Automatic login after registering |
| No access token sent to `/api/auth/register` | Guest guard on `/login` and `/register` |
| | Carrying `returnUrl` from Login through Register |
| | SCSS and layout (slice of 11–17 Jan) |

## Decisions

1. **`Register` calls `AuthApi` directly, not `AuthStore`.** Registering does not change the authentication state,
   so a store method would only pass the call through.
2. **The password limit is 72 UTF-8 bytes, not 100 characters.** bcrypt accepts at most 72 bytes. Checked with
   `BCryptPasswordEncoder` 6.5.0, the version the backend uses: 72 × `a` passes; 73 × `a` and 25 × `ế` (75 bytes)
   throw `IllegalArgumentException`, which the catch-all handler would turn into `500 COMMON_001`.
3. **The password limit uses `validate()`, not `maxLength()`.** `maxLength()` counts characters, not bytes. It also
   sets the native `maxlength` attribute, so the browser would silently shorten a long pasted password.
4. **Success is reported with `/login?reason=registered`.** This reuses the `reason` mechanism. Rejected: router
   navigation state, a second channel for the same kind of message. Accepted: the message stays after a reload.
5. **`/api/auth/register` joins `isPublic` in the interceptor.** The backend rejects an expired Bearer token even on
   public endpoints; this is the bug the previous slice's browser check found on `/refresh`.
6. **Blank values need their own rule.** `required()` accepts `"   "`, `@NotBlank` does not. The value is rejected,
   not trimmed, so the user always submits exactly what they see.

## Units

| File | Change |
|---|---|
| `src/app/auth/auth-api.ts` | add `RegisterRequest` and `register()` |
| `src/app/auth/register/register.ts`, `register.html` (new) | form and UI |
| `src/app/app.routes.ts` | lazy route `register`, title `Register`, no guard |
| `src/app/auth/login/login.ts`, `login.html` | `registered` message; link to `/register` |
| `src/app/auth/auth-interceptor.ts` | `/api/auth/register` in `isPublic` |

### AuthApi

```ts
interface RegisterRequest { email: string; username: string; password: string }
register(request: RegisterRequest): Observable<User>   // POST /api/auth/register
```

The response has the same fields as `User`, so no new response type.

### Register: validation

Rules are declared in this order, because the template shows only `errors()[0]`:

| Field | Rule | Message |
|---|---|---|
| email | `required` | Email is required |
| | `email` | Email is invalid |
| username | `required`, `pattern(/\S/)` | Username is required |
| | `minLength(3)` | Username must be at least 3 characters |
| | `maxLength(100)` | Username must be at most 100 characters |
| password | `required`, `pattern(/\S/)` | Password is required |
| | `minLength(8)` | Password must be at least 8 characters |
| | `validate`: more than 72 bytes from `TextEncoder` | Password is too long |

### Register: submit

```
action:
  call AuthApi.register(value)
    USER_001 → error "Email already exists" with fieldTree = email
    USER_002 → error "Username already exists" with fieldTree = username
    other    → console.error, form-level error "Unknown error"
  on success → router.navigate(['/login'], { queryParams: { reason: 'registered' } })
```

- Only the API call is inside `try`. If navigation failed inside it, the user would see an error for an account that
  already exists.
- The code is read from the `code` field of the error body, never from the HTTP status: both conflicts are 409.
- Signal Forms clears a submission error when the user edits that field. No code is needed for it.

### Register: template

Same structure as `login.html`: `<label for>`, input with `[formField]`, then the error in
`<p id="<field>-error" role="alert">` when the field is touched and invalid. Differences:

- `aria-invalid` is true only when the field is touched **and** invalid, so an untouched form is not announced as
  wrong. `Login` keeps its current behaviour until the styling slice, which includes the AXE checks.
- `autocomplete`: `email`, `nickname`, `new-password`. The username field is not `username`: `Login` identifies the
  user by email, so a password manager should not save the display name as the login.
- The submit button reads `Register` and is disabled while submitting.
- After the submit button: "Already have an account?" and a `routerLink` to `/login`.

### Login

- `reason === 'registered'` → "Account created. Please log in."
- After the submit button: "No account yet?" and a `routerLink` to `/register`.

## Error handling

| Case | Result |
|---|---|
| Empty form submitted | three field errors, no request |
| Email already taken | "Email already exists" under email; values kept |
| Username already taken | "Username already exists" under username; values kept |
| Email and username both taken | email error first; the username error after the email is fixed |
| Two people register the same email at the same moment | the database constraint gives `500`; "Unknown error" |
| `COMMON_002`, `500` or network failure | "Unknown error" at form level; values kept |
| Double click on Register | one request; Signal Forms ignores a submit while one is running |
| Register with an expired access token in memory | no token is sent; the request works |

## Known limitations

- A logged-in user can open `/register` and create another account; the current session is not changed.
- `reason` can be typed into the URL by hand. It only selects a fixed message, never displays its own text.

## Tests

16 new tests (counting `it.each` cases); suite from 42 to 58.

`Register` (fake `AuthApi` with `register: vi.fn()`, spy on `Router.navigate`):
- R1. Empty form → `register` not called; three alerts.
- R2. Invalid values (`it.each`, 8 cases; the other fields are valid) → `register` not called; the expected message is
  under the expected field: email `abc`; username `ab`, 101 × `a`, three spaces; password 7 characters, eight
  spaces, 73 × `a`, 25 × `ế`.
- R3. `USER_001` and `USER_002` (`it.each`, 2 cases) → message under the matching field, the only alert on the page;
  no navigation.
- R4. Success with boundary values (3-character username, 72 × `a` password) → `register` called with exactly those
  values; `navigate(['/login'], { queryParams: { reason: 'registered' } })`.
- R5. `500` → one form-level alert "Unknown error"; no navigation.

Others:
- A1. `AuthApi.register` → `POST /api/auth/register` with the request as body (`HttpTestingController`).
- L1. `Login` with `reason=registered` → the message (new case in the existing `it.each`).
- I1. Interceptor → no `Authorization` header for `/api/auth/register` (new case in the existing `it.each`).

Browser check against the real backend, because the unit tests fake the API and the router:
1. `/login` → link → `/register`; register a new account → `/login` with the success message; log in → Home.
2. Register again with the same email → error under email; edit the email → the error disappears.
3. New email, same username → error under username.
4. Paste a 120-character password → "Password is too long", no request sent.
5. While logged in, let the access token expire (short lifetime in local backend config, not committed), then
   register from a `/register` page that was already open → `201`, no `Authorization` header on the request.

## Order of work

1. `AuthApi.register` and the interceptor. Tests A1, I1.
2. `Register` form with validation, and the route. Tests R1, R2.
3. Submit: success, field errors, form error; the `Login` message; links both ways. Tests R3–R5, L1.
4. Browser check, full suite, build, PR.

## Follow-ups outside this slice

- Backend PR: reject passwords over 72 UTF-8 bytes with `400 COMMON_002` instead of `500`. `@Size(max = 72)` alone
  is not enough, because it counts characters.
