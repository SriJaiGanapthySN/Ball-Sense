import { useState } from "react";
import { Crown } from "lucide-react";
import { flagUrl } from "./countryFlags.js";
import { ROLE_LABEL } from "../lib/dreamFormat.js";
import { teamColor, textOn, USER_COLOR } from "../lib/dreamTeams.js";

/** Country flag (hotlinked, like the rest of the app); renders `fallback` (nothing by default) when there is no flag or it fails to load. */
export function Flag({ country, size = 18, eager = false, fallback = null }) {
  const [broken, setBroken] = useState(false);
  const url = country ? flagUrl(country, Math.max(40, size * 2)) : null;
  if (!url || broken) return fallback;
  return <img className="dr-flag" src={url} alt="" width={size} height={Math.round(size * 0.72)} loading={eager ? "eager" : "lazy"} onError={() => setBroken(true)} />;
}

/** BAT / BOWL / AR / WK chip. */
export function RoleBadge({ role }) {
  return <span className={`dr-role dr-role-${(role || "bat").toLowerCase()}`} title={ROLE_LABEL[role] || role}>{role || "BAT"}</span>;
}

/** Player portrait with an initials fallback. `eager` skips lazy loading, for portraits that appear in a burst (a dealt squad). */
export function Avatar({ player, size = 40, eager = false }) {
  const [broken, setBroken] = useState(false);
  const initials = (player.name || "?").split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return player.img && !broken
    ? <img className="dr-avatar" src={player.img} alt="" width={size} height={size} loading={eager ? "eager" : "lazy"} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    : <span className="dr-avatar dr-avatar-initials" style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">{initials}</span>;
}

/** Coloured team code badge. `user` uses the accent colour. */
export function TeamChip({ model, teamKey, name, code, user = false, size = 28 }) {
  const color = user ? USER_COLOR : teamColor(model, teamKey, name);
  return (
    <span className="dr-team-chip" style={{ background: color, color: textOn(color), width: size * 1.45, height: size, fontSize: Math.max(9, size * 0.36) }} title={name}>
      {code || model.teamCode(teamKey)}
    </span>
  );
}

/** Horizontal 0-99 meter with a label and value. */
export function Meter({ label, value, max = 99, tone }) {
  const width = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="dr-meter" role="img" aria-label={`${label} ${value} of ${max}`}>
      <span className="dr-meter-label">{label}</span>
      <span className="dr-meter-track"><span className={`dr-meter-fill ${tone || ""}`} style={{ width: `${width}%` }} /></span>
      <span className="dr-meter-value">{value}</span>
    </div>
  );
}

/** Small label/value pair. */
export function Stat({ label, value, hint }) {
  return <div className="dr-stat"><dt>{label}</dt><dd>{value}{hint && <small>{hint}</small>}</dd></div>;
}

export function Loading({ label = "Loading" }) {
  return <div className="skeleton-block dr-loading" role="status" aria-label={label} />;
}

export const tierOf = (value) => (value >= 90 ? "elite" : value >= 75 ? "great" : value >= 55 ? "good" : value >= 35 ? "ok" : "low");

/** 1-99 rating pill, tinted by tier. */
export function Rating({ value }) {
  return <span className="dr-rating" data-tier={tierOf(value)} title={`Rating ${value} of 99`}>{value}</span>;
}

/** Small label chip: tone is "warn" | "info" | "good" | "bad" (default neutral). */
export function Badge({ children, tone = "", title }) {
  return <span className={`dr-badge ${tone}`} title={title}>{children}</span>;
}

/** Avatar with the name and an optional second line. */
export function Person({ player, size = 32, sub }) {
  return (
    <span className="dr-person">
      <Avatar player={player} size={size} />
      <span className="dr-person-text"><strong>{player.name}</strong>{sub != null && <small>{sub}</small>}</span>
    </span>
  );
}

/** The XI as a row of portraits in batting order, ringed by tier; the captain wears a crown. */
export function XiStrip({ cards, captain }) {
  return (
    <ol className="dr-xi-strip" aria-label="Your XI in batting order">
      {cards.map((card) => (
        <li key={card.pid} data-tier={tierOf(card.rating.ovr)} title={`${card.player.name} · ${card.rating.ovr}`}>
          <Avatar player={card.player} size={38} />
          {card.pid === captain && <Crown size={13} className="dr-xi-crown" aria-label="Captain" />}
        </li>
      ))}
    </ol>
  );
}
