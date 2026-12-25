import type { ReactNode } from "react";
import { useRef } from "react";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";

/** Asks before a Settings change that nothing on the page can take back. */
export function SettingsConfirm({
  open,
  title,
  description,
  confirmLabel,
  busy = false,
  destructive = true,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  /** What stops working, and whether it can come back. */
  description: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  /** Off for a question that only brings something back. */
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent forceBackdrop initialFocus={cancel}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose ref={cancel} render={<Button variant="ghost" />}>
            Cancel
          </DialogClose>
          <Button
            variant={destructive ? "destructive" : "primary"}
            disabled={busy}
            onClick={() => {
              onClose();
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
