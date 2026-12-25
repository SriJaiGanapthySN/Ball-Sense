import json
import unittest
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException

from backend.routes import games
from src import daily_game, player_stats


class GuessThePlayerTests(unittest.TestCase):
    DAY = date(2026, 12, 25)

    def test_same_player_all_day_and_answer_never_leaks_early(self):
        first, second = daily_game.public_puzzle(self.DAY), daily_game.public_puzzle(self.DAY)
        self.assertEqual(first, second)
        answer = daily_game.puzzle_for(self.DAY)["entry"]
        published = json.dumps(first)
        self.assertNotIn(answer["full_name"], published)
        self.assertNotIn(answer["player"], published)
        self.assertNotIn("clues", first, "the player works it out from guess feedback only")

    def test_puzzles_change_across_days(self):
        players = {daily_game.puzzle_for(self.DAY + timedelta(days=offset))["entry"]["player"] for offset in range(10)}
        self.assertGreater(len(players), 5)

    def test_answer_revealed_only_on_win_or_last_guess(self):
        answer = daily_game.puzzle_for(self.DAY)["entry"]["player"]
        wrong = next(entry["player"] for entry in daily_game._pool() if entry["player"] != answer)
        miss = daily_game.check_guess(self.DAY, wrong, 1)
        self.assertEqual((miss["correct"], miss["finished"]), (False, False))
        self.assertNotIn("answer", miss)
        self.assertEqual(daily_game.check_guess(self.DAY, wrong, daily_game.MAX_GUESSES)["answer"]["short_name"], answer)
        win = daily_game.check_guess(self.DAY, answer, 3)
        self.assertTrue(win["correct"] and win["finished"])

    def test_feedback_points_towards_the_answer(self):
        answer = {"country": "England", "role": "Batter", "first": 2006, "matches": 319, "runs": 9396, "wickets": 0}
        guess = {"country": "England", "role": "Bowler", "first": 2002, "matches": 319, "runs": 255, "wickets": 268}
        result = daily_game.feedback(guess, answer)
        self.assertTrue(result["country"]["match"])
        self.assertFalse(result["role"]["match"])
        self.assertEqual([result[key]["direction"] for key in ("debut", "matches", "runs", "wickets")], ["higher", "same", "higher", "lower"])
        self.assertEqual(result["runs"]["value"], 255, "only the guessed player's own numbers are shown")

    def test_wrong_guess_returns_feedback_and_photo_but_no_answer(self):
        answer = daily_game.puzzle_for(self.DAY)["entry"]["player"]
        wrong = next(entry["player"] for entry in daily_game._pool() if entry["player"] != answer)
        result = daily_game.check_guess(self.DAY, wrong, 1)
        self.assertEqual(result["guess"]["player"], wrong)
        self.assertIn("runs", result["feedback"])
        self.assertNotIn("answer", result)
        self.assertIsNone(daily_game.check_guess(self.DAY, "Nobody Atall (XYZ)", 2)["feedback"])

    def test_everyday_names_keeper_role_and_age(self):
        buttler = daily_game._profiles()["JC Buttler (ENG)"]
        self.assertEqual((buttler["name"], buttler["role"]), ("Jos Buttler", "Wicketkeeper"))
        self.assertEqual(daily_game.age_on(buttler, date(2026, 9, 7)), 35)
        self.assertEqual(daily_game.age_on(buttler, date(2026, 9, 8)), 36)
        answer = {"country": "England", "role": "Batter", "first": 2006, "matches": 1, "runs": 1, "wickets": 0, "dob": date(1986, 9, 10)}
        self.assertEqual(daily_game.feedback(buttler, answer, self.DAY)["age"], {"value": 36, "direction": "higher"})
        result = daily_game.check_guess(self.DAY, "JC Buttler (ENG)", daily_game.MAX_GUESSES)
        self.assertEqual(result["guess"]["name"], "Jos Buttler")
        self.assertNotIn("(", result["answer"]["player"], "the answer uses an everyday name, not a scorecard tag")

    def test_only_current_internationals_are_answers(self):
        pool = daily_game._pool()
        self.assertTrue(pool)
        self.assertTrue(all(player_stats.is_active(entry["player"]) for entry in pool))
        self.assertNotIn("EJG Morgan (ENG)", {entry["player"] for entry in pool})
        for offset in range(30):
            self.assertTrue(player_stats.is_active(daily_game.puzzle_for(self.DAY + timedelta(days=offset))["entry"]["player"]))

    def test_route_rejects_old_puzzles(self):
        with self.assertRaises(HTTPException) as error:
            games.guess_player_answer(games.GuessRequest(day=date(2020, 1, 1), guess="anyone", attempt=1))
        self.assertEqual(error.exception.status_code, 400)

    def test_new_player_at_midnight_india_time(self):
        utc = timezone.utc
        self.assertEqual(daily_game.today(datetime(2026, 12, 25, 18, 29, 59, tzinfo=utc)), date(2026, 12, 25))
        self.assertEqual(daily_game.today(datetime(2026, 12, 25, 18, 30, tzinfo=utc)), date(2026, 12, 26))
        self.assertEqual(daily_game.seconds_until_next_puzzle(datetime(2026, 12, 25, 18, 29, tzinfo=utc)), 60)


if __name__ == "__main__":
    unittest.main()
