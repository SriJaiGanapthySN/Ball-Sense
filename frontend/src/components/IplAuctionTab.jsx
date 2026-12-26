import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Clock3, Copy, Crown, FastForward, Gavel, LogOut, Play, Trophy, Users } from "lucide-react";
import useGameRoom from "../hooks/useGameRoom.js";
import { secondsLeft } from "../lib/handMultiplayer.js";
import { franchises, IPL } from "../lib/iplGame.js";
import { loadModel } from "../lib/dreamData.js";
import { createDreamClient } from "../lib/dreamClient.js";
import { Badge, Loading, Rating, RoleBadge, TeamChip } from "./DreamPrimitives.jsx";
import { Results } from "./DreamSeason.jsx";
import Scorecard from "./DreamScorecard.jsx";
import "./Dream.css";
import "./DreamSeason.css";
import "./IplAuction.css";

const teams = Object.values(franchises);
const slotNames = { WK: "Wicketkeeper", BAT: "Top seven", BOWL: "Frontline bowler" };

function Instructions() {
  return <details className="au-guide">
    <summary>How to play</summary>
    <ol>
      <li>Manage one of ten franchises. In a private room, share the code with up to nine friends. Computers manage unclaimed teams when the host starts.</li>
      <li>Spend 100 virtual crore on 1 keeper, 5 batting slots and 5 frontline bowlers. Up to 4 overseas players. All-rounders count in their listed slot.</li>
      <li>Players open at 1 or 2 Cr. Computer bids run automatically up to a private limit. Raise by 1 Cr or pass for this player. A leading bid is binding. We reserve 2 Cr for each unfilled slot.</li>
      <li>Solo has no clock. Online, 12 seconds without a raise closes a lot. If you disconnect for a minute, the computer takes over bidding. Auto-finish delegates only your remaining bids.</li>
      <li>Unsold domestic players fill any gaps at base price. Choose a captain, then start the shared 70-match league, two qualifiers, eliminator and final. Everyone can reveal the same results at their own pace.</li>
    </ol>
  </details>;
}

function AuctionSetup({ model, game }) {
  const [mode, setMode] = useState("solo");
  const [team, setTeam] = useState("mi");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const joining = mode === "join";
  const solo = mode === "solo";
  function enter(event) {
    event.preventDefault();
    const owner = { team, name: solo ? "You" : name.trim() };
    if (joining) game.join(code, owner);
    else game.create({ ...owner, solo });
  }

  return <form className="au-setup dr-panel" onSubmit={enter}>
    <div className="au-welcome">
      <span className="game-label amber"><Gavel size={17} />QUICK AUCTION / IPL {IPL.year}</span>
      <h2>Build your XI.<br /><em>Win the title.</em></h2>
      <p>Bid for real IPL players from {IPL.year - 2}-{IPL.year}, choose your captain and follow every team to the final.</p>
      <div className="au-totals"><span><b>100 Cr</b>Virtual purse</span><span><b>11</b>Players</span><span><b>74</b>Matches</span></div>
      <Instructions />
    </div>
    <fieldset disabled={game.busy} className="dr-stack">
      <div className="segmented-control" role="group" aria-label="Auction mode">
        {[["solo", "Solo"], ["create", "Create room"], ["join", "Join room"]].map(([id, label]) => (
          <button type="button" key={id} className={id === mode ? "selected" : ""} aria-pressed={id === mode} onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      <p className="dr-muted">{solo ? "You vs nine computer owners. Bid at your own pace." : joining ? "Enter the host's code and pick an unclaimed franchise." : "Invite 1-9 friends by code. Other teams bid automatically."}</p>
      {!solo && <div className="au-inputs">
        <label>Owner name<input autoComplete="nickname" required maxLength={24} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} /></label>
        {joining && <label>Room code<input autoComplete="off" required pattern="[A-Z2-9]{6}" placeholder="ABC234" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6))} /></label>}
      </div>}
      <div className="au-options" role="group" aria-label="Your franchise">
        {teams.map(({ id, name }) => <button type="button" key={id} aria-pressed={team === id} onClick={() => setTeam(id)}>
          <TeamChip model={model} teamKey={id} size={26} /><span>{name}</span>
        </button>)}
      </div>
      <button className="btn" disabled={game.busy || (!solo && !name.trim()) || (joining && code.length !== 6)}>
        {game.busy ? "Connecting..." : solo ? "Start solo auction" : joining ? "Join auction" : "Create private room"}<ArrowRight size={17} />
      </button>
    </fieldset>
  </form>;
}

