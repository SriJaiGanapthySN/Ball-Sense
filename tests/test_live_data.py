import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock, patch

import requests
from fastapi import HTTPException, Response

from backend import main
from src import live_scores as client


def _competitor(team, order, score="", linescores=(), winner="false"):
    return {"order": order, "winner": winner, "score": score, "linescores": list(linescores),
            "team": {"displayName": team, "abbreviation": team[:3].upper(), "logo": f"https://logo/{team}.png"}}


def _event(competitors, state="in", summary="", eventType="T20", card="T20I", intl="3", event_id="1"):
    return {"id": event_id, "name": " v ".join(c["team"]["displayName"] for c in competitors), "date": "2026-09-10T14:00Z",
            "competitions": [{"description": "1st T20I", "startDate": "2026-09-10T14:00Z",
                              "class": {"eventType": eventType, "generalClassCard": card, "internationalClassId": intl},
                              "venue": {"fullName": "Wankhede Stadium, Mumbai"},
                              "status": {"summary": summary, "type": {"state": state}},
                              "competitors": competitors}]}


def _innings(period, runs, wickets, overs, batting=True, target=0):
    return {"period": period, "runs": runs, "wickets": wickets, "overs": overs, "isBatting": batting, "target": target}


CHASE = _event([
    _competitor("India", 1, "180/6", [_innings(1, 180, 6, 20.0), _innings(2, 0, 0, 12.3, batting=False, target=181)]),
    _competitor("Australia", 2, "95/3", [_innings(1, 0, 0, 20.0, batting=False), _innings(2, 95, 3, 12.3, target=181)]),
], summary="Australia need 86 runs from 45 balls")


class NormalisationTests(unittest.TestCase):
    def test_chase_orders_innings_and_keeps_target(self):
        match = client.normalize_match(CHASE, {"id": "9", "name": "Australia in India"})
        self.assertEqual(match["state"], "live")
        self.assertTrue(match["match_started"])
        self.assertFalse(match["match_ended"])
        self.assertEqual(match["match_type"], "t20")
        self.assertEqual(match["series"], "Australia in India")
        self.assertEqual(match["score"], [{"inning": "India Inning 1", "r": 180, "w": 6, "o": 20.0},
                                          {"inning": "Australia Inning 1", "r": 95, "w": 3, "o": 12.3, "target": 181}])
        self.assertEqual(match["start_time"], "2026-09-10T14:00:00+00:00")

    def test_match_day_before_first_ball_is_upcoming(self):
        event = _event([_competitor("India", 1), _competitor("Australia", 2)], state="in", summary="Starts at 19:30 local time")
        self.assertEqual(client.normalize_match(event)["state"], "upcoming")

    def test_score_text_fallback_handles_test_innings(self):
        event = _event([_competitor("England", 1, "245 & 120/3 (31 ov)"), _competitor("India", 2, "300")],
                       eventType="TEST", card="Test")
        match = client.normalize_match(event)
        self.assertEqual(match["match_type"], "test")
        self.assertEqual([entry["inning"] for entry in match["score"]], ["England Inning 1", "India Inning 1", "England Inning 2"])
        self.assertEqual(match["score"][2], {"inning": "England Inning 2", "r": 120, "w": 3, "o": 31.0})

    def test_format_mapping(self):
        self.assertEqual(client.match_type({"generalClassCard": "List A"}), "odi")
        self.assertEqual(client.match_type({"generalClassCard": "First-class"}), "test")
        self.assertEqual(client.match_type({"generalClassCard": "Twenty20"}), "t20")
        self.assertEqual(client.match_type({"generalClassCard": "Other OD", "eventType": "ODI"}), "other")
        self.assertIsNone(client.match_type({}))


