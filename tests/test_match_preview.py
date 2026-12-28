import unittest

from src.match_preview import build_preview, reference


class MatchPreviewTest(unittest.TestCase):
    def test_announced_xi_with_a_twelfth_player_is_used_and_the_stronger_side_is_favoured(self):
        players = reference()['players']
        best = sorted((pid for pid, row in players.items() if row['g'] == 'm'), key=lambda pid: -(players[pid]['bat_game'] + players[pid]['bowl_four']))
        strong = [{'id': pid, 'name': f'Strong {pid}', 'role': 'Allrounder', 'starter': True} for pid in best[:12]]
        unknown = [{'id': f'x{index}', 'name': f'New {index}', 'role': 'Bowler' if index > 6 else 'Top-order batter'} for index in range(15)]
        match = {'teams': ['Stars', 'Hurricanes'], 'series': 'Big Bash League', 'venue': 'Bellerive Oval, Hobart', 'international': False}

        preview = build_preview(match, {'Stars': strong, 'Hurricanes': unknown})

        self.assertEqual([team['xi_confirmed'] for team in preview['teams']], [True, False])
        self.assertEqual([len(team['xi']) for team in preview['teams']], [12, 11])
        self.assertEqual(preview['favourite'], 'Stars')
        self.assertAlmostEqual(sum(preview['win'].values()), 1, places=2)
        for scenario in preview['scenarios']:
            self.assertEqual(scenario['favourite'], 'Stars')
        self.assertEqual(preview['safe']['competition'], 'BBL')


if __name__ == '__main__':
    unittest.main()
