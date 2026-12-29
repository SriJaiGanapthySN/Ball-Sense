import json
import unittest

from fastapi import HTTPException

from backend.routes import games
from src import build_guess_players as build, fours_game


class FoursGameTests(unittest.TestCase):
    def test_akinator_league_profiles(self):
        players = games.akinator_players()
        profiles = {player['id']: player for player in players}
        self.assertEqual(len(profiles), len(players))
        for cid, name, role in [('1459392', 'Kartik Sharma', 'Wicketkeeper'), ('510530', 'Jamie Overton', 'All-rounder')]:
            self.assertEqual((profiles[cid]['name'], profiles[cid]['role']), (name, role))
            self.assertIn('Chennai Super Kings', profiles[cid]['clubs'])
        self.assertNotIn('1459392', {player['id'] for player in fours_game.game_players()})

    def test_shared_guessing_pool(self):
        players = fours_game.game_players()
        self.assertEqual({player['country'] for player in players}, fours_game.TEST_NATIONS)
        clubs = {club for player in players for club in player['clubs']}
        self.assertEqual(len(clubs), 24)
        self.assertNotIn('Surrey', clubs)
        group = next(cat for cat in fours_game._categories() if cat['key'] == 'achievement:2024')
        self.assertEqual(len(group['candidates']), 11)

    ROUND = 1

    def test_difficulty_changes_groups_and_scoring(self):
        categories = {cat['key']: cat for cat in fours_game._all_categories()}
        self.assertEqual(len(categories['achievement:Won a home ODI World Cup final']['candidates']), 20)
        levels_with_zimbabwe = set()
        for difficulty in ('easy', 'classic', 'hard', 'expert'):
            for number in range(1, 101):
                public = games.fours_puzzle(number, difficulty)
                self.assertEqual(public['difficulty'], difficulty)
                self.assertEqual(len({player['id'] for player in public['players']}), 16)
                if any(player['country'] == 'Zimbabwe' for player in public['players']):
                    levels_with_zimbabwe.add(difficulty)
                groups = fours_game.puzzle_for(number, difficulty)['groups']
                keys = [group['id'] for group in groups]
                self.assertTrue(any(key.startswith('stat:') for key in keys))
                if difficulty in ('hard', 'expert'):
                    self.assertTrue(any(key.startswith('achievement:') for key in keys))
                if difficulty == 'expert':
                    self.assertFalse(any(key.startswith(('club:', 'country-')) for key in keys))
                if difficulty == 'easy':
                    self.assertTrue(all(categories[key]['tier'] <= 1 or key.startswith('stat:') for key in keys))
                ids = [player['id'] for player in groups[0]['players']]
                result = games.fours_guess(games.FoursGuessRequest(number=number, difficulty=difficulty, guess=ids))
                self.assertTrue(result['correct'])
        self.assertEqual(levels_with_zimbabwe, {'expert'})

    def test_only_test_nations_and_no_answers_leaked(self):
        pub = fours_game.public_puzzle(self.ROUND)
        self.assertNotIn('values', json.dumps(pub))
        self.assertEqual(len(pub["players"]), 16)
        self.assertEqual(pub["max_misses"], 4)
        self.assertNotIn("groups", json.dumps(pub))
        for p in pub["players"]:
            self.assertIn(p["country"], build.TEST_NATIONS)

    def test_groups_are_mutually_exclusive(self):
        full = fours_game.puzzle_for(self.ROUND)
        self.assertEqual(len(full["groups"]), 4)
        all_ids = [p["id"] for g in full["groups"] for p in g["players"]]
        self.assertEqual(len(set(all_ids)), 16)

    def test_solve_one_away_and_bust(self):
        full = fours_game.puzzle_for(self.ROUND)
        g0, g1 = full["groups"][0], full["groups"][1]
        g0_ids = [p["id"] for p in g0["players"]]
        g1_ids = [p["id"] for p in g1["players"]]

        # Correct group
        hit = fours_game.check_guess(self.ROUND, g0_ids, [], 0)
        self.assertTrue(hit["correct"] and not hit["finished"])
        self.assertEqual(hit["group"]["title"], g0["title"])

        # 3 from g1 + 1 from another remaining group -> one_away
        g2_ids = [p["id"] for p in full["groups"][2]["players"]]
        near = fours_game.check_guess(self.ROUND, g1_ids[:3] + [g2_ids[0]], g0_ids, 0)
        self.assertFalse(near["correct"])
        self.assertTrue(near["one_away"])
        self.assertEqual(near["misses"], 1)

        # 4th miss ends game and reveals all groups
        bust = fours_game.check_guess(self.ROUND, g1_ids[:2] + g2_ids[:2], g0_ids, 3)
        self.assertTrue(bust["finished"])
        self.assertEqual(len(bust["groups"]), 4)

    def test_unlimited_rounds_with_milestones(self):
        first = games.fours_puzzle(1)
        for number in range(1, 101):
            groups = fours_game.puzzle_for(number)['groups']
            self.assertEqual(len({group['id'].split(':')[0] for group in groups}), 4)
            stat = next(group for group in groups if group['id'].startswith('stat:'))
            ids = [player['id'] for player in stat['players']]
            result = games.fours_guess(games.FoursGuessRequest(number=number, guess=ids))
            self.assertEqual(set(result['group']['values']), set(ids))
        self.assertEqual(first, games.fours_puzzle(1))
        self.assertNotEqual(first['players'], games.fours_puzzle(2)['players'])
        with self.assertRaises(HTTPException):
            games.fours_guess(games.FoursGuessRequest(number=1, guess=ids))


if __name__ == "__main__":
    unittest.main()
