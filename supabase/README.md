# Supabase backend for friend tracking

Project: `mayhem-notes` (ref `koemyzbfqacseakpihpz`, region `us-east-1`)
URL: `https://koemyzbfqacseakpihpz.supabase.co`

Client config: `src/shared/supabaseConfig.js` exports `SUPABASE_URL`,
`SUPABASE_PUBLISHABLE_KEY` (preferred) and `SUPABASE_ANON_KEY` (legacy).
Both keys are public client keys. Never ship the service_role or secret key in the app.

Migrations live in `supabase/migrations/` and are already applied to the project.

## Auth

Email auth is enabled by default on the project. For the desktop app use email OTP
(`signInWithOtp({ email })` then `verifyOtp({ email, token, type: 'email' })`) or a
magic link. Persist the session locally (for example with Electron `safeStorage`).
After sign-in the user claims a Mayhem Notes username with `claim_username`.

## Tables

| Table | Purpose |
| --- | --- |
| `profiles` | `id` (= `auth.users.id`), `username` (unique, case-insensitive, 3-20 letters/digits/underscore), `riot_id`, `puuid` (nullable), `created_at`, `updated_at`. |
| `friend_requests` | `id`, `requester_id`, `addressee_id`, `status` (`pending`, `accepted`, `declined`, `cancelled`), `created_at`, `updated_at`, `responded_at`. One row per unordered pair, no self-requests. |
| `live_status` | `user_id` (PK), `in_game`, `game_phase`, `champion`, `queue` (queue/mode), `game_start`, `lobby_summary` (jsonb, max 4 KB), `updated_at` (always set by the server). |

Friendships are derived: a `friend_requests` row with `status = 'accepted'` is the
friendship. There is no separate friendships table. A declined or cancelled pair can
be re-requested; `send_friend_request` reopens the same row as `pending`.

## Row level security

RLS is on for every table. `anon` has no access; everything requires a signed-in user.

- `profiles`: read, insert, update and delete only your own row. Other users are found
  only through `lookup_profile_by_username`, `list_friend_requests` and `list_friends`,
  which return just `id` and `username` (plus live status for friends).
- `friend_requests`: visible to the requester and addressee only. Only the requester can
  insert, and only as `pending`. A trigger limits direct updates: the addressee can move
  `pending` to `accepted` or `declined`, the requester can move `pending` to `cancelled`,
  and either party can move `accepted` to `cancelled` (unfriend). Parties cannot change.
  Prefer the RPCs.
- `live_status`: the owner can read, insert, update and delete their row. Accepted
  friends can read it. Nobody else can.

## RPCs

All are `SECURITY DEFINER` with `search_path = ''`, executable by `authenticated` only,
and always act as `auth.uid()`.

| RPC | Args | Returns |
| --- | --- | --- |
| `claim_username` | `p_username text` | the caller's profile row; creates it or renames it. Errors if the name is taken or invalid. |
| `lookup_profile_by_username` | `p_username text` | `id, username` for an exact case-insensitive match, or no row. |
| `send_friend_request` | `p_username text` | the `friend_requests` row. If the other user already sent you a pending request, it is accepted instead. |
| `respond_friend_request` | `p_request_id uuid, p_action text` | the row. `accept`/`decline`: addressee only, pending only. `cancel`: requester withdraws a pending request, or either party ends an accepted friendship. |
| `list_friend_requests` | none | `id, direction` (`incoming`/`outgoing`), `status, other_id, other_username, created_at, responded_at`. |
| `list_friends` | none | `friend_id, username, friends_since, in_game, game_phase, champion, queue, game_start, lobby_summary, status_updated_at, is_stale`. `is_stale` is true when the friend has not published for 45 seconds. |

Call them with `supabase.rpc('send_friend_request', { p_username })`.

## Publishing live status

While the app runs, upsert the owner's row about every 15 seconds:

```js
await supabase.from("live_status").upsert({
  user_id: userId,
  in_game: true,
  game_phase: "InProgress",
  champion: "Jinx",
  queue: "ARAM Mayhem",
  game_start: startedAt,
  lobby_summary: null,
});
```

When the game ends, upsert `in_game: false` and clear the game fields. Treat a friend
as offline when `is_stale` is true. To stop sharing, delete your `live_status` row.

## Realtime

`friend_requests` and `live_status` are in the `supabase_realtime` publication with
`replica identity full`. Realtime applies the same RLS, so a user only receives changes
to requests they are part of and to live status of themselves and accepted friends.

```js
supabase
  .channel("friends")
  .on("postgres_changes", { event: "*", schema: "public", table: "friend_requests" }, onRequest)
  .on("postgres_changes", { event: "*", schema: "public", table: "live_status" }, onLive)
  .subscribe();
```

## Notes

- The security advisor warns that signed-in users can execute these `SECURITY DEFINER`
  functions. That is intended: each one checks `auth.uid()` and only exposes the rows
  described above.
- Not set through the API: custom SMTP and email templates, and the OTP expiry, are
  dashboard settings. The default Supabase email sender only delivers to members of the
  Supabase organization and is rate limited, so configure SMTP before real users sign up.
