import { toast } from "@fungi.computer/caps/components/toaster";
import { useCallback, useEffect, useRef } from "react";
import { WORKBENCH_NOTICES } from "./app-toast.js";

/** What a person asked for, and the answer everyone who asks for it shares. */
type Wish<Request> = {
  request: Request;
  readonly answer: Promise<boolean>;
};

/**
 * Opens an App for a request. A new Team gets its Apps one after another, so a
 * person can ask before the App is there: the wish then stays until it
 * appears, and the latest request with the same key is the one that opens.
 * Resolves `false` only once every App is set up and there is still none that
 * can open.
 */
export function useAppWish<Request>(input: {
  /** Whether the shown App directory still has Apps to come. */
  settingUp: boolean;
  /** Waits for a render with another App directory; `false` when none comes. */
  nextDirectory: () => Promise<boolean>;
  /** Opens the App, or `null` when this render has none that can open. */
  open: (request: Request) => Promise<void> | null;
  /** Requests that share a key are one wish. */
  keyOf: (request: Request) => string;
  /** The notice while the wish waits. */
  waiting: string;
}): (request: Request) => Promise<boolean> {
  const latest = useRef(input);
  latest.current = input;
  const wishes = useRef(new Map<string, Wish<Request>>());
  useEffect(() => {
    const open = wishes.current;
    return () => {
      for (const key of open.keys()) toast.dismiss(noticeId(key));
    };
  }, []);
  return useCallback(async (request) => {
    const key = latest.current.keyOf(request);
    const wished = wishes.current.get(key);
    if (wished !== undefined) {
      wished.request = request;
      return wished.answer;
    }
    const opening = latest.current.open(request);
    if (opening !== null) {
      await opening;
      return true;
    }
    const granted = async (): Promise<boolean> => {
      for (;;) {
        if (latest.current.settingUp)
          toast.loading(latest.current.waiting, {
            id: noticeId(key),
            toasterId: WORKBENCH_NOTICES,
            description: "Your Apps are still being set up.",
            duration: Infinity,
          });
        if (!(await latest.current.nextDirectory())) return false;
        const opened = latest.current.open(
          wishes.current.get(key)?.request ?? request,
        );
        if (opened === null) continue;
        // From here another request is one to an open window.
        wishes.current.delete(key);
        toast.dismiss(noticeId(key));
        await opened;
        return true;
      }
    };
    const answer = granted().finally(() => {
      wishes.current.delete(key);
      toast.dismiss(noticeId(key));
    });
    wishes.current.set(key, { request, answer });
    return answer;
  }, []);
}

const noticeId = (key: string) => `${key}-waiting`;
