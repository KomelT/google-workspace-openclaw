# Google Workspace gog plugin

Account-scoped Google Workspace tools using **gog v0.48.2**. Reads run with `--readonly`, and Gmail send is the only write tool. The fixed callback path is `/plugins/google-workspace/oauth/callback`. The default public origin is `https://claw.podjetni.si`. Set `publicOrigin` if your reverse proxy publishes a different HTTPS origin.

## Fresh deployment prerequisites

Install gog v0.48.2 on the Gateway host and verify exact commands with gog --help. Set GOG_HOME to a dedicated directory and use the same GOG_HOME as the Gateway process. Use a secure OS keyring. Manage GOG_KEYRING_PASSWORD in the service manager/secret environment, never OpenClaw config, shell history, or this repository.

In Google Cloud, select a project, enable the APIs for the services you select, configure the OAuth consent screen (identity, support/developer contact, scopes, and test users where applicable), and create the appropriate OAuth client JSON. Import that JSON using the gog v0.48.2 command shown by gog auth --help; verify flags against that help output. oauthClient is the gog client name/alias, not a secret or JSON filename.

Configure `allowedAccounts`, `serviceAccess`, and `gogHome`. Set `oauthClient` and `publicOrigin` as needed. The authorized redirect URI must exactly equal the configured public origin plus /plugins/google-workspace/oauth/callback, including scheme, host, port, and path. The default exact URI is https://claw.podjetni.si/plugins/google-workspace/oauth/callback.

Put the Gateway behind a reverse proxy/TLS route forwarding this exact path. Ensure the externally visible origin and certificate match Google Cloud. Install the plugin, reload/restart the Gateway according to deployment procedure, then verify registration and run gog --version, gog auth status, and repository smoke/tests. Never put tokens, authorization codes, or keyring passwords in config/logs. GOG_KEYRING_PASSWORD must be supplied outside OpenClaw config (for example a service secret environment).

## Service access and tool availability

Plugin settings control authorization. Call `google_workspace_oauth_start` with only `{"account":"user@example.com"}`. The plugin derives the policy from `serviceAccess` in fixed catalog order and stores the exact CLI arguments for the single-use callback. Enable at least one ordinary OAuth service. Omitted services default to `off`.

| Settings entries | Access |
| --- | --- |
| Gmail | `off`, `read`, or `write`. Write requests Gmail read and send scopes (`read-send`) and enables `google_workspace_gmail_send`. |
| Calendar, Chat, Classroom, Drive, Docs, Slides, Contacts, Tasks, Sheets, Forms, Sites, Meet, Apps Script, Search Console | `off`, `read`, or `write`. Write requests the gog service's write-capable OAuth scopes for manual or future operations. |
| Drive Activity, Drive Labels, People, Analytics, YouTube, Photos, AdSense, Photos Picker | `off` or `read`. Photos reads app-created media and Photos Picker reads selected media. |
| Google Ads | Off only. Google Ads uses the write-capable `adwords` scope even for reads. |
| Groups, Keep, Workspace Admin | Service-account-only entries. They require domain-wide delegation and remain off until the plugin supports that authentication flow. Enabling any of them fails validation. |

The plugin registers read tools for enabled Gmail, Calendar, Chat, Drive, Drive Activity, Docs, Contacts, Tasks, Sheets, People, and Meet. Those tools always run with `--readonly`, including for services set to `write`. Gmail send is the only plugin write tool. OAuth start and auth status are available with any valid configuration. People search requests read-only directory access alongside gog's profile scope.

The scope mapping comes from probing gog v0.48.2 with `auth add --remote --step 1 --json` for each service with and without `--readonly`. All-read policies use global `--readonly`. Policies with writes use selected service presets, per-service flags, and fixed `--extra-scopes` URIs for reads whose presets would grant writes. The example config requests Calendar write with Gmail and Drive read.

| Settings | Scope arguments |
| --- | --- |
| Gmail and Calendar read | `--services gmail,calendar --readonly` |
| Gmail write and Calendar read | `--services gmail --gmail-scope read-send --extra-scopes https://www.googleapis.com/auth/calendar.readonly` |
| Calendar write and Drive read | `--services calendar,drive --drive-scope readonly` |
| Gmail read and Tasks write | `--services gmail,tasks --gmail-scope readonly` |
| Docs write and Sheets read | `--services docs --drive-scope readonly --extra-scopes https://www.googleapis.com/auth/spreadsheets.readonly` |

Drive and Sites authorize through the same Drive scope. Setting either to `write` grants shared Drive write access to the token, even if the other is set to `read`. The Drive write scope also permits writes through Google APIs that accept it. Docs, Slides, and Sheets use their own API scopes plus Drive for file operations. Their native write scopes can be combined with read-only Drive when any Drive-backed service is set to `read`, unless Drive or Sites explicitly requests write. Manual Drive-backed actions such as copying files may then require additional authorization.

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

Version 0.2.0 updates the bundled skill. The canonical external checkout at `../../skill-repos/google-workspace-gog` requires a separate update.
