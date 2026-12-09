import { useGT } from "gt-react";
import { CheckIcon, GlobeIcon } from "lucide-react";

import { useEnvironmentIdentities } from "../../state/environments";
import { useWindowScopeStore } from "../tabs/windowScopeStore";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SidebarHeaderIconButton } from "./SidebarThreadHeader";

export function SidebarEnvironmentScopePicker() {
  const gt = useGT();
  const environments = useEnvironmentIdentities();
  const environmentIds = useWindowScopeStore((state) => state.environmentIds);
  const setEnvironmentIds = useWindowScopeStore((state) => state.setEnvironmentIds);
  const toggleEnvironmentId = useWindowScopeStore((state) => state.toggleEnvironmentId);

  if (environments.length <= 1 && environmentIds.length === 0) {
    return null;
  }

  const labelById = new Map<string, string>(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  const knownIds = new Set<string>(environments.map((environment) => environment.environmentId));
  const options = [
    ...environments.map((environment) => ({
      environmentId: environment.environmentId as string,
      label: environment.label,
    })),
    ...environmentIds
      .filter((id) => !knownIds.has(id))
      .map((id) => ({
        environmentId: id,
        label: id,
      })),
  ];

  const isFiltered = environmentIds.length > 0;
  const activeLabels = environmentIds.map((id) => labelById.get(id) ?? id);
  const buttonLabel = isFiltered
    ? gt`Environments: ${{ environments: activeLabels.join(", ") }}`
    : gt`Environments`;

  return (
    <Menu>
      <MenuTrigger render={<SidebarHeaderIconButton label={buttonLabel} />}>
        <span className="relative flex shrink-0 items-center justify-center">
          <GlobeIcon className="size-4" />
          {isFiltered ? (
            <span
              aria-hidden
              className="pointer-events-none absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-primary"
            />
          ) : null}
        </span>
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuItem onClick={() => setEnvironmentIds([])}>
          {!isFiltered ? (
            <CheckIcon className="size-3.5 shrink-0" aria-hidden />
          ) : (
            <span className="size-3.5 shrink-0" aria-hidden />
          )}
          <MenuItemLabel>{gt`All environments`}</MenuItemLabel>
        </MenuItem>
        {options.length > 0 ? <MenuSeparator /> : null}
        {options.map((environment) => {
          const isSelected = environmentIds.includes(environment.environmentId);
          return (
            <MenuItem
              key={environment.environmentId}
              onClick={(event) => {
                if (event.shiftKey) {
                  toggleEnvironmentId(environment.environmentId);
                } else if (
                  environmentIds.length === 1 &&
                  environmentIds[0] === environment.environmentId
                ) {
                  setEnvironmentIds([]);
                } else {
                  setEnvironmentIds([environment.environmentId]);
                }
              }}
            >
              {isSelected ? (
                <CheckIcon className="size-3.5 shrink-0" aria-hidden />
              ) : (
                <span className="size-3.5 shrink-0" aria-hidden />
              )}
              <MenuItemLabel>{environment.label}</MenuItemLabel>
            </MenuItem>
          );
        })}
      </MenuPopup>
    </Menu>
  );
}
