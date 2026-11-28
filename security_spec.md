# Security Specification — Rudra Studio Auth & Profiles

## Data Invariants
1. User public profiles (`/users/{userId}`) never store email PII; emails are isolated in `/users/{userId}/private/info`.
2. Every document ID must match `^[a-zA-Z0-9_\-]+$` and stay within 128 chars.
3. Users can only create and update their own `/users/{uid}` and `/users/{uid}/private/info` records; `uid` and `createdAt` are immutable after creation, and timestamps must equal `request.time`.
4. All writes require verified Firebase Authentication (`request.auth != null && request.auth.token.email_verified == true`).

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/{uid}`.
2. Unverified email token writing `/users/{uid}`.
3. Spoofed `uid` field in `/users/{uid}` differing from `request.auth.uid`.
4. Shadow field injection (`isAdmin: true` or `role: "admin"`) on `/users/{uid}` create/update.
5. Client-forged `createdAt` / `updatedAt` timestamp not equal to `request.time`.
6. Cross-user read of `/users/{otherUid}/private/info` (PII isolation check).
7. Unbounded `displayName` (> 60 chars) or `photoURL` (> 500 chars) write.
8. Invalid `studioRole` outside the explicit allowlist.
9. Blanket `list` query scraping `/users` without `uid == request.auth.uid`.
10. Overwriting immutable `createdAt` or `uid` during an update.
11. Oversized document ID (> 128 chars) or path-injection characters.
12. Non-owner attempting to delete `/users/{uid}`.
