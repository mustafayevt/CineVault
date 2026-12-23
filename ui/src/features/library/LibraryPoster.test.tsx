import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LibraryPoster } from "./LibraryPoster";

const poster = { key: "a".repeat(32), ambient: null, thumbhash: null };

describe("LibraryPoster", () => {
  it("replaces a failed thumbnail with the title and tries the next artwork key", () => {
    const { container, rerender } = render(
      <LibraryPoster title="Night Trains" poster={poster} size="grid" />,
    );
    const image = container.querySelector("img");
    if (!image) throw Error("No poster requested");
    fireEvent.error(image);
    expect(screen.getByTestId("placeholder-poster")).toHaveAttribute("aria-label", "Night Trains");
    expect(screen.queryByRole("img")).toBeNull();
    rerender(
      <LibraryPoster
        title="Night Trains"
        poster={{ ...poster, key: "b".repeat(32) }}
        size="grid"
      />,
    );
    expect(screen.queryByTestId("placeholder-poster")).toBeNull();
    expect(container.querySelector("img")?.src).toContain("b".repeat(32));
  });
  it("draws a list thumbnail even without a cached image", () => {
    render(<LibraryPoster title="Blue Hour" poster={null} size="list" />);
    expect(screen.getByTestId("poster-mark")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
