import { CommandDialogs, type ShellCommandState } from "./command-dialogs.js";
import { useLayer } from "@fungi.computer/maosaico";
import type { WhistleCommand, WhistleSnapshot } from "@fungi.computer/whistle";
import { Sigil, isSigilName } from "@fungi.computer/sigils";
import {
  backBinding,
  forwardBinding,
  shellCommands,
  type ShellActions,
} from "@fungi.computer/nacre/commands";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { TourtoisAppSurfaceHost } from "./app-surface.js";
import { AppIcon } from "./app-icon.js";
import { installShellKeys } from "@fungi.computer/nacre/keys";

/** A tooltip naming the leader chord for `binding`, e.g. "Back (Ctrl K, then [)". */
function chordHint(name: string, binding: string): string {
  const key = binding.slice("<leader>".length);
  return `${name} (${isMac() ? "⌘K" : "Ctrl K"}, then ${key})`;
}

/** The Back hint for this platform. */
export function backHint(): string {
  return chordHint("Back", backBinding);
}

/** The Forward hint for this platform, the matching chord to Back's. */
export function forwardHint(): string {
  return chordHint("Forward", forwardBinding);
}

const noop = () => undefined;

/**
 * The keys that run a shell command on this platform, read from its own
 * declaration so a hint can never name a binding the shell does not have:
 * `["Ctrl", "K", "O"]` for the leader chord, `["Ctrl", "K"]` for `mod+k`.
 */
export function shellCommandKeys(commandId: string): readonly string[] {
  const binding = shellCommands({
    openApp: noop,
    showKeys: noop,
    showCommandLine: noop,
    focusStep: noop,
    swapStep: noop,
    toggleZoom: noop,
  }).find((command) => command.id === commandId)?.projections?.bindings
    ?.values[0];
  const modifier = isMac() ? "⌘" : "Ctrl";
  if (binding === undefined) return [];
  if (binding.startsWith("<leader>"))
    return [modifier, "K", binding.slice("<leader>".length).toUpperCase()];
  if (binding.startsWith("mod+"))
    return [modifier, binding.slice("mod+".length).toUpperCase()];
  return [];
}

const emptySnapshot: WhistleSnapshot = Object.freeze({
  bindings: Object.freeze([]),
  palette: Object.freeze([]),
  slash: Object.freeze([]),
  help: Object.freeze([]),
  menu: Object.freeze([]),
  agent: Object.freeze([]),
});
const noSubscription = () => () => undefined;
const emptyReader = () => emptySnapshot;

function isMac(): boolean {
  return /Mac|iPhone|iPad/u.test(navigator.userAgent);
}

/**
 * Register the shell's commands, dispatch their direct chords from the host
 * document, and own the which-key and `:` line open state.
 */
export function useShellCommands(
  host: TourtoisAppSurfaceHost | null,
  actions: Omit<
    ShellActions,
    "showKeys" | "showCommandLine" | "back" | "forward"
  > &
    Readonly<{
      back: () => void;
      forward: () => void;
      showDesktop: () => Promise<void>;
    }>,
): ShellCommandState {
  const [keysOpen, setKeysOpen] = useState(false);
  const [commandLineOpen, setCommandLineOpen] = useState(false);
  const keysOpenRef = useRef(keysOpen);
  keysOpenRef.current = keysOpen;
  const active = useSyncExternalStore(
    host?.subscribe ?? noSubscription,
    host?.active ?? emptyReader,
    host?.active ?? emptyReader,
  );
  // Commands register once per host; each run reads the latest behavior.
  const latest = useRef(actions);
  latest.current = actions;
  const commands = useMemo(
    (): readonly WhistleCommand<never>[] => [
      ...shellCommands({
        openApp: () => {
          setKeysOpen(false);
          setCommandLineOpen(false);
          latest.current.openApp();
        },
        // The leader twice opens the `:` line, like tmux's prefix-prefix.
        showKeys: () => {
          const again = keysOpenRef.current;
          setKeysOpen(!again);
          setCommandLineOpen(again);
        },
        showCommandLine: () => {
          setKeysOpen(false);
          setCommandLineOpen(true);
        },
        focusStep: (step) => {
          latest.current.focusStep(step);
        },
        swapStep: (step) => {
          latest.current.swapStep(step);
        },
        toggleZoom: () => {
          latest.current.toggleZoom();
        },
        back: () => {
          latest.current.back();
        },
        forward: () => {
          latest.current.forward();
        },
      }),
      {
        id: "desktop.show",
        title: "Show desktop",
        category: "Window",
        description:
          "Hide visible Apps, or restore the Apps hidden by Show desktop.",
        projections: {
          bindings: { values: ["<leader>d"], order: 9 },
          palette: { order: 18 },
          help: { order: 9 },
        },
        handler: async () => {
          setKeysOpen(false);
          setCommandLineOpen(false);
          await latest.current.showDesktop();
        },
      },
    ],
    [],
  );
  useEffect(() => host?.registerShellCommands?.(commands), [host, commands]);
  useEffect(
    () => (host ? installShellKeys(document.body, host, isMac()) : undefined),
    [host],
  );
  return { active, keysOpen, setKeysOpen, commandLineOpen, setCommandLineOpen };
}

/** Draw the shared shell dialogs in Tourtois's dialog layer. */
export function ShellCommandDialogs(
  props: Omit<Parameters<typeof CommandDialogs>[0], "container" | "renderIcon">,
): React.JSX.Element {
  const container = useLayer("dialog");
  return (
    <CommandDialogs
      {...props}
      container={container}
      renderIcon={(roles, sigil) =>
        sigil && isSigilName(sigil) ? (
          <Sigil name={sigil} />
        ) : (
          <AppIcon roles={roles} />
        )
      }
    />
  );
}
