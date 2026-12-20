# Tourtois

**The desktop for your AI Apps.** Open Grove, Prints, Inkcap and Shed side by
side in one browser tab, on one Computer, and arrange them the way you work.

![The Tourtois desktop for a Team called Fernwood Garden Co.: Grove with a planting-plan conversation, a Prints wall of photographs, Inkcap editing garden.ts and Shed's terminal, tiled together](docs/media/desktop.png)

## Why you'd want it

- **Everything in one place.** A launcher, a top bar and windows for every App
  you install, so your agents, files, images and terminal sit side by side.
- **Arrange it your way.** Choose **Tiled** or **Floating** from **Layout**:
  drag, resize, zoom, minimize and restore. A minimized App keeps running.
- **Works on a phone.** Apps open as a full-screen sheet, and **Show desktop**
  brings you back without losing unsaved work.
- **Safe by design.** Every App other than Tourtois runs in its own sandboxed
  frame, and System Settings shows which permissions each App holds.
- **Yours to change.** Fork Tourtois, edit it and install your version.

## Quick start

Tourtois is the shell of [Oyster](https://github.com/fungi-computer/oyster), the
open App host that runs on your own Cloudflare account. When you sign in to an
Oyster, Tourtois is what you see. On a deployed Oyster (see the
[Oyster quick start](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)):

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx oyster install-apps
```

Sign in at `$OYSTER_URL/login` with the owner key. To look around first, run the
real desktop with sample data from a Fungi monorepo checkout with dependencies
installed:

```sh
pnpm workbench:prepare
pnpm exec ladle serve --port 61983
```

Then open
<http://localhost:61983/?story=desktop--workspace&mode=preview&theme=light>.
This is sample data (a sample Team desktop with the launcher and a Grove
window), not a live Oyster.

## Common tasks

- Launch Apps from the **Launcher** on the desktop or from the top bar.
- Arrange windows **Tiled** or **Floating** from the **Layout** menu: drag,
  resize, zoom one window, minimize it and bring it back. A minimized App keeps
  running, so restoring it never reloads it.
- Use the focused App's own menus in the top bar.
- Keep small live views of Apps on the desktop, such as Grove's inbox, and
  **Arrange desktop** to add, move, resize and remove them.
- Open **System Settings…** from the mushroom menu for App permissions, keys and
  agent connectors.
- On a phone, Apps open as a full-screen sheet over the desktop, and **Show
  desktop** brings it back without losing unsaved work.

<img alt="Tourtois on a phone in the light theme: Grove open as a full-screen sheet with a planting-plan conversation" src="docs/media/desktop-phone.png" width="300">

Tourtois is a trusted shell. Every other App runs in its own sandboxed,
cross-origin frame, but Tourtois runs in the host's own page with your
permissions there. Pick a shell you trust: it can do anything you can on that
host.

## Where next

Every installed App opens as a window here; each App's own README (Grove,
Prints, Inkcap, Shed, Trellis and Bonsai) says what it does.

## Reference

### Get it

Tourtois installs with the other starter Apps, first of all. On a deployed
Oyster (see the
[Oyster quick start](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)),
run:

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx oyster install-apps
```

The installer clones this repository and the six others, seeds each on your
Oyster with `git push`, builds them on your Computer and installs them. Sign in
at `$OYSTER_URL/login` with the owner key and your Oyster opens on Tourtois. Run
`install-apps` again to update; each App keeps its data.

### Change it

Every installed App is also a template you can fork on your own Oyster,
including the desktop. Fork Tourtois into a Bonsai repository and clone it with
ordinary `git`:

```sh
curl -X POST -H "Authorization: Bearer $OYSTER_OWNER_KEY" -H 'content-type: application/json' \
  -d '{"appId":"app_tourtois","name":"my-tourtois"}' \
  $OYSTER_URL/apps/bonsai/methods/apps.fork
git -c http.extraHeader="Authorization: Bearer $OYSTER_OWNER_KEY" \
  clone $OYSTER_URL/git/bonsai/my-tourtois.git
```

The reply names your fork's App id and repository. Push your edits, open the
repository in Bonsai and choose **Settings**, then **Build & install** with that
App id and your commit as `git:<sha>`. Install the Release at `tourtois` to
replace the desktop. Building alone never changes what you see; only the install
does.

To work from GitHub instead, fork this repository and point the installer at
your forks with `--repositories <base URL>` and `--ref <branch or tag>`. The
installer reads all seven starter Apps from that base, so fork them under one
account.

### How a host mounts it

A Tourtois Release ships `shell.js` beside its `index.html`. The host imports
that module from its own origin and calls
`mountShell(root, { workbench, storage, methods })`, which renders the desktop
into the host's page with the host's workbench, Tourtois's own storage and its
methods. Tourtois's code loads as one lazy chunk behind that module, so no host
bundles it, and a fork mounts the same way.

Tourtois asks the host to mount each App in that App's own sandboxed frame,
under its own installation, Release and permissions. Tourtois imports no host
implementation package. Standalone App Permissions frame Oyster's own grants
page, also available without a shell; the changed Oyster and Tourtois ship
together. Other Settings sections still use their existing host-backed ports:
this repair does not frame Keys, MCP servers, Computers or the consent dialog.

### Agent tools

Agents can arrange your desktop. Through Oyster's MCP endpoint, or at
`POST $OYSTER_URL/apps/tourtois/methods/<name>` with a key (see
[Git, keys and MCP](https://github.com/fungi-computer/oyster#git-keys-and-mcp)),
they call:

| Method                                                             | What it does                                                    |
| ------------------------------------------------------------------ | --------------------------------------------------------------- |
| `layout.get` / `widgets.available`                                 | Reads the desktop and the live views Apps offer.                |
| `layout.place` / `layout.move` / `layout.resize` / `layout.remove` | Changes one item on the desktop.                                |
| `layout.launcher` / `layout.set` / `layout.reset`                  | Pins or hides launcher Apps, replaces the layout, or resets it. |

Each change names the revision it is based on, and a stale revision is refused
rather than overwriting a newer arrangement. In a connected browser, an agent's
change shows **Your Agent arranged the desktop** with **Undo** for ten seconds.

### Build and check

Tourtois is React and TypeScript. Windows and tiling come from
[Maosaico](https://github.com/fungi-computer/maosaico) and the controls from
[Caps](https://github.com/fungi-computer/caps).

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

[src/AppWorkbench.tsx](src/AppWorkbench.tsx) composes the App list, windows and
layout. [src/shell-module.ts](src/shell-module.ts) is the `mountShell` entry,
[src/platform-controls.tsx](src/platform-controls.tsx) the Settings window, and
[src/settings-sections.ts](src/settings-sections.ts) the Settings pages a host
can supply. The agent tools are in [backend/methods.ts](backend/methods.ts), and
[package.json](package.json) declares what the shell asks of its host.

#### Open windows and new versions

The directory refreshes every minute while the desktop is visible, every three
seconds while starter Apps are installing, and on host change notifications. A
changed active Release leaves the existing App mounted and offers **New version
available — Reload** in its existing window footer. The footer already owns host
status; the header remains the App's navigation and window controls.

Reload uses Oyster's ordinary window replacement and asks the mounted App's
close veto before disposing it. Refusal leaves the old window and the Reload
offer intact. Acceptance mounts the active Release; closing and reopening also
uses the active Release without a notice. If a reopen races a Release update,
the shell refreshes a refused stale launch through its existing bounded
selection recovery before opening the current Release. This does not transfer
unsaved memory or preserve obsolete backend authority. Permission changes and
explicit selection-changed recovery retain their existing reconciliation
behavior.

With the Tourtois workbench running, `pnpm test:window-new-version` exercises
the directory change, footer action and reopen at desktop and phone widths.
`test/window-status-bar.test.tsx` proves the Reload close veto.

### License

MIT. See [LICENSE](LICENSE).

## This repository

This repository is generated from the App's directory in the Fungi monorepo
for each release. Its `@fungi.computer` dependencies are pinned to their
published versions and `pnpm-lock.yaml` resolves them from npm, so
`pnpm install --frozen-lockfile` and `pnpm build` work here, and
`oyster install-apps` builds it. The App's tests share fixtures with the
rest of the monorepo, so they run there and are not part of this repository.
