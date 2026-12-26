# AdvocateDesk Firebase Auth custom-claim tooling

Isolated server-side Node.js tooling for the Supabase Third-Party Auth
prerequisite: only the three equal approved AdvocateDesk workspace owners
receive the Firebase custom claim `role: "authenticated"`, which Supabase maps
to the Postgres `authenticated` role used by the applied RLS policies.

This folder is not an npm workspace. `firebase-admin` is installed/pinned only
here and is never imported by the renderer, Electron, backend, shared package,
or Vite bundle. Admin SDK credentials are never placed in this folder,
`frontend/.env`, `VITE_*` variables, or repository files.

## Prerequisites

- Firebase project ID must be exactly `advocate-invoice-system-42628`.
- Trusted server-side credentials via Google Application Default Credentials
  (ADC) or a temporary service-account key file outside the repository:
  - `firebaseauth.users.get`, `firebaseauth.users.list`,
    `firebaseauth.users.update` (for example `roles/firebaseauth.admin`).
  - For creating verification custom tokens, a service-account credential with
    private key (via `GOOGLE_APPLICATION_CREDENTIALS=/path/outside/repo.json`)
    is recommended; this enables `createCustomToken` and allows real Firebase
    ID token exchange without asking for or logging user passwords.
- Approved owner UIDs are hard-coded in `lib/firebase-admin.mjs`:
  - Mazid — `gptNCK1qxdV9JipddeZZJJvcdig2`
  - Noor Mohammad — `xUW7KqTF0BTTs0PgNqyN2kyRASK2`
  - Samrin Saniyal — `Tw9AouwntYdHqzwe2Ds0zDf9dO92`

Never paste or commit a private key, access token, or ID token. Set
`GOOGLE_APPLICATION_CREDENTIALS` to a path outside the repository when using a
temporary service account key, and remove it after verification.

## Install

```bash
npm --prefix scripts/firebase-claims install
```

## Assign claims to existing users

```bash
# Read-only dry-run (default) — verifies UIDs and shows planned changes
npm run firebase:claims -- --project advocate-invoice-system-42628

# Apply: sets/merges role="authenticated" on the three approved owners only
npm run firebase:claims -- --project advocate-invoice-system-42628 --apply
```

What it does and refuses to do:

- Uses the Firebase Admin SDK (`firebase-admin`) only in this trusted
  server-side script with ADC.
- Requires exact project ID `advocate-invoice-system-42628`.
- Fetches all three approved owner UIDs and requires them to exist and be enabled.
- Merges `role: "authenticated"` into existing custom claims and preserves all
  other existing claims. It does not change UIDs, passwords, email addresses,
  disabled state, sign-in providers, or workspace membership documents.
- Refuses to run if any non-approved Firebase user currently has a `role`
  custom claim, so only the approved owners can receive the required role.
- Verifies after `--apply` that all three approved owners have the claim and no
  non-approved user has a `role` claim.
- Prints only safe metadata (labels, UIDs, role values, claim key names,
  booleans); it never prints emails, tokens, keys, or credentials.

If Firebase Auth returns `USER_PROJECT_DENIED` even though the IAM permissions
above are present, ADC's `quota_project_id` still points at a deleted legacy
project. Point ADC's quota project at `advocate-invoice-system-42628`:

```bash
gcloud auth application-default set-quota-project advocate-invoice-system-42628
# or prefix one command without modifying ADC:
GOOGLE_CLOUD_QUOTA_PROJECT=advocate-invoice-system-42628 npm run firebase:claims -- --project advocate-invoice-system-42628
```

Existing signed-in owners do not need account recreation. Ask them to refresh
the app or sign out/in; the frontend already forces one `getIdToken(true)`
refresh when a cached token lacks `role: "authenticated"`.

## Verify the resulting Firebase ID token claims

```bash
npm run firebase:verify-token -- --project advocate-invoice-system-42628
```

The verification script:

1. Uses Admin SDK to verify all three approved owners have the custom claim.
2. Mints a short-lived custom token for each approved UID and exchanges it
   through Firebase Identity Toolkit using the public Firebase Web API key
   (`VITE_FIREBASE_API_KEY` from `frontend/.env` or `FIREBASE_API_KEY`).
3. Verifies the resulting real Firebase ID token signature, issuer, audience,
   subject and expiry with Admin SDK.
4. Prints only safe metadata (UID, `role`, subject/issuer/audience match
   booleans, custom claim key names, sign-in provider, expiry seconds).

The complete ID token, custom token, refresh token and API key are never
logged or written to disk. Token minting via `createCustomToken` requires a
service-account credential with signing capability; if the current ADC
principal is an `authorized_user` without that capability, set
`GOOGLE_APPLICATION_CREDENTIALS` to a temporary server-side service account
key outside the repo for this verification step.

## Verify live Supabase PostgREST and Storage access (read-only)

```bash
npm run firebase:verify-supabase -- --project advocate-invoice-system-42628 \
  --supabase-url https://<project-ref>.supabase.co \
  [--non-member-uid <existing non-owner Firebase UID>]
```

- Reads the publishable key from `SUPABASE_PUBLISHABLE_KEY` or
  `frontend/.env` (`VITE_SUPABASE_PUBLISHABLE_KEY`); rejects secret-shaped
  keys. Never pass a service-role/secret key to this script.
- Uses the same safe Firebase ID token exchange as the token verifier.
- Checks **PostgREST and Storage separately**:
  - PostgREST: read-only `GET /rest/v1/workspace_members` (seeded owner rows)
    and `POST /rest/v1/rpc/cloud_check_access`.
  - Storage: read-only `POST /storage/v1/object/list/invoice-pdfs` listing,
    treated as a zero-leak check because a private empty bucket legitimately
    returns HTTP `200 []`; and `POST /storage/v1/object/upload/sign/...` to
    verify the Storage `INSERT` RLS authorization path without uploading bytes
    or creating any object.
- Principals: anonymous (publishable key only), all three approved owners, and
  optionally a non-member Firebase user (must have no `role` claim; its ID
  token is minted only for this denial test).
- Displays only HTTP statuses, row/entry counts, booleans and sanitized error
  snippets. It never prints tokens, keys, emails, object paths, or business
  data, and never modifies schema, data, Storage objects, or policies.

## Tests

Offline unit tests (no credentials, network, or writes):

```bash
npm run test:claims
```

## Future users and removal

- Do not assign claims from client code or automatically on public sign-up.
- Keep the approved owner/member UIDs synchronized across
  `lib/firebase-admin.mjs`, Supabase `workspace_members`, and the owner
  allowlists in `supabase/migrations/`.
- For an explicitly approved future member, add their UID to the server-side
  allowlist, add their active `workspace_members` row and migration allowlist,
  then run the dry-run and `--apply` (and verify the token).
- For automated provisioning, use a trusted server-side Firebase Admin SDK
  Cloud Function or blocking auth function that validates an authoritative
  server-side allowlist/workspace membership before setting the custom claim.
- On removal, deactivate/remove their Supabase workspace membership and remove
  the `role` claim server-side via Admin SDK so they cannot obtain an
  authenticated Supabase session.
