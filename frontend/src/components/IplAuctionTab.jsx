import { useEffect, useRef, useState } from "react";
import { AuctionAudio } from './MatchAudio.jsx';
import { ArrowRight, Check, Clock3, Copy, Crown, FastForward, Gavel, LogOut, Trophy, Users } from "lucide-react";
import useGameRoom from "../hooks/useGameRoom.js";
import { inviteCode, secondsLeft } from "../lib/handMultiplayer.js";
import { sharedSettings } from "../lib/gameShare.js";
import GameShare from "./GameShare.jsx";
import { auctionPlayer, franchises, IPL } from "../lib/iplGame.js";
import miniAuctions from "../../../data/mini_auctions.json" with { type: "json" };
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
const years = [...new Set([...Object.keys(IPL.auctions), ...Object.keys(miniAuctions)])].sort((a, b) => b - a);
const slotNames = { WK: "Wicketkeeper", BAT: "Batter", BOWL: "Bowler" };
const setNames = { BA: 'Batters', WK: 'Wicketkeepers', AL: 'All-rounders', FA: 'Pace bowlers', SP: 'Spin bowlers', BWL: 'Bowlers' };
// IPL rules, checked again by the server: squads of 18 to 25 with at most 8 overseas and a keeper; XIs with at most 4 overseas.
const SQUAD = { min: 18, max: 25, overseas: 8 };
const XI = { size: 11, overseas: 4 };
const isKeeper = (player) => player.slot === "WK" || player.role === "WK";
const isOverseas = (player) => player.country !== "India";
const crores = (value) => `${Number.isInteger(value) ? value : fmt(value, 2)} Cr`;

function Instructions() {
  return <details className="au-guide">
    <summary>How to play</summary>
    <ol>
      <li>Manage one of ten franchises. In a private room, share the code with up to nine friends. Computers manage unclaimed teams when the host starts.</li>
      <li>Build a squad of {SQUAD.min} to {SQUAD.max} players: at most {SQUAD.overseas} overseas and at least one wicketkeeper. Take as many keepers as you like.</li>
      <li>Start a mini auction with the real retained squads, remaining purses and published reserve prices. Mega auctions start at 130 Cr before you choose retentions. When continuing a season, you keep control of your own contracts.</li>
      <li>Bid the opening price, then add 1 Cr or pass. Every bid restarts the 12-second clock. If no rivals remain the hammer comes down early. The purse keeps 2 Cr for every place you still need to reach {SQUAD.min}, including a keeper.</li>
      <li>Scratch teams have two Right to Match cards. From the 2025 mega auction, each unused retention becomes an RTM card. Mini auctions have none. The leader may raise by 1 Cr before you match.</li>
      <li>In private rooms the computer takes over after a minute offline. Auto-finish delegates your remaining bids and RTM decisions.</li>
      <li>Unsold players return once at the end if a team can still bid. Leftover players then fill any squad below {SQUAD.min} at base price.</li>
      <li>In the season, play any {XI.size} from your squad with a keeper and at most {XI.overseas} overseas. Change your XI and captain whenever you like: it counts from the next match. The host plays the matches.</li>
    </ol>
  </details>;
}

function PlayerList({ room, ids, title = "Player pool", contracts }) {
  const [query, setQuery] = useState("");
  const [slot, setSlot] = useState("");
  const search = query.trim().toLowerCase();
  const field = room.miniPreset ? "role" : "slot";
  const basePrice = (player) => room.miniPreset ? player.base : player.rating >= 65 ? 2 : 1;
  if (!ids) {
    const pool = room.miniPreset ? room.carry : room.mode === "scratch" ? IPL.players : { ...IPL.auctions[Math.min(room.year, IPL.year)].pool, ...room.carry };
    ids = Object.keys(pool).filter((pid) => pool[pid].slot && (!room.miniPreset || pool[pid].base != null))
      .sort((left, right) => pool[right].rating - pool[left].rating);
  }
  const players = ids.map((pid) => ({ pid, ...auctionPlayer(room, pid) })).filter((player) =>
    (!slot || player[field] === slot) && `${player.name} ${player.country}`.toLowerCase().includes(search));
  return <details className="au-guide au-list" open={room.phase === "bidding"}>
    <summary>{title} ({ids.length})</summary>
    <div className="au-inputs">
      <input type="search" aria-label={`Search ${title}`} placeholder="Player or country" value={query}
        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} onChange={(event) => setQuery(event.target.value)} />
      <select aria-label={`${title} ${field}`} value={slot} onChange={(event) => setSlot(event.target.value)}>
        <option value="">All {field}s</option>
        {Object.keys(room.miniPreset ? ROLE_LABEL : slotNames).map((id) => <option key={id}>{id}</option>)}
      </select>
    </div>
    <div className="au-list-rows" tabIndex={0} role="region" aria-label={title}>
      {!players.length && <p>No matching players</p>}
      {players.map((player) => <div className="au-row" key={player.pid}>
        <RoleBadge role={player[field]} />
        <span>{player.name}<small>{player.country} / Rating {player.rating}{player.year === null && " (estimated)"}</small></span>
        <b>{contracts ? crores(contracts[player.pid]) : `Base ${crores(basePrice(player))}`}</b>
      </div>)}
    </div>
  </details>;
}

