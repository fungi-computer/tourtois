import { ShellMenuBar } from "./menu-bar.js";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { Home } from "lucide-react";
import { Button } from "@fungi.computer/caps/components/button";
import { MaosaicoRank, useLayer } from "@fungi.computer/maosaico";
import { useState, type ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
} from "@fungi.computer/caps/components/dropdown-menu";
import { FocusedAppMenus } from "./FocusedAppMenus.js";
import { MushroomMark } from "./MushroomMark.js";
import { QuickChatButton, type QuickChatFace } from "./QuickChatButton.js";
import { DesktopNoticeMenu } from "./desktop-notices.js";
import { TeamCreditMeter } from "./team-credit-meter.js";

/** Presentation only: window state and command ownership stay with their owners. */
const noChat: QuickChatFace = { agent: null, phase: null };

export function DesktopMenuBar({
  phone = false,
  teamName,
  focusedId,
  title,
  appBar,
  tiled,
  onLayoutChange,
  onRestoreLayout,
  onArrangeDesktop,
  launcherEditor,
  onQuickChat,
  chat = noChat,
  focusedControls,
  onOpenSettings,
  onEditAvatar,
  systemMenuItems,
  onShowDesktop,
}: {
  /** A phone folds an open App's menus into that App's own key. */
  phone?: boolean;
  teamName: string;
  focusedId: string | null;
  title: string;
  appBar: ReactNode;
  tiled: boolean;
  onLayoutChange?: ((tiled: boolean) => void) | undefined;
  onRestoreLayout?: (() => void) | undefined;
  /** Opens the desktop's own arrange mode, a Layout-menu command. */
  onArrangeDesktop?: (() => void) | undefined;
  /** Edits the existing launcher preferences through the desktop owner. */
  launcherEditor?:
    Readonly<{ available: boolean; open: () => void }> | undefined;
  /** Quick chat: opens Grove's window, or brings it forward. */
  onQuickChat?: (() => void) | undefined;
  /** The Agent Quick chat shows, and what its chat is doing. */
  chat?: QuickChatFace;
  focusedControls?: ReactNode;
  onOpenSettings: () => void;
  /** Absent when the host offers no avatar Settings. */
  onEditAvatar?: (() => void) | undefined;
  systemMenuItems?: ReactNode;
  onShowDesktop?: (() => void) | undefined;
}) {
  const popover = useLayer("popover");
  const [systemOpen, setSystemOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  return (
    <ShellMenuBar>
      <DropdownMenu
        modal={false}
        open={systemOpen}
        onOpenChange={setSystemOpen}
      >
        <DropdownMenuTrigger
          className="tourtois-system-menu-trigger"
          render={<Button size="menubar" variant="ghost" />}
          aria-label="Team and account menu"
          aria-description={"Current Team: " + teamName}
          title={teamName}
        >
          <MushroomMark />
          <span className="tourtois-team-name truncate">{teamName}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          container={popover}
          // A sibling App click keeps focus there; Escape still returns here.
          finalFocus={(interaction) =>
            interaction === "keyboard" && document.hasFocus()
          }
        >
          <DropdownMenuItem onSelect={onOpenSettings}>
            Settings…
          </DropdownMenuItem>
          {onEditAvatar ? (
            <DropdownMenuItem onSelect={onEditAvatar}>
              Edit avatar…
            </DropdownMenuItem>
          ) : null}
          {systemMenuItems}
        </DropdownMenuContent>
      </DropdownMenu>
      {appBar}
      {onShowDesktop ? (
        <IconButton
          size="responsive"
          icon={<Home />}
          aria-label="Show desktop"
          title="Show desktop"
          onClick={onShowDesktop}
        />
      ) : null}
      <strong className="tourtois-focused-app">{title}</strong>
      <div className="tourtois-menu-strip">
        {phone ? null : (
          <FocusedAppMenus key={`menus:${focusedId ?? "shell"}`} />
        )}
        {onLayoutChange ||
        onRestoreLayout ||
        onArrangeDesktop ||
        launcherEditor ? (
          <DropdownMenu
            key={`window:${focusedId ?? "shell"}`}
            modal={false}
            open={layoutOpen}
            onOpenChange={setLayoutOpen}
          >
            <DropdownMenuTrigger
              data-layout-menu
              render={<Button size="menubar" variant="ghost" />}
            >
              Layout
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              container={popover}
              finalFocus={(interaction) =>
                interaction === "keyboard" && document.hasFocus()
              }
            >
              {onLayoutChange ? (
                <>
                  <DropdownMenuCheckboxItem
                    checked={tiled}
                    onCheckedChange={() => {
                      onLayoutChange(true);
                      setLayoutOpen(false);
                    }}
                  >
                    Tiled
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem
                    checked={!tiled}
                    onCheckedChange={() => {
                      onLayoutChange(false);
                      setLayoutOpen(false);
                    }}
                  >
                    Floating
                  </DropdownMenuCheckboxItem>
                </>
              ) : null}
              {onRestoreLayout ? (
                <DropdownMenuItem onSelect={onRestoreLayout}>
                  Restore layout
                </DropdownMenuItem>
              ) : null}
              {onArrangeDesktop ? (
                <DropdownMenuItem onSelect={onArrangeDesktop}>
                  Arrange desktop
                </DropdownMenuItem>
              ) : null}
              {launcherEditor?.available ? (
                <DropdownMenuItem onSelect={launcherEditor.open}>
                  Edit launcher
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <TeamCreditMeter phone={phone} />
      {onQuickChat ? (
        <QuickChatButton chat={chat} onOpen={onQuickChat} />
      ) : null}
      {focusedControls}
      <MaosaicoRank layer="popover" className="tourtois-notice-rank">
        <DesktopNoticeMenu />
      </MaosaicoRank>
    </ShellMenuBar>
  );
}
