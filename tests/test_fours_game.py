import json
import unittest
from datetime import date, timedelta

from fastapi import HTTPException

from backend.routes import games
from src import build_guess_players as build, daily_game, fours_game


class FoursGameTests(unittest.TestCase):
    def test_shared_guessing_pool(self):
        players = fours_game.game_players()
        self.assertEqual({player['country'] for player in players}, fours_game.TEST_NATIONS)
        clubs = {club for player in players for club in player['clubs']}
        self.assertEqual(len(clubs), 24)
        self.assertNotIn('Surrey', clubs)
        group = next(cat for cat in fours_game._categories() if cat['key'] == 'achievement:2024')
        self.assertEqual(len(group['candidates']), 11)

    DAY = date(2026, 12, 26)

    def test_only_test_nations_and_no_answers_leaked(self):
        pub = fours_game.public_puzzle(self.DAY)
        self.assertEqual(len(pub["players"]), 16)
        self.assertEqual(pub["max_misses"], 4)
        self.assertNotIn("groups", json.dumps(pub))
        for p in pub["players"]:
            self.assertIn(p["country"], build.TEST_NATIONS)

    def test_groups_are_mutually_exclusive(self):
        full = fours_game.puzzle_for(self.DAY)
        self.assertEqual(len(full["groups"]), 4)
        all_ids = [p["id"] for g in full["groups"] for p in g["players"]]
        self.assertEqual(len(set(all_ids)), 16)

    def test_solve_one_away_and_bust(self):
        full = fours_game.puzzle_for(self.DAY)
        g0, g1 = full["groups"][0], full["groups"][1]
        g0_ids = [p["id"] for p in g0["players"]]
        g1_ids = [p["id"] for p in g1["players"]]

        # Correct group
        hit = fours_game.check_guess(self.DAY, g0_ids, [], 0)
        self.assertTrue(hit["correct"] and not hit["finished"])
        self.assertEqual(hit["group"]["title"], g0["title"])

        # 3 from g1 + 1 from another remaining group -> one_away
        g2_ids = [p["id"] for p in full["groups"][2]["players"]]
        near = fours_game.check_guess(self.DAY, g1_ids[:3] + [g2_ids[0]], g0_ids, 0)
        self.assertFalse(near["correct"])
        self.assertTrue(near["one_away"])
        self.assertEqual(near["misses"], 1)

        # 4th miss ends game and reveals all groups
        bust = fours_game.check_guess(self.DAY, g1_ids[:2] + g2_ids[:2], g0_ids, 3)
        self.assertTrue(bust["finished"])
        self.assertEqual(len(bust["groups"]), 4)

    def test_route_takes_today_only(self):
        current = daily_game.today()
        pub = fours_game.public_puzzle(current)
        ids = [p["id"] for p in pub["players"][:4]]
        res = games.fours_guess(games.FoursGuessRequest(day=current, guess=ids, solved=[], misses=0))
        self.assertIn("correct", res)
        for day in (current - timedelta(days=1), current + timedelta(days=1)):
            with self.assertRaises(HTTPException) as err:
                games.fours_guess(games.FoursGuessRequest(day=day, guess=ids, solved=[], misses=0))
            self.assertEqual(err.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
