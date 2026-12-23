import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";

import { toolbarFocus } from "./toolbarFocus";

it("uses one tab stop and navigates available actions with arrows, Home and End", async () => {
  const user = userEvent.setup();
  render(
    <>
      <div role="toolbar" ref={toolbarFocus}>
        <button>Play</button>
        <button disabled>Rename</button>
        <div>
          <button>Move</button>
        </div>
        <button>More</button>
      </div>
      <button>Next</button>
    </>,
  );
  await user.tab();
  expect(screen.getByText("Play")).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("Move")).toHaveFocus();
  await user.keyboard("{End}");
  expect(screen.getByText("More")).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("Play")).toHaveFocus();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByText("More")).toHaveFocus();
  await user.keyboard("{Home}");
  expect(screen.getByText("Play")).toHaveFocus();
  await user.tab();
  expect(screen.getByText("Next")).toHaveFocus();
});
