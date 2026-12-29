import {
  ShiitakeAvatar,
  type AvatarState,
} from "@fungi.computer/parakeet/agent-head";
import type { SpriteService } from "@fungi.computer/sprite";
import type { Avatar } from "@fungi.computer/sprite/avatar";
import { createContext, useContext, type CSSProperties } from "react";

/**
 * Replaces the shared Shiitake sprite service for every preview below it;
 * a host or test that must not draw live sprites supplies a fake. Absent, previews
 * use Parakeet's shared service.
 */
export const AvatarSpriteServiceContext = createContext<
  SpriteService | undefined
>(undefined);

/**
 * Member and picker previews use Parakeet's shared avatar mapper and service.
 * With no avatar it is Shiitake the mascot, the live stand-in while an Agent's
 * own look is still being read.
 */
export function AvatarPreview({
  avatar,
  activity = "idle",
  expression = avatar?.expression ?? "normal",
  performance,
  className,
  style,
}: {
  avatar?: Avatar | null;
  activity?: string;
  expression?: string;
  /** The pose and gesture to play; absent, the activity moves the face. */
  performance?: AvatarState["performance"];
  className?: string;
  style?: CSSProperties;
}) {
  const service = useContext(AvatarSpriteServiceContext);
  return (
    <span
      className={className}
      style={{ display: "block", ...style }}
      aria-hidden="true"
    >
      <ShiitakeAvatar
        avatar={avatar ?? null}
        className="h-full w-full"
        {...(service ? { service } : {})}
        state={
          performance === undefined
            ? { activity, expression }
            : { activity, expression, performance }
        }
      />
    </span>
  );
}
