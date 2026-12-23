import { describe, expect, it } from "vitest";

import { whyLine } from "./candidateText";
import { syntheticReviewItems } from "./syntheticReview";

describe("candidate spelling evidence", () => {
  it("shows the successful search spelling alongside the usual score explanation", () => {
    const candidate = syntheticReviewItems()[0]?.candidates[0];
    if (!candidate) throw new Error("Expected a candidate");
    const local = { year: candidate.year, runtimeMinutes: candidate.runtimeMinutes };
    const original = whyLine(candidate, local);
    expect(original).not.toContain("Found using");
    candidate.evidence.push({ kind: "spelling", verdict: "unknown", text: "Bärenbrüder" });
    expect(whyLine(candidate, local)).toBe(`Found using “Bärenbrüder” · ${original}`);
  });
});
