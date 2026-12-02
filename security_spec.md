# Firestore Security Specification

## Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`alerts`, `investigations`, `cacheSnapshots`, `detectorConfigs`) requires an authenticated user with a verified email (`request.auth.token.email_verified == true`) whose UID matches `userId`.
2. Subcollection writes (`create`, `update`) enforce the Master Gate by verifying the parent `/users/{userId}` profile document exists and belongs to `request.auth.uid`.
3. All path IDs (`userId`, `alertId`, `investigationId`, `snapshotId`, `configId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. All strings enforce explicit `.size()` bounds, arrays enforce `.size()` bounds and first-element type checks, and timestamps enforce `request.time`.
5. `createdAt` and `userId` are immutable on update. `investigations` only permit toggling `feedbackApplied` via explicit action-gated update.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write to `/users/u1/alerts/a1` -> `PERMISSION_DENIED`.
2. Authenticated unverified email (`email_verified: false`) writing `/users/u1/alerts/a1` -> `PERMISSION_DENIED`.
3. Cross-user write (`auth.uid = 'u2'` writing `/users/u1/investigations/i1`) -> `PERMISSION_DENIED`.
4. Identity spoofing (`auth.uid = 'u1'` writing `userId: 'u2'` in payload) -> `PERMISSION_DENIED`.
5. Orphaned subcollection write without parent `/users/{userId}` document -> `PERMISSION_DENIED`.
6. Ghost/shadow field injection (`isAdmin: true`) on create -> `PERMISSION_DENIED`.
7. Oversized path variable (>128 chars or invalid chars `../`) -> `PERMISSION_DENIED`.
8. Oversized string field (`reason` > 500 chars or `executiveSummary` > 2000 chars) -> `PERMISSION_DENIED`.
9. Unbounded array (`activatedAgents` > 4 items or non-string element) -> `PERMISSION_DENIED`.
10. Client-forged `createdAt` timestamp not equal to `request.time` -> `PERMISSION_DENIED`.
11. Mutating immutable `userId` or `riskScore` on investigation update -> `PERMISSION_DENIED`.
12. Unscoped collection list query without matching `resource.data.userId == request.auth.uid` -> `PERMISSION_DENIED`.
