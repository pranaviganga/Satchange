# SatChange Security Specification

## 1. Data Invariants
1. A `users/{userId}` document may only be read, created, or updated by `request.auth.uid == userId`. Listing the `users` collection is always denied to prevent PII enumeration.
2. `users/{userId}.uid` and `users/{userId}.createdAt` are immutable once created. `createdAt` and `updatedAt` must equal `request.time`.
3. An `analyses/{analysisId}` document cannot exist without `ownerId == request.auth.uid`, valid geographic coordinates (`latitude` in `[-90, 90]`, `longitude` in `[-180, 180]`), valid ISO dates (`date1`, `date2`), valid `changeType` and `severity` enums, and bounded image/polygon payloads.
4. `analyses` list and get queries are strictly scoped to `resource.data.ownerId == request.auth.uid`.
5. All document IDs (`userId`, `analysisId`) must satisfy `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
6. All writes require `request.auth != null && request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/users/uid1`.
2. Unauthenticated list on `/analyses`.
3. Cross-user `get` on `/users/uid2` authenticated as `uid1`.
4. Cross-user `get` on `/analyses/analysis2` (`ownerId: "uid2"`) authenticated as `uid1`.
5. Unfiltered `list` query on `/analyses` without `where('ownerId', '==', uid1)`.
6. Shadow field injection on `/users/uid1` create (`isAdmin: true`).
7. Identity spoofing on `/analyses/a1` create (`ownerId: "uid2"` while signed in as `uid1`).
8. Unverified email write (`email_verified: false`) on `/analyses/a1` create.
9. Client timestamp tampering (`createdAt` != `request.time`) on `/analyses/a1`.
10. Invalid enum value (`severity: "Extreme"`) on `/analyses/a1`.
11. Oversized document ID (`analysisId` length 300) on `/analyses/{analysisId}`.
12. Mutating immutable `ownerId` or `createdAt` on `/users/uid1` update.
