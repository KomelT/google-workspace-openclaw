# Threat model and limitations

Pending OAuth state is single-use, TTL-limited, random, stored mode 0700/0600 with atomic rename. The callback uses an exact route and no-store security headers. The plugin never logs code, token, or query values. gog owns credentials and the keyring. Commands are fixed allowlists and require an allowlisted account. Gmail send is the sole plugin write operation and requires Gmail write access in plugin settings. Both OAuth steps use the same settings-derived policy captured when consent starts. Write modes can grant broader access to the token for manual commands, including shared Drive and Sites access.

The host must protect GOG_KEYRING_PASSWORD, Gateway auth, and filesystem/home. The callback requires HTTPS public origin and relies on gog remote OAuth semantics; verify gog 0.48.2 flags against the installed binary before deployment.
