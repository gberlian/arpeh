/** Never inspect transport headers, auth, hidden reasoning or attachment bytes. Also filter
 * older traces on read: a tool can include JSON arguments or credentials inside ordinary text. */
const privateField =
  /(?:headers|authorization|cookies?|password|passphrase|secret|api[-_]?key|token|otp|encrypted_content|image_url|signature|thinking|private_key|clientSecret|credentials|login[_-]?url|verification_uri|user_code|device_code)$/i;
export function traceText(text: string) {
  return text
    .replace(
      /-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)/g,
      "[redacted]",
    )
    .replace(
      /\b(?:Bearer|Basic)\s+[\w.+/=~-]+|\b(?:sk-|gh[pousr]_|github_pat_|npm_|xox[baprs]-)[\w-]{8,}|\beyJ[\w-]+\.[\w.-]+/gi,
      "[redacted]",
    )
    .replace(
      /https?:\/\/[^\s"'<>]*(?:login|sign-in|authorize|device|verify|auth\/|[?&](?:token|code|key|signature)=|:[^\s/]+@)[^\s"'<>]*/gi,
      "[private link]",
    )
    .replace(
      /((?:(?:token|password|secret|api[_-]?key|authorization|cookie|otp|passphrase)|verification code|one[- ]time code)["']?\s*(?:[:=]|\bis\b)\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,
      "$1[redacted]",
    );
}
export function traceValue(key: string, v: unknown): unknown {
  if (privateField.test(key)) return "[redacted]";
  if (
    v &&
    typeof v === "object" &&
    ["thinking", "redacted_thinking", "reasoning"].includes(
      (v as { type: string }).type,
    )
  )
    return { type: "private", content: "[redacted]" };
  if (typeof v !== "string") return v;
  if (
    key === "arguments" ||
    key === "output" ||
    key === "content" ||
    key === "text"
  ) {
    if (/^\s*[\[{]/.test(v))
      try {
        return JSON.stringify(JSON.parse(v), (k, val) =>
          privateField.test(k)
            ? "[redacted]"
            : typeof val === "string"
              ? traceText(val)
              : val,
        );
      } catch {}
  }
  return traceText(v);
}
export function safePayload(value?: string) {
  if (!value) return value;
  try {
    return JSON.stringify(JSON.parse(value), traceValue, 2);
  } catch {
    return traceText(value);
  }
}
