const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 200;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMAIL_MAX_LENGTH = 200;
const NAME_MAX_LENGTH = 120;

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  'passw0rd',
  '12345678',
  '123456789',
  '1234567890',
  'qwertyuiop',
  'qwerty123',
  'letmein123',
  'iloveyou1',
  'admin12345',
  'pharmacy123',
  'pharmacy2024',
  'welcome123',
]);

function normaliseEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

function isEmail(value) {
  return (
    typeof value === 'string' &&
    value.length <= EMAIL_MAX_LENGTH &&
    EMAIL_PATTERN.test(value)
  );
}

function passwordIssues(password, email, name) {
  const issues = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    issues.push(`must be at least ${PASSWORD_MIN_LENGTH} characters long`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    issues.push(`must be at most ${PASSWORD_MAX_LENGTH} characters long`);
  }
  if (!/[a-z]/.test(password)) issues.push('must include a lowercase letter');
  if (!/[A-Z]/.test(password)) issues.push('must include an uppercase letter');
  if (!/[0-9]/.test(password)) issues.push('must include a number');
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    issues.push('must not be a commonly used password');
  }

  const lowered = password.toLowerCase();
  const personalTokens = [String(email ?? '').split('@')[0], ...String(name ?? '').split(/\s+/)]
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.length >= 3);
  if (personalTokens.some((token) => lowered.includes(token))) {
    issues.push('must not contain the administrator name or email address');
  }
  return issues;
}

module.exports = {
  NAME_MAX_LENGTH,
  normaliseEmail,
  isEmail,
  passwordIssues,
};
