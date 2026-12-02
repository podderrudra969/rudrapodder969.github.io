# Security Specification — Rudra Studio Auth, Profiles, Customer Reviews & Orders

## Data Invariants
1. User public profiles (`/users/{userId}`) never store email PII; emails are isolated in `/users/{userId}/private/info`.
2. Customer reviews (`/reviews/{reviewId}`) never store email PII; each review stores `id`, `authorUid`, `customerName`, `quote`, `projectType`, `rating`, `isPublished`, `createdAt`, and `updatedAt`.
3. Customer orders (`/orders/{orderId}`) contain customer contact email and project briefs, so reads (`get`, `list`) are strictly restricted to the order owner (`ownerUid == request.auth.uid`) or verified studio admins (`sungjinhu1977@gmail.com`, `podderrudra969@gmail.com`).
4. Every document ID must match `^[a-zA-Z0-9_\-]+$` and stay within 128 chars.
5. Users can only create and update their own `/users/{uid}` and `/users/{uid}/private/info` records; non-admin consumers are strictly restricted to `studioRole == 'Client'`, `uid` and `createdAt` are immutable after creation, and timestamps must equal `request.time`.
6. Authenticated writes require `request.auth != null` with either `request.auth.token.email_verified == true` or `request.auth.token.firebase.sign_in_provider == 'google.com'`; admin privileges strictly require `request.auth.token.email_verified == true`.
7. Order creation enforces `ownerUid == request.auth.uid`, initial `status == 'Queued'`, bounded arrays (`<= 12` attachments), valid bounded strings, and `createdAt == request.time && updatedAt == request.time`. Only verified studio admins can mutate `status`; order owners may update `emailDispatchStatus`, `dispatchNote`, `attachmentUrls`, and `updatedAt` while keeping `status`, `orderId`, `ownerUid`, and `createdAt` immutable.
8. Public read/list queries on `/reviews` are constrained by `resource.data.isPublished == true`; `/orders` list queries enforce `isBootstrappedAdmin()` or `resource.data.ownerUid == request.auth.uid` (no blanket reads, no `get()`/`exists()` inside `allow list`).
9. Guest order intake (`/order_intakes/{orderId}`) is strictly write-only on `create` (`ownerUid == 'guest'`, `status == 'Queued'`, validated schema and server timestamps) and allows `get`, `list`, `update`, and `delete` solely to verified studio admins (`isAdmin()` / `isBootstrappedAdmin()`), preventing any public or cross-customer read.
10. Persistent order counters (`/stats/orders`) store zero PII and only allow monotonic non-decreasing increments (`totalOrders` +1 per submitted order; `completedOrders` incrementable only by verified admins), and can never be deleted when completed order details are purged.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated write or read to `/users/{uid}`, `/reviews/{reviewId}`, or `/orders/{orderId}`.
2. Anonymous/unverified non-Google token or unverified admin-email spoof attempting privileged access on `/users/{uid}`, `/reviews/{reviewId}`, or `/orders/{orderId}`.
3. Spoofed `uid`, `authorUid`, or `ownerUid` differing from `request.auth.uid`.
4. Shadow field injection (`isAdmin: true`, `verified: true`, or extra keys) on `/users/{uid}`, `/reviews/{reviewId}`, or `/orders/{orderId}` create/update.
5. Client-forged `createdAt` / `updatedAt` timestamp not equal to `request.time`.
6. Cross-user read of `/users/{otherUid}/private/info` or `/orders/{otherUsersOrderId}` (PII isolation check).
7. Unbounded `displayName` (> 60 chars), `quote` (> 600 chars), `instructions` (> 4000 chars), or attachment arrays (> 12 entries).
8. Invalid `studioRole`, `projectType`, `status`, `emailDispatchStatus`, or out-of-range `rating` outside the explicit allowlist.
9. Blanket `list` query scraping `/users` without `uid == request.auth.uid`, listing unpublished reviews (`isPublished == false`), or listing another user's `/orders`.
10. Non-admin customer attempting to create an order pre-marked `Completed` or update `status` on an existing order.
11. Oversized document ID (> 128 chars) or path-injection characters (`../`).
12. Non-owner, non-admin attempting to edit or delete another customer's review or order.
