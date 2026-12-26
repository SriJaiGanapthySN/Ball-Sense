import json
import unittest
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException

from backend.routes import games
from src import build_guess_players as build, daily_game


def player(pid, **fields):
    base = {"id": pid, "name": pid, "country": "India", "born": "1990-06-15", "role": "Batter", "bats": "Right",
            "bowls": None, "kind": None, "clubs": [], "photo": None, "pool": True}
    return {**base, **fields}


class GuessThePlayerTests(unittest.TestCase):
    DAY = date(2026, 12, 25)

    def wrong_ids(self, day, count):
        answer = daily_game.answer_for(day)["id"]
        return [pid for pid in daily_game._players() if pid != answer][:count]

    def test_only_test_nations_and_the_puzzle_never_names_the_answer(self):
        players = daily_game._players()
        self.assertGreater(len(players), 900)
        self.assertLessEqual({p["country"] for p in players.values()}, set(build.TEST_NATIONS))
        self.assertIn("Mohammad Nabi", {p["name"] for p in players.values()})
        answer = daily_game.answer_for(self.DAY)
        published = json.dumps(daily_game.public_puzzle(self.DAY))
        self.assertNotIn(answer["name"], published)
        self.assertNotIn(answer["id"], published)
        self.assertNotIn("pool", json.dumps(daily_game.guessable_players()[:50]), "the search list doesn't mark answers")

    def test_no_player_repeats_until_every_answer_has_had_a_day(self):
        days = len(daily_game._order())
        answers = [daily_game.answer_for(self.DAY + timedelta(days=offset))["id"] for offset in range(days)]
        self.assertEqual(len(set(answers)), days)

    def test_answer_only_after_a_win_or_eight_different_wrong_guesses(self):
        answer = daily_game.answer_for(self.DAY)["id"]
        wrong = self.wrong_ids(self.DAY, 8)
        miss = daily_game.check_guesses(self.DAY, wrong[:1])
        self.assertEqual((miss["correct"], miss["finished"]), (False, False))
        self.assertNotIn("answer", miss)
        self.assertEqual(daily_game.check_guesses(self.DAY, wrong)["answer"]["id"], answer)
        win = daily_game.check_guesses(self.DAY, wrong[:2] + [answer])
        self.assertTrue(win["correct"] and win["finished"])
        self.assertTrue(all(tile["state"] == "hit" for tile in win["tiles"]))

    def test_shortcuts_to_the_answer_are_refused(self):
        answer = daily_game.answer_for(self.DAY)["id"]
        wrong = self.wrong_ids(self.DAY, 9)
        for guesses in ([wrong[0]] * 8, wrong[:7] + ["not-a-player"], wrong[:9], [answer, wrong[0]], []):
            with self.assertRaises(daily_game.GuessError, msg=guesses):
                daily_game.check_guesses(self.DAY, guesses)

    def test_tiles_mark_matches_near_misses_and_point_to_the_answer(self):
        answer = player("a", country="England", role="All-rounder", bats="Left", bowls="Right-arm fast-medium", kind="pace",
                        clubs=["Surrey", "Rajasthan Royals"], born="1995-01-01")
        guess = player("g", country="England", role="Batter", bats="Left", bowls="Left-arm fast", kind="pace",
                       clubs=["Rajasthan Royals", "Durham"], born="2000-01-01")
        tiles = {tile["clue"]: tile for tile in daily_game.tiles(guess, answer, self.DAY)}
        self.assertEqual({clue: tile["state"] for clue, tile in tiles.items()},
                         {"country": "hit", "role": "near", "bats": "hit", "bowls": "near", "age": "miss", "clubs": "near"})
        self.assertEqual((tiles["age"]["value"], tiles["age"]["arrow"]), (26, "up"), "the answer is older")
        self.assertEqual(tiles["bowls"]["note"], "Both pace")
        self.assertEqual(tiles["clubs"]["shared"], ["Rajasthan Royals"])
        far = daily_game.tiles(player("x", role="Bowler", bowls="Right-arm off-spin", kind="spin", clubs=["Kent"]),
                               player("y", role="Wicketkeeper", clubs=["Essex"]), self.DAY)
        self.assertEqual([tile["state"] for tile in far], ["hit", "miss", "hit", "miss", "hit", "miss"])
        self.assertEqual(far[3]["value"], "Right-arm off-spin")

    def test_route_takes_today_only(self):
        current = daily_game.today()
        wrong = self.wrong_ids(current, 1)
        self.assertEqual(games.guess_player_answer(games.GuessRequest(day=current, guesses=wrong))["attempt"], 1)
        for day in (current + timedelta(days=1), current - timedelta(days=1), current - timedelta(days=2)):
            with self.assertRaises(HTTPException) as error:
                games.guess_player_answer(games.GuessRequest(day=day, guesses=wrong))
            self.assertEqual(error.exception.status_code, 400)
        with self.assertRaises(HTTPException):
            games.guess_player_answer(games.GuessRequest(day=current, guesses=wrong * 2))

    def test_new_player_at_midnight_india_time(self):
        utc = timezone.utc
        self.assertEqual(daily_game.today(datetime(2026, 12, 25, 18, 29, 59, tzinfo=utc)), date(2026, 12, 25))
        self.assertEqual(daily_game.today(datetime(2026, 12, 25, 18, 30, tzinfo=utc)), date(2026, 12, 26))
        self.assertEqual(daily_game.seconds_until_next_puzzle(datetime(2026, 12, 25, 18, 29, tzinfo=utc)), 60)


