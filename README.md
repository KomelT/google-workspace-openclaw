# Google Workspace gog plugin

Account-scoped Gmail, Calendar, and Drive tools using **gog v0.48.2**. Reads are constrained read-only; writes are limited to explicit tools such as Gmail send. The callback route is fixed at /plugins/google-workspace/oauth/callback; it is not configurable. The default public origin is https://claw.podjetni.si; set publicOrigin only when your reverse proxy publishes a different HTTPS origin.

## Fresh deployment prerequisites

Install gog v0.48.2 on the Gateway host and verify exact commands with gog --help. Set GOG_HOME to a dedicated directory and use the same GOG_HOME as the Gateway process. Use a secure OS keyring. Manage GOG_KEYRING_PASSWORD in the service manager/secret environment, never OpenClaw config, shell history, or this repository.

In Google Cloud, select a project, enable Gmail, Calendar, and Drive APIs, configure the OAuth consent screen (identity, support/developer contact, scopes, and test users where applicable), and create the appropriate OAuth client JSON. Import that JSON using the gog v0.48.2 command shown by gog auth --help; verify flags against that help output. oauthClient is the gog client name/alias, not a secret or JSON filename.

Configure allowedAccounts, allowedServices, gogHome, optional oauthClient, and (if needed) publicOrigin. The authorized redirect URI must exactly equal the configured public origin plus /plugins/google-workspace/oauth/callback, including scheme, host, port, and path. The default exact URI is https://claw.podjetni.si/plugins/google-workspace/oauth/callback.

Put the Gateway behind a reverse proxy/TLS route forwarding this exact path. Ensure the externally visible origin and certificate match Google Cloud. Install the plugin, reload/restart the Gateway according to deployment procedure, then verify registration and run gog --version, gog auth status, and repository smoke/tests. Never put tokens, authorization codes, or keyring passwords in config/logs. GOG_KEYRING_PASSWORD must be supplied outside OpenClaw config (for example a service secret environment).

## Development and release gates

Run npm run build, npm run typecheck, npm run lint, and npm test. This route-bearing plugin intentionally uses definePluginEntry because it registers an HTTP callback. openclaw plugins validate currently accepts only tool/feature authoring metadata and is not the release gate for this mixed route-bearing plugin; use openclaw plugins lint --root . --json together with runtime registration and integration tests. Do not treat validate as passing evidence.

Use scripts/live-smoke.sh only for safe version/status checks; it does not perform consent or modify accounts.

## User OAuth service scope

`allowedServices` exposes user-OAuth services for constrained read-only reads and explicitly authorized writes: Gmail, Calendar, Chat, Classroom, Drive, Drive Activity, Drive Labels, Docs, Slides, Contacts, Tasks, Sheets, People, Forms, Sites, Meet, Apps Script, Analytics, Search Console, YouTube, Photos, and explicit opt-ins AdSense, Ads, and Photos Picker. Chat is intentionally limited to listing spaces and reading messages/threads; no send or mutation tool is registered. Admin, Groups, and Keep are explicitly segregated from this selector: gog requires service-account/domain-wide-delegation setup for those surfaces, so they are not ordinary OAuth tools and fail closed here.

Registered read-only tools include `google_workspace_sheets_get`, `google_workspace_docs_get`, `google_workspace_contacts_search`, `google_workspace_people_search`, `google_workspace_tasks_list`, `google_workspace_meet_get`, `google_workspace_drive_activity_query`, `google_workspace_chat_list_spaces`, `google_workspace_chat_list_messages`, and `google_workspace_chat_list_thread_messages`.
