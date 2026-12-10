"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_SOCIAL_URL_LENGTH = exports.VALID_SEMESTERS = exports.VALID_THEMES = exports.ALLOWED_SOCIAL_HOSTNAMES = void 0;
exports.normalizeEmail = normalizeEmail;
exports.isVerifiedStudentEmail = isVerifiedStudentEmail;
exports.isValidTheme = isValidTheme;
exports.validateServerSocialUrl = validateServerSocialUrl;
exports.validateServerSocialLinks = validateServerSocialLinks;
exports.clampText = clampText;
exports.ALLOWED_SOCIAL_HOSTNAMES = {
    linkedin: ['linkedin.com', 'www.linkedin.com'],
    instagram: ['instagram.com', 'www.instagram.com'],
    facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com'],
    reddit: ['reddit.com', 'www.reddit.com', 'old.reddit.com'],
};
exports.VALID_THEMES = [
    'light',
    'dark',
    'midnight',
    'system',
];
exports.VALID_SEMESTERS = ['Sem 1', 'Sem 2'];
exports.MAX_SOCIAL_URL_LENGTH = 200;
function normalizeEmail(email) {
    return (email ?? '').trim().toLowerCase();
}
function isVerifiedStudentEmail(email, emailVerified) {
    if (!emailVerified)
        return false;
    return /^[a-z0-9._%+-]+@tcetmumbai\.in$/.test(normalizeEmail(email));
}
function isValidTheme(value) {
    return (typeof value === 'string' &&
        exports.VALID_THEMES.includes(value));
}
function validateServerSocialUrl(platform, rawValue) {
    if (rawValue === undefined || rawValue === null || rawValue === '') {
        return { valid: true, normalized: '' };
    }
    if (typeof rawValue !== 'string') {
        return { valid: false, normalized: '', error: `${platform} URL must be a string.` };
    }
    const trimmed = rawValue.trim();
    if (!trimmed) {
        return { valid: true, normalized: '' };
    }
    if (trimmed.length > exports.MAX_SOCIAL_URL_LENGTH) {
        return {
            valid: false,
            normalized: trimmed,
            error: `${platform} URL exceeds ${exports.MAX_SOCIAL_URL_LENGTH} characters.`,
        };
    }
    if (/\s/.test(trimmed)) {
        return {
            valid: false,
            normalized: trimmed,
            error: `${platform} URL cannot contain whitespace.`,
        };
    }
    let parsed;
    try {
        parsed = new URL(trimmed);
    }
    catch {
        return {
            valid: false,
            normalized: trimmed,
            error: `${platform} URL is malformed.`,
        };
    }
    if (parsed.protocol !== 'https:') {
        return {
            valid: false,
            normalized: trimmed,
            error: `${platform} URL must use HTTPS.`,
        };
    }
    if (parsed.username || parsed.password) {
        return {
            valid: false,
            normalized: trimmed,
            error: `${platform} URL cannot include credentials.`,
        };
    }
    const host = parsed.hostname.toLowerCase();
    if (!exports.ALLOWED_SOCIAL_HOSTNAMES[platform].includes(host)) {
        return {
            valid: false,
            normalized: trimmed,
            error: `${platform} hostname "${host}" is not on the allowlist.`,
        };
    }
    if (!parsed.pathname || parsed.pathname === '/') {
        return {
            valid: false,
            normalized: trimmed,
            error: `${platform} URL must point to a specific profile path.`,
        };
    }
    return { valid: true, normalized: parsed.toString() };
}
function validateServerSocialLinks(raw) {
    const input = typeof raw === 'object' && raw !== null
        ? raw
        : {};
    const platforms = [
        'linkedin',
        'instagram',
        'facebook',
        'reddit',
    ];
    const normalized = {
        linkedin: '',
        instagram: '',
        facebook: '',
        reddit: '',
    };
    for (const platform of platforms) {
        const res = validateServerSocialUrl(platform, input[platform]);
        if (!res.valid) {
            return { valid: false, normalized, error: res.error };
        }
        normalized[platform] = res.normalized;
    }
    return { valid: true, normalized };
}
function clampText(raw, maxLen) {
    if (typeof raw !== 'string')
        return '';
    return raw.trim().slice(0, maxLen);
}
//# sourceMappingURL=validation.js.map