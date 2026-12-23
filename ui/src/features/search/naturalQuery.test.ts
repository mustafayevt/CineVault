import { expect, it } from "vitest";
import { naturalQuery } from "./naturalQuery";

it.each([
  ["4k movies after 2010 under 100 minutes", "movies", "resolution:2160p year:>2010 runtime:<100"],
  [
    "find me comedies from the 1990s rated at least 7.5",
    undefined,
    "genre:Comedy year:1990..1999 rating:>=7.5",
  ],
  [
    "show me TV shows between 2000 and 2010 with French subtitles",
    "tv",
    "year:2000..2010 subs:fr,fra,fre,French",
  ],
  ["films directed by Agnès Varda", "movies", 'director:"Agnès Varda"'],
  ["Movies starring Chow Yun-Fat before 2000", "movies", 'actor:"Chow Yun-Fat" year:<2000'],
  [
    "drama movies longer than 2 hours with Spanish audio",
    "movies",
    "genre:Drama runtime:>120 audio:es,spa,Spanish",
  ],
  ["science fiction films from 1982", "movies", 'genre:"Science Fiction" year:1982'],
  ["movies with no English subtitles", "movies", "-subs:en,eng,English"],
])("translates %s into existing terms", (phrase, type, query) => {
  expect(naturalQuery(phrase)).toEqual({ type, query });
});

it.each([
  "Heat",
  "After 2019",
  "movies",
  "year:2000",
  "movies after 2010 or before 2000",
  "films after 2001 but only some",
  "movies after 2010 after 2000",
  "shows from 0",
  "films rated above 12",
  "movies with unknown audio",
  "movies starring A and B",
  "movies under 90",
  "movies between 2010 and 2001",
  "movies with English subtitles and",
])("keeps %s literal", (phrase) => {
  expect(naturalQuery(phrase)).toBeNull();
});
