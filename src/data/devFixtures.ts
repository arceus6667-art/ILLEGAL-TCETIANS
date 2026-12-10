import type { AccessRequestRecord } from '../types/models';

/**
 * Note: Per Phase 3/4 rules, Smash Coins fixtures are permitted ONLY in the
 * isolated Firebase Emulator Suite (via `grantEmulatorCoinFixture`).
 * This file retains only non-financial access-request preview fixtures for dev UI checks.
 */
export function getDevFixtureAccessRequests(userId: string): AccessRequestRecord[] {
  if (!import.meta.env.DEV) return [];
  const now = Date.now();
  return [
    {
      requestId: 'DEV-REQ-01',
      userId,
      fullName: 'Aarav Kulkarni (Fixture)',
      email: 'aarav.fe.demo@tcetmumbai.in',
      branch: 'Information Technology',
      semester: 'Sem 1',
      division: 'FE-C',
      admissionRef: 'CAP2026-4410',
      reason: 'Admitted in CAP Round 3; verifying FE enrollment.',
      status: 'pending',
      reviewNote: '',
      createdAtMs: now - 1000 * 60 * 140,
      updatedAtMs: now - 1000 * 60 * 140,
    },
  ];
}
