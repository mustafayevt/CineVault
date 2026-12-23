//! Bounded structural validation before offering a file to another program. Byte strings
//! are borrowed so binary pieces, extensions and non-UTF8 names need no decoding.
use super::MAX_TORRENT_BYTES;

const FIRST_KEYS: &[&[u8]] = &[
    b"announce",
    b"announce-list",
    b"info",
    b"comment",
    b"created by",
    b"creation date",
    b"encoding",
    b"url-list",
    b"nodes",
    b"httpseeds",
    b"piece layers",
];

pub(super) fn valid(bytes: &[u8]) -> bool {
    if bytes.len() > MAX_TORRENT_BYTES {
        return false;
    }
    let mut reader = Reader(bytes);
    reader.value(0).is_some() && reader.0.is_empty()
}

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn string(&mut self) -> Option<&'a [u8]> {
        let end = self.0.iter().take(10).position(|&c| c == b':')?;
        let digits = &self.0[..end];
        if digits.is_empty()
            || digits.len() > 1 && digits[0] == b'0'
            || !digits.iter().all(u8::is_ascii_digit)
        {
            return None;
        }
        let length = std::str::from_utf8(digits).ok()?.parse::<usize>().ok()?;
        let (value, rest) = self.0[end + 1..].split_at_checked(length)?;
        self.0 = rest;
        Some(value)
    }

    fn value(&mut self, depth: usize) -> Option<()> {
        if depth > 64 {
            return None;
        }
        let kind = *self.0.first()?;
        if depth == 0 && kind != b'd' {
            return None;
        }
        match kind {
            b'i' => {
                let digits = &self.0[1..];
                let end = digits.iter().position(|&b| b == b'e')?;
                let number = &digits[..end];
                let unsigned = number.strip_prefix(b"-").unwrap_or(number);
                if unsigned.is_empty()
                    || number.len() > 1 && unsigned[0] == b'0'
                    || !unsigned.iter().all(u8::is_ascii_digit)
                {
                    return None;
                }
                self.0 = &digits[end + 1..];
            }
            b'd' | b'l' => {
                self.0 = &self.0[1..];
                let mut first = true;
                let mut info = false;
                while *self.0.first()? != b'e' {
                    if kind == b'd' {
                        let key = self.string()?;
                        if depth == 0 {
                            if first && !FIRST_KEYS.contains(&key) {
                                return None;
                            }
                            if key == b"info" {
                                if info || !self.0.starts_with(b"d") || self.0.starts_with(b"de") {
                                    return None;
                                }
                                info = true;
                            }
                        }
                    }
                    first = false;
                    self.value(depth + 1)?;
                }
                if depth == 0 && !info {
                    return None;
                }
                self.0 = &self.0[1..];
            }
            _ => {
                self.string()?;
            }
        }
        Some(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_cut_off_nested_and_disguised_files() {
        for bad in [
            &b"d4:infod"[..],
            b"d4:infod4:name1:ae",
            b"d4:infod4:name1:aeejunk",
            b"d4:infod4:name9999999999:aee",
            b"d7:comment7:4:infode",
            b"d4:infod4:name1:ae4:infod4:name1:bee",
            b"d4:infod4:name1:a6:lengthi-0eee",
            b"d4:infodee",
        ] {
            assert!(!valid(bad), "{bad:?}");
        }
        let nested = format!("d4:infod4:name{}{}ee", "l".repeat(100), "e".repeat(100));
        assert!(!valid(nested.as_bytes()));
    }
}
