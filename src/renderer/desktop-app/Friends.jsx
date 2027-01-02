import { useEffect, useState } from "react";
import {
  Ban,
  Check,
  Clock,
  KeyRound,
  LogOut,
  Mail,
  Radio,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldOff,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { resolveChampionPortraitId, championPortraitUrl } from "../../shared/championPortrait.js";

const DDRAGON = "16.24.1";

export function useFriends() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action, value) {
    setBusy(true);
    setError("");
    try {
      const next = await window.mayhem.friends(action, value);
      setState(next);
      if (action !== "sync" && next?.error && !next.paused) setError(next.error);
      return next;
    } catch {
      setError("Friends is unavailable in this session.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!window.mayhem?.friends) return;
    act("sync");
    return window.mayhem.onFriends(setState);
  }, []);
  const pending = state?.rows.filter(row => row.incoming && row.status === "pending").length;
  return { state, pending, busy, act, error: state?.error || error };
}

function ChampionBadge({ name }) {
  const [failed, setFailed] = useState(false);
  const portraitId = resolveChampionPortraitId({ championName: name });
  const src = portraitId ? championPortraitUrl(DDRAGON, portraitId) : "";
  useEffect(() => setFailed(false), [name]);
  if (!name) return null;
  if (failed || !src) {
    return (
      <span className="friend-champ-fallback" title={name} aria-label={name}>
        {name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className="friend-champ-icon"
      src={src}
      alt={name}
      title={name}
      onError={() => setFailed(true)}
    />
  );
}

function Entry({ action, label, button, icon: Icon, act }) {
  const name = action === "send" || action === "claim";
  return (
    <form className="friend-form" onSubmit={async event => {
      event.preventDefault();
      const input = event.currentTarget.elements.entry;
      const val = input.value;
      const next = await act(action, val);
      if (name && next && !next.error) input.value = "";
    }}>
      <input
        key={action}
        name="entry"
        required
        aria-label={label}
        placeholder={label}
        type={action === "email" ? "email" : "text"}
        pattern={name ? "[A-Za-z0-9_]{3,20}" : undefined}
        title={name ? "3–20 letters, numbers or underscores" : label}
        autoComplete={action === "verify" ? "one-time-code" : "off"}
      />
      <button type="submit" className="friend-btn friend-primary">
        {Icon && <Icon size={14} aria-hidden="true" />}
        <span>{button}</span>
      </button>
    </form>
  );
}

function describe(row) {
  if (row.status === "blocked") return "Blocked";
  if (row.status === "pending") return row.incoming ? "Wants to see your status" : "Request sent";
  const duration = row.status === "ongoing" ? "Ongoing" : row.started ? "This game" : "Next game";
  if (row.incoming) return duration;
  const live = row.live;
  const status = !live ? "No recent status" : !live.inGame ? "Out of game"
    : ["In game", live.champion, live.queue].filter(Boolean).join(" · ");
  return duration + " · " + status;
}

function statusDotClass(row) {
  if (row.status === "blocked") return "friend-dot friend-dot-blocked";
  if (row.status === "pending") return "friend-dot friend-dot-pending";
  if (!row.incoming && row.live?.inGame) return "friend-dot friend-dot-live";
  if (row.incoming && (row.status === "once" || row.status === "ongoing")) return "friend-dot friend-dot-live";
  return "friend-dot";
}

function Group({ title, count, rows, act }) {
  if (!rows.length) return null;
  return (
    <section className="friend-card">
      <div className="friend-card-head">
        <h2>{title}</h2>
        <span className="friend-count">{count ?? rows.length}</span>
      </div>
      <div className="friend-list">
        {rows.map(row => {
          const btn = (action, label, variant = "", Icon = null) => (
            <button
              type="button"
              className={"friend-btn" + (variant ? " " + variant : "")}
              title={label}
              onClick={() => act(action, row.id)}
            >
              {Icon && <Icon size={13} aria-hidden="true" />}
              <span>{label}</span>
            </button>
          );
          const inGame = !row.incoming && row.live?.inGame;
          return (
            <div className={"friend-row" + (inGame ? " is-live" : "")} key={row.id}>
              <div className="friend-identity">
                {inGame && row.live.champion
                  ? <ChampionBadge name={row.live.champion} />
                  : <span className={statusDotClass(row)} aria-hidden="true" />}
                <div className="friend-meta">
                  <div className="friend-name-line">
                    <strong>{row.username}</strong>
                    {inGame && <span className="friend-pill friend-pill-live">Live</span>}
                  </div>
                  <p className="friend-sub">{describe(row)}</p>
                </div>
              </div>
              <div className="friend-actions">
                {!row.incoming ? btn("cancel", row.status === "pending" ? "Cancel" : "Remove", "friend-subtle", X)
                  : row.status === "blocked" ? btn("unblock", "Unblock", "friend-subtle", RotateCcw)
                  : <>
                    {row.status === "pending" ? <>
                      {btn("once", "One game", "", Clock)}
                      {btn("ongoing", "Allow ongoing", "friend-primary", Check)}
                      {btn("deny", "Deny", "friend-subtle", X)}
                    </> : btn("revoke", "Revoke", "friend-danger", ShieldOff)}
                    {btn("block", "Block", "friend-danger", Ban)}
                  </>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function Friends({ state, busy, error, act }) {
  const rows = state?.rows || [];
  const incoming = rows.filter(row => row.incoming);
  const pendingIncoming = incoming.filter(r => r.status === "pending");
  const sharing = incoming.filter(row => ["once", "ongoing"].includes(row.status));
  const outgoing = rows.filter(r => !r.incoming);
  const blocked = incoming.filter(r => r.status === "blocked");
  const hasAnyRows = pendingIncoming.length || sharing.length || outgoing.length || blocked.length;

  return (
    <fieldset className="friends" disabled={busy}>
      <header className="friends-head">
        <div className="friends-title">
          <Users size={20} className="friends-title-icon" aria-hidden="true" />
          <h1>Friends</h1>
          {state?.username && <span className="friend-handle" title="Your Mayhem username">@{state.username}</span>}
        </div>
        <div className="friends-head-actions">
          {state?.signedIn && (
            <button type="button" className="friend-btn friend-subtle" title="Refresh friends" onClick={() => act("sync")}>
              <RefreshCw size={13} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          )}
          {state?.signedIn && (
            <button type="button" className="friend-btn friend-danger" title="Stop sharing and sign out" onClick={() => act("logout")}>
              <LogOut size={13} aria-hidden="true" />
              <span>Stop sharing &amp; sign out</span>
            </button>
          )}
        </div>
      </header>

      {error && (
        <div role="alert" className="friend-alert">
          <span>{error}</span>
          <button type="button" className="friend-btn friend-subtle" onClick={() => act("sync")}>
            <RefreshCw size={13} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      )}

      {!state ? (
        <section className="friend-card">
          <p className="friend-muted">Waiting for Friends…</p>
        </section>
      ) : !state.signedIn ? (
        <section className="friend-card">
          <div className="friend-card-head">
            <h2>Sign in with email</h2>
          </div>
          <p className="friend-muted">Enter your email for a one-time code to create or access your Mayhem account. Sharing starts off.</p>
          <Entry action="email" label="Email address" button="Send code" icon={Mail} act={act} />
          {state.codeSent && (
            <>
              <p className="friend-hint">
                {state.pendingEmail ? `Code sent to ${state.pendingEmail}.` : "Code sent."} Enter the code from your email below.
              </p>
              <Entry action="verify" label="Code from email" button="Verify code" icon={KeyRound} act={act} />
            </>
          )}
        </section>
      ) : state.awaitingSync ? (
        <section className="friend-card">
          <p className="friend-muted">Refresh to check your account and sharing permissions.</p>
        </section>
      ) : !state.username ? (
        <section className="friend-card">
          <div className="friend-card-head">
            <h2>Choose your Mayhem username</h2>
          </div>
          <p className="friend-muted">Use 3–20 letters, numbers or underscores. Friends need this exact name to request access.</p>
          <Entry action="claim" label="Mayhem username" button="Claim name" icon={Check} act={act} />
        </section>
      ) : (
        <>
          <section className="friend-card friend-status-card">
            <div className="friend-card-head">
              <div className="friend-sharing-title">
                {sharing.length
                  ? <Radio size={15} className="friend-icon-live" aria-hidden="true" />
                  : <Shield size={15} className="friend-icon-muted" aria-hidden="true" />}
                <h2>{sharing.length ? "Sharing allowed" : "Sharing is off"}</h2>
              </div>
              {sharing.length > 0 && (
                <button type="button" className="friend-btn friend-danger" onClick={() => act("stop")}>
                  <ShieldOff size={13} aria-hidden="true" />
                  <span>Stop all sharing</span>
                </button>
              )}
            </div>
            <p className="friend-muted">
              Allow a friend to see your in-game status, champion and mode for one game or ongoing. Requesting someone keeps your own status private.
            </p>
            <Entry action="send" label="Exact Mayhem username" button="Request status" icon={UserPlus} act={act} />
          </section>

          <Group title="Incoming requests" rows={pendingIncoming} act={act} />
          <Group title="Friends and sent requests" rows={outgoing} act={act} />
          <Group title="Can see my status" rows={sharing} act={act} />
          <Group title="Blocked" rows={blocked} act={act} />

          {!hasAnyRows && (
            <section className="friend-card friend-empty">
              <Users size={22} aria-hidden="true" />
              <p className="friend-muted">No friends or requests yet. Enter a friend's exact Mayhem username above to request their status.</p>
            </section>
          )}
        </>
      )}
    </fieldset>
  );
}
