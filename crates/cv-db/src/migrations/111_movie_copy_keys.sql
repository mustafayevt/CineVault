-- Match trim + Unicode case folding exactly, including in upgraded libraries.
-- Normal saves fill this alongside the search keys. Plain SQLite writers do
-- not need an application function: invalidated keys are folded on read.
ALTER TABLE item ADD COLUMN copy_title TEXT;
UPDATE item SET copy_title = fold_copy_key(title) WHERE kind = 'movie';
CREATE INDEX movie_copy_lookup ON item (year, copy_title) WHERE kind = 'movie' AND year > 0;

CREATE TRIGGER invalidate_copy_title AFTER UPDATE OF title ON item
WHEN OLD.title <> NEW.title AND NEW.copy_title IS NOT NULL
BEGIN
    UPDATE item SET copy_title = NULL WHERE id = NEW.id;
END;

-- Match SortField::Year (unknown years last), then title and stable id.
CREATE INDEX item_year_title ON item (
    kind, (NULLIF(year, 0) IS NULL), NULLIF(year, 0) DESC, title COLLATE NOCASE, id
) WHERE trashed_entry IS NULL;
