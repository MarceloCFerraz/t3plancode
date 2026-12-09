import { describe, expect, it } from "vite-plus/test";

import { resolveComposerControlsOwnership } from "./composerControlsOwnership";

const base = {
  permissionsShownInStrip: false,
  collapsed: false,
  measuredHiddenBlockCount: 0,
};

describe("resolveComposerControlsOwnership", () => {
  it("shows a labelled chip that owns composer.mode, whatever the mode", () => {
    expect(resolveComposerControlsOwnership(base)).toMatchObject({
      accessDisplay: "label",
      showModeBlock: true,
      pickerOwnsModeShortcut: false,
    });
  });

  it("shows the chip as an icon in a collapsed row", () => {
    expect(resolveComposerControlsOwnership({ ...base, collapsed: true })).toMatchObject({
      accessDisplay: "icon",
      showModeBlock: true,
    });
  });

  it("hides the chip while the new-thread strip names the permissions", () => {
    expect(
      resolveComposerControlsOwnership({ ...base, permissionsShownInStrip: true }),
    ).toMatchObject({
      accessDisplay: "hidden",
      showModeBlock: false,
      pickerOwnsModeShortcut: true,
    });
  });

  it("moves the chip into the overflow menu when the row runs out of room", () => {
    expect(
      resolveComposerControlsOwnership({ ...base, measuredHiddenBlockCount: 1 }),
    ).toMatchObject({
      hiddenBlockIds: ["mode"],
      overflowShowsPermissions: true,
      pickerOwnsModeShortcut: false,
    });
  });
});
