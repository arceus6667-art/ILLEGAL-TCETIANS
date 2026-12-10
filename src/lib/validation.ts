import type { SocialLinks, SocialPlatform, ThemePreference } from '../types/models';

export const ALLOWED_SOCIAL_HOSTNAMES: Record<SocialPlatform, readonly string[]> = {
  linkedin: ['linkedin.com', 'www.linkedin.com'],
  instagram: ['instagram.com', 'www.instagram.com'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com'],
  reddit: ['reddit.com', 'www.reddit.com', 'old.reddit.com'],
};

export const SOCIAL_PLATFORM_LABELS: Record<SocialPlatform, string> = {
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  facebook: 'Facebook',
  reddit: 'Reddit',
};

export const SOCIAL_PLATFORM_PLACEHOLDERS: Record<SocialPlatform, string> = {
  linkedin: 'https://www.linkedin.com/in/your-handle',
  instagram: 'https://www.instagram.com/your-handle',
  facebook: 'https://www.facebook.com/your-profile',
  reddit: 'https://www.reddit.com/user/your-handle',
};

export const MAX_SOCIAL_URL_LENGTH = 200;

export const VALID_THEMES: readonly ThemePreference[] = [
  'light',
  'dark',
  'midnight',
  'system',
] as const;

export const VALID_SEMESTERS = ['Sem 1', 'Sem 2'] as const;

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

/**
 * Accepts only verified TCET @tcetmumbai.in accounts for student enrollment.
 */
export function isVerifiedStudentEmail(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined,
): boolean {
  if (!emailVerified) return false;
  const normalized = normalizeEmail(email);
  return /^[a-z0-9._%+-]+@tcetmumbai\.in$/.test(normalized);
}

export function isValidThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === 'string' &&
    (VALID_THEMES as readonly string[]).includes(value)
  );
}

export interface UrlValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

/**
 * Validates an optional social profile URL:
 * - Empty string is allowed
 * - Must use https: protocol (blocks http:, javascript:, data:, etc.)
 * - Must not embed username/password credentials
 * - Hostname must strictly match the platform's allowlist
 * - Must include a non-empty path (not just bare root domain)
 */
export function validateSocialUrl(
  platform: SocialPlatform,
  rawValue: string,
): UrlValidationResult {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  if (trimmed.length > MAX_SOCIAL_URL_LENGTH) {
    return {
      valid: false,
      normalized: trimmed,
      error: `${SOCIAL_PLATFORM_LABELS[platform]} URL must be ${MAX_SOCIAL_URL_LENGTH} characters or fewer.`,
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error: `${SOCIAL_PLATFORM_LABELS[platform]} URL cannot contain spaces.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalized: trimmed,
      error: `Enter a full HTTPS ${SOCIAL_PLATFORM_LABELS[platform]} link (e.g., ${SOCIAL_PLATFORM_PLACEHOLDERS[platform]}).`,
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: trimmed,
      error: `${SOCIAL_PLATFORM_LABELS[platform]} link must start with https://.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalized: trimmed,
      error: `${SOCIAL_PLATFORM_LABELS[platform]} link cannot contain embedded credentials.`,
    };
  }

  const host = parsed.hostname.toLowerCase();
  const allowedHosts = ALLOWED_SOCIAL_HOSTNAMES[platform];
  if (!allowedHosts.includes(host)) {
    return {
      valid: false,
      normalized: trimmed,
      error: `Use an official ${SOCIAL_PLATFORM_LABELS[platform]} domain (${allowedHosts.join(', ')}).`,
    };
  }

  if (!parsed.pathname || parsed.pathname === '/') {
    return {
      valid: false,
      normalized: trimmed,
      error: `Include your ${SOCIAL_PLATFORM_LABELS[platform]} profile path after the domain.`,
    };
  }

  return {
    valid: true,
    normalized: parsed.toString(),
  };
}

export function validateAllSocialLinks(links: SocialLinks): {
  valid: boolean;
  normalized: SocialLinks;
  errors: Partial<Record<SocialPlatform, string>>;
} {
  const platforms: SocialPlatform[] = [
    'linkedin',
    'instagram',
    'facebook',
    'reddit',
  ];
  const normalized: SocialLinks = {
    linkedin: '',
    instagram: '',
    facebook: '',
    reddit: '',
  };
  const errors: Partial<Record<SocialPlatform, string>> = {};
  let valid = true;

  for (const platform of platforms) {
    const res = validateSocialUrl(platform, links[platform] || '');
    normalized[platform] = res.normalized;
    if (!res.valid) {
      valid = false;
      errors[platform] = res.error;
    }
  }

  return { valid, normalized, errors };
}

export function validateDisplayName(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (trimmed.length < 2) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Display name must be at least 2 characters.',
    };
  }
  if (trimmed.length > 100) {
    return {
      valid: false,
      normalized: trimmed,
      error: 'Display name must be 100 characters or fewer.',
    };
  }
  return { valid: true, normalized: trimmed };
}