class FeedTests(unittest.TestCase):
    def setUp(self):
        client.clear_cache()
        self.payload = {"scores": [{"leagues": [{"id": "9", "name": "Series"}], "events": [CHASE, CHASE]}]}

    def tearDown(self):
        client.clear_cache()

    PAGES = client.DAYS_BACK + client.DAYS_AHEAD + 2  # every day in the window plus the current panel

    def test_feed_spans_the_window_is_cached_and_deduplicated(self):
        with patch.object(client, "_get", return_value=self.payload) as fetch:
            first = client.get_current_matches_feed()
            self.assertEqual(first, client.get_current_matches_feed())
            self.assertEqual(len(first["matches"]), 1)
            self.assertEqual(first["source"], "ESPNcricinfo")
            self.assertTrue(first["fetched_at"].endswith("+00:00"))
            self.assertFalse(first["partial"])
            self.assertEqual(fetch.call_count, self.PAGES)
            dates = sorted(call.args[1]["dates"] for call in fetch.call_args_list if call.args[1])
            self.assertEqual(len(dates), self.PAGES - 1)
            self.assertEqual((dates[0][:4] + "-" + dates[0][4:6] + "-" + dates[0][6:], dates[-1][:4] + "-" + dates[-1][4:6] + "-" + dates[-1][6:]),
                             (first["window"]["from"], first["window"]["to"]))

    def test_freshest_copy_of_a_match_wins_and_failed_days_are_partial(self):
        stale = _event([_competitor("India", 1), _competitor("Australia", 2)], state="pre", summary="Starts at 14:00")
        today = client.datetime.now(client.timezone.utc).strftime("%Y%m%d")

        def fetch(path, params=None):
            if params is None:
                return self.payload
            if params["dates"] == today:
                raise client.LiveScoresError("down")
            return {"scores": [{"leagues": [{"id": "9"}], "events": [stale]}]}

        with patch.object(client, "_get", side_effect=fetch):
            feed = client.get_current_matches_feed()
        self.assertEqual([match["state"] for match in feed["matches"]], ["live"])
        self.assertTrue(feed["partial"])

    def test_concurrent_readers_share_one_fetch(self):
        with patch.object(client, "_get", return_value=self.payload) as fetch:
            with ThreadPoolExecutor(max_workers=4) as executor:
                results = list(executor.map(lambda _: client.get_current_matches_feed(), range(8)))
            self.assertEqual(fetch.call_count, self.PAGES)
            self.assertTrue(all(result == results[0] for result in results))

    def test_failure_serves_last_good_feed(self):
        with patch.object(client, "_get", return_value=self.payload), patch.object(client.time, "monotonic", return_value=0) as clock:
            good = client.get_current_matches_feed()
            clock.return_value = client.FEED_TTL + 1
            with patch.object(client, "_get", side_effect=client.LiveScoresError("down")):
                self.assertEqual(client.get_current_matches_feed()["matches"], good["matches"])

    def test_failures_without_history_are_cached_briefly(self):
        with patch.object(client, "_get", side_effect=client.LiveScoresError("down", 503)) as fetch:
            for _ in range(2):
                with self.assertRaises(client.LiveScoresError) as error:
                    client.get_current_matches_feed()
                self.assertEqual(error.exception.status_code, 503)
            self.assertEqual(fetch.call_count, self.PAGES)

    def test_cache_is_bounded_for_arbitrary_match_ids(self):
        with patch.object(client, "_MAX_CACHE_KEYS", 3), patch.object(client, "_get", side_effect=client.LiveScoresError("Match not found.", 404)):
            for event_id in range(10):
                with self.assertRaises(client.LiveScoresError):
                    client.get_match_detail("9", str(event_id))
        self.assertLessEqual(len(client._cache), 3)
        self.assertLessEqual(len(client._locks), 3)

    def test_malformed_feed_is_an_error(self):
        with patch.object(client, "_get", return_value={"scores": None}):
            with self.assertRaises(client.LiveScoresError):
                client.get_current_matches_feed()

    def test_network_errors_map_to_live_errors(self):
        with patch.object(client._session, "get", side_effect=requests.ConnectionError("boom")):
            with self.assertRaises(client.LiveScoresError):
                client._get("scorepanel")
        response = Mock(status_code=404, ok=False)
        with patch.object(client._session, "get", return_value=response):
            with self.assertRaises(client.LiveScoresError) as error:
                client._get("scorepanel")
            self.assertEqual(error.exception.status_code, 404)

    def test_detail_rejects_non_numeric_ids_without_fetching(self):
        with patch.object(client, "_get") as fetch:
            with self.assertRaises(client.LiveScoresError) as error:
                client.get_match_detail("../x", "1")
            self.assertEqual(error.exception.status_code, 404)
            fetch.assert_not_called()

    def test_detail_parses_toss_and_scorecard(self):
        summary = {
            "header": {"id": "1", "league": {"name": "Series"}, "competitions": CHASE["competitions"]},
            "notes": [{"type": "toss", "text": "Australia , elected to field first"}, {"type": "seriesnote", "text": "Series level 1-1"}],
            "gameInfo": {"officials": [{"displayName": "Umpire One"}]},
            "matchcards": [
                {"headline": "Batting", "inningsNumber": "2", "teamName": "Australia", "runs": "95", "total": "(3 wkts; 12.3 ovs)",
                 "playerDetails": [{"playerName": "T Head", "dismissal": "", "runs": "40", "ballsFaced": "22", "fours": "5", "sixes": "1"},
                                   {"playerName": "P Cummins", "dismissal": "", "runs": "", "ballsFaced": ""}]},
                {"headline": "Bowling", "inningsNumber": "2", "teamName": "India",
                 "playerDetails": [{"playerName": "J Bumrah", "overs": "3.0", "maidens": "0", "conceded": "18", "wickets": "2", "economyRate": "6.00"}]},
            ],
        }
        with patch.object(client, "_get", return_value=summary):
            detail = client.get_match_detail("9", "1")
        self.assertEqual((detail["match"]["toss_winner"], detail["match"]["toss_choice"]), ("Australia", "field"))
        self.assertEqual(detail["notes"], ["Series level 1-1"])
        self.assertEqual(detail["officials"], ["Umpire One"])
        innings = detail["scorecard"][0]
        self.assertEqual(innings["total"], "95 (3 wkts; 12.3 ovs)")
        self.assertEqual(innings["batting"][0]["dismissal"], "not out")
        self.assertEqual(innings["did_not_bat"], ["P Cummins"])
        self.assertEqual(detail["awards"], [])
        self.assertEqual(innings["bowling"][0]["wickets"], 2)


