import { useEffect, useState } from "react";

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
      if (action !== "sync" && next.error && !next.paused) setError(next.error);
    } catch {
      setError("Friends is unavailable in this session.");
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

function Entry({ action, label, button, act }) {
  const name = action === "send" || action === "claim";
  return (
    <form className="friend-line" onSubmit={event => {
      event.preventDefault();
      act(action, event.currentTarget.elements.entry.value);
    }}>
      <input key={action} name="entry" required aria-label={label} placeholder={label}
        type={action === "email" ? "email" : "text"}
        pattern={name ? "[A-Za-z0-9_]{3,20}" : undefined}
        title={name ? "3–20 letters, numbers or underscores" : label}
        autoComplete={action === "verify" ? "one-time-code" : "off"} />
      <button className="friend-primary">{button}</button>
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

function Group({ title, rows, act }) {
  if (!rows.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      {rows.map(row => {
        const button = (action, label) => <button onClick={() => act(action, row.id)}>{label}</button>;
        return (
          <div className="friend-line" key={row.id}>
            <div><strong>{row.username}</strong><p>{describe(row)}</p></div>
            {!row.incoming ? button("cancel", row.status === "pending" ? "Cancel" : "Remove")
              : row.status === "blocked" ? button("unblock", "Unblock")
              : <>
                {row.status === "pending" ? <>
                  {button("once", "One game")}
                  {button("ongoing", "Allow ongoing")}
                  {button("deny", "Deny")}
                </> : button("revoke", "Revoke")}
                {button("block", "Block")}
              </>}
          </div>
        );
      })}
    </section>
  );
}

export default function Friends({ state, busy, error, act }) {
  const rows = state?.rows || [];
  const incoming = rows.filter(row => row.incoming);
  const sharing = incoming.filter(row => ["once", "ongoing"].includes(row.status));
  return (
    <fieldset className="friends" disabled={busy}>
      <div className="friend-line">
        <h1>Friends</h1>
        {state?.username && <strong>{state.username}</strong>}
        {state?.signedIn && <button onClick={() => act("logout")}>Stop sharing &amp; sign out</button>}
      </div>
      {error && <div role="alert" className="friend-line">{error}
        <button onClick={() => act("sync")}>Refresh</button>
      </div>}
      {!state ? <p>Waiting for Friends…</p> : !state.signedIn ? <section>
        <h2>Sign in with email</h2>
        <p>Use an email code to create or access your Mayhem account. Sharing starts off.</p>
        <Entry action="email" label="Email address" button="Send code" act={act} />
        {state.codeSent && <Entry action="verify" label="Code from email" button="Verify code" act={act} />}
      </section> : state.awaitingSync ? <p>Refresh to check your account and sharing permissions.</p>
      : !state.username ? <section>
        <h2>Choose your Mayhem username</h2>
        <p>Use 3–20 letters, numbers or underscores. Friends need this exact name to request access.</p>
        <Entry action="claim" label="Mayhem username" button="Claim name" act={act} />
      </section> : <>
        <section>
          <div className="friend-line">
            <h2>{sharing.length ? "Sharing allowed" : "Sharing is off"}</h2>
            {sharing.length > 0 && <button className="friend-primary" onClick={() => act("stop")}>Stop all sharing</button>}
          </div>
          <p>Allow someone to see your in-game status, champion and mode for the current or next game, or until you revoke access. Blocking removes access both ways.</p>
          <Entry action="send" label="Exact Mayhem username" button="Request status" act={act} />
          <p>Requesting access keeps your own status private.</p>
        </section>
        <Group title="Incoming requests" rows={incoming.filter(r => r.status === "pending")} act={act} />
        <Group title="Can see my status" rows={sharing} act={act} />
        <Group title="Friends and sent requests" rows={rows.filter(r => !r.incoming)} act={act} />
        <Group title="Blocked" rows={incoming.filter(r => r.status === "blocked")} act={act} />
      </>}
    </fieldset>
  );
}