function Lobby({ game, connected }) {
  const { room } = game;
  const [notice, setNotice] = useState("");
  const owners = Object.values(room.players);
  const ready = owners.length >= 2 && owners.every((owner) => owner.connected);
  async function copy() {
    try {
      await navigator.clipboard.writeText(room.code);
      setNotice("Code copied");
    } catch { setNotice(`Copy this room code: ${room.code}`); }
  }
  return <div className="dr-panel dr-stack au-lobby">
    <span className="game-label"><Users size={16} />PRIVATE AUCTION / {owners.length} OF 10 OWNERS</span>
    <h2>Invite the other owners</h2>
    <div className="dr-actions"><strong aria-label="Auction room code">{room.code}</strong><button className="square-button" onClick={copy} aria-label="Copy room code"><Copy size={17} /></button></div>
    {notice && <span role="status">{notice}</span>}
    <p>Ask friends to open IPL Auction, select Join room and enter this code. Unclaimed teams go to computer owners.</p>
    {room.host === room.seat
      ? <button className="btn" disabled={!connected || !ready} onClick={() => game.send("START")}><Gavel size={16} />Start auction</button>
      : <p role="status">Waiting for {room.players[room.host].name} to start the auction.</p>}
    {!ready && <span className="dr-sub">At least two owners must join and all owners must be connected.</span>}
  </div>;
}

function AuctionFloor({ game, connected, model }) {
  const { room, send, now } = game;
  const { lot, seat, players } = room;
  const auto = useRef(null);
  const card = IPL.players[lot.pid];
  const stats = model.card(`${lot.pid}:${card.year}`);
  const left = secondsLeft(room.deadline, now);
  const mine = Object.keys(room.squads[seat]).map((pid) => IPL.players[pid]);
  const leading = lot.leader === seat;
  const paused = !connected || left === 0;
  const status = leading ? "You lead" : players[seat].auto ? "Computer managing your bids" : lot.passed.includes(seat) ? "Passed on this lot"
    : !lot.limit ? "Slot or overseas limit reached" : !lot.canBid ? "Above your remaining bid limit" : "Your move";

  return <>
    <section className="dr-panel dr-stack au-lot" aria-label="Current lot">
      <div className="dr-actions au-split">
        <span className="game-label amber"><Gavel size={16} />LOT {room.turn}</span>
        {left !== null && <span className="au-clock"><Clock3 size={16} />{left}s</span>}
      </div>
      <div className="au-player" aria-live="polite">
        <span><RoleBadge role={card.slot} /> {slotNames[card.slot]} / {card.country}</span>
        <h2>{card.name}</h2>
        <div className="dr-actions">
          <Rating value={card.rating} />
          <span>{card.year} · {stats.m} matches</span>
          {stats.bat && <span>{stats.bat.runs} runs</span>}
          {stats.bowl && <span>{stats.bowl.wkts} wickets</span>}
        </div>
      </div>
      <div className="au-totals">
        <span><b>{lot.price || lot.base} Cr</b>{lot.leader ? `Leading: ${franchises[lot.leader].code}` : "Base price"}</span>
        <span><b>{room.purse[seat]} Cr</b>Your purse</span>
        <span><b>{lot.limit} Cr</b>Bid limit</span>
      </div>
      <div className="au-bids">
        <button className="btn" disabled={paused || !lot.canBid} onClick={() => send("BID", { amount: lot.next })}><Gavel size={17} />Bid {lot.next} Cr</button>
        <button className="btn btn-secondary" disabled={paused || !lot.canBid} onClick={() => send("PASS")}>Pass</button>
      </div>
      <div className="dr-actions au-split">
        <span role="status" className="dr-hl">{status}</span>
        {!players[seat].auto && mine.length < 11 && <button className="text-button" disabled={!connected} onClick={() => auto.current.showModal()}><FastForward size={15} />Auto-finish my XI</button>}
      </div>
      <div className="dr-actions">
        {Object.entries({ WK: 1, BAT: 5, BOWL: 5 }).map(([slot, limit]) => <Badge key={slot}>{slot} {mine.filter((p) => p.slot === slot).length}/{limit}</Badge>)}
        <Badge>Overseas {mine.filter((p) => p.country !== "India").length}/4</Badge>
      </div>
      <dialog className="room-leave-dialog" ref={auto}>
        <h2>Hand over bidding?</h2><p>The computer will buy the rest of your XI. You still choose your captain.</p>
        <div className="dr-actions">
          <button className="btn btn-secondary" onClick={() => auto.current.close()}>Keep bidding</button>
          <button className="btn" disabled={!connected} onClick={() => { auto.current.close(); send("AUTO"); }}>Auto-finish</button>
        </div>
      </dialog>
    </section>
    {room.recent.length > 0 && <section className="dr-panel">
      <div className="dr-panel-head"><h3>Recent lots</h3></div>
      {room.recent.map((sale) => <div className="au-row" key={`${sale.pid}-${sale.team}`}>
        <span>{IPL.players[sale.pid].name}</span>
        <b>{sale.team ? `Sold to ${franchises[sale.team].code} / ${sale.price} Cr` : "Unsold"}</b>
      </div>)}
    </section>}
  </>;
}

