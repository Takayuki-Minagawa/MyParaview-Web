import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MessagesProvider } from "../../i18n-context";
import { MESSAGES } from "../../i18n";
import { DEFAULT_DISPLAY_STYLE } from "../../types";
import { DisplaySection } from "./DisplaySection";

function renderSection({ canUndo = false, canRedo = false, outlineVisible = false } = {}) {
  const onUndo = vi.fn();
  const onRedo = vi.fn();
  const onOutlineVisible = vi.fn();
  render(
    <MessagesProvider language="en">
      <DisplaySection
        isImageData={false}
        representation="surface"
        displayStyle={DEFAULT_DISPLAY_STYLE}
        onDisplayStyle={vi.fn()}
        scalarColoring={false}
        onRepresentation={vi.fn()}
        opacity={1}
        onOpacity={vi.fn()}
        axesVisible={true}
        onAxesVisible={vi.fn()}
        outlineVisible={outlineVisible}
        onOutlineVisible={onOutlineVisible}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={onUndo}
        onRedo={onRedo}
        onScreenshot={vi.fn()}
        onResetCamera={vi.fn()}
      />
    </MessagesProvider>,
  );
  return { onUndo, onRedo, onOutlineVisible };
}

describe("DisplaySection history controls", () => {
  it("localizes the controls and disables empty history directions", () => {
    renderSection();
    const undo = screen.getByRole("button", { name: MESSAGES.en.properties.undoDisplay });
    const redo = screen.getByRole("button", { name: MESSAGES.en.properties.redoDisplay });
    expect((undo as HTMLButtonElement).disabled).toBe(true);
    expect((redo as HTMLButtonElement).disabled).toBe(true);
    expect(undo.getAttribute("title")).toContain(MESSAGES.en.properties.undoShortcut);
    expect(redo.getAttribute("title")).toContain(MESSAGES.en.properties.redoShortcut);
  });

  it("invokes the available history actions", async () => {
    const user = userEvent.setup();
    const handlers = renderSection({ canUndo: true, canRedo: true });
    await user.click(screen.getByRole("button", { name: MESSAGES.en.properties.undoDisplay }));
    await user.click(screen.getByRole("button", { name: MESSAGES.en.properties.redoDisplay }));
    expect(handlers.onUndo).toHaveBeenCalledTimes(1);
    expect(handlers.onRedo).toHaveBeenCalledTimes(1);
  });

  it("toggles the bounding box outline checkbox", async () => {
    const user = userEvent.setup();
    const handlers = renderSection({ outlineVisible: false });
    await user.click(screen.getByLabelText(MESSAGES.en.properties.outlineVisible));
    expect(handlers.onOutlineVisible).toHaveBeenCalledWith(true);
  });
});
