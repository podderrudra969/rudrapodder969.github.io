# Security Specification — Rudra Studio Auth, Profiles & Customer Reviews

## Data Invariants
1. User public profiles (`/users/{userId}`) never store email PII; emails are isolated in `/users/{userId}/private/info`.
2. Customer reviews (`/reviews/{reviewId}`) never store email PII; each review stores `id`, `authorUid`, `customerName`, `quote`, `projectType`, `rating`, `isPublished`, `createdAt`, and `updatedAt`.
3. Every document ID must match `^[a-zA-Z0-9_\-]+$` and stay within 128 chars.
4. Users can only create and update their own `/users/{uid}` and `/users/{uid}/private/info` records; non-admin consumers are strictly restricted to `studioRole == 'Client'`, `uid` and `createdAt` are immutable after creation, and timestamps must equal `request.time`.
5. Authenticated writes require `request.auth != null` with either `request.auth.token.email_verified == true` or `request.auth.token.firebase.sign_in_provider == 'google.com'`; admin privileges strictly require `request.auth.token.email_verified == true`. Review creation enforces `authorUid == request.auth.uid`, `isPublished == true`, valid bounded fields, and `createdAt == request.time && updatedAt == request.time`.
6. Public read/list queries on `/reviews` are constrained by `resource.data.isPublished == true` (no blanket reads).

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated write to `/users/{uid}` or `/reviews/{reviewId}`.
2. Anonymous/unverified non-Google token or unverified admin-email spoof attempting privileged access on `/users/{uid}` or `/reviews/{reviewId}`.
3. Spoofed `uid` or `authorUid` differing from `request.auth.uid`.
4. Shadow field injection (`isAdmin: true`, `verified: true`, or `email: "x@y.com"`) on `/users/{uid}` or `/reviews/{reviewId}` create/update.
5. Client-forged `createdAt` / `updatedAt` timestamp not equal to `request.time`.
6. Cross-user read of `/users/{otherUid}/private/info` (PII isolation check).
7. Unbounded `displayName` (> 60 chars), `customerName` (> 60 chars), `quote` (> 600 chars), or `photoURL` (> 500 chars) write.
8. Invalid `studioRole`, `projectType`, or out-of-range `rating` (e.g., `0`, `6`, `"five"`) outside the explicit allowlist.
9. Blanket `list` query scraping `/users` without `uid == request.auth.uid`, or listing unpublished reviews (`isPublished == false`).
10. Overwriting immutable `createdAt`, `uid`, or `authorUid` during an update.
11. Oversized document ID (> 128 chars) or path-injection characters (`../`).
12. Non-owner, non-admin attempting to edit or delete another customer's review in `/reviews/{reviewId}`.
