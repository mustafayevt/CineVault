/** Optional sample data for screenshots in Vite. The artwork stays outside the shipped app. */
export const showcase =
  import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("showcase");

// The contact sheet has six columns and two rows. Keep the order in sync with the artwork.
const films = [
  ["Orbital", 2025],
  ["The Quiet Mile", 2024],
  ["Wild Honey", 2023],
  ["Red Shift", 2025],
  ["Northfall", 2024],
  ["Paper Moon", 2022],
  ["Salt", 2021],
  ["Monarch", 2025],
  ["Signal Lost", 2024],
  ["The Ascent", 2023],
  ["Blue Hour", 2025],
  ["Dust Road", 2022],
] as const;

export function sampleFilm(index: number) {
  // Leave ids reserved for mixed ratings, missing artwork, long facts and copies alone.
  const position = index === 0 ? 0 : index >= 6 ? index - 5 : -1;
  const film = films[position];
  if (!film) return null;
  return {
    title: film[0],
    year: film[1],
    score: [8.1, 7.9, 8.1, 7.6, 8.4, 8, 7.8, 8.3, 7.5, 8.2, 7.7, 7.9][position],
    poster: {
      key: (1000 + position).toString(16).padStart(32, "0"),
      thumbhash: null,
      ambient: null,
    },
    position,
  };
}

export function sampleImage(key: string) {
  if (key === "00000000000000000000000000000001") return "/scripts/fixtures/orbital.png";
  const i = Number.parseInt(key, 16) - 1000;
  if (i < 0 || i >= films.length || !Number.isInteger(i)) return null;
  return "/scripts/fixtures/posters.png#" + i;
}
