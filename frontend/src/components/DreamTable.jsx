import { Trophy } from "lucide-react";
import { signed } from "../lib/dreamFormat.js";
import { TeamChip } from "./DreamPrimitives.jsx";

/** League places that reach the playoffs, by playoff shape. */
export const QUALIFIERS = { page: 4, semis: 4, elim3: 3, final2: 2 };

/** Chip and name for a season team ({ key, name, code, user }) or a table or odds row ({ id, name, code, user }). */
export function TeamName({ model, team, size = 22 }) {
  return (
    <span className="dr-se-team">
      <TeamChip model={model} teamKey={team.key ?? team.id} name={team.name} code={team.code} user={team.user} size={size} />
      <span className="dr-se-team-name">{team.name}</span>
    </span>
  );
}

/** League standings. `rows` come from computeTable; `champion` (a team index) adds a trophy once the title is known. */
export default function Table({ model, rows, format, overs, champion }) {
  const cut = QUALIFIERS[format.playoff];
  const columns = [
    { key: "p", label: "P", title: "Played" },
    { key: "w", label: "W", title: "Won" },
    { key: "l", label: "L", title: "Lost" },
    { key: "t", label: "T", title: "Tied", hidden: !rows.some((row) => row.t) },
    { key: "n", label: overs ? "NR" : "D", title: overs ? "No result" : "Drawn", hidden: overs && !rows.some((row) => row.n) },
    { key: "pts", label: "Pts", title: "Points" },
  ].filter((column) => !column.hidden);

  return (
    <>
      <div className="dr-scroll">
        <table className="dr-table dr-sticky dr-se-t">
          <thead>
            <tr>
              <th scope="col">Team</th>
              {columns.map((column) => <th key={column.key} scope="col" className="num" title={column.title}>{column.label}</th>)}
              {overs && <th scope="col" className="num" title="Net run rate">NRR</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, position) => (
              <tr key={row.index} className={[row.user && "dr-row-user", position === cut - 1 && "dr-row-cut", row.index === champion && "dr-row-champ"].filter(Boolean).join(" ")}>
                <th scope="row">
                  <span className="dr-se-rank">{position + 1}</span>
                  <TeamName model={model} team={row} />
                  {row.index === champion && <span role="img" aria-label="Champions" title="Champions" className="dr-gold dr-se-trophy"><Trophy size={14} aria-hidden="true" /></span>}
                </th>
                {columns.map((column) => <td key={column.key} className={`num ${column.key === "pts" ? "dr-se-strong" : ""}`}>{row[column.key]}</td>)}
                {overs && <td className="num">{signed(row.nrr)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dr-se-legend"><i className="dr-se-cutline" aria-hidden="true" />Top {cut} qualify</p>
    </>
  );
}
