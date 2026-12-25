import { requestIds } from "./team-directory.js";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@fungi.computer/caps/components/button";
import { KeycapButton } from "@fungi.computer/caps/components/keycap";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { SectionHeading } from "@fungi.computer/caps/blocks/section-heading";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@fungi.computer/caps/components/dialog";
import { toast } from "@fungi.computer/caps/components/toaster";
import { failureMessage } from "@fungi.computer/agar/errors";
import type {
  SiteInfo,
  SiteMutationRequest,
} from "@fungi.computer/puffball/publisher";
import { WORKBENCH_NOTICES } from "./app-toast.js";

/** The host supplies admitted Site projections and owns the transport. */
export type SitesPort = Readonly<{
  scope: string;
  /** Whether the viewer may change who sees a Site and replace its link. */
  canManage: boolean;
  canDelete: boolean;
  list(): Promise<readonly SiteInfo[]>;
  change(request: SiteMutationRequest): Promise<void>;
}>;
type Visibility = SiteInfo["visibility"];
type Confirmation = Readonly<{
  site: SiteInfo;
  kind: Exclude<Visibility, "private"> | "delete" | "rotate";
}>;

/** Who can open a Site, fewest people first. */
const AUDIENCES = [
  { visibility: "private", label: "Only your Team", action: "Only your Team" },
  { visibility: "unlisted", label: "Unlisted", action: "Make unlisted" },
  { visibility: "public", label: "Public", action: "Make public" },
] as const satisfies readonly Readonly<{
  visibility: Visibility;
  label: string;
  action: string;
}>[];
const audienceRank = (visibility: Visibility) =>
  AUDIENCES.findIndex((audience) => audience.visibility === visibility);

/** What each confirmation asks, naming who can open the Site afterwards. */
function confirmationText({ site, kind }: Confirmation) {
  switch (kind) {
    case "delete":
      return {
        title: "Delete Site?",
        description: `Delete “${site.name}”? Its links will stop working and its name cannot be reused.`,
        action: "Delete Site",
      };
    case "rotate":
      return {
        title: "Rotate share link?",
        description: `Replace the share link for “${site.name}”? The old link will stop working.`,
        action: "Rotate link",
      };
    case "unlisted":
      return {
        title: "Let people outside your Team open it?",
        description: `Anyone who has the link will be able to open “${site.name}”, without signing in. Search engines are told to skip it. You can choose “Only your Team” again here.`,
        action: "Make unlisted",
      };
    case "public":
      return {
        title: "Make Site public?",
        description:
          site.visibility === "private"
            ? `Anyone on the internet will be able to open “${site.name}”, without signing in. You can choose “Only your Team” again here.`
            : `Anyone will be able to open “${site.name}”. Its unlisted link will stop working.`,
        action: "Make public",
      };
  }
}

