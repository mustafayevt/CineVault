## ADDED Requirements

### Requirement: German title spelling fallback
For German metadata searches the matcher SHALL try up to three alternate German spellings of an unanswered text query after the usual retries. It SHALL support ae/ä, oe/ö, ue/ü and ss/ß, preserve the year and media kind, and stop at the first nonempty response. It SHALL score the result using the successful spelling and show that spelling in the Scrape candidate explanation. ID shortcuts and other metadata languages SHALL retain their existing search behavior.

#### Scenario: A German movie stored with ASCII letters
- **WHEN** a German search for Baerenbrueder (2003) finds nothing and Bärenbrüder (2003) returns a match
- **THEN** the match is scored against Bärenbrüder and its title evidence names Bärenbrüder

#### Scenario: A literal hit takes precedence
- **WHEN** a German search for Masse returns a candidate
- **THEN** the matcher performs no spelling retry

#### Scenario: English searches
- **WHEN** an English metadata search for Blue finds nothing
- **THEN** no German spelling retry runs
