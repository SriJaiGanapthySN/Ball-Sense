import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, ChevronUp, Crosshair, Flame, Gauge, Lock, Pencil, RotateCcw, Shield, SkipForward, Sparkles, Target, Trophy, Zap } from "lucide-react";
import { canRespin, DEFAULT_NAME, draftPlayer, isComplete, moveSlot, pickProblem, reelStrip, REEL_LAND, slotFor, slotLabels, spin, squadFor, withSpin } from "../lib/dreamDraft.js";
import { fmt, ordinal, ROLE_LABEL } from "../lib/dreamFormat.js";
import { isOverseas } from "../lib/dreamRules.js";
import { teamColor } from "../lib/dreamTeams.js";
import { Avatar, Flag, Person, Rating, TeamChip, tierOf } from "./DreamPrimitives.jsx";
import "./DreamDraft.css";

const TRAITS = [
  ["power", Zap, "Power hitter"], ["death", Flame, "Death-overs finisher"], ["powerplay", Gauge, "Powerplay star"],
  ["wickets", Crosshair, "Wicket-taker"], ["economy", Shield, "Tight economy"], ["consistency", Target, "Consistent"],
];
const RULE_CHIPS = ["keeper", "batters", "bowling", "overseas", "overs"];
const CHIP_LABEL = { keeper: "Keeper", batters: "Top-7 batters", bowling: "Bowlers", overseas: "Overseas max", overs: "Overs covered" };
const REDUCED = "(prefers-reduced-motion: reduce)";
const SPIN_MS = 2300; // how long the reel runs: keep in step with --spin-ms in DreamDraft.css
const SETTLE_MS = 800; // the stopped reel glows this long before the squad is dealt
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const rated = (card, side) => (card.qualified[side] ? card.rating[side] : "-");
const traitsOf = (card) => TRAITS.filter(([key]) => card.traits[key] >= 80).slice(0, 3);
const groupNumber = (n) => n.toLocaleString("en-US");

/** One line of real numbers from the card's season: what the rating is built on. */
function statLine(card) {
  const parts = [plural(card.m, "match", "matches")];
  if (card.qualified.bat) parts.push(`${groupNumber(card.bat.runs)} runs, avg ${fmt(card.bat.avg, 1)}, SR ${fmt(card.bat.sr, 1)}`);
  if (card.qualified.bowl) parts.push(`${plural(card.bowl.wkts, "wicket")}, econ ${fmt(card.bowl.econ, 2)}`);
  if (card.field.ct + card.field.st) parts.push(`${card.field.ct} ct${card.field.st ? `, ${card.field.st} st` : ""}`);
  return parts.join(" · ");
}

/** The single line printed on a card face. */
function keyStat(card) {
  if (card.limited) return `Limited data · ${plural(card.m, "match", "matches")}`;
  const { bat, bowl } = card.qualified;
  if (bat && bowl) return `${groupNumber(card.bat.runs)} runs · ${card.bowl.wkts} wkts`;
  if (bat) return `${groupNumber(card.bat.runs)} runs · SR ${fmt(card.bat.sr, 0)}`;
  if (bowl) return `${card.bowl.wkts} wkts · econ ${fmt(card.bowl.econ, 1)}`;
  const out = card.field.ct + card.field.st;
  return out ? plural(out, "dismissal") : plural(card.m, "match", "matches");
}

/** How the real side did that year: where it finished, or that it won the title. */
function seasonNote(model, team, year) {
  const season = model.season(year);
  if (season.partial) return "";
  if (season.champ === team) return "Champions";
  const place = (season.table || []).findIndex((row) => row[0] === team) + 1;
  return place ? `Finished ${ordinal(place)} of ${season.teams.length}` : "";
}

function Meter({ label, card, side }) {
  const on = card.qualified[side];
  return (
    <span className="dr-dd-meter">
      <i>{label}</i>
      <span className="dr-dd-track"><em style={{ width: on ? `${card.rating[side]}%` : 0 }} /></span>
      <b>{on ? card.rating[side] : "-"}</b>
    </span>
  );
}

