import { requestIds } from "./team-directory.js";
import { useEffect, useState } from "react";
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
type Confirmation = Readonly<{
  site: SiteInfo;
  kind: "public" | "delete" | "rotate";
}>;

export function Sites({ port }: { port: SitesPort }) {
  const client = useQueryClient();
  const queryKey = ["tourtois", "sites", port.scope] as const;
  const sites = useQuery({
    queryKey,
    queryFn: () => port.list(),
    staleTime: 0,
  });
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  useEffect(() => {
    if (sites.error)
      toast.error(failureMessage("Sites could not load", sites.error), {
        toasterId: WORKBENCH_NOTICES,
      });
  }, [sites.error]);
  const mutation = useMutation({
    mutationFn: (command: SiteMutationRequest) => port.change(command),
    onSuccess: async () => {
      setConfirmation(null);
      await client.invalidateQueries({ queryKey });
    },
    onError: (cause) =>
      toast.error(failureMessage("The Site action failed", cause), {
        toasterId: WORKBENCH_NOTICES,
      }),
  });
  const change = (
    site: SiteInfo,
    kind: "public" | "unlisted" | "rotate" | "delete",
  ) => {
    const requestId = requestIds.request.generate();
    mutation.mutate(
      kind === "public" || kind === "unlisted"
        ? {
            kind: "visibility",
            siteId: site.siteId,
            visibility: kind,
            requestId,
          }
        : { kind, siteId: site.siteId, requestId },
    );
  };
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
        Pages and services your Agents published. Sites are public or unlisted.
      </p>
      {sites.isPending ? <p role="status">Loading Sites…</p> : null}
      {sites.isError ? (
        <Button
          variant="ghost"
          onClick={() => {
            void sites.refetch();
          }}
        >
          Retry loading Sites
        </Button>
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
            <span className="tourtois-site-visibility">
              {site.visibility === "public" ? "Public" : "Unlisted"}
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
                  {port.canManage ? (
                    <DropdownMenuItem
                      disabled={mutation.isPending}
                      aria-label={`Change visibility of ${site.name}`}
                      onSelect={() => {
                        if (site.visibility === "unlisted")
                          setConfirmation({ site, kind: "public" });
                        else change(site, "unlisted");
                      }}
                    >
                      {site.visibility === "public" ? "Unlist" : "Publish"}
                    </DropdownMenuItem>
                  ) : null}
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
          <DialogTitle>
            {confirmation?.kind === "delete"
              ? "Delete Site?"
              : confirmation?.kind === "rotate"
                ? "Rotate share link?"
                : "Make Site public?"}
          </DialogTitle>
          <DialogDescription>
            {confirmation?.kind === "delete"
              ? `Delete “${confirmation.site.name}”? Its links will stop working and its name cannot be reused.`
              : confirmation?.kind === "rotate"
                ? `Replace the share link for “${confirmation.site.name}”? The old link will stop working.`
                : `Anyone will be able to open “${confirmation?.site.name ?? ""}”. Its unlisted link will stop working.`}
          </DialogDescription>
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
              {confirmation?.kind === "delete"
                ? "Delete Site"
                : confirmation?.kind === "rotate"
                  ? "Rotate link"
                  : "Make public"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