function AuctionSetup({ model, game }) {
  const [shared] = useState(() => sharedSettings(window.location.search, { year: years }));
  const [code, setCode] = useState(() => inviteCode(window.location.search));
  const [mode, setMode] = useState(code ? "join" : "solo");
  const [year, setYear] = useState(shared.year ?? "");
  const season = IPL.auctions[year];
  const mini = miniAuctions[year];
  const [team, setTeam] = useState("mi");
  const [name, setName] = useState("");
  const joining = mode === "join";
  const solo = mode === "solo";
  const preview = mini ? { mode: "mini", year, miniPreset: true, carry: mini.pool } : { mode: season?.type ?? "scratch", year };
  const purse = mini ? mini.purse[team] : season?.purse ?? 130;
  function enter(event) {
    event.preventDefault();
    const owner = { team, name: solo ? "You" : name.trim() };
    if (joining) game.join(code, owner);
    else game.create({ ...owner, solo, year: year ? Number(year) : null });
  }

  return <form className="au-setup dr-panel" onSubmit={enter}>
    <div className="au-welcome">
      <span className="game-label amber"><Gavel size={17} />IPL AUCTION {joining ? "" : year || IPL.year}</span>
      <h2>Build your squad.<br /><em>Win the title.</em></h2>
      <p>{!joining && mini ? `Start with ${franchises[team].code}'s retained players and remaining purse on auction day. Bid only on the ${year} shortlist.`
        : !joining && season ? `Choose retentions from the ${year - 1} opening squad, including the bench. Build a squad for ${year}.`
        : "Bid for a squad, pick your XI and captain, and follow every team to the final."}</p>
      <div className="au-totals"><span><b>{joining ? "Host" : crores(purse)}</b>{!joining && mini ? `${franchises[team].code} available` : "Starting purse"}</span><span><b>{SQUAD.min}-{SQUAD.max}</b>Players</span><span><b>74</b>Matches</span></div>
      {!joining && mini && <PlayerList key={`${year}-${team}`} room={preview} contracts={mini.squads[team]}
        ids={Object.keys(mini.squads[team])} title={`${franchises[team].code} retained players`} />}
      {!joining && <PlayerList key={year} room={preview} title={mini ? "Auction shortlist" : "Player pool"} />}
      <Instructions />
      {shared.warning && <p role="alert">{shared.warning}</p>}
      {!joining && <GameShare game="auction" settings={{ year }} />}
    </div>
    <fieldset disabled={game.busy} className="dr-stack">
      <div className="segmented-control" role="group" aria-label="Auction mode">
        {[["solo", "Solo"], ["create", "Create room"], ["join", "Join room"]].map(([id, label]) => (
          <button type="button" key={id} className={id === mode ? "selected" : ""} aria-pressed={id === mode} onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      {!joining && <label>Auction format <select value={year} onChange={(event) => setYear(event.target.value)}>
        <option value="">From scratch / 130 Cr each</option>
        {years.map((id) => <option key={id} value={id}>{miniAuctions[id] ? `${id} mini / retained squads` : `${id} mega / 130 Cr each`}</option>)}
      </select></label>}
      <p className="dr-muted">{solo ? "Outbid nine computer owners. 12 seconds per bid." : joining ? "Enter the host's code and pick an unclaimed franchise." : "Invite 1-9 friends by code. Other teams bid automatically."}</p>
      {!solo && <div className="au-inputs">
        <label>Owner name<input autoComplete="nickname" required maxLength={24} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} /></label>
        {joining && <label>Room code<input autoComplete="off" required pattern="[A-Z2-9]{6}" placeholder="ABC234" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6))} /></label>}
      </div>}
      <div className="au-options" role="group" aria-label="Your franchise">
        {teams.map(({ id, name }) => <button type="button" key={id} aria-pressed={team === id} onClick={() => setTeam(id)}>
          <TeamChip model={model} teamKey={id} size={26} /><span>{name}
            {!joining && mini && <small>{crores(mini.purse[id])} <span>{Object.keys(mini.squads[id]).length} retained</span></small>}
          </span>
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
    <p>Share the invite link or room code. Unclaimed teams go to computer owners.</p>
    <GameShare game="auction" room={room.code} />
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
        <small>{high || bids[id] ? crores(high ? lot.price : bids[id]) : label}</small>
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
      <Gavel size={29} />{leader ? `${matched ? "RTM / " : ""}Sold to ${leader} for ${crores(lot.price)}` : "Unsold"}
    </div>;
  }
  if (lot.stage === "open") {
    return <>
      <div className="au-offer" role="status">
        {leader ? <><Gavel key={lot.price} size={20} /><b>{leader} bid {crores(lot.price)}</b> {left <= 3 ? "Going twice..." : left <= 6 ? "Going once..." : `${lot.bids.length} ${lot.bids.length === 1 ? "bid" : "bids"}`}</> : "Bidding is open"}
      </div>
      <div className="au-bids" key={lot.pid}>
        <button className="btn" disabled={paused || !lot.canBid} onClick={() => send("BID", { amount: lot.next })}><Gavel size={17} />Bid {crores(lot.next)}</button>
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
  const signed = Object.values(room.squads).flatMap(Object.keys);
  const retained = room.miniPreset ? signed.filter((pid) => room.carry[pid].base == null).length : 0;
  const sold = signed.length - retained;
  const lots = sold + room.upcoming.length + 1;
  const left = secondsLeft(room.deadline, now);
  const mine = Object.keys(room.squads[seat]).map((pid) => auctionPlayer(room, pid));
  const keepers = mine.filter(isKeeper).length;
  const leading = lot.leader === seat;
  const paused = !connected || left === 0;
  const status = players[seat].auto ? "Computer managing your bids" : lot.stage !== "open" ? "" : leading ? "You lead" : lot.passed.includes(seat) ? "Passed on this lot"
    : !lot.limit ? "Squad rules stop this bid" : !lot.canBid ? "Above your remaining bid limit" : "Your move";

  return <>
    <section className="dr-panel dr-stack au-lot" aria-label="Current lot" data-stage={lot.stage}>
      <div className="dr-actions au-split">
        <span className="game-label amber"><Gavel size={16} />{lot.recalled ? "FINAL ROUND / " : ""}{lot.set && `${lot.set} / ${setNames[lot.set.replace(/\d+$/, '')]} / `}LOT {room.turn}</span>
        <span className="dr-sub">{room.miniPreset && `${retained} retained / `}{sold} signed / {room.upcoming.length} still to come</span>
        <span className="au-clock"><Clock3 size={16} />{lot.stage === "sold" ? "Next in " : ""}{left}s</span>
      </div>
      <progress aria-label="Auction progress" max={lots} value={sold} />
      <div className="au-profile" aria-live="polite">
        <Avatar key={lot.pid} player={{ ...stats?.player, ...card }} size={93} eager />
        <div className="au-player">
          <span><RoleBadge role={card.role} /> {slotNames[card.slot]} / {card.country}</span>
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
        <span><b>{crores(lot.price || lot.base)}</b>{lot.leader ? `Base ${crores(lot.base)}` : "Base price"}</span>
        <span><b>{crores(room.purse[seat])}</b>Your purse</span>
        {room.mode === "mini" ? <span><b>{SQUAD.max - mine.length}</b>Open slots</span> : <span className="au-rtm-cards"><b>{room.rtm[seat]} RTM</b>
          <small aria-hidden="true">{Array.from({ length: room.rtm[seat] }, (_, index) => <i key={index} className="available" />)}</small>
          Cards left
        </span>}
      </div>
      <progress className="au-countdown" aria-label="Bid time left" max={lot.seconds} value={left} />
      <BidControls room={room} paused={paused} send={send} left={left} />
      <div className="dr-actions au-split">
        <span className="dr-hl">{status}{lot.canBid && ` / Limit ${crores(lot.limit)}`}</span>
        {!players[seat].auto && mine.length < SQUAD.max && <button className="text-button" disabled={!connected} onClick={() => auto.current.showModal()}><FastForward size={15} />Auto-finish my squad</button>}
      </div>
      <div className="dr-actions">
        <Badge tone={mine.length < SQUAD.min ? "warn" : "good"}>Squad {mine.length}/{SQUAD.max} (min {SQUAD.min})</Badge>
        <Badge>Overseas {mine.filter(isOverseas).length}/{SQUAD.overseas}</Badge>
        <Badge tone={keepers ? "good" : "warn"}>Keepers {keepers}</Badge>
      </div>
      <dialog className="room-leave-dialog" ref={auto}>
        <h2>Hand over bidding?</h2><p>The computer will handle your remaining bids and RTM cards. You still pick your XI and captain.</p>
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
        <b>{sale.team ? `${sale.matched ? "RTM" : "Sold"} to ${franchises[sale.team].code} / ${crores(sale.price)}` : "Unsold"}</b>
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
      const sheet = room.sheets?.[id]?.at(-1);
      return <details key={id} open={!lobby && room.seat === id}>
        <summary>
          <TeamChip model={model} teamKey={id} size={28} />
          <span><b>{name}</b><small>{owner ? `${owner.name}${owner.connected ? "" : " / Offline"}${owner.auto ? " / Auto" : ""}` : lobby ? "Open" : "Computer"}</small></span>
          {!lobby && (room.phase === "retentions" ? <b>{squad.length} players</b> : <span><b>{squad.length}/{SQUAD.max}</b><small>{crores(room.purse[id])}{room.mode !== "mini" && ` / ${room.rtm[id]} RTM`}</small></span>)}
          {lobby && room.miniPreset && <span><b>{crores(room.purse[id])}</b><small>{squad.length} retained{room.host === id && " / Host"}</small></span>}
          {lobby && !room.miniPreset && room.host === id && <Badge tone="warn">Host</Badge>}
        </summary>
        {squad.length ? squad.map(([pid, price]) => <div key={pid} className="au-row">
          <RoleBadge role={auctionPlayer(room, pid)[room.miniPreset ? "role" : "slot"]} />
          <span>{auctionPlayer(room, pid).name} {sheet?.captain === pid && "(c)"}{room.miniPreset && room.carry[pid].base == null && <small>Retained</small>}{sheet && !sheet.xi.includes(pid) && <small>Bench</small>}</span>
          <b>{crores(price)}</b>
        </div>) : <p className="dr-sub">No purchases yet</p>}
      </details>;
    })}
  </section>;
}