function SquadCard({ card, rules, problem, selected, onSelect, index }) {
  const { player } = card;
  const overseas = isOverseas(card, rules);
  const traits = traitsOf(card);
  const label = `${player.name}, ${ROLE_LABEL[player.role]}, overall ${card.rating.ovr}, batting ${rated(card, "bat")}, bowling ${rated(card, "bowl")}, ${keyStat(card)}${overseas ? ", overseas" : ""}${traits.length ? `, ${traits.map((t) => t[2]).join(", ")}` : ""}${problem ? `, locked: ${problem}` : ""}`;
  return (
    <li style={{ "--i": index }}>
      <button
        type="button" className={`dr-dd-card${selected ? " selected" : ""}${problem ? " locked" : ""}`} data-tier={tierOf(card.rating.ovr)}
        aria-pressed={selected} aria-disabled={!!problem} aria-label={label} onClick={() => !problem && onSelect(card)}
      >
        <span className="dr-dd-ovr"><b>{card.rating.ovr}</b><small>OVR</small></span>
        {overseas && <span className="dr-dd-tag">Overseas</span>}
        <span className="dr-dd-photo"><Avatar player={player} size={64} eager /></span>
        <span className="dr-dd-name">{player.name}</span>
        <span className="dr-dd-role">{ROLE_LABEL[player.role]}</span>
        <span className="dr-dd-meters"><Meter label="BAT" card={card} side="bat" /><Meter label="BOWL" card={card} side="bowl" /></span>
        <span className={`dr-dd-key${card.limited ? " limited" : ""}`}>{keyStat(card)}</span>
        <span className="dr-dd-traits" aria-hidden="true">{traits.map(([key, Icon, text]) => <span key={key} title={text}><Icon size={12} /></span>)}</span>
        {problem && <span className="dr-dd-lock"><Lock size={11} aria-hidden="true" />{problem}</span>}
      </button>
    </li>
  );
}

/** A face-down card: holds the grid's place while the reel runs. */
const CardBack = ({ index }) => <li style={{ "--i": index }} aria-hidden="true"><span className="dr-dd-back"><Sparkles size={22} /></span></li>;

/** A team badge: the flag for a country (its colour chip when it has none, like the West Indies), the franchise colours for a club. */
function Crest({ model, team, name, size }) {
  const chip = <TeamChip model={model} teamKey={team} name={name} size={size} />;
  return model.kind === "national" ? <Flag country={name} size={size * 1.35} eager fallback={chip} /> : chip;
}

function Tile({ model, entry, won }) {
  const name = model.teamName(entry.team, entry.year);
  return (
    <div className={`dr-dd-tile${won ? " won" : ""}`} style={{ "--team": teamColor(model, entry.team, name) }}>
      <Crest model={model} team={entry.team} name={name} size={26} />
      <b>{name}</b>
      <span>{entry.year}</span>
    </div>
  );
}

/** The reel: a strip of team-seasons that slides under the marker and stops on the real result. */
function Strip({ model, items, landed }) {
  const [go, setGo] = useState(false);
  const jitter = useMemo(() => Math.round((Math.random() - 0.5) * 50), []); // stops a little off-centre, never on the tile's edge
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setGo(true)));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="dr-dd-window" aria-hidden="true">
      <div className={`dr-dd-strip${go ? " go" : ""}`} style={{ "--land": REEL_LAND, "--jitter": `${jitter}px` }}>
        {items.map((entry, i) => <Tile key={i} model={model} entry={entry} won={landed && i === REEL_LAND} />)}
      </div>
      <span className="dr-dd-marker" />
    </div>
  );
}

/** The team on the table: its badge, name, season and how that real side finished. */
function Hero({ model, spec, round, size, count, heading }) {
  const name = spec ? model.teamName(spec.team, spec.year) : "";
  const note = spec ? seasonNote(model, spec.team, spec.year) : "";
  return (
    <div className="dr-dd-hero">
      <span className="dr-dd-crest">{spec ? <Crest model={model} team={spec.team} name={name} size={44} /> : <span className="dr-dd-q">?</span>}</span>
      <div className="dr-dd-hero-text">
        <p className="dr-dd-eyebrow">Spin {round} of {size}</p>
        <h3 id="dr-dd-stage-title" ref={heading} tabIndex={-1}>
          {spec ? <><span className="dr-dd-title-team">{name}</span> <span className="dr-dd-title-year">{spec.year}</span></> : "Drawing your next team"}
        </h3>
        {spec && (
          <p className="dr-dd-hero-note">
            {note && <span className={`dr-dd-flag${note === "Champions" ? " gold" : ""}`}>{note === "Champions" && <Trophy size={12} aria-hidden="true" />}{note}</span>}
            <span>{count} players · ratings are for the {spec.year} season. Pick one: a pick is final.</span>
          </p>
        )}
      </div>
    </div>
  );
}

