import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { searchPlayers } from "../api.js";

const countryTag = (key) => key.match(/\(([^)]*)\)\s*$/)?.[1] || "";

/** Reusable searchable player dropdown: debounced query against /api/players/search.
 * Shows everyday names ("Jos Buttler") while `value`/`onChange` keep the canonical key ("JC Buttler (ENG)"). */
export default function PlayerSearchSelect({ label, value, onChange, excludePlayer, activeOnly = false }) {
  const [labels, setLabels] = useState({});
  const [query, setQuery] = useState(value || "");
  const [options, setOptions] = useState([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const nameOf = (key) => labels[key] || key;

  useEffect(() => {
    setQuery(value ? nameOf(value) : "");
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    // While the box shows a chosen player's name, search by that player's key so the list stays relevant.
    const term = value && query === nameOf(value) ? "" : query;
    const handle = setTimeout(() => {
      searchPlayers(term, 12, activeOnly)
        .then((res) => {
          if (cancelled) return;
          setLabels((previous) => ({ ...previous, ...(res.labels || {}) }));
          setOptions(res.players.filter((p) => p !== excludePlayer));
        })
        .catch(() => !cancelled && setOptions([]));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, excludePlayer, activeOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function handleClickOutside(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="player-select" ref={boxRef}>
      <label>{label}</label>
      <div className="player-select-input">
        <Search size={15} />
        <input
          type="text"
          placeholder="Search player…"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
        />
      </div>
      {open && options.length > 0 && (
        <div className="player-select-dropdown">
          {options.map((p) => (
            <button
              key={p}
              type="button"
              className="player-select-option"
              onClick={() => {
                onChange(p, nameOf(p));
                setQuery(nameOf(p));
                setOpen(false);
              }}
            >
              <span>{nameOf(p)}</span>
              {countryTag(p) && <small className="player-select-country">{countryTag(p)}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