/** Your XI and captain for the coming matches: any 11 from the squad with a keeper and at most 4 overseas. */
function TeamSheet({ game }) {
  const { room, send } = game;
  const saved = room.sheets[room.seat].at(-1);
  const [xi, setXi] = useState(saved.xi);
  const [captain, setCaptain] = useState(saved.captain);
  const players = Object.keys(room.squads[room.seat]).map((pid) => ({ pid, ...auctionPlayer(room, pid) }))
    .sort((a, b) => Number(saved.xi.includes(b.pid)) - Number(saved.xi.includes(a.pid)) || ["WK", "BAT", "BOWL"].indexOf(a.slot) - ["WK", "BAT", "BOWL"].indexOf(b.slot) || b.rating - a.rating);
  const chosen = players.filter((player) => xi.includes(player.pid));
  const overseas = chosen.filter(isOverseas).length;
  const keepers = chosen.filter(isKeeper).length;
  const bowlers = chosen.filter((player) => player.slot === "BOWL" || player.role === "AR").length;
  const valid = xi.length === XI.size && overseas <= XI.overseas && keepers > 0 && xi.includes(captain);
  const changed = captain !== saved.captain || xi.length !== saved.xi.length || xi.some((pid) => !saved.xi.includes(pid));
  const toggle = (pid) => setXi(xi.includes(pid) ? xi.filter((id) => id !== pid) : [...xi, pid]);
  return <details className="dr-panel au-sheet" open={room.played === 0}>
    <summary><h3>Your XI for match {room.played + 1}</h3><span className="dr-sub">{auctionPlayer(room, saved.captain).name} (c)</span></summary>
    <p className="dr-sub">Pick any {XI.size} of your {players.length} players. Changes count from the next match.</p>
    <div className="dr-actions" aria-live="polite">
      <Badge tone={xi.length === XI.size ? "good" : "warn"}>Players {xi.length}/{XI.size}</Badge>
      <Badge tone={overseas <= XI.overseas ? "good" : "warn"}>Overseas {overseas}/{XI.overseas}</Badge>
      <Badge tone={keepers ? "good" : "warn"}>Keepers {keepers}</Badge>
      <Badge tone={bowlers >= 5 ? "good" : "warn"}>Bowling options {bowlers}{bowlers < 5 && " (part-timers fill in)"}</Badge>
    </div>
    <div className="au-list-rows" role="group" aria-label="Squad">
      {players.map((player) => {
        const picked = xi.includes(player.pid);
        return <div className="au-row" key={player.pid}>
          <label><input type="checkbox" checked={picked} disabled={!picked && xi.length >= XI.size} onChange={() => toggle(player.pid)} /> <RoleBadge role={player.slot} /> {player.name}
            <small>{player.country} / {ROLE_LABEL[player.role] ?? player.role} / Rating {player.rating}</small></label>
          <label className="au-captain" title="Captain"><input type="radio" name="captain" aria-label={`Make ${player.name} captain`} checked={captain === player.pid} disabled={!picked} onChange={() => setCaptain(player.pid)} />{captain === player.pid && <Crown size={14} aria-hidden="true" />}</label>
        </div>;
      })}
    </div>
    <div className="dr-actions">
      <button className="btn" disabled={!valid || !changed || game.connection !== "connected"} onClick={() => send("LINEUP", { xi, captain })}><Check size={16} />Save XI</button>
      {changed && <button className="text-button" onClick={() => { setXi(saved.xi); setCaptain(saved.captain); }}>Undo changes</button>}
      {!valid && <span role="status" className="dr-sub">{keepers ? xi.includes(captain) ? `Pick ${XI.size} players with at most ${XI.overseas} overseas.` : "Pick a captain from your XI." : "Include a wicketkeeper."}</span>}
    </div>
  </details>;
}