function Chips({ verdict }) {
  return (
    <ul className="dr-dd-chips" aria-label="XI rules">
      {verdict.checks.filter((check) => RULE_CHIPS.includes(check.id)).map((check) => {
        const reached = check.value >= check.limit;
        return (
          <li key={check.id} className={`dr-dd-chip${reached ? (check.min ? " met" : " full") : ""}`} style={{ "--fill": `${Math.min(100, (check.value / check.limit) * 100)}%` }} title={check.text}>
            {reached && check.min && <Check size={11} aria-label="met" />}<span>{CHIP_LABEL[check.id] || check.label}</span> <b>{check.value}/{check.limit}</b>
          </li>
        );
      })}
    </ul>
  );
}

function Lineup({ model, rules, draft, verdict, setDraft, onNew, fresh }) {
  const labels = slotLabels(model.format);
  const [confirming, setConfirming] = useState(false);
  const frozen = !!draft.run;
  const cards = draft.slots.map((id) => (id ? model.card(id) : null));
  const origin = useMemo(() => new Map(draft.picks.map((pick) => [pick.pid, pick])), [draft.picks]);
  const count = cards.filter(Boolean).length;
  return (
    <aside className="dr-dd-lineup" aria-labelledby="dr-dd-lineup-title">
      <h3 id="dr-dd-lineup-title" className="dr-vh">Your XI</h3>
      <div className="dr-dd-lineup-head">
        <label className={`dr-dd-team${frozen ? " locked" : ""}`}>
          <span className="dr-dd-team-label">Team name</span>
          <span className="dr-dd-team-field">
            <input
              value={draft.name} placeholder={DEFAULT_NAME} maxLength={24} spellCheck={false} readOnly={frozen}
              onChange={(event) => { const name = event.target.value; setDraft((d) => ({ ...d, name })); }}
            />
            {!frozen && <Pencil size={14} aria-hidden="true" />}
          </span>
        </label>
        <span className="dr-dd-count" aria-label={`${count} of ${rules.size} drafted`}><b>{count}</b>/{rules.size}</span>
      </div>
      <div className="dr-progress dr-dd-progress" role="progressbar" aria-label="Draft progress" aria-valuemin={0} aria-valuemax={rules.size} aria-valuenow={count}><span style={{ width: `${(count / rules.size) * 100}%` }} /></div>
      <Chips verdict={verdict} />
      <ol className="dr-dd-slots">
        {cards.map((card, i) => {
          const from = card && origin.get(card.pid);
          return (
            <li key={i} className={`dr-dd-slot${card ? " filled" : ""}${card && card.pid === fresh ? " fresh" : ""}`} data-tier={card ? tierOf(card.rating.ovr) : undefined}>
              <span className="dr-dd-slot-label">{labels[i]}</span>
              {card ? (
                <>
                  <span className="dr-dd-slot-who"><Person player={card.player} size={30} sub={from ? `${model.teamCode(from.team)} ${card.year}` : String(card.year)} /></span>
                  <Rating value={card.rating.ovr} />
                  <span className="dr-dd-move">
                    <button type="button" aria-label={`Move ${card.player.name} up the batting order`} disabled={frozen || i === 0} onClick={() => setDraft((d) => moveSlot(d, i, -1))}><ChevronUp size={14} /></button>
                    <button type="button" aria-label={`Move ${card.player.name} down the batting order`} disabled={frozen || i === cards.length - 1} onClick={() => setDraft((d) => moveSlot(d, i, 1))}><ChevronDown size={14} /></button>
                  </span>
                </>
              ) : <span className="dr-dd-slot-empty">Empty</span>}
            </li>
          );
        })}
      </ol>
      <div className="dr-dd-foot">
        <button
          type="button" className="text-button" disabled={!frozen && !draft.picks.length} onBlur={() => setConfirming(false)}
          onClick={() => { if (frozen || confirming) { setConfirming(false); onNew(); } else setConfirming(true); }}
        ><RotateCcw size={14} aria-hidden="true" />{frozen ? "Draft a new team" : confirming ? "Really start over?" : "Start over"}</button>
      </div>
    </aside>
  );
}

/** Progress along the top of the stage: one dot per pick, in the order they were made. */
function Pips({ xi, draft, size }) {
  const picked = draft.picks.map((pick) => xi.find((card) => card.pid === pick.pid)).filter(Boolean);
  return (
    <ol className="dr-dd-pips" aria-hidden="true">
      {Array.from({ length: size }, (_, i) => (picked[i]
        ? <li key={i} className="on" data-tier={tierOf(picked[i].rating.ovr)}><Avatar player={picked[i].player} size={26} /></li>
        : <li key={i} className={i === picked.length ? "next" : ""}>{i + 1}</li>))}
    </ol>
  );
}

