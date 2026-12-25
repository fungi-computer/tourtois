import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@fungi.computer/caps/components/dropdown-menu";
import { useLayer } from "@fungi.computer/maosaico";
import { Ellipsis, GitFork } from "lucide-react";
import type { AppForkChoice } from "./useAppForkControls.js";

/** The Fork row every App menu shares. */
export function AppForkItem({ pending, start }: AppForkChoice) {
  return (
    <DropdownMenuItem disabled={pending} onSelect={start}>
      <GitFork size={16} aria-hidden="true" />
      {pending ? "Forking…" : "Fork"}
    </DropdownMenuItem>
  );
}

/** One App's own actions, for a place that has no menu of its own. */
export function AppForkMenu({
  name,
  fork,
}: {
  name: string;
  fork: AppForkChoice;
}) {
  const container = useLayer("popover");
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <IconButton
            size="sm"
            icon={<Ellipsis />}
            aria-label={`App actions for ${name}`}
          />
        }
      />
      <DropdownMenuContent container={container} align="end">
        <AppForkItem {...fork} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
