// Lowercase before stripping accents so Azerbaijani distinguishes İ/i from I/ı.
export function commandSearchText(text: string, language: string) {
  return text.toLocaleLowerCase(language).normalize("NFKD").replace(/\p{M}/gu, "");
}