/** The XI is full (or has already played its season). */
function Complete({ xi, played, heading, onNext, onSeason, onNew }) {
  const average = Math.round(xi.reduce((total, card) => total + card.rating.ovr, 0) / xi.length);
  const best = xi.reduce((top, card) => (card.rating.ovr > top.rating.ovr ? card : top), xi[0]);
  return (
    <div className={`dr-dd-complete${played ? " played" : ""}`}>
      <span className="dr-dd-trophy">{played ? <Check size={30} aria-hidden="true" /> : <Trophy size={30} aria-hidden="true" />}</span>
      <h3 id="dr-dd-stage-title" ref={heading} tabIndex={-1}>{played ? "This team has played its season" : "Your XI is ready"}</h3>
      <p className="dr-muted">{played ? "A team plays one season. Draft a new XI from scratch to play again." : "Eleven picks from eleven team-seasons. Next, choose who leads them out."}</p>
      <dl className="dr-dd-sum">
        <div><dt>Average rating</dt><dd>{average}</dd></div>
        <div><dt>Elite (90+)</dt><dd>{xi.filter((card) => card.rating.ovr >= 90).length}</dd></div>
        <div><dt>Best player</dt><dd className="dr-dd-sum-name">{best.player.name} <small>{best.rating.ovr}</small></dd></div>
      </dl>
      <div className="dr-actions dr-dd-cta-row">
        {played ? (
          <>
            <button type="button" className="btn dr-dd-cta" onClick={onNew}><RotateCcw size={18} aria-hidden="true" />Draft a new team</button>
            <button type="button" className="btn btn-secondary" onClick={onSeason}>See the season</button>
          </>
        ) : <button type="button" className="btn dr-dd-cta" onClick={onNext}>Choose your captain<ArrowRight size={18} aria-hidden="true" /></button>}
      </div>
    </div>
  );
}