function Retentions({ game }) {
  const { room } = game;
  const { year, type, maximum, budget } = room.retention;
  const squad = room.squads[room.seat];
  const [prices, setPrices] = useState({});
  const kept = Object.keys(prices).length;
  const balance = Math.round(100 * (budget - Object.values(prices).reduce((total, price) => total + price, 0))) / 100;
  const players = Object.keys(prices).map((pid) => auctionPlayer(room, pid));
  const overseas = players.filter(isOverseas).length;
  const keepers = players.filter(isKeeper).length;
  const invalid = overseas > SQUAD.overseas;
  const reserve = Math.max(SQUAD.min - kept, keepers ? 0 : 1) * 2;
  if (room.retained.includes(room.seat)) return <p role="status">Contracts locked. Waiting for other owners.</p>;
  return <form className="dr-stack au-contracts" onSubmit={(event) => { event.preventDefault(); game.send("RETAIN", { prices }); }}>
    <h3>IPL {year} / {type} auction {year > IPL.year && "(projected)"}</h3>
    <p>{year - 1} {room.phase === 'season' ? 'auction squad' : 'opening squad'} / {Object.keys(squad).length} players</p>
    {Object.keys(squad).length ? <p>Retain up to {maximum}. {type === "mini" ? "Salaries stay fixed." : "Set each retained salary in whole crore."} Unchecked players return to bidding.</p> : <p>New franchise. No previous squad to retain.</p>}
    <div className="dr-actions" aria-live="polite">
      <Badge tone={invalid ? 'warn' : 'good'}>Overseas {overseas}/{SQUAD.overseas}</Badge>
      <Badge>Keepers {keepers}</Badge>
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
    {invalid && <p role="alert">Retain at most {SQUAD.overseas} overseas players.</p>}
    <button className="btn" disabled={game.connection !== "connected" || invalid || balance < reserve}>Confirm & enter {year} auction</button>
  </form>;
}

