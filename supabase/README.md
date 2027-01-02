# Friends backend

Apply the migrations in timestamp order. The desktop Friends screen requires
`20270101230000_directional_sharing.sql`. It retires mutual friendship RPCs,
clears previously published status and cancels old mutual approvals so sharing
starts off. Existing profiles and pending requests remain.

Enable email signup and configure SMTP for public delivery. Supabase's default
sender restricts recipients. Configure the email templates for signup confirmation
and magic links to show the numeric `{{ .Token }}` code. The desktop app uses
email OTP verification. It keeps the refresh token in Electron safeStorage and
uses the public project configuration from `src/shared/supabaseConfig.js`.

## Permissions and presence

After signing in, claim a username with `claim_username`. The authenticated
`friend_sync` RPC returns the caller's username and relationship rows.
Only exact case-insensitive usernames are accepted by `send`. Opposite requests
are independent. Each action on an existing request takes its UUID.

- Recipients can choose `once`, `ongoing`, `deny`, `revoke`, `block` or `unblock`.
  Blocking removes reverse access and prevents further requests between the pair.
- Requesters can `cancel` a sent request or remove their access.
- `stop` revokes all outgoing shares and clears published status. Signing out uses it too.
- `sync` polls every 12 seconds while signed in, including in tray mode.
  When sharing, the client includes an opaque game key, champion and mode during
  play, or an empty object out of game. An omitted presence leaves game state
  unchanged. One-game access binds to the current or next observed game and
  ends when its key disappears or changes. Restarting the app changes the key.
- Access is checked on every read. Status older than 45 seconds is hidden.
  Revocations take effect at the database immediately on success. Other open
  screens reflect changes on their next refresh.
  If revocation fails, this client pauses publishing across restarts until
  the server confirms removal. Retry the action to remove access on the server.

The request and status tables are RPC-only. The migration removes their previous
Realtime publication entries. Run `supabase/tests/friend_permissions.sql` in a
disposable migrated database to exercise permissions in a rolled-back transaction.