def _stats(**values):
    return {"categories": [{"stats": [{"name": key, "value": value} for key, value in values.items()]}]}


def _player(player_id, name, innings, captain=False, headshot=None):
    athlete = {"id": player_id, "displayName": name, "headshot": {"href": headshot or "https://x/default-player-logo-500.png"}}
    return {"captain": captain, "athlete": athlete, "linescores": [{"period": period, "linescores": [{"statistics": stats}]} for period, stats in innings]}


class RosterScorecardTests(unittest.TestCase):
    def setUp(self):
        client.clear_cache()

    def tearDown(self):
        client.clear_cache()

    def test_every_innings_awards_and_extras_come_from_rosters(self):
        kishan_bat = _stats(batted=1, battingPosition=2, runs=82, ballsFaced=54, fours=6, sixes=5, strikeRate=151.85, outs=1)
        kishan_bat["batting"] = {"outDetails": {"shortText": "c &dagger;Mendis b Shanaka"}}
        india = [
            _player("1", "Ishan Kishan", [(1, kishan_bat), (2, _stats(bowled=0, balls=0))], headshot="https://x/1.png"),
            _player("2", "Shreyas Iyer", [(1, _stats(batted=1, battingPosition=1, runs=10, ballsFaced=8, outs=0)), (2, _stats(bowled=0, balls=0))], captain=True),
            _player("3", "Arshdeep Singh", [(1, _stats(batted=0)), (2, _stats(bowled=1, bowlingPosition=1, overs=4, maidens=0, conceded=26, wickets=2, economyRate=6.5, wides=2))]),
        ]
        sri_lanka = [_player("4", "Kusal Mendis", [(1, _stats(bowled=1, bowlingPosition=1, overs=4, conceded=40, wickets=1)), (2, _stats(batted=1, battingPosition=1, runs=4, ballsFaced=5, outs=1))])]
        competitors = [
            {"team": {"displayName": "India"}, "order": 1, "linescores": [{"period": 1, "isBatting": True, "runs": 191, "wickets": 8, "overs": 20.0,
             "statistics": _stats(extras=8, legbyes=2, wides=6, runRate=9.55), "fow": [{"wicketNumber": 1, "runs": 30, "wicketOver": 2.2, "athlete": {"displayName": "V Sooryavanshi"}}]}]},
            {"team": {"displayName": "Sri Lanka"}, "order": 2, "linescores": [{"period": 2, "isBatting": True, "runs": 161, "wickets": 10, "overs": 19.4, "target": 192, "statistics": _stats(extras=0)}]},
        ]
        summary = {
            "header": {"competitions": [{**CHASE["competitions"][0], "competitors": competitors,
                       "status": {"type": {"state": "post"}, "summary": "India won by 30 runs",
                                  "featuredAthletes": [{"displayName": "Player Of The Match", "athlete": {"id": "1", "displayName": "Ishan Kishan", "headshot": {"href": "https://x/1.png"}}, "team": {"name": "India"}}]}}]},
            "rosters": [{"team": {"displayName": "India"}, "roster": india}, {"team": {"displayName": "Sri Lanka"}, "roster": sri_lanka}],
        }
        with patch.object(client, "_get", return_value=summary):
            detail = client.get_match_detail("9", "1")
        first, second = detail["scorecard"]
        self.assertEqual([row["player"] for row in first["batting"]], ["Shreyas Iyer (c)", "Ishan Kishan"])
        self.assertEqual(first["batting"][1]["dismissal"], "c \u2020Mendis b Shanaka")
        self.assertEqual(first["batting"][0]["dismissal"], "not out")
        self.assertEqual(first["did_not_bat"], ["Arshdeep Singh"])
        self.assertEqual((first["total"], first["extras"], first["run_rate"]), ("191/8 (20 ov)", "8 (lb 2, w 6)", 9.55))
        self.assertEqual(first["fall_of_wickets"][0], {"wicket": 1, "runs": 30, "over": 2.2, "player": "V Sooryavanshi"})
        self.assertEqual([row["player"] for row in first["bowling"]], ["Kusal Mendis"])
        self.assertEqual((second["batting_team"], second["bowling_team"], second["total"], second["target"]), ("Sri Lanka", "India", "161 (19.4 ov)", 192))
        self.assertEqual(second["bowling"][0]["extras"], "(2w)")
        self.assertEqual(detail["awards"], [{"award": "Player Of The Match", "player": "Ishan Kishan", "team": "India",
                                             "headshot": "https://x/1.png", "figures": ["82 (54)"], "aliases": ["Ishan Kishan"]}])


