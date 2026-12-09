import { type RuntimeMode } from "@t3tools/contracts";
import { useRef, useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ComposerContextPermissions } from "../ComposerContextPermissions";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import { focusRequestedPermission, useComposerMenuProps } from "./composerEventScope";
import { ComposerFooterModeControls, ComposerPermissionsSection } from "./ComposerFooterControls";
import { ComposerPermissionsScope } from "./composerPlanMode";
import { resolveRuntimeModeOption, runtimeModeOptions } from "./runtimeModeConfig";

const options = runtimeModeOptions.map((mode) => resolveRuntimeModeOption(mode));

// Mirrors the overflow menu, which holds the Permissions section.
function OverflowMenu() {
  const [mode, setMode] = useState<RuntimeMode>("full-access");
  const composerMenuProps = useComposerMenuProps();
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Menu onOpenChangeComplete={(open) => focusRequestedPermission(open, triggerRef.current)}>
        <MenuTrigger ref={triggerRef}>More</MenuTrigger>
        <MenuPopup {...composerMenuProps}>
          <ComposerPermissionsSection
            runtimeMode={mode}
            runtimeModeOptions={options}
            onRuntimeModeChange={setMode}
          />
        </MenuPopup>
      </Menu>
      <p role="status">{mode}</p>
    </>
  );
}

it("reaches Permissions with arrow keys, previews, and picks with Enter", async () => {
  await using screen = await render(<OverflowMenu />, { router: false }); // no routes involved
  const trigger = screen.getByRole("button", { name: "More" });
  await userEvent.tab();
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  const supervised = page.getByRole("menuitemradio", { name: "Supervised" });
  await expect.element(supervised).toHaveFocus();
  await expect
    .element(supervised)
    .toHaveAccessibleDescription("Ask before commands and file changes.");

  await userEvent.keyboard("{ArrowRight}");
  await expect
    .element(page.getByRole("menuitemradio", { name: "Auto-accept edits" }))
    .toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
  await expect.element(page.getByRole("menuitemradio", { name: "Supervised" })).toHaveFocus();

  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(screen.getByRole("status")).toHaveTextContent("auto-accept-edits");
  await expect
    .element(page.getByRole("menuitemradio", { name: "Supervised" }))
    .not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
});

function ContextPermissions() {
  const [mode, setMode] = useState<RuntimeMode>("full-access");
  return (
    <ComposerContextPermissions
      environmentId={null}
      runtimeMode={mode}
      supportedRuntimeModes={["approval-required", "full-access"]}
      instanceId={undefined}
      cwd={null}
      onRuntimeModeChange={setMode}
      planMode={null}
    />
  );
}

it("opens permissions directly from the context strip and applies a supported mode", async () => {
  await using screen = await render(<ContextPermissions />, { router: false }); // no routes involved
  await userEvent.click(screen.getByRole("button", { name: "Permissions: Full access" }));
  await expect
    .element(page.getByRole("menuitemradio", { name: "Full access" }))
    .toHaveAttribute("aria-checked", "true");
  await expect
    .element(page.getByRole("menuitemradio", { name: "Auto", exact: true }))
    .not.toBeInTheDocument();
  await userEvent.click(page.getByRole("menuitemradio", { name: "Supervised" }));
  const trigger = screen.getByRole("button", { name: "Permissions: Supervised" });
  await expect.element(trigger).toBeVisible();
  await expect
    .element(page.getByRole("menuitemradio", { name: "Supervised" }))
    .not.toBeInTheDocument();
  await userEvent.click(trigger);
  await expect
    .element(page.getByRole("menuitemradio", { name: "Supervised" }))
    .toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
});

function PlanModePermissions(props: { readonly planModeSupported: boolean }) {
  const [planMode, setPlanMode] = useState(false);
  return (
    <ComposerContextPermissions
      environmentId={null}
      runtimeMode="approval-required"
      supportedRuntimeModes={undefined}
      instanceId={undefined}
      cwd={null}
      onRuntimeModeChange={() => {}}
      planMode={props.planModeSupported ? { enabled: planMode, onChange: setPlanMode } : null}
    />
  );
}

it("keeps the plan switch and the Plan button in step", async () => {
  await using screen = await render(<PlanModePermissions planModeSupported />, { router: false });
  const planButton = screen.getByRole("switch", { name: "Plan mode" });
  await expect.element(planButton).toHaveAttribute("aria-checked", "false");
  await userEvent.click(screen.getByRole("button", { name: "Permissions: Supervised" }));
  const planSwitch = page.getByRole("menuitemcheckbox", { name: /Plan first/ });
  await expect.element(planSwitch).toHaveAttribute("aria-checked", "false");
  await userEvent.click(planSwitch);
  await expect.element(planSwitch).toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(planButton).toHaveAttribute("aria-checked", "true");
});

it("turns plan mode on and off from the Plan toggle's label", async () => {
  await using screen = await render(<PlanModePermissions planModeSupported />, { router: false });
  const planSwitch = screen.getByRole("switch", { name: "Plan mode" });
  const planLabel = screen.getByText("Plan", { exact: true });
  await userEvent.click(planLabel);
  await expect.element(planSwitch).toHaveAttribute("aria-checked", "true");
  await userEvent.click(planLabel);
  await expect.element(planSwitch).toHaveAttribute("aria-checked", "false");
});

it("offers no plan switch for a provider without plan mode", async () => {
  await using screen = await render(<PlanModePermissions planModeSupported={false} />, {
    router: false,
  });
  await userEvent.click(screen.getByRole("button", { name: "Permissions: Supervised" }));
  await expect
    .element(page.getByRole("menuitemradio", { name: "Supervised" }))
    .toHaveAttribute("aria-checked", "true");
  await expect
    .element(page.getByRole("menuitemcheckbox", { name: /Plan first/ }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("switch", { name: "Plan mode" })).not.toBeInTheDocument();
});

function ModeControls(props: { readonly planMode: boolean }) {
  return (
    <ComposerPermissionsScope
      limitsFor={null}
      planMode={{ enabled: props.planMode, onChange: () => {} }}
    >
      <ComposerFooterModeControls
        runtimeMode="full-access"
        runtimeModeOptions={options}
        accessDisplay="label"
        onRuntimeModeChange={() => {}}
      />
    </ComposerPermissionsScope>
  );
}

it("shows the permissions chip and an unpressed Plan button while plan mode is off", async () => {
  await using screen = await render(<ModeControls planMode={false} />, { router: false });
  await expect
    .element(screen.getByRole("button", { name: "Permissions: Full access" }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("switch", { name: "Plan mode" }))
    .toHaveAttribute("aria-checked", "false");
});