export default function DreamDraft({ model, rules, draft, setDraft, xi, verdict, active, onNext, onSeason, onNew }) {
  const [reel, setReel] = useState(null); // { items, found, landed } while the reel runs
  const [selectedId, setSelectedId] = useState(null);
  const [fresh, setFresh] = useState(null);
  const [notice, setNotice] = useState("");
  const [stuck, setStuck] = useState(false);
  const timers = useRef([]);
  const stage = useRef(null);
  const heading = useRef(null);
  const announce = useRef(false);
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => clearTimers, []);

  const complete = isComplete(draft);
  const played = !!draft.run;
  const size = rules.size;
  const round = Math.min(xi.length + 1, size);
  const squad = useMemo(() => (draft.spin ? squadFor(model, draft.spin.team, draft.spin.year).sort((a, b) => (a.pos || 11) - (b.pos || 11) || b.rating.ovr - a.rating.ovr) : []), [model, draft.spin]);
  const problems = useMemo(() => new Map(squad.map((card) => [card.id, pickProblem(xi, card, rules)])), [squad, xi, rules]);
  const selected = squad.find((card) => card.id === selectedId) || null;
  const stageName = draft.spin ? model.teamName(draft.spin.team, draft.spin.year) : "";

  function startSpin() {
    if (reel || (draft.spin && !canRespin(draft))) return;
    const found = spin(model, xi, rules, new Set(draft.used));
    if (!found && draft.spin) { setNotice("No other eligible squad. Keep this pick."); return; }
    if (!found) { setStuck(true); setNotice("No team left can complete your XI. Start over."); return; }
    announce.current = true;
    setSelectedId(null);
    setNotice("");
    if (window.matchMedia(REDUCED).matches) { setDraft((d) => withSpin(d, found)); return; }
    setReel({ items: reelStrip(model, found), found, landed: false });
    timers.current = [
      setTimeout(() => setReel((current) => current && { ...current, landed: true }), SPIN_MS),
      setTimeout(() => { setReel(null); setDraft((d) => withSpin(d, found)); }, SPIN_MS + SETTLE_MS),
    ];
  }
  const latest = useRef(startSpin);
  latest.current = startSpin;

  // The spins come by themselves: whenever this screen is showing and no squad is on the table, the next one starts.
  const waiting = active && !draft.spin && !complete && !played && !reel && !stuck;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => latest.current(), 350);
    return () => clearTimeout(timer);
  }, [waiting]);

  // A squad dealt by a spin takes keyboard and screen-reader focus on its heading, unless a text field (the team name) is being typed in.
  useEffect(() => {
    if (draft.spin && announce.current) {
      announce.current = false;
      if (!document.activeElement?.matches("input, textarea, select")) heading.current?.focus({ preventScroll: true });
    }
  }, [draft.spin]);

  // The highlight on the slot just filled lasts as long as its animation, so reordering later does not replay it.
  useEffect(() => {
    if (!fresh) return undefined;
    const timer = setTimeout(() => setFresh(null), 1500);
    return () => clearTimeout(timer);
  }, [fresh]);

  function skip() {
    if (!reel) return;
    clearTimers();
    setReel(null);
    setDraft((d) => withSpin(d, reel.found));
  }

  function take(card) {
    setDraft((d) => draftPlayer(d, card));
    setSelectedId(null);
    setFresh(card.pid);
    setNotice("");
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    if (top < 90) stage.current.scrollIntoView({ behavior: window.matchMedia(REDUCED).matches ? "auto" : "smooth", block: "start" });
  }

  const labels = slotLabels(model.format);
  const dealt = draft.spin && !reel;
  // The banner takes the colours of the team on the table, or of the one the reel has just stopped on.
  const lit = reel?.landed ? reel.found : draft.spin;
  const tint = lit ? teamColor(model, lit.team, model.teamName(lit.team, lit.year)) : undefined;

  return (
    <div className="dr-dd">
      <Lineup model={model} rules={rules} draft={draft} verdict={verdict} setDraft={setDraft} onNew={onNew} fresh={fresh} />
      <section className="dr-dd-stage" ref={stage} aria-labelledby="dr-dd-stage-title">
        {complete || played ? (
          <Complete xi={xi} played={played} heading={heading} onNext={onNext} onSeason={onSeason} onNew={onNew} />
        ) : (
          <>
            <Pips xi={xi} draft={draft} size={size} />
            <div className={`dr-dd-banner${reel ? " reeling" : ""}${reel?.landed ? " landed" : ""}`} style={{ "--team": tint }}>
              {reel ? (
                <>
                  <h3 id="dr-dd-stage-title" className="dr-vh" ref={heading} tabIndex={-1}>Spinning for your next team</h3>
                  <p className="dr-dd-eyebrow dr-dd-reel-label">Spin {round} of {size}</p>
                  <Strip key={reel.found.team + reel.found.year} model={model} items={reel.items} landed={reel.landed} />
                  <button type="button" className="dr-dd-skip" onClick={skip}><SkipForward size={13} aria-hidden="true" />Skip</button>
                </>
              ) : (
                <Hero model={model} spec={draft.spin} round={round} size={size} count={squad.length} heading={heading} />
              )}
            </div>
            {dealt && <button type="button" className="btn btn-secondary" disabled={!canRespin(draft)} onClick={startSpin}>
              Spin again ({draft.respins} left){draft.respins > 0 && !canRespin(draft) && ` / ${draft.nextRespin >= size ? 'Locked' : `Available on pick ${draft.nextRespin + 1}`}`}
            </button>}
            <ul className="dr-dd-grid" aria-label={dealt ? `${stageName} ${draft.spin.year} squad` : "Squad coming up"}>
              {dealt
                ? squad.map((card, i) => <SquadCard key={card.id} card={card} rules={rules} index={i} problem={problems.get(card.id)} selected={selectedId === card.id} onSelect={(c) => setSelectedId(c.id)} />)
                : Array.from({ length: 15 }, (_, i) => <CardBack key={i} index={i} />)}
            </ul>
            {selected && (
              <div className="dr-dd-bar" role="group" aria-label="Your pick">
                <Person player={selected.player} size={46} sub={statLine(selected)} />
                <div className="dr-dd-bar-act">
                  <span className="dr-dd-bar-slot">Takes the <b>{labels[slotFor(draft.slots, selected)]}</b> slot</span>
                  <button type="button" className="btn dr-dd-take" onClick={() => take(selected)}><Check size={17} aria-hidden="true" />Draft {selected.player.name}</button>
                </div>
              </div>
            )}
          </>
        )}
        <p className="dr-dd-note" role="status">{notice}{dealt ? <span className="dr-vh">{`${stageName} ${draft.spin.year}. Pick a player.`}</span> : null}</p>
      </section>
    </div>
  );
}
