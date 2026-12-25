import unittest

import pandas as pd
from fastapi import HTTPException

from backend.routes import player_comparison
from src import player_stats


class PlayerIdentityTests(unittest.TestCase):
    def test_exhibition_tags_and_country_punctuation_merge(self):
        aliases = player_stats._build_aliases(
            {"MS Dhoni (Asia/INDIA)", "MS Dhoni (INDIA)", "Rohan Mustafa (U.A.E.)", "Rohan Mustafa (UAE)"},
            {"MS Dhoni (INDIA)", "Rohan Mustafa (UAE)"},
        )
        self.assertEqual(aliases["MS Dhoni (Asia/INDIA)"], "MS Dhoni (INDIA)")
        self.assertEqual(aliases["Rohan Mustafa (U.A.E.)"], "Rohan Mustafa (UAE)")

    def test_distinct_namesakes_and_numbered_identities_stay_separate(self):
        names = {"Rashid Khan (AFG)", "Rashid Khan (2) (NEPAL)", "Imran Khan (PAK)",
                 "Imran Khan (1) (PAK)", "A Player (INDIA)", "A Player (PAK)"}
        self.assertEqual(len(set(player_stats._build_aliases(names, names).values())), len(names))

    def test_national_switch_requires_explicit_shared_tag(self):
        names = {"EJG Morgan (ENG)", "EJG Morgan (ENG/IRE)"}
        aliases = player_stats._build_aliases(names, {"EJG Morgan (ENG)"})
        self.assertEqual(set(aliases.values()), {"EJG Morgan (ENG)"})

    def test_largest_total_is_retained_not_added(self):
        frame = pd.DataFrame({"Player": ["MS Dhoni (Asia/INDIA)", "MS Dhoni (INDIA)"], "Runs": [10773, 10599]})
        result = player_stats._canonical_rows(frame, "Player", "Runs")
        self.assertEqual(len(result), 1)
        self.assertEqual(result.iloc[0]["Runs"], 10773)

    def test_real_dhoni_search_and_alias_profiles(self):
        self.assertEqual(player_stats.search_players("dhoni"), ["MS Dhoni (INDIA)"])
        canonical = player_stats.get_player_profile("MS Dhoni (INDIA)")
        alias = player_stats.get_player_profile("MS Dhoni (Asia/INDIA)")
        self.assertEqual(canonical, alias)
        self.assertGreaterEqual(canonical["batting"]["ODI"]["runs"], 10773)

    def test_live_feed_names_find_photos_without_guessing_namesakes(self):
        by_short_name = player_stats.find_player_image(["Shreyas Iyer", "SS Iyer"], "India")
        self.assertIn("hscicdn.com", by_short_name)
        self.assertEqual(player_stats.find_player_image(["Shreyas Santosh Iyer"], None), by_short_name)
        self.assertIsNone(player_stats.find_player_image(["Iyer"], None))
        self.assertIsNone(player_stats.find_player_image(["Nobody Atall"], "India"))

    def test_everyday_names_are_searchable_and_labelled(self):
        self.assertIn("JC Buttler (ENG)", player_stats.search_players("jos butt"))
        self.assertEqual(player_stats.display_name("JC Buttler (ENG)"), "Jos Buttler")
        self.assertEqual(player_stats.display_name("PWH de Silva (SL)"), "Wanindu Hasaranga")
        self.assertEqual(player_stats.display_name("Unknown Person (2) (XYZ)"), "Unknown Person")
        labels = player_comparison.search(q="buttler", limit=5)["labels"]
        self.assertEqual(labels["JC Buttler (ENG)"], "Jos Buttler")

    def test_search_matches_names_not_countries(self):
        self.assertNotIn("V Kohli (INDIA)", player_stats.search_players("india", limit=50))
        self.assertNotIn("JC Buttler (ENG)", player_stats.search_players("eng", limit=50, active_only=True))
        hasa = [player_stats.display_name(p) for p in player_stats.search_players("hasa", limit=50, active_only=True)]
        self.assertEqual(hasa[0], "Wanindu Hasaranga")
        self.assertNotIn("Charith Asalanka", hasa, "a query never spans two words (CharitH ASAlanka)")
        self.assertIn("M Morkel (SA)", player_stats.search_players("morne"))

    def test_bios_pick_the_name_fans_know(self):
        from src.build_player_bios import _pick_name
        hasaranga = {"name": "Wanindu Hasaranga", "full": "Pinnaduwage Wanindu Hasaranga de Silva"}
        self.assertEqual(_pick_name("PWH de Silva (SL)", {"title": "Wanindu Hasaranga"}, hasaranga), "Wanindu Hasaranga")
        self.assertEqual(_pick_name("SPD Smith (AUS)", {"title": "Steve Smith (cricketer)"}, {"name": "Steven Smith"}), "Steve Smith")
        self.assertEqual(_pick_name("Waseem Muhammad (UAE)", {"title": "Muhammad Waseem"}, {}), "Muhammad Waseem")
        # A wrong Wikidata link, and a title written with dotted initials, fall through to Cricinfo.
        manjate = {"name": "Mario Manjate", "full": "Mario Manjate", "first": "Mario"}
        self.assertEqual(_pick_name("MF Manjate (MOZAMBIQUE)", {"title": "Abdul Rehman"}, manjate), "Mario Manjate")
        self.assertEqual(_pick_name("RP Singh (INDIA)", {"title": "R. P. Singh"}, {"name": "RP Singh", "full": "Rudra Pratap Singh"}), "RP Singh")
        # Middle names are dropped, never the name itself.
        bichard = {"name": "Luke Thomas Bichard", "full": "Luke Thomas Bichard", "first": "Luke"}
        self.assertEqual(_pick_name("LT Bichard (GUERNSEY)", {}, bichard), "Luke Bichard")
        self.assertEqual(_pick_name("SK Patel (USA)", {}, {}, "Smit Kamleshbhai Patel"), "Smit Patel")
        rohan = {"name": "Rohan Rangarajan", "full": "Rohan Rangarajan", "first": "Rohan"}
        self.assertEqual(_pick_name("R Rohan (SINGAPORE)", {}, rohan), "Rohan Rangarajan")

    def test_active_search_hides_retired_players(self):
        self.assertIn("MS Dhoni (INDIA)", player_stats.search_players("dhoni"))
        self.assertEqual(player_stats.search_players("dhoni", active_only=True), [])
        self.assertIn("JC Buttler (ENG)", player_stats.search_players("buttler", active_only=True))
        self.assertEqual(player_comparison.search(q="dhoni", limit=5, active=True)["players"], [])

    def test_route_rejects_same_player_via_alias(self):
        with self.assertRaises(HTTPException) as error:
            player_comparison.compare(player_comparison.ComparePlayersRequest(
                player_a="MS Dhoni (Asia/INDIA)", player_b="MS Dhoni (INDIA)"))
        self.assertEqual(error.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()