const HIDDEN = '[hidden]';
const SECRET_NAME = /pass(word|wd)?$|secret|token$|api_?key|authorization|credential|private_?key/i;
const SECRET_VALUE = [
  /\bBearer\s+[\w.~+/=-]{8,}/gi,
  /\beyJ[\w-]{8,}\.[\w-]+\.[\w-]+/g,
  /\b(sk|pk|rk|ghp|gho|ghs|glpat|xox[abp])[-_][\w-]{16,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];
const LONGEST = 500;

/** What the log and the approval page may show of the arguments. It catches usual shapes, not every secret. */
export function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    const text = SECRET_VALUE.reduce((t, pattern) => t.replace(pattern, HIDDEN), value);
    return text.length > LONGEST ? `${text.slice(0, LONGEST)}… (${text.length} characters)` : text;
  }
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_NAME.test(k) ? HIDDEN : redact(v)]));
  }
  return value;
}
