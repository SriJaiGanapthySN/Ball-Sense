"""Tests for the Dream XI data pipeline (src/build_dream_data.py).

Unit tests feed tiny hand-made Cricsheet matches through the parser and aggregators. The real-data audit at the
bottom runs only when the IPL zip is available (see source_path), so a fresh checkout without the sources passes.
"""
import unittest
from unittest import mock

import numpy as np
import pandas as pd

from src import build_dream_data as dream
from src import dream_captains as captains

PEOPLE = {name: f"id{i:02d}" for i, name in enumerate(
    ["Opener", "Mate", "Three", "Four", "Keeper", "Spinner", "Pacer", "Fielder", "Sub", "Tail", "Extra"])}


def ball(batter="Opener", bowler="Pacer", non_striker="Mate", bat=0, extras=None, wicket=None):
    extra_runs = sum((extras or {}).values())
    out = {"batter": batter, "bowler": bowler, "non_striker": non_striker,
           "runs": {"batter": bat, "extras": extra_runs, "total": bat + extra_runs}}
    if extras:
        out["extras"] = extras
    if wicket:
        out["wickets"] = [wicket]
    return out


def match(deliveries_by_innings, date="2010-03-12", teams=("Delhi Daredevils", "Mumbai Indians"), season="2009/10",
          stage=None, winner=None, super_over=False, gender="male", event="Indian Premier League"):
    innings = []
    for i, deliveries in enumerate(deliveries_by_innings):
        overs = [{"over": n // 6, "deliveries": deliveries[n:n + 6]} for n in range(0, len(deliveries), 6)]
        innings.append({"team": teams[i % 2], "overs": overs, **({"super_over": True} if super_over and i == len(deliveries_by_innings) - 1 else {})})
    info = {"dates": [date], "season": season, "gender": gender, "teams": list(teams), "overs": 20, "event": {"name": event, **({"stage": stage} if stage else {})},
            "players": {teams[0]: ["Opener", "Mate", "Three", "Keeper"], teams[1]: ["Pacer", "Spinner", "Fielder", "Tail"]},
            "registry": {"people": PEOPLE}, "outcome": {"winner": winner or teams[0], "by": {"runs": 5}}, "toss": {"winner": teams[0], "decision": "bat"}}
    return {"info": info, "innings": innings}


def parsed_from(matches, cid="ipl"):
    parsed = dream.Parsed(dream.COMPETITIONS[cid])
    for number, data in enumerate(matches, start=1):
        parsed.add_match(number, data)
    return parsed


class ParsingTests(unittest.TestCase):
    def test_ipl_namesake_cannot_inherit_the_international_players_profile(self):
        parsed = dream.Parsed(dream.COMPETITIONS["ipl"])
        pid = parsed.pid({"Arshad Khan": "12314277"}, "Arshad Khan")
        metadata = pd.DataFrame([{"country": "Pakistan", "role": "Bowler", "full": "Arshad Khan",
                                  "bat_style": "Right", "bowl_style": "Offbreak", "img": "namesake.png"}],
                                index=["Arshad Khan"])
        career = {pid: {"m": 1, "bat_balls": 1, "bowl_balls": 24, "pos": 9}}
        profile = dream.build_players(parsed, {pid}, career, set(), {}, metadata, "T20", {})["12314277"]
        self.assertEqual((profile["c"], profile["h"]), ("India", "L"))
        self.assertTrue(profile["bs"].startswith("Left arm"))
        self.assertNotEqual(profile.get("img"), "namesake.png")

    def test_year_comes_from_the_date_not_the_split_season_label(self):
        parsed = parsed_from([match([[ball()]], date="2010-03-12", season="2009/10"), match([[ball()]], date="2008-04-20", season="2007/08")])
        self.assertEqual([m["year"] for m in parsed.matches], [2010, 2008])

    def test_december_and_january_share_the_season_ending_year(self):
        for cid, teams in [("bbl", ("Sydney Sixers", "Brisbane Heat")), ("sa20", ("MI Cape Town", "Paarl Royals"))]:
            parsed = parsed_from([match([[ball()]], teams=teams, date=date, season="2025/26")
                                  for date in ("2025-12-26", "2026-01-04")], cid)
            self.assertEqual([m["year"] for m in parsed.matches], [2026, 2026])

    def test_franchise_renames_merge_and_unknown_teams_are_rejected(self):
        parsed = parsed_from([match([[ball()]], teams=("Delhi Daredevils", "Rising Pune Supergiants")),
                              match([[ball()]], teams=("Delhi Capitals", "Rising Pune Supergiant"), date="2019-04-01")])
        self.assertEqual({(m["t1"], m["t2"]) for m in parsed.matches}, {("dc", "rps")})
        with self.assertRaises(ValueError):
            parsed_from([match([[ball()]], teams=("Delhi Capitals", "Nowhere Nine"))])
        self.assertNotEqual(dream.IPL_TEAMS["srh"], dream.IPL_TEAMS["dch"])

    def test_super_over_innings_are_left_out(self):
        parsed = parsed_from([match([[ball(bat=1)], [ball(bat=1)], [ball(bat=6)]], super_over=True)])
        self.assertEqual(len(parsed.innings), 2)
        self.assertEqual(sum(parsed.cols["rb"]), 2)

    def test_other_genders_and_unlisted_national_teams_are_skipped(self):
        self.assertEqual(len(parsed_from([match([[ball()]], gender="female")]).matches), 0)
        parsed = parsed_from([match([[ball()]], teams=("India", "Nepal"))], cid="t20i")
        self.assertEqual(len(parsed.matches), 0)


class OutcomeTests(unittest.TestCase):
    def frame(self, deliveries):
        parsed = parsed_from([match([deliveries])])
        return dream.ball_frame(parsed, dream.FORMATS["T20"]["phases"]), parsed

    def test_outcome_categories_wides_no_balls_and_dismissals(self):
        wicket = {"kind": "bowled", "player_out": "Opener"}
        run_out = {"kind": "run out", "player_out": "Mate", "fielders": [{"name": "Fielder"}]}
        frame, _ = self.frame([ball(bat=4), ball(bat=5), ball(extras={"wides": 1}), ball(bat=2, extras={"noballs": 1}),
                               ball(wicket=wicket), ball(bat=1, wicket=run_out)])
        self.assertEqual(frame["cat"].tolist(), [4, 4, 0, 2, 6, 1])  # 5 folds into 4; a run-out ball keeps its runs
        self.assertEqual(frame["bcat"].tolist(), [4, 4, dream.WIDE, dream.NOBALL, 6, 1])
        self.assertEqual(frame["legal"].tolist(), [True, True, False, False, True, True])
        self.assertEqual(frame["wkb"].tolist(), [False, False, False, False, True, False])

    def test_phases_follow_the_format(self):
        over = np.array([0, 5, 6, 15, 16, 19])
        self.assertEqual(dream.phase_of(over, dream.FORMATS["T20"]["phases"]).tolist(), [0, 0, 1, 1, 2, 2])
        self.assertEqual(dream.phase_of(np.array([0, 9, 10, 39, 40, 49]), dream.FORMATS["ODI"]["phases"]).tolist(), [0, 0, 1, 1, 2, 2])


class StatsTests(unittest.TestCase):
    def build(self, deliveries):
        parsed = parsed_from([match([deliveries])])
        frame = dream.ball_frame(parsed, dream.FORMATS["T20"]["phases"])
        inns = dream.batting_innings(frame)
        inns["year"] = 2010
        return parsed, frame, inns

    def test_batting_line_counts_not_outs_ducks_and_the_non_striker(self):
        deliveries = [ball(bat=4), ball(bat=6), ball(bat=1), ball(batter="Mate", non_striker="Opener", bat=0, wicket={"kind": "bowled", "player_out": "Mate"}),
                      ball(batter="Three", non_striker="Opener", bat=2)]
        parsed, frame, inns = self.build(deliveries)
        stats = dream.batting_stats(inns)
        ids = {name: parsed.ids[PEOPLE[name]] for name in PEOPLE if PEOPLE[name] in parsed.ids}
        opener = stats.loc[(ids["Opener"], 2010)]
        self.assertEqual((opener["inns"], opener["runs"], opener["balls"], opener["no"], opener["fours"], opener["sixes"]), (1, 11, 3, 1, 1, 1))
        self.assertEqual(opener["hs"], 11)
        mate = stats.loc[(ids["Mate"], 2010)]
        self.assertEqual((mate["inns"], mate["ducks"], mate["no"]), (1, 1, 0))
        self.assertEqual(stats.loc[(ids["Three"], 2010)]["runs"], 2)

    def test_bowling_line_has_maidens_best_figures_and_extras_in_runs(self):
        over = [ball() for _ in range(6)]  # a maiden by Pacer
        second = [ball(bat=1, extras={"wides": 1}), ball(wicket={"kind": "caught", "player_out": "Opener", "fielders": [{"name": "Fielder"}]})] + [ball() for _ in range(4)]
        parsed, frame, _ = self.build(over + second)
        stats = dream.bowling_stats(frame)
        pacer = stats.loc[(parsed.ids[PEOPLE["Pacer"]], 2010)]
        self.assertEqual((pacer["balls"], pacer["runs"], pacer["wkts"], pacer["maidens"]), (11, 2, 1, 1))  # 6+5 legal balls; 1 off the bat + 1 wide
        self.assertEqual((pacer["bbw"], pacer["bbr"]), (1, 2))

    def test_fielding_credit_goes_to_catchers_keepers_and_the_bowler_on_caught_and_bowled(self):
        wickets = [{"kind": "caught", "player_out": "Opener", "fielders": [{"name": "Fielder"}, {"name": "Sub", "substitute": True}]},
                   {"kind": "caught and bowled", "player_out": "Mate"}, {"kind": "stumped", "player_out": "Three", "fielders": [{"name": "Keeper"}]},
                   {"kind": "run out", "player_out": "Four", "fielders": [{"name": "Fielder"}, {"name": "Keeper"}]}]
        parsed = parsed_from([match([[ball(wicket=w) for w in wickets]])])
        credits = sorted((slot, parsed.names[pid]) for _, pid, slot in parsed.fielding)
        self.assertEqual(credits, [("ct", "Fielder"), ("ct", "Pacer"), ("ro", "Fielder"), ("ro", "Keeper"), ("st", "Keeper")])


class SeasonTests(unittest.TestCase):
    def test_league_rates_sum_to_one_and_smooth_towards_the_pool(self):
        rng = np.random.default_rng(1)
        bat = rng.integers(0, 40, size=(6, 3, 7))
        bowl = rng.integers(0, 40, size=(6, 3, 9))
        years = np.array([2010, 2010, 2010, 2011, 2011, 2011])
        rates = dream.league_rates([2010, 2011], bat, bowl, years, np.zeros(6, dtype=int), np.zeros(6, dtype=int))
        for year in (2010, 2011):
            np.testing.assert_allclose(rates[year]["lb"].sum(axis=1), 1)
            np.testing.assert_allclose(rates[year]["lw"].sum(axis=1), 1)
            np.testing.assert_allclose(rates[year]["pb"].sum(axis=2), 1)

    def test_empty_buckets_fall_back_to_the_season_rates(self):
        bat = np.ones((2, 3, 7), dtype=int)
        bowl = np.ones((2, 3, 9), dtype=int)
        rates = dream.league_rates([2010], bat, bowl, np.array([2010, 2010]), np.zeros(2, dtype=int), np.zeros(2, dtype=int))
        np.testing.assert_allclose(rates[2010]["pb"][3], rates[2010]["lb"])

    def test_national_years_need_enough_matches_per_team(self):
        matches = pd.DataFrame({"year": [2020] * 4 + [2021], "t1": ["india"] * 4 + ["india"], "t2": ["england", "england", "england", "wales", "england"]})
        eligible = dream.eligible_teams(matches, "national")
        self.assertEqual(eligible[2020], {"india", "england"})
        self.assertEqual(eligible.get(2021, set()), set())

    def test_standings_award_points_and_net_run_rate_counts_full_overs_for_all_out(self):
        matches = pd.DataFrame([dict(mid=1, year=2010, stage="", t1="a", t2="b", winner="a", result="", method="", overs=20, by_wkts=0)])
        innings = pd.DataFrame([(1, 1, "a", 160, 5, 120, 0), (1, 2, "b", 100, 10, 90, 0)], columns=["mid", "inn", "team", "runs", "wkts", "legal", "declared"])
        row = {r[0]: r for r in dream.standings(matches, innings, "club", "T20")[2010]}
        self.assertEqual(row["a"][1:7], [1, 1, 0, 0, 0, 2])
        self.assertEqual(row["b"][6], 0)
        self.assertAlmostEqual(row["a"][7], 160 / 20 - 100 / 20, places=3)  # b were all out: charged the full 20 overs


class CaptainTests(unittest.TestCase):
    TEST_TABLE = """<table><tr><td colspan="9">Test captains</td></tr>
        <tr><th>Number</th><th>Player</th><th>Year(s)</th><th>Opposition</th><th>Matches</th><th>W</th></tr>
        <tr><td rowspan="3">1</td><td rowspan="3">Graeme Smith<sup>[1]</sup></td><td>2003</td><td>England</td><td>5</td><td>2</td></tr>
        <tr><td>2004</td><td>India</td><td>2</td><td>0</td></tr>
        <tr><td>Total</td><td>Total</td><td>7</td><td>2</td></tr>
        <tr><td>2</td><td>Hansie Cronje</td><td>1996</td><td>India</td><td>3</td><td>1</td></tr></table>"""

    @staticmethod
    def player(short, full="", country="India"):
        return {"n": short, **({"f": full} if full else {}), "c": country}

    def test_per_series_rows_use_the_total_and_rowspan_names_line_up(self):
        parser = captains._Tables()
        parser.feed(self.TEST_TABLE)
        found = {entry["name"]: entry for entry in captains.extract(parser.tables[0]["rows"])}
        self.assertEqual(found["Graeme Smith"]["n"], 7)  # the Total row, not 5 + 2 + 7
        self.assertEqual((found["Graeme Smith"]["y0"], found["Graeme Smith"]["y1"]), (2003, 2004))
        self.assertEqual(found["Hansie Cronje"]["n"], 3)

    def test_junk_rows_and_non_captain_tables_are_ignored(self):
        self.assertEqual(captains.extract([["Tournament", "Format"], ["World Cup", "ODI"]]), [])
        rows = [["Name", "Played"], ["Statistics are correct as of 2026", "2026"], ["Ricky Ponting", "229"]]
        self.assertEqual([e["name"] for e in captains.extract(rows)], ["Ricky Ponting"])

    def test_women_youth_and_icc_tables_are_not_senior_men_tables(self):
        self.assertEqual(captains.kind_of({"heading": "One Day International captains", "rows": [["x"]]}), "odi")
        self.assertEqual(captains.kind_of({"heading": "Twenty20 International captains", "rows": [["x"]]}), "t20i")
        for heading in ("Women's Test match captains", "Youth One-Day International captains", "Captains in Men's ICC tournaments"):
            self.assertIsNone(captains.kind_of({"heading": heading, "rows": [["x"]]}), heading)

    def test_names_match_full_names_middle_names_nicknames_and_variants(self):
        pool = {
            "dhoni": (self.player("MS Dhoni", "Mahendra Singh Dhoni"), {2008, 2025}),
            "mahela": (self.player("DPMD Jayawardene", "Denagamage Proboth Mahela de Silva Jayawardene", "Sri Lanka"), {2003, 2014}),
            "faf": (self.player("F du Plessis", "Francois du Plessis", "South Africa"), {2012, 2023}),
            "younis": (self.player("Younis Khan", "", "Pakistan"), {2003, 2017}),
            "mahmud": (self.player("Mahmudullah", "Mohammad Mahmudullah Riyad", "Bangladesh"), {2007, 2024}),
            "ishant": (self.player("I Sharma", "Ishant Sharma"), {2008, 2021}),
            "rohit": (self.player("RG Sharma", "Rohit Gurunath Sharma"), {2008, 2026}),
        }
        expect = {"Mahendra Singh Dhoni": "dhoni", "MS Dhoni": "dhoni", "Mahela Jayawardene": "mahela", "Faf du Plessis": "faf",
                  "Younus Khan": "younis", "Mahmudullah": "mahmud", "Rohit Sharma": "rohit", "Ishant Sharma": "ishant"}
        for name, pid in expect.items():
            self.assertEqual(captains._match(name, pool), pid, name)
        self.assertIsNone(captains._match("Virat Kohli", pool))

    def test_a_namesake_who_debuted_long_after_the_captain_is_not_matched(self):
        son = {"son": (self.player("RS Gavaskar", "Rohan Sunil Gavaskar"), {2004})}
        self.assertIsNone(captains._match("Sunil Gavaskar", son, (1980, 1987), start=2002))  # a middle name is not enough
        veteran = {"v": (self.player("SR Tendulkar", "Sachin Ramesh Tendulkar"), {2002, 2012})}
        self.assertEqual(captains._match("Sachin Tendulkar", veteran, (1996, 2000), start=2002), "v")  # active when the data starts
        typo = {"p": (self.player("WTS Porterfield", "William Thomas Stuart Porterfield", "Ireland"), {2009, 2018})}
        self.assertEqual(captains._match("William Porterfield", typo, (2005, 2007), start=2007), "p")  # Wikipedia's span is off by 2

    def test_two_players_who_fit_equally_are_not_guessed(self):
        pool = {"a": (self.player("A Khan"), {2010}), "b": (self.player("A Khan"), {2012})}
        self.assertIsNone(captains._match("Asif Khan", pool))

    def test_wpl_captains_are_counted_from_matches_played_that_season(self):
        players = {"h": self.player("H Kaur", "Harmanpreet Kaur"), "s": self.player("S Mandhana", "Smriti Mandhana"), "x": self.player("X Other")}
        rosters = {"mi:2023": [["h", 10, 30], ["x", 9, 60]], "mi:2024": [["h", 9, 30]], "rcb:2023": [["s", 8, 10], ["x", 8, 60]]}
        counts, missing = captains.captain_counts("wpl", players, {}, rosters)
        self.assertEqual(counts, {"h": 19, "s": 8})  # 10 + 9 for MI in 2023-24, 8 for RCB in 2023; other team-seasons had no roster here
        self.assertIn({"name": "Meg Lanning", "team": "dc", "year": 2023}, missing)

    def test_competitions_without_lists_get_no_counts(self):
        self.assertEqual(captains.captain_counts("ipl", {}, {}, {}, raw={"ipl": [], "national": {}}), ({}, []))


@unittest.skipUnless(dream.source_path("ipl_json"), "IPL source (ipl_json.zip) not available")
class CommonNameTests(unittest.TestCase):
    def test_everyday_names_replace_scorecard_names_but_namesakes_stay_apart(self):
        players = {"a": {"n": "TH David"}, "b": {"n": "D Salunkhe"}, "c": {"n": "A Khan"}, "d": {"n": "A Khan (2)"},
                   "e": {"n": "Nobody"}}
        register = {"a": "1", "b": "2", "c": "3", "d": "4"}
        bios = '{"TH David (AUS)": {"cricinfo": "1", "name": "Tim David"}, "A Khan (UAE)": {"cricinfo": "3", "name": "Amir Khan"}}'
        espn = {"2": {"name": "Dinesh Salunkhe"}, "4": {"name": "Amir Khan"}}
        with mock.patch.object(dream.build_guess_players, "load_register", return_value=register), \
                mock.patch.object(dream.build_guess_players, "espn_players", return_value=espn) as fetch, \
                mock.patch.object(dream, "BIOS_PATH", mock.Mock(**{"read_text.return_value": bios})):
            dream.add_common_names(players)
        fetch.assert_called_once_with(["2", "4"])
        self.assertEqual([p["n"] for p in players.values()], ["Tim David", "Dinesh Salunkhe", "A Khan", "A Khan (2)", "Nobody"])


class RealDataAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        parsed = dream.parse_competition("ipl")
        cls.data = dream.build("ipl", meta=None, countries={}, parsed=parsed)
        cls.games = dream.ipl_game_stats(parsed, cls.data)

    def test_quick_games_include_short_stints_and_keep_the_best_innings(self):
        chahal = next(p for p in self.games["players"] if p["name"] == "YS Chahal")
        self.assertIn("mi", chahal["clubs"])
        kohli = next(p for p in self.games["players"] if p["name"] == "V Kohli")
        batting = [card["s"] for key, card in self.data["cards"].items() if key.startswith(kohli["id"] + ":") and "s" in card]
        self.assertEqual(kohli["runs"], sum(row[2] for row in batting))
        self.assertEqual(kohli["highest"], max(row[4] for row in batting))

    def test_every_season_and_franchise_is_present(self):
        self.assertGreaterEqual(len(self.data["seasons"]), 19)
        self.assertEqual(len(self.data["teams"]), 15)
        franchise_seasons = sum(len(season["teams"]) for season in self.data["seasons"].values())
        self.assertGreaterEqual(franchise_seasons, 166)
        self.assertGreaterEqual(len(self.data["players"]), 700)
        self.assertEqual(self.data["source"]["matches"], sum(season["m"] for season in self.data["seasons"].values()))

    def test_champions_match_history(self):
        champions = {year: season.get("champ") for year, season in self.data["seasons"].items()}
        known = {"2008": "rr", "2009": "dch", "2010": "csk", "2011": "csk", "2012": "kkr", "2013": "mi", "2014": "kkr", "2015": "mi",
                 "2016": "srh", "2017": "mi", "2018": "csk", "2019": "mi", "2020": "mi", "2021": "csk", "2022": "gt", "2023": "csk", "2024": "kkr"}
        for year, team in known.items():
            self.assertEqual(champions[year], team, year)

    def test_a_famous_season_is_exact(self):
        kohli = next(key for key, player in self.data["players"].items() if player["n"] == "V Kohli")
        runs, fifties, hundreds = (self.data["cards"][f"{kohli}:2016"]["s"][i] for i in (2, 8, 9))
        self.assertEqual((runs, fifties, hundreds), (973, 7, 4))

    def test_counts_and_stats_agree(self):
        for card in self.data["cards"].values():
            if "b" in card and "s" in card:
                # Model counts leave out wides and no-ball deliveries, except a dismissal (a stumping off a wide still counts).
                self.assertLessEqual(sum(card["b"]), card["s"][3] + sum(card["b"][6::7]))
            self.assertEqual(len(card.get("b", [0] * 21)), 21)
            self.assertEqual(len(card.get("w", [0] * 27)), 27)


if __name__ == "__main__":
    unittest.main()