function Squads({ room, model }) {
  const lobby = room.phase === "lobby";
  const order = [franchises[room.seat], ...teams.filter(({ id }) => id !== room.seat)];
  return <section className="dr-panel au-squads">
    <div className="dr-panel-head"><h3>{lobby ? "Franchise owners" : "Squads and purses"}</h3><span className="dr-sub">10 teams</span></div>
    {order.map(({ id, name }) => {
      const squad = Object.entries(room.squads[id]);
      const owner = room.players[id];
      return <details key={id} open={!lobby && room.seat === id}>
        <summary>
          <TeamChip model={model} teamKey={id} size={28} />
          <span><b>{name}</b><small>{owner ? `${owner.name}${owner.connected ? "" : " / Offline"}${owner.auto ? " / Auto" : ""}` : lobby ? "Open" : "Computer"}</small></span>
          {!lobby && <span><b>{squad.length}/11</b><small>{room.purse[id]} Cr</small></span>}
          {lobby && room.host === id && <Badge tone="warn">Host</Badge>}
        </summary>
        {squad.length ? squad.map(([pid, price]) => <div key={pid} className="au-row">
          <RoleBadge role={IPL.players[pid].slot} /><span>{IPL.players[pid].name} {room.captains[id] === pid && "(c)"}</span><b>{price} Cr</b>
        </div>) : <p className="dr-sub">No purchases yet</p>}
      </details>;
    })}
  </section>;
}

function CaptainPick({ game, connected }) {
  const { room, send, now } = game;
  const [choice, setChoice] = useState("");
  const locked = room.captains[room.seat];
  const left = secondsLeft(room.deadline, now);
  return <section className="dr-panel dr-stack">
    <div className="dr-actions au-split">
      <h2>{locked ? "Captain locked" : "Choose your captain"}</h2>
      {left !== null && <span className="au-clock"><Clock3 size={16} />{left}s</span>}
    </div>
    {locked ? <p role="status">{IPL.players[locked].name} will lead {franchises[room.seat].name}. Waiting for the other owners.</p> : <>
      <p>Pick one of your eleven to lead the side.{left !== null && " The highest-rated player takes over if time runs out."}</p>
      <div className="au-options" role="group" aria-label="Captain candidates">
        {Object.keys(room.squads[room.seat]).map((pid) => <button key={pid} aria-pressed={choice === pid} onClick={() => setChoice(pid)}>
          <Rating value={IPL.players[pid].rating} /><span>{IPL.players[pid].name}</span>{choice === pid && <Check size={15} />}
        </button>)}
      </div>
      <button className="btn" disabled={!choice || !connected || left === 0} onClick={() => send("CAPTAIN", { pid: choice })}><Crown size={17} />Confirm captain</button>
    </>}
  </section>;
}

