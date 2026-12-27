import { useEffect, useRef, useState } from "react";
import { AuctionAudio } from './MatchAudio.jsx';
import { ArrowRight, Check, Clock3, Copy, Crown, FastForward, Gavel, LogOut, Play, Trophy, Users } from "lucide-react";
import useGameRoom from "../hooks/useGameRoom.js";
import { secondsLeft } from "../lib/handMultiplayer.js";
import { auctionPlayer, franchises, IPL } from "../lib/iplGame.js";
import { loadModel } from "../lib/dreamData.js";
import { createDreamClient } from "../lib/dreamClient.js";
import { fmt, ROLE_LABEL } from "../lib/dreamFormat.js";
import { Avatar, Badge, Loading, Rating, RoleBadge, TeamChip } from "./DreamPrimitives.jsx";
import { Results } from "./DreamSeason.jsx";
import Scorecard from "./DreamScorecard.jsx";
import "./Dream.css";
import "./DreamSeason.css";
import "./IplAuction.css";

const teams = Object.values(franchises);
const slotNames = { WK: "Wicketkeeper", BAT: "Top seven", BOWL: "Frontline bowler" };
const setNames = { BA: 'Batters', WK: 'Wicketkeepers', AL: 'All-rounders', FA: 'Pace bowlers', SP: 'Spin bowlers', BWL: 'Bowlers' };

function Instructions() {
  return <details className="au-guide">
    <summary>How to play</summary>
    <ol>
      <li>Manage one of ten franchises. In a private room, share the code with up to nine friends. Computers manage unclaimed teams when the host starts.</li>
      <li>Fill 1 keeper, 5 batting slots and 5 frontline bowlers. Up to 4 overseas players. All-rounders count in their listed slot.</li>
      <li>Lots open at 1 or 2 Cr. Watch the franchise paddles for rival bids. Add 1 Cr or pass. Every bid restarts the 12-second clock. If no rivals remain the hammer comes down early. The purse reserves 2 Cr per empty slot.</li>
      <li>Scratch teams have two Right to Match cards. From the 2025 mega auction, each unused retention becomes an RTM card. Mini auctions have none. The leader may raise by 1 Cr before you match.</li>
      <li>In private rooms the computer takes over after a minute offline. Auto-finish delegates your remaining bids and RTM decisions.</li>
      <li>Unsold players return once at the end if a team can still bid. Unsold domestic players then fill any gaps at base price. Choose a captain and start the season.</li>
    </ol>
  </details>;
}

function PlayerList({ room, ids, title = "Player pool" }) {
  const [query, setQuery] = useState("");
  const [slot, setSlot] = useState("");
  const search = query.trim().toLowerCase();
  if (!ids) {
    const pool = room.mode === "scratch" ? IPL.players : { ...IPL.auctions[Math.min(room.year, IPL.year)].pool, ...room.carry };
    ids = Object.keys(pool).filter((pid) => pool[pid].slot).sort((left, right) => pool[right].rating - pool[left].rating);
  }
  const players = ids.map((pid) => ({ pid, ...auctionPlayer(room, pid) })).filter((player) =>
    (!slot || player.slot === slot) && `${player.name} ${player.country}`.toLowerCase().includes(search));
  return <details className="au-guide au-list" open={room.phase === "bidding"}>
    <summary>{title} ({ids.length})</summary>
    <div className="au-inputs">
      <input type="search" aria-label={`Search ${title}`} placeholder="Player or country" value={query}
        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} onChange={(event) => setQuery(event.target.value)} />
      <select aria-label={`${title} slot`} value={slot} onChange={(event) => setSlot(event.target.value)}>
        <option value="">All slots</option>
        {Object.keys(slotNames).map((id) => <option key={id}>{id}</option>)}
      </select>
    </div>
    <div className="au-list-rows" tabIndex={0} role="region" aria-label={title}>
      {!players.length && <p>No matching players</p>}
      {players.map((player) => <div className="au-row" key={player.pid}>
        <RoleBadge role={player.slot} />
        <span>{player.name}<small>{player.country} / Rating {player.rating}</small></span>
        <b>Base {player.rating >= 65 ? 2 : 1} Cr</b>
      </div>)}
    </div>
  </details>;
}

