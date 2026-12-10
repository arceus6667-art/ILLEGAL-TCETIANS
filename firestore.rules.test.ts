/**
 * Phase 2 Security & Access Control Test Cases for TCET Desk.
 */

export interface SecurityCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
  payload?: Record<string, unknown>;
}

export const PHASE2_SECURITY_CASES: SecurityCase[] = [
  {
    id: 1,
    name: 'Ineligible non-Gmail account blocked from submitting access request',
    collection: 'accessRequests/REQ-BAD',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { email: 'student@yahoo.com', branch: 'Computer Engineering', semester: 'Sem 1', division: 'FE-A' },
  },
  {
    id: 2,
    name: 'Non-allowlisted Gmail blocked from self-approving studentApprovals',
    collection: 'studentApprovals/studentA',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'studentA', role: 'student', status: 'approved', approvalSource: 'allowlist' },
  },
  {
    id: 3,
    name: 'Suspended student blocked immediately from creating orders',
    collection: 'orders/ORD-SUSPENDED',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Suspended student blocked from escaping suspension via update',
    collection: 'studentApprovals/studentA',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'approved' },
  },
  {
    id: 5,
    name: 'Student A cannot read Student B private profile',
    collection: 'users/studentB/private/profile',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Student A cannot read Student B order or scrape orders list',
    collection: 'orders/ORD-STUDENT-B',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'HTTP social URL rejected in private profile',
    collection: 'users/studentA/private/profile',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { socialLinks: { linkedin: 'http://www.linkedin.com/in/studenta', instagram: '', facebook: '', reddit: '' } },
  },
  {
    id: 8,
    name: 'Spoofed hostname social URL rejected in private profile',
    collection: 'users/studentA/private/profile',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { socialLinks: { linkedin: 'https://linkedin.com.evil.com/in/studenta', instagram: '', facebook: '', reddit: '' } },
  },
  {
    id: 9,
    name: 'Student blocked from listing or modifying enrollmentAllowlist',
    collection: 'enrollmentAllowlist',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Student blocked from self-inflating Smash Coins',
    collection: 'users/studentA',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { smashCoins: 5000 },
  },
  {
    id: 11,
    name: 'Unverified admin email spoof blocked',
    collection: 'studentApprovals',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Approved student allowed to save validated private profile and Midnight theme',
    collection: 'users/studentA/private/profile',
    operation: 'update',
    expected: 'ALLOWED',
    payload: {
      displayName: 'Riya FE',
      theme: 'midnight',
      socialLinks: {
        linkedin: 'https://www.linkedin.com/in/riya-fe',
        instagram: 'https://instagram.com/riya.fe',
        facebook: '',
        reddit: 'https://www.reddit.com/user/riyafe',
      },
    },
  },
];