export function Sites({ port }: { port: SitesPort }) {
  const client = useQueryClient();
  const queryKey = ["tourtois", "sites", port.scope] as const;
  const sites = useQuery({
    queryKey,
    queryFn: () => port.list(),
    staleTime: 0,
  });
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const mutation = useMutation({
    mutationFn: (command: SiteMutationRequest) => port.change(command),
    // A refusal can mean the list is stale: read it again before another try.
    onSettled: async () => {
      setConfirmation(null);
      await client.invalidateQueries({ queryKey });
    },
    onError: (cause) =>
      toast.error(failureMessage("The Site action failed", cause), {
        toasterId: WORKBENCH_NOTICES,
      }),
  });
  const change = (site: SiteInfo, kind: Visibility | "delete" | "rotate") => {
    const requestId = requestIds.request.generate();
    const { siteId } = site;
    mutation.mutate(
      kind === "rotate" || kind === "delete"
        ? { kind, siteId, requestId }
        : {
            kind: "visibility",
            siteId,
            from: site.visibility,
            visibility: kind,
            requestId,
          },
    );
  };
  // Ask before more people can open a Site; closing it takes effect at once.
  const setAudience = (site: SiteInfo, visibility: Visibility) => {
    if (
      visibility !== "private" &&
      audienceRank(visibility) > audienceRank(site.visibility)
    )
      setConfirmation({ site, kind: visibility });
    else change(site, visibility);
  };
  const asked = confirmation === null ? null : confirmationText(confirmation);
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied", { toasterId: WORKBENCH_NOTICES });
    } catch (cause) {
      console.error("Site link copy failed", cause);
      toast.error(
        failureMessage("The browser could not copy the Site link", cause),
        { toasterId: WORKBENCH_NOTICES },
      );
    }
  };
  return (
    <section
      className="tourtois-settings-content tourtois-sites"
      aria-label="Sites"
    >
      <SectionHeading>Sites</SectionHeading>
      <p className="tourtois-settings-lede">
        Pages and services your Agents published, and who can open them.
      </p>
      {sites.isPending ? <p role="status">Loading Sites…</p> : null}
      {sites.isError ? (
        <div role="alert" className="tourtois-settings-notice">
          <p>{failureMessage("Sites could not load", sites.error)}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void sites.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {sites.data?.length === 0 ? (
        <p className="tourtois-settings-empty">
          No Sites yet. Ask an Agent to publish a page or service.
        </p>
      ) : null}
      <DataList density="compact" aria-label="Published Sites">
        {sites.data?.map((site) => (
          <DataRow key={site.siteId} className="tourtois-site-row">
            <a
              className="tourtois-site-name"
              href={site.visibility === "unlisted" ? site.shareUrl : site.url}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open ${site.name}`}
            >
              {site.name}
            </a>
            {site.visibility === "private" ? null : (
              <span className="tourtois-site-address">
                {new URL(site.url).hostname}
              </span>
            )}
            <span className="tourtois-site-visibility">
              {AUDIENCES[audienceRank(site.visibility)]?.label}
            </span>
            <KeycapButton
              density="compact"
              label="Copy"
              aria-label={`Copy link for ${site.name}`}
              onClick={() => {
                void copy(site.url);
              }}
            />
            {port.canManage ||
            port.canDelete ||
            site.visibility === "unlisted" ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <KeycapButton
                      density="compact"
                      label="⋯"
                      aria-label={`More actions for ${site.name}`}
                    />
                  }
                />
                <DropdownMenuContent align="end">
                  {site.visibility === "unlisted" ? (
                    <>
                      <DropdownMenuItem
                        aria-label={`Copy share link for ${site.name}`}
                        onSelect={() => {
                          void copy(site.shareUrl);
                        }}
                      >
                        Share
                      </DropdownMenuItem>
                      {port.canManage ? (
                        <DropdownMenuItem
                          disabled={mutation.isPending}
                          aria-label={`Rotate link for ${site.name}`}
                          onSelect={() => {
                            setConfirmation({ site, kind: "rotate" });
                          }}
                        >
                          Rotate
                        </DropdownMenuItem>
                      ) : null}
                    </>
                  ) : null}
                  {port.canManage
                    ? AUDIENCES.filter(
                        ({ visibility }) => visibility !== site.visibility,
                      ).map(({ visibility, action }) => (
                        <DropdownMenuItem
                          key={visibility}
                          disabled={mutation.isPending}
                          aria-label={`${action}: ${site.name}`}
                          onSelect={() => {
                            setAudience(site, visibility);
                          }}
                        >
                          {action}
                        </DropdownMenuItem>
                      ))
                    : null}
                  {port.canDelete ? (
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={mutation.isPending}
                      aria-label={`Delete ${site.name}`}
                      onSelect={() => {
                        setConfirmation({ site, kind: "delete" });
                      }}
                    >
                      Delete
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </DataRow>
        ))}
      </DataList>
      <Dialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setConfirmation(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{asked?.title}</DialogTitle>
          <DialogDescription>{asked?.description}</DialogDescription>
          <div className="flex justify-end gap-sm">
            <Button
              variant="ghost"
              disabled={mutation.isPending}
              onClick={() => {
                setConfirmation(null);
              }}
            >
              Cancel
            </Button>
            <Button
              disabled={mutation.isPending}
              onClick={() => {
                if (confirmation) change(confirmation.site, confirmation.kind);
              }}
            >
              {asked?.action}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