function AuctionSeason({ model, room }) {
  const [client] = useState(createDreamClient);
  const [result, setResult] = useState(null);
  const [match, setMatch] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => client.terminate(), [client]);
  async function simulate() {
    setError("");
    setBusy(true);
    const { squads, captains, seed, seat } = room;
    try {
      setResult(await client.request("season", { competition: "ipl", year: IPL.year, auction: { squads, captains, seat }, seed }));
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <div className="dr-stack dr-se">
    {result ? <>
      <Results model={model} result={result} onOpen={setMatch} />
      <Scorecard model={model} match={match} teams={result.teams} onClose={() => setMatch(null)} />
    </> : <section className="dr-panel dr-stack">
      <span className="game-label amber"><Trophy size={17} />AUCTION COMPLETE / 110 PLAYERS</span>
      <h2>{franchises[room.seat].name}</h2>
      <p>{IPL.players[room.captains[room.seat]].name} leads your team into 14 league matches. Finish in the top four to qualify for the playoffs.</p>
      {!room.solo && <p>All owners get the same fixtures and results. Reveal matches at your own pace.</p>}
      {error && <div role="alert" className="error-banner">{error}</div>}
      <button className="btn" disabled={busy} onClick={simulate}><Play size={16} />{busy ? "Playing the season..." : "Start season"}</button>
    </section>}
    <Squads room={room} model={model} />
  </div>;
}

export default function IplAuctionTab() {
  const game = useGameRoom("auction");
  const { room, session, connection } = game;
  const [model, setModel] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const leave = useRef(null);
  const connected = connection === "connected";

  useEffect(() => {
    let current = true;
    loadModel("ipl").then((data) => { if (current) setModel(data); })
      .catch((failure) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [retry]);

  function content() {
    if (error) return <div role="alert" className="error-banner">{error} <button className="text-button" onClick={() => { setError(""); setRetry(retry + 1); }}>Retry</button></div>;
    if (!model) return <Loading label="Loading IPL players" />;
    if (!session) return <AuctionSetup model={model} game={game} />;
    if (!room) return connection !== "expired" && <Loading label="Connecting to auction" />;
    if (room.phase === "season") return <AuctionSeason model={model} room={room} />;
    return <div className="au-layout">
      <div className="dr-stack">
        {room.phase === "lobby" && <Lobby game={game} connected={connected} />}
        {room.phase === "bidding" && <AuctionFloor game={game} connected={connected} model={model} />}
        {room.phase === "captains" && <CaptainPick game={game} connected={connected} />}
        <Instructions />
      </div>
      <Squads model={model} room={room} />
    </div>;
  }

  return <section className="dr-page dr-stack au-page" aria-label="IPL auction">
    {session && <div className="au-bar dr-actions au-split">
      <div className="dr-actions">
        {room && <b>{franchises[room.seat].name}</b>}
        <Badge tone={connected ? "good" : "warn"}>{connected ? room?.solo ? "Solo" : `Room ${session.code}` : connection}</Badge>
      </div>
      <button className="text-button" onClick={() => !room || room.phase === "season" || connection === "expired" ? game.leave() : leave.current.showModal()}>
        <LogOut size={15} />{room?.phase === "season" ? "New auction" : "Leave auction"}
      </button>
    </div>}
    {game.error && <div role="alert" className="error-banner">{game.error} {connection === "offline" && <button className="text-button" onClick={game.reconnect}>Reconnect</button>}</div>}
    {content()}
    <dialog className="room-leave-dialog" ref={leave}>
      <h2>Leave the auction?</h2><p>You will lose this seat. If bidding has started, the computer will finish your XI.</p>
      <div className="dr-actions">
        <button className="btn btn-secondary" onClick={() => leave.current.close()}>Stay</button>
        <button className="btn" onClick={() => { leave.current.close(); game.leave(); }}>Leave</button>
      </div>
    </dialog>
    <small className="dr-sub">Simulation only. No real money. Stats from Cricsheet (ODC-BY). Rooms expire after 15 minutes of inactivity or a server restart.</small>
  </section>;
}