class WikipediaImageTests(unittest.TestCase):
    def setUp(self):
        client.clear_cache()

    def tearDown(self):
        client.clear_cache()

    def _respond(self, title, source="https://upload.wikimedia.org/x.jpg"):
        return Mock(ok=True, json=Mock(return_value={"query": {"pages": {"1": {"title": title, "thumbnail": {"source": source}}}}}))

    def test_photo_requires_surname_in_article_title(self):
        with patch.object(client._session, "get", return_value=self._respond("Ishan Kishan")) as fetch:
            self.assertEqual(client.wikipedia_image("Ishan Kishan"), "https://upload.wikimedia.org/x.jpg")
            client.wikipedia_image("Ishan Kishan")
            self.assertEqual(fetch.call_count, 1)
        with patch.object(client._session, "get", return_value=self._respond("Tharindu Rathnayake")):
            self.assertIsNone(client.wikipedia_image("Tharindu Ratnayake"))

    def test_network_failure_returns_none(self):
        with patch.object(client._session, "get", side_effect=requests.ConnectionError("offline")):
            self.assertIsNone(client.wikipedia_image("Ishan Kishan"))


class RouteTests(unittest.TestCase):
    def setUp(self):
        client.clear_cache()

    def tearDown(self):
        client.clear_cache()

    def test_route_adds_historical_prediction_for_internationals_only(self):
        domestic = _event([_competitor("Mumbai", 1), _competitor("Delhi", 2)], intl="0", event_id="2")
        payload = {"scores": [{"leagues": [{"id": "9"}], "events": [CHASE, domestic]}]}
        with patch.object(client, "_get", return_value=payload):
            result = main.live_matches(Response())
        international, local = result["matches"]
        self.assertEqual(international["prediction"]["basis"], "historical_series")
        self.assertEqual(international["prediction"]["team"], "India")
        self.assertIsNone(local["prediction"])

    def test_route_propagates_status_and_retry_after(self):
        with patch.object(client, "get_current_matches_feed", side_effect=client.LiveScoresError("busy", 429)):
            with self.assertRaises(HTTPException) as error:
                main.live_matches(Response())
        self.assertEqual(error.exception.status_code, 429)
        self.assertEqual(error.exception.headers["Retry-After"], "30")


if __name__ == "__main__":
    unittest.main()
