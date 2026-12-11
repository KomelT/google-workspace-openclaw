# Threat model and limitations

Pending OAuth state is single-use, TTL-limited, random, stored mode 0700/0600 with atomic rename. Callback uses exact route and no-store security headers; code/token/query values are never logged. gog owns credentials and keyring. Commands are fixed allowlists, JSON/no-input/wrap-untrusted, account required, and mutating operations are excluded.

The host must protect GOG_KEYRING_PASSWORD, Gateway auth, and filesystem/home. The callback requires HTTPS public origin and relies on gog remote OAuth semantics; verify gog 0.48.2 flags against the installed binary before deployment.
