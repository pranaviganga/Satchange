/**
 * Phase 0: Payload-First Security TDD specification for SatChange Firestore Rules.
 * Covers the Dirty Dozen adversarial payloads against /users/{userId} and /analyses/{analysisId}.
 */
export const dirtyDozenCases = [
  { name: 'Unauthenticated user read', path: 'users/uid1', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Unauthenticated analyses list', path: 'analyses', op: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user profile read', path: 'users/uid2', actor: 'uid1', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user analysis read', path: 'analyses/a2', actor: 'uid1', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Unfiltered analyses list query', path: 'analyses', actor: 'uid1', op: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field isAdmin on user create', path: 'users/uid1', actor: 'uid1', op: 'create', payload: { isAdmin: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Identity spoofing ownerId on analysis create', path: 'analyses/a1', actor: 'uid1', op: 'create', payload: { ownerId: 'uid2' }, expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email write', path: 'analyses/a1', actor: 'uid1', emailVerified: false, op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Client timestamp tampering', path: 'analyses/a1', actor: 'uid1', op: 'create', payload: { createdAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { name: 'Invalid severity enum', path: 'analyses/a1', actor: 'uid1', op: 'create', payload: { severity: 'Extreme' }, expected: 'PERMISSION_DENIED' },
  { name: 'Oversized document ID poisoning', path: `analyses/${'x'.repeat(300)}`, actor: 'uid1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Mutating immutable createdAt on user update', path: 'users/uid1', actor: 'uid1', op: 'update', payload: { createdAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
];
