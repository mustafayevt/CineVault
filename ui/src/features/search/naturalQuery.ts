import { parseQuery } from "./queryParser";

interface Suggestion {
  type: "movies" | "tv" | undefined;
  query: string;
}

const languages = new Map([
  ["english", "en,eng,English"],
  ["french", "fr,fra,fre,French"],
  ["german", "de,deu,ger,German"],
  ["spanish", "es,spa,Spanish"],
  ["italian", "it,ita,Italian"],
  ["portuguese", "pt,por,Portuguese"],
  ["russian", "ru,rus,Russian"],
  ["turkish", "tr,tur,Turkish"],
  ["japanese", "ja,jpn,Japanese"],
  ["korean", "ko,kor,Korean"],
  ["chinese", "zh,zho,chi,Chinese"],
  ["hindi", "hi,hin,Hindi"],
  ["arabic", "ar,ara,Arabic"],
]);

const genres = new Map([
  ["comedies", "Comedy"],
  ["comedy", "Comedy"],
  ["dramas", "Drama"],
  ["drama", "Drama"],
  ["action", "Action"],
  ["sci-fi", '"Science Fiction"'],
  ["science fiction", '"Science Fiction"'],
  ["adventure", "Adventure"],
  ["animation", "Animation"],
  ["animated", "Animation"],
  ["crime", "Crime"],
  ["horror", "Horror"],
  ["fantasy", "Fantasy"],
  ["romance", "Romance"],
  ["documentary", "Documentary"],
  ["documentaries", "Documentary"],
  ["thrillers", "Thriller"],
  ["thriller", "Thriller"],
  ["mystery", "Mystery"],
]);

const comparisons = new Map([
  ["after", ">"],
  ["over", ">"],
  ["longer than", ">"],
  ["above", ">"],
  ["before", "<"],
  ["under", "<"],
  ["shorter than", "<"],
  ["below", "<"],
  ["at least", ">="],
  ["at most", "<="],
  ["since", ">="],
  ["from", ""],
  ["in", ""],
]);

interface Clause {
  pattern: RegExp;
  term: (match: RegExpMatchArray) => string | null;
}

const clauses: Clause[] = [
  { pattern: /^(?:from |in )?(?:the )?(\d{3})0s\b/i, term: (m) => `year:${m[1]}0..${m[1]}9` },
  {
    pattern: /^(?:between (\d{4}) and (\d{4})|from (\d{4}) to (\d{4}))\b/i,
    term: (m) => `year:${m[1] ?? m[3]}..${m[2] ?? m[4]}`,
  },
  {
    pattern: /^(?:released )?(from|in|before|after|since) (\d{4})\b/i,
    term: (m) => `year:${comparisons.get((m[1] ?? "").toLowerCase())}${m[2]}`,
  },
  {
    pattern:
      /^(?:rated|with a rating of) (?:(at least|at most|above|below|over|under) )?(\d{1,2}(?:\.\d)?)\b/i,
    term: (m) => `rating:${comparisons.get((m[1] ?? "").toLowerCase()) ?? ""}${m[2]}`,
  },
  {
    pattern:
      /^(under|over|shorter than|longer than|at least|at most) (\d{1,4}) (minutes?|mins?|hours?)\b/i,
    term: (m) =>
      `runtime:${comparisons.get((m[1] ?? "").toLowerCase())}${Number(m[2]) * ((m[3] ?? "").toLowerCase().startsWith("h") ? 60 : 1)}`,
  },
  {
    pattern: /^(?:in )?(4k|uhd|1080p|720p|2160p)\b/i,
    term: (m) => `resolution:${/^(4k|uhd)$/i.test(m[1] ?? "") ? "2160p" : m[1]?.toLowerCase()}`,
  },
  {
    pattern: /^(with no|without|with) ([a-z]+) (audio|subtitles)\b/i,
    term: (m) => {
      const language = languages.get((m[2] ?? "").toLowerCase());
      if (!language) return null;
      return `${m[1]?.toLowerCase() === "with" ? "" : "-"}${m[3]?.toLowerCase() === "audio" ? "audio" : "subs"}:${language}`;
    },
  },
  {
    pattern:
      /^(directed by|written by|starring) ([\p{L}\p{M}.'’-]+(?: [\p{L}\p{M}.'’-]+){0,5}?)(?=$| (?:after|before|from|in|since|with|without|rated|under|over|between|and) )/iu,
    term: (m) => {
      const role = m[1]?.toLowerCase();
      const name = m[2] ?? "";
      if (/\b(?:and|or|but)\b/i.test(name) || !/\p{L}/u.test(name)) return null;
      return `${role === "directed by" ? "director" : role === "written by" ? "writer" : "actor"}:"${name}"`;
    },
  },
];

/** Suggest only when every word is understood. Plain Enter still runs a title search. */
export function naturalQuery(input: string): Suggestion | null {
  if (input.length > 320 || /[":,]/.test(input)) return null;
  let text = input
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(?:find(?: me)?|show me|list) /i, "");
  const terms: string[] = [];
  let type: Suggestion["type"];
  let genre = false;
  while (text && terms.length < 12) {
    const scope = /^(movies?|films?|tv shows?|shows?|series)\b/i.exec(text);
    const word = /^(science fiction|[a-z-]+)\b/i.exec(text)?.[0]?.toLowerCase();
    if (scope) {
      if (type) return null;
      type = /^(movie|film)/i.test(scope[0]) ? "movies" : "tv";
      text = text.slice(scope[0].length);
    } else if (word && genres.has(word)) {
      genre = true;
      terms.push(`genre:${genres.get(word)}`);
      text = text.slice(word.length);
    } else {
      const clause = clauses.find((c) => c.pattern.test(text));
      const match = clause?.pattern.exec(text);
      if (!clause || !match) return null;
      const term = clause.term(match);
      if (!term) return null;
      terms.push(term);
      text = text.slice(match[0].length);
    }
    if (text && !text.startsWith(" ")) return null;
    text = text.trimStart().replace(/^and /i, "");
  }
  if (text || !terms.length || (!type && !genre && terms.length < 2)) return null;
  const query = terms.join(" ");
  const parsed = parseQuery(query);
  if (
    parsed.chips.length !== terms.length ||
    new Set(parsed.chips.map((c) => c.field)).size !== terms.length
  )
    return null;
  return { query, type };
}
