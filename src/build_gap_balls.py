"""Builds data/ipl_deliveries.json: a pool of real IPL deliveries for the Find the Gap game.

Each ball is a known batter facing a known bowler, with what really happened (runs, or how they got out). Boundaries,
wickets and other balls are sampled in fixed shares so every round has some drama. Names, batting hands and bowling
styles come from the built Dream XI IPL data, so run `python -m src.build_dream_data ipl` first.

    python -m src.build_gap_balls
"""
import json
import random
import zipfile

from .build_dream_data import OUT_DIR, ROOT, source_path

OUT = ROOT / "data" / "ipl_deliveries.json"
STATS = ROOT / "data" / "ipl_stats.json"
FIELDS = ["year", "match", "over", "ball", "bowler", "batter", "runs", "out", "fielder"]
SHARES = {"boundary": 400, "wicket": 250, "other": 350}
BOWLER_OUTS = {"bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"}


def main() -> int:
    dream = json.loads((OUT_DIR / "ipl.json").read_text(encoding="utf-8"))
    known = {p["id"] for p in json.loads(STATS.read_text(encoding="utf-8"))["players"] if p["matches"] >= 25}
    code = {name: team["c"] for team in dream["teams"].values() for name in team["names"].values()}
    pools = {kind: [] for kind in SHARES}
    with zipfile.ZipFile(source_path("ipl_json")) as archive:
        for name in sorted(n for n in archive.namelist() if n.endswith(".json")):
            match = json.loads(archive.read(name))
            info, people = match["info"], match["info"]["registry"]["people"]
            for innings in match["innings"][:2]:
                bowling = next(team for team in info["teams"] if team != innings["team"])
                label = f"{code.get(innings['team'], innings['team'])} v {code.get(bowling, bowling)}"
                for over in innings["overs"]:
                    number = 0
                    for ball in over["deliveries"]:
                        if not {"wides", "noballs"} & set(ball.get("extras", {})):
                            number += 1
                        batter, bowler = people[ball["batter"]], people[ball["bowler"]]
                        if batter not in known or bowler not in known or "extras" in ball:
                            continue
                        wicket = (ball.get("wickets") or [{}])[0]
                        out = wicket.get("kind", "") if wicket.get("player_out") == ball["batter"] else ""
                        if out and out not in BOWLER_OUTS:
                            continue
                        fielder = (wicket.get("fielders") or [{}])[0].get("name", "") if out else ""
                        fielder = dream["players"].get(people.get(fielder), {}).get("n", fielder)
                        runs = ball["runs"]["batter"]
                        kind = "wicket" if out else "boundary" if runs in (4, 6) else "other"
                        pools[kind].append([int(info["dates"][0][:4]), label, over["over"] + 1, number, bowler, batter,
                                            runs, out, fielder])
    rng = random.Random(2026)
    balls = [ball for kind, size in SHARES.items() for ball in rng.sample(pools[kind], size)]
    rng.shuffle(balls)
    ids = {ball[4] for ball in balls} | {ball[5] for ball in balls}
    players = {pid: {key: dream["players"][pid][key] for key in ("n", "h", "bs", "img") if key in dream["players"][pid]}
               for pid in sorted(ids)}
    OUT.write_text(json.dumps({"fields": FIELDS, "players": players, "balls": balls}, separators=(",", ":"),
                              ensure_ascii=False), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {len(balls)} balls, {len(players)} players")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
