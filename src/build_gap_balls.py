"""Builds data/ipl_deliveries.json: real IPL deliveries and last-over chases for the Find the Gap game.

Each ball is a known batter facing a known bowler, with what really happened (runs, or how they got out). Boundaries,
wickets and other balls are sampled in fixed shares so every round has some drama. Chases are real final overs of
IPL run chases (4-24 needed, at least two wickets in hand), with how the match really ended. Names, batting hands
and bowling styles come from the built Dream XI IPL data, so run `python -m src.build_dream_data ipl` first.

    python -m src.build_gap_balls
"""
import json
import random
import zipfile

from .build_dream_data import OUT_DIR, ROOT, source_path

OUT = ROOT / "data" / "ipl_deliveries.json"
STATS = ROOT / "data" / "ipl_stats.json"
FIELDS = ["year", "match", "over", "ball", "bowler", "batter", "runs", "out", "fielder"]
CHASE_FIELDS = ["bowler", "batter", "runs", "out", "fielder"]
SHARES = {"boundary": 400, "wicket": 250, "other": 350}
CHASES = 150
BOWLER_OUTS = {"bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"}


def legal(ball):
    return not {"wides", "noballs"} & set(ball.get("extras", {}))


def dismissal(ball, people, dream):
    """(kind, fielder) when the striker was out on this ball, else ("", "")."""
    wicket = (ball.get("wickets") or [{}])[0]
    if wicket.get("player_out") != ball["batter"]:
        return "", ""
    fielder = (wicket.get("fielders") or [{}])[0].get("name", "")
    return wicket["kind"], dream["players"].get(people.get(fielder), {}).get("n", fielder)


def chase(match, code, people, dream):
    """The final over of a close, completed run chase, or None."""
    info, innings = match["info"], match["innings"]
    outcome = info.get("outcome", {})
    if len(innings) < 2 or outcome.get("method") or not (outcome.get("winner") or outcome.get("result") == "tie"):
        return None
    overs = innings[1]["overs"]
    if not overs or overs[-1]["over"] != 19:
        return None
    first = sum(b["runs"]["total"] for o in innings[0]["overs"] for b in o["deliveries"])
    target = innings[1].get("target", {}).get("runs", first + 1)
    before = [b for o in overs[:-1] for b in o["deliveries"]]
    need = target - sum(b["runs"]["total"] for b in before)
    lost = sum(len(b.get("wickets", [])) for b in before)
    if not 4 <= need <= 24 or lost > 8:
        return None
    bat, bowl = innings[1]["team"], next(team for team in info["teams"] if team != innings[1]["team"])
    balls = [[people[b["bowler"]], people[b["batter"]], b["runs"]["batter"], *dismissal(b, people, dream)]
             for b in overs[-1]["deliveries"] if legal(b)]
    if len(balls) != 6 or any(pid not in dream["players"] for ball in balls for pid in ball[:2]):
        return None
    if outcome.get("winner") == bat:
        result = f"{code.get(bat, bat)} got there with {outcome['by'].get('wickets', 0)} wickets in hand."
    elif outcome.get("winner"):
        result = f"{code.get(bowl, bowl)} defended it by {outcome['by'].get('runs', 0)} runs."
    else:
        result = "It was a tie."
    return {"year": int(info["dates"][0][:4]), "bat": code.get(bat, bat), "bowl": code.get(bowl, bowl), "need": need,
            "wickets": 10 - lost, "result": result, "balls": balls}


def main() -> int:
    dream = json.loads((OUT_DIR / "ipl.json").read_text(encoding="utf-8"))
    known = {p["id"] for p in json.loads(STATS.read_text(encoding="utf-8"))["players"] if p["matches"] >= 25}
    code = {name: team["c"] for team in dream["teams"].values() for name in team["names"].values()}
    pools = {kind: [] for kind in SHARES}
    chases = []
    with zipfile.ZipFile(source_path("ipl_json")) as archive:
        for name in sorted(n for n in archive.namelist() if n.endswith(".json")):
            match = json.loads(archive.read(name))
            info, people = match["info"], match["info"]["registry"]["people"]
            if (found := chase(match, code, people, dream)) is not None:
                chases.append(found)
            for innings in match["innings"][:2]:
                bowling = next(team for team in info["teams"] if team != innings["team"])
                label = f"{code.get(innings['team'], innings['team'])} v {code.get(bowling, bowling)}"
                for over in innings["overs"]:
                    number = 0
                    for ball in over["deliveries"]:
                        number += legal(ball)
                        batter, bowler = people[ball["batter"]], people[ball["bowler"]]
                        if batter not in known or bowler not in known or "extras" in ball:
                            continue
                        out, fielder = dismissal(ball, people, dream)
                        if out and out not in BOWLER_OUTS:
                            continue
                        runs = ball["runs"]["batter"]
                        kind = "wicket" if out else "boundary" if runs in (4, 6) else "other"
                        pools[kind].append([int(info["dates"][0][:4]), label, over["over"] + 1, number, bowler, batter,
                                            runs, out, fielder])
    rng = random.Random(2026)
    balls = [ball for kind, size in SHARES.items() for ball in rng.sample(pools[kind], size)]
    rng.shuffle(balls)
    chases = rng.sample(chases, min(CHASES, len(chases)))
    ids = {ball[4] for ball in balls} | {ball[5] for ball in balls} | {pid for c in chases for b in c["balls"] for pid in b[:2]}
    players = {pid: {key: dream["players"][pid][key] for key in ("n", "h", "bs", "img") if key in dream["players"][pid]}
               for pid in sorted(ids)}
    OUT.write_text(json.dumps({"fields": FIELDS, "chaseFields": CHASE_FIELDS, "players": players, "balls": balls,
                               "chases": chases}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {len(balls)} balls, {len(chases)} chases, {len(players)} players")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
