import { expect, it } from "vitest";
import { commandSearchText } from "./commandSearch";

it("matches Azerbaijani dotted and dotless letters before folding accents", () => {
  expect(commandSearchText("KİTABXANA", "az")).toBe("kitabxana");
  expect(commandSearchText("AXTARIŞ", "az")).toBe(commandSearchText("axtarış", "az"));
  expect(commandSearchText("İ", "az")).not.toBe(commandSearchText("I", "az"));
  expect(commandSearchText("Médiathèque", "fr")).toBe("mediatheque");
});
