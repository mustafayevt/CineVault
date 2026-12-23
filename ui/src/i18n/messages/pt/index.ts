// Keep all namespaces in one lazy Brazilian Portuguese chunk.
const areas = import.meta.glob<Record<string, string>>("./*.json", {
  eager: true,
  import: "default",
});
export default Object.fromEntries(Object.values(areas).flatMap((area) => Object.entries(area)));