function AuctionSeason({ model, room, game }) {
  const [client] = useState(createDreamClient);
  const [result, setResult] = useState(null);
  const [match, setMatch] = useState(null);
  const [error, setError] = useState("");
  const host = room.host === room.seat;
  const { squads, sheets, seat, year, mode, carry, seed } = room;
  // Only the inputs of the season, so a match being played (or any other room update) does not re-run it.
  const request = JSON.stringify({ squads, sheets, seat, year, mode, carry, seed });
  useEffect(() => () => client.terminate(), [client]);
  useEffect(() => {
    let current = true;
    const { seed, ...auction } = JSON.parse(request);
    client.request("season", { competition: "ipl", year: Math.min(auction.year, IPL.year), auction, seed })
      .then((season) => { if (current) { setResult({ ...season, year: auction.year }); setError(""); } })
      .catch((failure) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [client, request]);
  const play = (target) => game.send("PLAY", { to: target });
  const over = result && room.played >= result.matches.length;
  return <div className="dr-stack dr-se">
    <section className="dr-panel dr-stack">
      <span className="game-label amber"><Trophy size={17} />AUCTION COMPLETE / {Object.keys(squads[seat]).length} PLAYERS</span>
      <h2>{franchises[seat].name}</h2>
      <p>14 league matches, then the playoffs for the top four. {room.solo ? "Play the matches at your own pace." : host ? "You play the matches for every owner." : "The host plays the matches; everyone sees the same results."}</p>
    </section>
    {error && <div role="alert" className="error-banner">{error}</div>}
    {!over && <TeamSheet key={JSON.stringify(sheets[seat].at(-1))} game={game} />}
    {result ? <>
      <Results game="auction" model={model} result={result} onOpen={setMatch} played={room.played} onPlay={host ? play : undefined}><Retentions game={game} /></Results>
      <Scorecard model={model} match={match} teams={result.teams} onClose={() => setMatch(null)} />
    </> : !error && <Loading label="Preparing the season" />}
    <Squads room={room} model={model} />
    {room.unsold?.length > 0 && <PlayerList room={room} ids={room.unsold} title="Unsold" />}
  </div>;
}

export default function IplAuctionTab() {
  const socket = useGameRoom("auction");
  const { room: state, session, connection } = socket;
  // Use the same cards on the auction floor and in the worker without sending them on every bid.
  const room = state?.miniPreset ? { ...state, carry: miniAuctions[state.year].pool } : state;
  const game = { ...socket, room };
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
        <Instructions />
      </div>
      <div className="dr-stack">
        {["lobby", "retentions"].includes(room.phase) && <PlayerList room={room} title={room.miniPreset ? "Auction shortlist" : "Player pool"} />}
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
        {room && <b>{franchises[room.seat].name} / {room.year} {room.mode}{room.year > IPL.year && (room.miniPreset ? ` (${IPL.year} match model)` : " (projected)")}</b>}
        <Badge tone={connected ? "good" : "warn"}>{connected ? room?.solo ? "Solo" : `Room ${session.code}` : connection}</Badge>
      </div>
      <button className="text-button" onClick={() => !room || room.phase === "season" || connection === "expired" ? game.leave() : leave.current.showModal()}>
        <LogOut size={15} />{room?.phase === "season" ? "New auction" : "Leave auction"}
      </button>
    </div>}
    {game.error && <div role="alert" className="error-banner">{game.error} {connection === "offline" && <button className="text-button" onClick={game.reconnect}>Reconnect</button>}</div>}
    {content()}
    <dialog className="room-leave-dialog" ref={leave}>
      <h2>Leave the auction?</h2><p>You will lose this seat. If bidding has started, the computer will finish your squad.</p>
      <div className="dr-actions">
        <button className="btn btn-secondary" onClick={() => leave.current.close()}>Stay</button>
        <button className="btn" onClick={() => { leave.current.close(); game.leave(); }}>Leave</button>
      </div>
    </dialog>
    <small className="dr-sub">Simulation only. No real money. Stats from Cricsheet (ODC-BY). Rooms expire after 15 minutes of inactivity or a server restart.</small>
  </section>;
}
