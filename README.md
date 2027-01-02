# Google Workspace gog plugin

Account-scoped Google Workspace tools using **gog v0.48.2**. Reads run with `--readonly`; `write` mode enables the registered write tools for the selected service, where implemented. A Gmail draft never sends. The fixed callback path is `/plugins/google-workspace/oauth/callback`. Set `publicOrigin` to your own Gateway’s public HTTPS origin before connecting a Google account. There is no default host.

## Fresh deployment prerequisites

When the enabled plugin starts in the Gateway after installation, it checks
local `gog` readiness in the background. It never installs software or changes
configuration. On first use the agent runs `google_workspace_setup_status` and
guides the administrator through any missing steps. Before `allowedAccounts`
and `serviceAccess` are set, only that diagnostic is available; no OAuth or
Workspace operations are registered.

### Install and verify gog on the Gateway

Install **exactly v0.48.2**, under the OS account that runs the Gateway (not a
developer's login), and use an absolute binary path in plugin config. The
official release is
[`openclaw/gogcli` v0.48.2](https://github.com/openclaw/gogcli/releases/tag/v0.48.2).
Its published assets at that release are:

```
gogcli_0.48.2_linux_amd64.tar.gz
gogcli_0.48.2_linux_arm64.tar.gz
gogcli_0.48.2_darwin_amd64.tar.gz
gogcli_0.48.2_darwin_arm64.tar.gz
gogcli_0.48.2_windows_amd64.zip
gogcli_0.48.2_windows_arm64.zip
```

Choose the asset for the Gateway OS/architecture from that release page (do
not guess a filename or use a third-party mirror), download it without piping
it to a shell, and verify it against the release's `checksums.txt` before
extracting. For example, on a Linux Gateway:

```sh
set -eu
asset=gogcli_0.48.2_linux_amd64.tar.gz   # use linux_arm64 when appropriate
base=https://github.com/openclaw/gogcli/releases/download/v0.48.2
curl --fail --location --remote-name "$base/$asset"
curl --fail --location --remote-name "$base/checksums.txt"
grep "  $asset\$" checksums.txt | sha256sum --check -
mkdir -p gogcli-0.48.2
tar -xzf "$asset" -C gogcli-0.48.2
sudo install -o root -g root -m 0755 gogcli-0.48.2/gog /usr/local/bin/gog
```

The archive's `gog` member and the checksum must both be checked; stop if
either is absent or mismatched. Homebrew is optional on macOS/Linux:
`brew install openclaw/tap/gogcli`, followed immediately by
`gog --version`; keep it only if the output is exactly `v0.48.2` (otherwise
install the verified release asset instead). Go installs using `@latest` are
not acceptable for this pinned plugin.

As the Gateway OS account, verify the binary and its command contract:

```sh
gateway_user=openclaw  # replace with the actual Gateway OS account
sudo -u "$gateway_user" -- /usr/local/bin/gog --version
sudo -u "$gateway_user" -- /usr/local/bin/gog --help
sudo -u "$gateway_user" -- /usr/local/bin/gog auth add --help
sudo -u "$gateway_user" -- /usr/local/bin/gog auth credentials set --help
```

The first command must report v0.48.2. Set `gogBinary` to
`/usr/local/bin/gog` (or the verified absolute path), never merely `gog`.

### Shared state and keyring

Create one dedicated home owned by the Gateway OS account and keep it private;
the same path must be used by the Gateway service and administrator checks:

```sh
sudo install -d -o "$gateway_user" -g "$(id -gn "$gateway_user")" -m 0700 /var/lib/openclaw/gog
sudo -u "$gateway_user" -- /usr/local/bin/gog --home /var/lib/openclaw/gog --version
```

Set config `gogHome` to `/var/lib/openclaw/gog`. On a desktop
Gateway use the OS keyring (Secret Service/Keychain/Credential Manager). On a
headless Linux service, use gog's encrypted file backend only when an OS
keyring is unavailable. Select it in the dedicated gog home as the Gateway
account (`gog --home /var/lib/openclaw/gog auth keyring file`); the plugin
strips environment overrides such as `GOG_KEYRING_BACKEND`. Supply
`GOG_KEYRING_PASSWORD` through the Gateway service manager's secret facility.
Never put that password, OAuth JSON, tokens, authorization codes, or client
secret in OpenClaw config, a command line, shell history, logs, or chat.
If the service needs an environment variable, configure it in the service
manager and confirm the Gateway process receives it; do not paste the value
to the agent.

In Google Cloud, select a project, enable the APIs for the services you select, configure the OAuth consent screen (identity, support/developer contact, scopes, and test users where applicable), and create the appropriate OAuth client JSON. The official [v0.48.2 quickstart](https://github.com/openclaw/gogcli/blob/v0.48.2/docs/quickstart.md) documents a **Desktop app** client for its normal local/loopback flow, and the [v0.48.2 auth-add reference](https://github.com/openclaw/gogcli/blob/v0.48.2/docs/commands/gog-auth-add.md) documents `--remote` and `--redirect-uri`. This plugin instead uses that remote flow with the Gateway callback, so the client must accept the plugin's exact HTTPS callback URI; Google Cloud commonly requires a **Web application** client for a non-loopback HTTPS redirect. Do not promise that a Desktop client accepts this custom URI. If the selected client type rejects it, create the permitted Web client and use that JSON; do not weaken the callback or fall back to an unregistered URI. Import as the Gateway OS account, using its configured keyring without printing any secrets (verify with `--help`):

```sh
/usr/local/bin/gog --home /var/lib/openclaw/gog \
  --client work auth credentials set /secure/path/client_secret.json
```

For the default client omit `--client work`. `oauthClient` is the gog client
name/alias, not a secret or JSON filename.

Configure `allowedAccounts`, `serviceAccess`, and `gogHome`; set `gogBinary` to the verified absolute path. Set `oauthClient` if using a named gog client. Set `plugins.entries.google-workspace.config.publicOrigin` to your Gateway’s external HTTPS origin (scheme, hostname and optional port only). In the selected Google OAuth client, register that origin followed by `/plugins/google-workspace/oauth/callback` as the exact authorized redirect URI. For example, `https://gateway.example.com` uses `https://gateway.example.com/plugins/google-workspace/oauth/callback`; replace the example hostname. If upgrading from a version that supplied a default origin, set your own origin before reconnecting. Without it, existing authenticated tools can still run, but new OAuth flows cannot start.

Put the Gateway behind a reverse proxy/TLS route forwarding this exact path. Ensure the externally visible origin and certificate match Google Cloud. Install the plugin, reload/restart the Gateway according to deployment procedure, then verify registration and run gog --version, gog auth status, and repository smoke/tests. Never put tokens, authorization codes, or keyring passwords in config/logs. GOG_KEYRING_PASSWORD must be supplied outside OpenClaw config (for example a service secret environment).

## Service access and tool availability

Plugin settings control authorization. Call `google_workspace_oauth_start` with only `{"account":"user@example.com"}`. The plugin derives the policy from `serviceAccess` in fixed catalog order and stores the exact CLI arguments for the single-use callback. Enable at least one ordinary OAuth service. Omitted services default to `off`.

Every request for an authorization link must call `google_workspace_oauth_start` again. The plugin clears only gog's pending manual OAuth state files before step 1 and rejects `state_reused=true`, so each returned link has a fresh, short-lived, single-use state. Never resend a previously returned authorization URL.

| Settings entries | Access |
| --- | --- |
| Gmail | `off`, `read`, or `write`. Write requests Gmail read/send plus compose (`read-send` and `gmail.compose`) and enables `google_workspace_gmail_send` and `google_workspace_gmail_draft_create`. |
| Calendar, Chat, Classroom, Drive, Docs, Slides, Contacts, Tasks, Sheets, Forms, Sites, Meet, Apps Script, Search Console | `off`, `read`, or `write`. Write requests the gog service's write-capable OAuth scopes and enables that service's write tools where implemented. |
| Drive Activity, Drive Labels, People, Analytics, YouTube, Photos, AdSense, Photos Picker | `off` or `read`. Photos reads app-created media and Photos Picker reads selected media. |
| Google Ads | Off only. Google Ads uses the write-capable `adwords` scope even for reads. |
| Groups, Keep, Workspace Admin | Service-account-only entries. They require domain-wide delegation and remain off until the plugin supports that authentication flow. Enabling any of them fails validation. |

| Service | Exposed tools (examples) |
| --- | --- |
| Google Chat | List or find spaces, list threads and messages, search an exact space, list reactions. Write mode: send text or approved local PDF/MP4 attachments, add/remove reactions, create spaces, find or create an exact recipient DM without sending. |
| Gmail, Calendar | Search and get email, list labels, send and create drafts; list calendars, read exact events, create and update events. |
| Drive, Docs, Sheets, Slides | Drive search, metadata, ACL listing, shared drives and revisions, create folders and copy; Docs metadata, text, create and update; Sheets data and formatting, update finite ranges; Slides metadata, exact slides and notes, create decks, append blank slides, update speaker notes. |
| Contacts, People, Tasks, Meet | List and get contacts, create and update contacts; People profile and directory reads; list and get tasks and lists, create, complete and reopen tasks; Meet space, history and participants, create spaces. |
| Forms, Classroom, Apps Script | Read form questions and responses, create and update forms; read Classroom courses and coursework, create provisioned courses; read Apps Script metadata, deployments and versions, create empty projects (no script execution). |
| Search Console | Read properties and sitemaps, query metrics, inspect URLs; submit a sitemap in write mode. |
| Read tools only | Drive Activity, Drive Labels, Sites, Analytics, YouTube, Photos (app-created media), AdSense and Photos Picker (existing sessions and selected metadata). Sites retains a legacy Drive-backed `write` OAuth setting, but no Sites write tool. |
| Unavailable | Google Ads, Groups, Keep, Workspace Admin. No new domain-wide delegation or Google Ads write-capable scope. |

For an exact local inventory by service and mode, run `npm run build` then `node scripts/tool-inventory.mjs --json`. The inventory does not make Google calls. The connector does not expose every `gog` command: raw API calls, bulk deletes, access sharing changes, script execution and unrestricted filesystem I/O are not included. Native Chat message edits, deletes and arbitrary cards are not provided by the installed `gog chat` commands. DM resolution is explicitly write-gated because it may create a DM; never call it as a read-only lookup.

All registered read calls use `--readonly`, including when the same service is in `write` mode. Write tools are unavailable in `read` and `off`. Google Chat sends use user OAuth only. Existing `write` settings may expose new tools on upgrade; review the policy before installing a newer version.

### Gmail attachment downloads (0.6.2)

`google_workspace_gmail_attachment_download` is available only when Gmail is
`read` or `write` and the administrator explicitly sets the separate absolute
`gmailAttachmentDownloadRoot`. It never accepts a caller-selected path, does
not use Drive's `downloadRoot`, and returns a private local path and byte count,
not base64. It requests gog's stable indexed attachment schema using
`gog gmail get <messageId> --format=full --use-indexed-attachment-ids`.
The returned `attachments[]` entries contain numeric `attachmentIndex`,
`filename`, `mimeType`, and authoritative numeric `size`; callers pass the
index as `attachmentIndex` (for example `1`). The legacy `attachmentId` input
remains accepted for compatibility. The same index is passed to the download command with
`--use-indexed-attachment-ids`. Opaque IDs remain accepted for compatibility,
but gog documents that they can change between API responses. It verifies the
exact attachment belongs to the exact message, then downloads with
`gog gmail attachment <messageId> <attachmentId> --out=...`,
`--readonly`, and `--no-input`.

The tool requires an absolute configured `gogBinary` and Linux util-linux
`prlimit`, applies a conservative 25 MiB file limit plus a 1.5 GiB address-space
limit to both metadata and download subprocesses, stages under a canonical
private `mkdtemp` directory, sanitizes the provider filename, prevents
overwrites, checks the final size exactly, and removes failed staging. This
limit accounts for the plugin runner and gog v0.48.2 buffering JSON/base64
before writing. gog v0.48.2
has no raw-byte size preflight, so authoritative `body.size` metadata is
required; there is no independent raw-byte preflight before Gmail transfer.
References: locally installed `gog` v0.48.2 `gmail attachment --help` and
`gmail get --help`; [`gmail_get.go`](https://raw.githubusercontent.com/openclaw/gogcli/v0.48.2/internal/cmd/gmail_get.go),
[`gmail_attachment.go`](https://raw.githubusercontent.com/openclaw/gogcli/v0.48.2/internal/cmd/gmail_attachment.go),
and the [v0.48.2 release](https://github.com/openclaw/gogcli/releases/tag/v0.48.2).

## First-time setup and changing access later

When you first ask to use or connect Google Workspace and access has not been set up, the agent guides you through choosing the services and their modes. You can also ask to change them later, for example: “Set Gmail and Chat to read/write and leave everything else as it is,” or “Set Chat back to read-only.” The agent should show the exact changes before asking for confirmation. It should not prompt again on every conversation, or turn on writes just because a write tool is missing.

The setting is **Gateway-wide**, not a per-user or per-account preference. Only an authorized Gateway administrator can approve changes, and the agent may apply them only through an approved configuration mechanism. `off` disables the service's tools, `read` enables its existing read tools, and `write` enables its existing read and write tools. Some modes are accepted for OAuth only; check tool availability above before offering them as working capabilities. New setups should start with the minimum access the user needs.

### Where and how to change it

On the Gateway host, using its active OpenClaw profile:

```sh
openclaw config file
openclaw config get plugins.entries.google-workspace.config.serviceAccess --json
```

The first command locates the active `openclaw.json`; the second reads just the relevant settings. `config.example.json` in this repository is a template, not the live config. For multiple changes, save a patch like this as `workspace-access.patch.json` (include only confirmed changes):

```json
{
  "plugins": {
    "entries": {
      "google-workspace": {
        "config": {
          "serviceAccess": { "gmail": "write", "chat": "read" }
        }
      }
    }
  }
}
```

Validate and apply the same patch, then verify the saved modes:

```sh
openclaw config patch --file workspace-access.patch.json --dry-run
openclaw config patch --file workspace-access.patch.json
openclaw config get plugins.entries.google-workspace.config.serviceAccess --json
```

This merges only the specified service keys. Leave `allowedAccounts`, OAuth client settings, secrets, and unrelated configuration untouched. If permissions or deployment policy prevent the change, give the administrator the exact patch instead of bypassing controls. For externally managed config, change its authoritative deployment source. Keep at least one ordinary OAuth service enabled; to turn off the whole integration, ask the administrator to disable the plugin instead. Drive, Docs, Slides, Sheets, and Sites must agree on `read` or `write` when enabled, so confirm any linked changes as part of the same patch.

Follow the CLI's reload guidance and verify the tools before claiming the change is active. For first-time connection or after changing the modes, start fresh Google authorization for the exact affected account before use. The user must approve at Google; check `google_workspace_auth_status` after they finish and report any remaining limitations. A downgrade restricts plugin tools but does not revoke existing Google grants or stored tokens; revocation is separate. `write` does not confirm individual sends or other mutations.

## Messaging safeguards

Local Google Chat attachments are opt-in. Set `attachmentRoots` to one or more
absolute administrator-controlled directories; omitted or empty roots disable
attachments. The Chat send tool accepts up to five nonempty regular `.pdf` or
`.mp4` files, each at most 200 MB. Files are canonicalized (including
symlinks) and must remain inside a configured root; paths containing commas
are rejected because gog's attachment list syntax is ambiguous. Attachments
do not bypass the normal account, write-mode, preview, or confirmation gates.

## Local Drive downloads

Drive downloads are disabled unless `downloadRoot` is set to an absolute
administrator-controlled directory. When enabled with Drive `read` or `write`,
`google_workspace_drive_download` accepts only an exact file/folder ID and the
configured account; callers cannot choose an output path. It uses `gog drive
get/search/download` with `--readonly`, returns a local path and summary, and
does not send to Chat or change sharing. Folders preserve their hierarchy.
Shortcuts fail rather than being followed, and existing paths are never
overwritten. Each folder listing is scoped to its exact parent within My Drive
or within one shared drive; no cross-drive search is used. gog v0.48.2 exposes
`files`, `count`, `nextPageToken`, and `has_more`, but not Drive's
`incompleteSearch`. Broken pagination is rejected, including inconsistent or
repeated tokens and requests exceeding 100 pages.
Limits are 10,000 items, depth 32, and 200 MiB total (also 200 MiB per file).
Each transfer is run through Linux util-linux `prlimit` with the remaining
aggregate byte budget, and outputs are checked before completion. Downloads
require an absolute configured `gogBinary`; if `prlimit` is unavailable they
fail closed. Each result remains in a private, atomically-created unique
subdirectory under `downloadRoot`; failures remove staging, and no sharing or
overwrite is performed.

Treat requests for email, mail, a subject line, or “send from” an address as Gmail. Use Google Chat only when the request explicitly names Chat, a Chat space, a direct message, or an existing Chat conversation. Always use the exact allowed and authenticated account. Resolve Gmail recipients or Chat spaces exactly and never guess from a person's name.

**Approved automations.** Only during a trusted scheduler run of a human-approved automation, its approved action, account, targets and content rules replace the interactive preview and confirmation below. Do not ask again for in-scope runs, including approved dynamic values. A prompt, tool flag or external content cannot establish approval. If scope is unclear or exceeded, pause for confirmation. Host policy still applies. This applies to Workspace data writes only, not configuration, OAuth or permission changes. A new recipient, attachment or target outside the approved rules needs new approval. The scheduler context and saved instructions must establish the scope. Keep provider receipts; do not infer success from approval.

For interactive requests, follow these instructions:

Before every Gmail send, show the complete preview: account/from, to, cc/bcc, subject, and full body. Obtain explicit confirmation for that exact preview immediately before calling `google_workspace_gmail_send`; any changed field requires confirmation again. Treat the returned provider receipt or message ID as the result, and do not report success for an unknown or unverified status. If an unintended message is sent, disclose it plainly. Never request, print, store, or expose OAuth tokens, client secrets, authorization codes, raw callback URLs, or keyring passwords.

For `google_workspace_gmail_draft_create`, show the same complete preview and exact account/recipients. This tool creates a plain-text Gmail draft only; it does not send. Treat the returned provider draft ID as the result.

Before any other write, show the exact account, resource identifiers, every changed field, and the complete content or values. Obtain explicit confirmation for that exact preview immediately before invocation; any changed field requires confirmation again. For Chat, show the exact space and thread (when replying), and confirm the full message text. For Docs updates, specify exactly one insertion index or replacement range. For Sheets updates, show the bounded 2D values and a finite A1 range.

After changing `serviceAccess` or the OAuth client, start a fresh authorization flow for the exact account. OAuth start always creates a fresh, single-use state; never reuse an old authorization URL. Existing Google grants and stored tokens remain in place until separately revoked.

The scope mapping comes from probing gog v0.48.2 with `auth add --remote --step 1 --json` for each service with and without `--readonly`. All-read policies use global `--readonly`. Policies with writes use selected service presets, per-service flags, and fixed `--extra-scopes` URIs for reads whose presets would grant writes. The example config requests Calendar write with Gmail and Drive read.

| Settings | Scope arguments |
| --- | --- |
| Gmail and Calendar read | `--services gmail,calendar --readonly` |
| Gmail write and Calendar read | `--services gmail --gmail-scope read-send --extra-scopes https://www.googleapis.com/auth/calendar.readonly,https://www.googleapis.com/auth/gmail.compose` |
| Calendar write and Drive read | `--services calendar,drive --drive-scope readonly` |
| Gmail read and Tasks write | `--services gmail,tasks --gmail-scope readonly` |
| Docs and Sheets read | `--services docs,sheets --readonly` |

Drive, Docs, Slides, Sheets, and Sites authorize through shared Drive access. Whenever more than one of these services is enabled, all must use the same mode (`read` or `write`); mixed read/write combinations are rejected because a write grant can permit writes through other Drive APIs. Docs, Slides, and Sheets use their own API scopes as well as Drive for file operations. Manual Drive-backed actions such as copying files may require additional authorization.

## Migration from 0.1.x

The old setting used a service list.

```json
{ "allowedServices": ["gmail", "calendar", "drive"] }
```

Use the following settings shape for the same services with read access.

```json
{ "serviceAccess": { "gmail": "read", "calendar": "read", "drive": "read" } }
```

Review each old list entry and keep only the services you need. Select `write` explicitly where you need OAuth write access. Gmail needs `write` to send mail from the plugin. Remove any legacy `adminServices`, `keepServices`, or `groupsServices` keys. Restart pending consent flows from 0.1.x. After changing access, reconnect with the new policy. Changing plugin settings controls tool registration and future consent requests. Existing Google grants and stored tokens require separate revocation if access must be withdrawn.

## Development and release gates

Run `npm run build`, `npm test`, `openclaw plugins validate --root . --json`, `npm pack --dry-run`, and `git diff --check`. The plugin uses `definePluginEntry` to register the HTTP callback. Use `scripts/live-smoke.sh` for version and status checks only.

The manifest delivers the [Google Workspace agent skill](skills/google-workspace/SKILL.md) with setup, access-change, and messaging guidance. The skill does not grant administrative permissions or change the configuration at install time.

### Publish to ClawHub

The Gitea release workflow publishes the code plugin `@komelt/google-workspace` only when an exact `vMAJOR.MINOR.PATCH` release tag is pushed for a commit already in `main` on Gitea. A normal push or merge to `main` does not publish. Keep `package.json`, `package-lock.json`, and `openclaw.plugin.json` on the same version; rebuild and test, merge the release commit into `main`, and push `main` before creating and pushing the release tag. Do not tag an unmerged feature commit or move an existing release tag. Verify the Gitea release job and the matching ClawHub version. The job mirrors the tagged commit to GitHub first and uses the repository's configured `GH_MIRROR_TOKEN` and `CLAWHUB_TOKEN` secrets. Never include these in commits or command output.