function AuctionSetup({ model, game }) {
  const [mode, setMode] = useState("solo");
  const [year, setYear] = useState("");
  const season = Number(year) === IPL.year + 1 ? { type: "mini", purse: 130 } : IPL.auctions[year];
  const [team, setTeam] = useState("mi");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const joining = mode === "join";
  const solo = mode === "solo";
  function enter(event) {
    event.preventDefault();
    const owner = { team, name: solo ? "You" : name.trim() };
    if (joining) game.join(code, owner);
    else game.create({ ...owner, solo, year: year ? Number(year) : null });
  }

  return <form className="au-setup dr-panel" onSubmit={enter}>
    <div className="au-welcome">
      <span className="game-label amber"><Gavel size={17} />IPL AUCTION {joining ? "" : year || IPL.year}</span>
      <h2>Build your XI.<br /><em>Win the title.</em></h2>
      <p>{!joining && season ? `Choose retentions from the ${year - 1} opening squad, including the bench. Build a playing XI for ${year}.` : "Bid for your XI, choose a captain and follow every team to the final."}</p>
      <div className="au-totals"><span><b>{joining ? "Host" : `${season?.purse ?? 130} Cr`}</b>Virtual purse</span><span><b>11</b>Players</span><span><b>74</b>Matches</span></div>
      {!joining && <PlayerList room={{ mode: season?.type ?? "scratch", year }} />}
      <Instructions />
    </div>
    <fieldset disabled={game.busy} className="dr-stack">
      <div className="segmented-control" role="group" aria-label="Auction mode">
        {[["solo", "Solo"], ["create", "Create room"], ["join", "Join room"]].map(([id, label]) => (
          <button type="button" key={id} className={id === mode ? "selected" : ""} aria-pressed={id === mode} onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      {!joining && <label>Auction format <select value={year} onChange={(event) => setYear(event.target.value)}>
        <option value="">From scratch / 130 Cr each</option>
        <option value={IPL.year + 1}>{IPL.year} squads / {IPL.year + 1} mini (projected)</option>
        {Object.entries(IPL.auctions).reverse().map(([id, config]) => <option key={id} value={id}>{id - 1} squads / {id} {config.type}</option>)}
      </select></label>}
      <p className="dr-muted">{solo ? "Outbid nine computer owners. 12 seconds per bid." : joining ? "Enter the host's code and pick an unclaimed franchise." : "Invite 1-9 friends by code. Other teams bid automatically."}</p>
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

function BidPaddles({ room }) {
  const { lot } = room;
  const bids = Object.fromEntries(lot.bids.map(({ team, price }) => [team, price]));
  return <div className="au-paddles" aria-label="Franchise bids">
    {teams.map(({ id, color, code }) => {
      const high = lot.leader === id;
      const actor = lot.actor === id;
      const label = actor ? "Deciding" : high ? lot.stage === "sold" ? "Won" : "Leading" : lot.passed.includes(id) ? "Passed" : id === room.seat ? "You" : "Rival";
      return <div key={id} style={{ "--kit": color }} className={high ? "highest" : actor ? "deciding" : ""}>
        <b key={high ? lot.price : 0}>{code}</b>
        <small>{high || bids[id] ? `${high ? lot.price : bids[id]} Cr` : label}</small>
      </div>;
    })}
  </div>;
}

function BidControls({ room, paused, send, left }) {
  const { lot, seat } = room;
  const leader = franchises[lot.leader]?.code;
  const former = franchises[lot.former]?.code;
  if (lot.stage === "sold") {
    const matched = room.recent[0].matched;
    return <div role="status" className="au-hammer">
      <Gavel size={29} />{leader ? `${matched ? "RTM / " : ""}Sold to ${leader} for ${lot.price} Cr` : "Unsold"}
    </div>;
  }
  if (lot.stage === "open") {
    return <>
      <div className="au-offer" role="status">
        {leader ? <><Gavel key={lot.price} size={20} /><b>{leader} bid {lot.price} Cr</b> {left <= 3 ? "Going twice..." : left <= 6 ? "Going once..." : `${lot.bids.length} ${lot.bids.length === 1 ? "bid" : "bids"}`}</> : "Bidding is open"}
      </div>
      <div className="au-bids" key={lot.pid}>
        <button className="btn" disabled={paused || !lot.canBid} onClick={() => send("BID", { amount: lot.next })}><Gavel size={17} />Bid {lot.next} Cr</button>
        <button className="btn btn-secondary" disabled={paused || !lot.canBid} onClick={() => send("PASS")}>Pass</button>
      </div>
    </>;
  }
  const decision = {
    rtm: [`${former} can use Right to Match on ${leader}'s bid.`, "USE_RTM", "Use RTM", "DECLINE_RTM", "Decline"],
    raise: [`${former} requested RTM. ${leader} can make one final raise.`, "RAISE", `Raise to ${lot.price + 1} Cr`, "HOLD", "Hold price"],
    match: [`${former} can match ${leader}'s final offer for one card.`, "MATCH", `Match ${lot.price} Cr`, "DECLINE_MATCH", "Let go"],
  }[lot.stage];
  const [text, accept, yes, decline, no] = decision;
  const mine = lot.actor === seat && !room.players[seat].auto;
  return <div className="au-decision" key={lot.stage}>
    <b role="status">{text}</b>
    {mine ? <div className="au-bids">
      <button className="btn" disabled={paused || (accept === "RAISE" && lot.price + 1 > lot.limit)} onClick={() => send(accept)}>{yes}</button>
      <button className="btn btn-secondary" disabled={paused} onClick={() => send(decline)}>{no}</button>
    </div> : <span>Waiting for {franchises[lot.actor].name}</span>}
  </div>;
}

function AuctionFloor({ game, connected, model }) {
  const { room, send, now } = game;
  const { lot, seat, players } = room;
  const auto = useRef(null);
  const card = auctionPlayer(room, lot.pid);
  const stats = card.year ? model.card(`${lot.pid}:${card.year}`) : null;
  const sold = Object.values(room.squads).reduce((sum, squad) => sum + Object.keys(squad).length, 0);
  const left = secondsLeft(room.deadline, now);
  const mine = Object.keys(room.squads[seat]).map((pid) => auctionPlayer(room, pid));
  const leading = lot.leader === seat;
  const paused = !connected || left === 0;
  const status = players[seat].auto ? "Computer managing your bids" : lot.stage !== "open" ? "" : leading ? "You lead" : lot.passed.includes(seat) ? "Passed on this lot"
    : !lot.limit ? "Slot or overseas limit reached" : !lot.canBid ? "Above your remaining bid limit" : "Your move";

  return <>
    <section className="dr-panel dr-stack au-lot" aria-label="Current lot" data-stage={lot.stage}>
      <div className="dr-actions au-split">
        <span className="game-label amber"><Gavel size={16} />{lot.recalled ? "FINAL ROUND / " : ""}{lot.set && `${lot.set} / ${setNames[lot.set.replace(/\d+$/, '')]} / `}LOT {room.turn}</span>
        <span className="dr-sub">{sold}/110 signed</span>
        <span className="au-clock"><Clock3 size={16} />{lot.stage === "sold" ? "Next in " : ""}{left}s</span>
      </div>
      <progress aria-label="Auction progress" max="110" value={sold} />
      <div className="au-profile" aria-live="polite">
        <Avatar key={lot.pid} player={{ ...stats?.player, ...card }} size={93} eager />
        <div className="au-player">
          <span><RoleBadge role={card.role} /> XI: {slotNames[card.slot]} / {card.country}</span>
          <h2>{card.name}</h2>
          <div className="dr-actions">
            <Rating value={card.rating} /><span>{ROLE_LABEL[card.role]} {stats?.player.hand && `/ ${stats.player.hand}HB`}</span>
            <span>{lot.former ? `Former club: ${franchises[lot.former].code}` : "Free agent"}</span>
          </div>
        </div>
      </div>
      {stats ? <div className="au-stats">
        <span>IPL {card.year}<b>{stats.m} matches</b></span>
        <span>Runs<b>{stats.bat?.runs ?? "-"}</b></span><span>Average<b>{fmt(stats.bat?.avg)}</b></span>
        <span>Strike rate<b>{fmt(stats.bat?.sr)}</b></span><span>Wickets<b>{stats.bowl?.wkts ?? "-"}</b></span><span>Economy<b>{fmt(stats.bowl?.econ, 2)}</b></span>
      </div> : <p className="dr-sub">Estimated rating and league-average simulation. No eligible IPL card.</p>}
      <BidPaddles room={room} />
      <div className="au-totals">
        <span><b>{lot.price || lot.base} Cr</b>{lot.leader ? `Base ${lot.base} Cr` : "Base price"}</span>
        <span><b>{room.purse[seat]} Cr</b>Your purse</span>
        <span className="au-rtm-cards"><b>{room.rtm[seat]} RTM</b>
          <small aria-hidden="true">{Array.from({ length: room.rtm[seat] }, (_, index) => <i key={index} className="available" />)}</small>
          Cards left
        </span>
      </div>
      <progress className="au-countdown" aria-label="Bid time left" max={lot.seconds} value={left} />
      <BidControls room={room} paused={paused} send={send} left={left} />
      <div className="dr-actions au-split">
        <span className="dr-hl">{status}{lot.canBid && ` / Limit ${lot.limit} Cr`}</span>
        {!players[seat].auto && mine.length < 11 && <button className="text-button" disabled={!connected} onClick={() => auto.current.showModal()}><FastForward size={15} />Auto-finish my XI</button>}
      </div>
      <div className="dr-actions">
        {Object.entries({ WK: 1, BAT: 5, BOWL: 5 }).map(([slot, limit]) => <Badge key={slot}>{slot} {mine.filter((p) => p.slot === slot).length}/{limit}</Badge>)}
        <Badge>Overseas {mine.filter((p) => p.country !== "India").length}/4</Badge>
      </div>
      <dialog className="room-leave-dialog" ref={auto}>
        <h2>Hand over bidding?</h2><p>The computer will handle your remaining bids and RTM cards. You still choose your captain.</p>
        <div className="dr-actions">
          <button className="btn btn-secondary" onClick={() => auto.current.close()}>Keep bidding</button>
          <button className="btn" disabled={!connected} onClick={() => { auto.current.close(); send("AUTO"); }}>Auto-finish</button>
        </div>
      </dialog>
    </section>
    {room.recent.length > 0 && <section className="dr-panel">
      <div className="dr-panel-head"><h3>Recent lots</h3></div>
      {room.recent.map((sale, index) => <div className="au-row" key={`${sale.pid}-${index}`}>
        <span>{auctionPlayer(room, sale.pid).name}</span>
        <b>{sale.team ? `${sale.matched ? "RTM" : "Sold"} to ${franchises[sale.team].code} / ${sale.price} Cr` : "Unsold"}</b>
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
          {!lobby && (room.phase === "retentions" ? <b>{squad.length} players</b> : <span><b>{squad.length}/11</b><small>{room.purse[id]} Cr / {room.rtm[id]} RTM</small></span>)}
          {lobby && room.host === id && <Badge tone="warn">Host</Badge>}
        </summary>
        {squad.length ? squad.map(([pid, price]) => <div key={pid} className="au-row">
          <RoleBadge role={auctionPlayer(room, pid).slot} /><span>{auctionPlayer(room, pid).name} {room.captains[id] === pid && "(c)"}</span><b>{price} Cr</b>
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
    {locked ? <p role="status">{auctionPlayer(room, locked).name} will lead {franchises[room.seat].name}. Waiting for the other owners.</p> : <>
      <p>Pick one of your eleven to lead the side.{left !== null && " The highest-rated player takes over if time runs out."}</p>
      <div className="au-options" role="group" aria-label="Captain candidates">
        {Object.keys(room.squads[room.seat]).map((pid) => <button key={pid} aria-pressed={choice === pid} onClick={() => setChoice(pid)}>
          <Rating value={auctionPlayer(room, pid).rating} /><span>{auctionPlayer(room, pid).name}</span>{choice === pid && <Check size={15} />}
        </button>)}
      </div>
      <button className="btn" disabled={!choice || !connected || left === 0} onClick={() => send("CAPTAIN", { pid: choice })}><Crown size={17} />Confirm captain</button>
    </>}
  </section>;
}

function Retentions({ game }) {
  const { room } = game;
  const { year, type, maximum, budget } = room.retention;
  const squad = room.squads[room.seat];
  const [prices, setPrices] = useState({});
  const kept = Object.keys(prices).length;
  const balance = Math.round(100 * (budget - Object.values(prices).reduce((total, price) => total + price, 0))) / 100;
  const players = Object.keys(prices).map((pid) => auctionPlayer(room, pid));
  const overseas = players.filter((player) => player.country !== 'India').length;
  const slots = Object.entries({ WK: 1, BAT: 5, BOWL: 5 }).map(([slot, limit]) => ({ slot, limit, count: players.filter((player) => player.slot === slot).length }));
  const invalid = overseas > 4 || slots.some(({ count, limit }) => count > limit);
  const reserve = (11 - kept) * 2;
  if (room.retained.includes(room.seat)) return <p role="status">Contracts locked. Waiting for other owners.</p>;
  return <form className="dr-stack au-contracts" onSubmit={(event) => { event.preventDefault(); game.send("RETAIN", { prices }); }}>
    <h3>IPL {year} / {type} auction {year > IPL.year && "(projected)"}</h3>
    <p>{year - 1} {room.phase === 'season' ? 'auction XI' : 'opening squad'} / {Object.keys(squad).length} players</p>
    {Object.keys(squad).length ? <p>Retain up to {maximum} for your XI. {type === "mini" ? "Salaries stay fixed." : "Set each retained salary in whole crore."} Unchecked players return to bidding.</p> : <p>New franchise. No previous squad to retain.</p>}
    <div className="dr-actions" aria-live="polite">
      {slots.map(({ slot, count, limit }) => <Badge key={slot} tone={count > limit ? 'warn' : 'good'}>{slot} {count}/{limit}</Badge>)}
      <Badge tone={overseas > 4 ? 'warn' : 'good'}>Overseas {overseas}/4</Badge>
    </div>
    {Object.entries(squad).map(([pid, salary]) => {
      const player = auctionPlayer(room, pid);
      const selected = Object.hasOwn(prices, pid);
      return <div className="dr-actions au-split" key={pid}>
        <label><input type="checkbox" checked={selected} disabled={!selected && kept >= maximum} onChange={() => {
          const next = { ...prices };
          if (selected) delete next[pid]; else next[pid] = type === 'mini' ? salary : Math.max(1, Math.round(salary));
          setPrices(next);
        }} /> {player.name} · {player.slot} <small>{player.country}{!player.year && ' / Estimated'}</small></label>
        {!selected ? <span>{salary} Cr</span> : type === "mini" ? <b>{salary} Cr</b> : <label>
          <input type="number" aria-label={`${player.name} salary`} required min={1} max={budget} value={prices[pid] || ""}
            onChange={(event) => setPrices({ ...prices, [pid]: Number(event.target.value) })} /> Cr</label>}
      </div>;
    })}
    <strong aria-live="polite">{kept} retained · {balance} of {budget} Cr left · {reserve} Cr required</strong>
    {invalid && <p role="alert">Your selection exceeds the XI slot or overseas limit.</p>}
    <button className="btn" disabled={game.connection !== "connected" || invalid || balance < reserve}>Confirm & enter {year} auction</button>
  </form>;
}

function AuctionSeason({ model, room, game }) {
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
      const { year, mode, carry } = room;
      const season = await client.request("season", { competition: "ipl", year: Math.min(year, IPL.year), auction: { squads, captains, seat, year, mode, carry }, seed });
      setResult({ ...season, year });
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <div className="dr-stack dr-se">
    {result ? <>
      <Results model={model} result={result} onOpen={setMatch}><Retentions game={game} /></Results>
      <Scorecard model={model} match={match} teams={result.teams} onClose={() => setMatch(null)} />
    </> : <section className="dr-panel dr-stack">
      <span className="game-label amber"><Trophy size={17} />AUCTION COMPLETE / 110 PLAYERS</span>
      <h2>{franchises[room.seat].name}</h2>
      <p>{auctionPlayer(room, room.captains[room.seat]).name} leads your team into 14 league matches. Finish in the top four to qualify for the playoffs.</p>
      {!room.solo && <p>All owners get the same fixtures and results. Reveal matches at your own pace.</p>}
      {error && <div role="alert" className="error-banner">{error}</div>}
      <button className="btn" disabled={busy} onClick={simulate}><Play size={16} />{busy ? "Playing the season..." : "Start season"}</button>
    </section>}
    <Squads room={room} model={model} />
    {room.unsold?.length > 0 && <PlayerList room={room} ids={room.unsold} title="Unsold" />}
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
    if (room.phase === "season") return <AuctionSeason model={model} room={room} game={game} />;
    return <div className="au-layout">
      <div className="dr-stack">
        {room.phase === "lobby" && <Lobby game={game} connected={connected} />}
        {room.phase === "retentions" && <Retentions game={game} />}
        {room.phase === "bidding" && <AuctionFloor game={game} connected={connected} model={model} />}
        {room.phase === "captains" && <CaptainPick game={game} connected={connected} />}
        <Instructions />
      </div>
      <div className="dr-stack">
        {["lobby", "retentions"].includes(room.phase) && <PlayerList room={room} />}
        {room.phase === "bidding" && room.upcoming?.length > 0 && <PlayerList room={room} ids={room.upcoming} title="Remaining players" />}
        <Squads model={model} room={room} />
        {room.unsold?.length > 0 && <PlayerList room={room} ids={room.unsold} title="Unsold" />}
      </div>
    </div>;
  }

  return <section className="dr-page dr-stack au-page" aria-label="IPL auction">
    <AuctionAudio turn={room?.turn} name={room?.lot && auctionPlayer(room, room.lot.pid)?.name}
      stage={room?.lot?.stage} team={franchises[room?.lot?.leader]?.code} price={room?.lot?.price}
      left={room?.lot ? secondsLeft(room.deadline, game.now) : 0} />
    {session && <div className="au-bar dr-actions au-split">
      <div className="dr-actions">
        {room && <b>{franchises[room.seat].name} / {room.year} {room.mode}{room.year > IPL.year && " (projected)"}</b>}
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
