//! Alternative German spellings for unanswered metadata searches.

use crate::NormalizedQuery;

impl NormalizedQuery {
    /// After a literal miss, try only the distinct German spellings of this text.
    /// Keep sharp S separate from umlauts because doubling an S often is intentional.
    pub fn german_spellings(&self, language: &str) -> Vec<Self> {
        let base = language.trim().split(['-', '_']).next().unwrap_or_default();
        if self.id.is_some() || !base.eq_ignore_ascii_case("de") {
            return Vec::new();
        }

        let mut variants = Vec::new();
        let mut add = |text: String| {
            if text != self.text && !variants.iter().any(|q: &Self| q.text == text) {
                variants.push(Self {
                    text,
                    year: self.year,
                    id: None,
                });
            }
        };
        let expanded = expand(&self.text);
        if expanded != self.text {
            add(expanded);
        }
        let umlauts = restore_umlauts(&self.text);
        let sharp_s = |s: &str| s.replace("ss", "ß").replace("SS", "ẞ");
        add(umlauts.clone());
        add(sharp_s(&self.text));
        add(sharp_s(&umlauts));
        variants.truncate(3);
        variants
    }
}

fn expand(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            'ä' => out.push_str("ae"),
            'ö' => out.push_str("oe"),
            'ü' => out.push_str("ue"),
            'ß' => out.push_str("ss"),
            'Ä' => out.push_str("Ae"),
            'Ö' => out.push_str("Oe"),
            'Ü' => out.push_str("Ue"),
            'ẞ' => out.push_str("SS"),
            _ => out.push(c),
        }
    }
    out
}

fn restore_umlauts(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if matches!(chars.peek(), Some('e' | 'E')) {
            let umlaut = match c.to_ascii_lowercase() {
                'a' => Some('ä'),
                'o' => Some('ö'),
                // Keep words such as "Quelle", "Neue" and "Abenteuer" intact.
                'u' if !out
                    .ends_with(['q', 'Q', 'a', 'A', 'e', 'E', 'i', 'I', 'o', 'O', 'u', 'U']) =>
                {
                    Some('ü')
                }
                _ => None,
            };
            if let Some(letter) = umlaut {
                chars.next();
                if c.is_uppercase() {
                    out.extend(letter.to_uppercase());
                } else {
                    out.push(letter);
                }
                continue;
            }
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use crate::normalize_query;

    fn spellings(text: &str) -> Vec<String> {
        normalize_query(text)
            .german_spellings("de")
            .into_iter()
            .map(|q| q.text)
            .collect()
    }

    #[test]
    fn retries_are_bounded_and_keep_the_year() {
        let query = normalize_query("Baerenbrueder (2003)");
        let retry = query.german_spellings("DE_at");
        assert_eq!(retry, [normalize_query("Bärenbrüder (2003)")]);
        assert!(query.german_spellings("en").is_empty());
        assert!(spellings("tmdb:100").is_empty());
        assert!(spellings("Neue Abenteuer an der Quelle").is_empty());
        assert_eq!(
            spellings("Grosse Loewen"),
            ["Grosse Löwen", "Große Loewen", "Große Löwen"]
        );
        assert_eq!(spellings("BAERENBRUEDER"), ["BÄRENBRÜDER"]);
        assert_eq!(
            spellings("Ärger Öl Über Straße"),
            ["Aerger Oel Ueber Strasse"]
        );
    }
}
