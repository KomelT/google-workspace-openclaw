# Google Workspace gog plugin

Account-scoped Google Workspace tools using **gog v0.48.2**. Reads run with `--readonly`; Gmail write mode enables explicit send and plain-text draft creation, while draft creation never sends. The fixed callback path is `/plugins/google-workspace/oauth/callback`. The default public origin is `https://claw.podjetni.si`. Set `publicOrigin` if your reverse proxy publishes a different HTTPS origin.

## Fresh deployment prerequisites

Install gog v0.48.2 on the Gateway host and verify exact commands with gog --help. Set GOG_HOME to a dedicated directory and use the same GOG_HOME as the Gateway process. Use a secure OS keyring. Manage GOG_KEYRING_PASSWORD in the service manager/secret environment, never OpenClaw config, shell history, or this repository.

In Google Cloud, select a project, enable the APIs for the services you select, configure the OAuth consent screen (identity, support/developer contact, scopes, and test users where applicable), and create the appropriate OAuth client JSON. Import that JSON using the gog v0.48.2 command shown by gog auth --help; verify flags against that help output. oauthClient is the gog client name/alias, not a secret or JSON filename.

Configure `allowedAccounts`, `serviceAccess`, and `gogHome`. Set `oauthClient` and `publicOrigin` as needed. The authorized redirect URI must exactly equal the configured public origin plus /plugins/google-workspace/oauth/callback, including scheme, host, port, and path. The default exact URI is https://claw.podjetni.si/plugins/google-workspace/oauth/callback.

Put the Gateway behind a reverse proxy/TLS route forwarding this exact path. Ensure the externally visible origin and certificate match Google Cloud. Install the plugin, reload/restart the Gateway according to deployment procedure, then verify registration and run gog --version, gog auth status, and repository smoke/tests. Never put tokens, authorization codes, or keyring passwords in config/logs. GOG_KEYRING_PASSWORD must be supplied outside OpenClaw config (for example a service secret environment).

## Service access and tool availability

Plugin settings control authorization. Call `google_workspace_oauth_start` with only `{"account":"user@example.com"}`. The plugin derives the policy from `serviceAccess` in fixed catalog order and stores the exact CLI arguments for the single-use callback. Enable at least one ordinary OAuth service. Omitted services default to `off`.

Every request for an authorization link must call `google_workspace_oauth_start` again. The plugin clears only gog's pending manual OAuth state files before step 1 and rejects `state_reused=true`, so each returned link has a fresh, short-lived, single-use state. Never resend a previously returned authorization URL.

| Settings entries | Access |
| --- | --- |
| Gmail | `off`, `read`, or `write`. Write requests Gmail read/send plus compose (`read-send` and `gmail.compose`) and enables `google_workspace_gmail_send` and `google_workspace_gmail_draft_create`. |
| Calendar, Chat, Classroom, Drive, Docs, Slides, Contacts, Tasks, Sheets, Forms, Sites, Meet, Apps Script, Search Console | `off`, `read`, or `write`. Write requests the gog service's write-capable OAuth scopes for manual or future operations. |
| Drive Activity, Drive Labels, People, Analytics, YouTube, Photos, AdSense, Photos Picker | `off` or `read`. Photos reads app-created media and Photos Picker reads selected media. |
| Google Ads | Off only. Google Ads uses the write-capable `adwords` scope even for reads. |
| Groups, Keep, Workspace Admin | Service-account-only entries. They require domain-wide delegation and remain off until the plugin supports that authentication flow. Enabling any of them fails validation. |

The plugin registers read tools for enabled Gmail, Calendar, Chat, Drive, Drive Activity, Docs, Contacts, Tasks, Sheets, People, and Meet. Read calls use `--readonly`, including when the same service has write access. In `write` mode, bounded account-scoped operations are registered for Gmail send/draft, Calendar event create/update, Drive folder create/copy, Docs create/update, Sheets exact-range update, Contacts create, Forms create/update, Tasks create, Meet space create, and Chat message send. Write tools are unavailable in `read` and `off` modes. OAuth start and auth status are available with any valid configuration. People search requests read-only directory access alongside gog's profile scope.

Write gaps are intentional: Slides, Sites, Apps Script, Search Console, Classroom, Drive Activity, Drive Labels, People, Analytics, YouTube, Photos, AdSense, and Photos Picker have no plugin write tools in this checkout, despite some gog commands or OAuth write-capable presets. They remain configuration-only or read-only rather than exposing broad or unverified operations. Google Chat writes use user OAuth only; a tool parameter cannot authenticate user consent.

## Messaging safeguards

Treat requests for email, mail, a subject line, or “send from” an address as Gmail. Use Google Chat only when the request explicitly names Chat, a Chat space, a direct message, or an existing Chat conversation. Always use the exact allowed and authenticated account. Resolve Gmail recipients or Chat spaces exactly and never guess from a person's name.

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

Version 0.2.0 keeps messaging guidance in plugin metadata and documentation; the plugin bundles no standalone skills.