class GuessPlayerBuildTests(unittest.TestCase):
    def test_bowling_styles_read_as_pace_or_spin(self):
        self.assertEqual(build.bowling_style("Right-arm offbreak"), ("Right-arm off-spin", "spin"))
        self.assertEqual(build.bowling_style("Legbreak googly"), ("Right-arm leg-spin", "spin"))
        self.assertEqual(build.bowling_style("Slow left-arm orthodox"), ("Left-arm orthodox spin", "spin"))
        self.assertEqual(build.bowling_style("Left-arm wrist-spin"), ("Left-arm wrist-spin", "spin"))
        self.assertEqual(build.bowling_style("Right-arm fast-medium"), ("Right-arm fast-medium", "pace"))
        self.assertEqual(build.bowling_style(None), (None, None))

    def test_roles_come_from_batting_average_and_share_of_overs(self):
        self.assertEqual(build.role_of(45, 0.0, "Top order batter"), "Batter")
        self.assertEqual(build.role_of(8, 0.2, "Bowler"), "Bowler")
        self.assertEqual(build.role_of(30, 0.15, "Batter"), "All-rounder")
        self.assertEqual(build.role_of(35, 0.05, "Allrounder"), "All-rounder", "a listed all-rounder who still bowls")
        self.assertEqual(build.role_of(16, 0.22, "Bowling allrounder"), "Bowler", "a bowler who bats a bit is a bowler")
        self.assertEqual(build.role_of(35, 0.0, "Wicketkeeper batter"), "Wicketkeeper")
        self.assertEqual(build.role_of(12, 0.0, None, keeper=True), "Wicketkeeper")

    def test_recent_clubs_skip_national_sides_and_merge_renames(self):
        clubs = build.recent_clubs({"Royal Challengers Bangalore": "2023-05-01", "Royal Challengers Bengaluru": "2025-05-01",
                                    "India A": "2026-01-01", "Delhi": "2024-01-01", "Prime Minister's XI": "2026-02-01"})
        self.assertEqual(clubs, ["Royal Challengers Bengaluru", "Delhi"])

    def test_t20_internationals_runs_outs_and_legal_balls_are_counted(self):
        data = {"info": {"gender": "male", "match_type": "T20", "team_type": "international", "dates": ["2026-03-01"],
                         "players": {"India": ["A"], "Sri Lanka": ["B"]}, "registry": {"people": {"A": "a1", "B": "b1"}}},
                "innings": [{"team": "India", "overs": [{"over": 0, "deliveries": [
                    {"batter": "A", "bowler": "B", "non_striker": "A", "runs": {"batter": 4, "extras": 0, "total": 4}},
                    {"batter": "A", "bowler": "B", "non_striker": "A", "runs": {"batter": 0, "extras": 1, "total": 1}, "extras": {"wides": 1}},
                    {"batter": "A", "bowler": "B", "non_striker": "A", "runs": {"batter": 0, "extras": 0, "total": 0},
                     "wickets": [{"player_out": "A", "kind": "bowled"}]}]}]}]}
        intl, clubs, names = {}, {}, {}
        build._scan_match(data, intl, clubs, names)
        self.assertEqual(intl["a1"]["matches"], {"T20I": 1}, "Cricsheet calls T20 internationals 'T20'")
        self.assertEqual((intl["a1"]["runs"], intl["a1"]["outs"]), (4, 1))
        self.assertEqual((intl["b1"]["balls"], intl["b1"]["team_balls"]), (2, 2), "wides aren't legal balls")


if __name__ == "__main__":
    unittest.main()
