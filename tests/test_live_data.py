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


def _delivery(sequence, balls, runs, *, wide=False):
    return {
        "id": str(sequence), "sequence": sequence, "period": 2, "team": {"displayName": "Australia"},
        "homeScore": "0", "awayScore": f"{runs}/3", "scoreValue": 1,
        "over": {"number": 13, "overs": 12 + (balls - 72) / 10, "complete": balls == 78 and not wide, "wide": wide},
        "innings": {"number": 2, "runs": runs, "wickets": 3, "balls": balls, "ballLimit": 120,
                    "remainingRuns": 181 - runs, "remainingBalls": 120 - balls},
    }


class NormalisationTests(unittest.TestCase):
    def test_over_figures_and_delivery_highlights(self):
        play = {
            "over": {"overs": 17.6, "complete": True}, "scoreValue": 6,
            "batsman": {"athlete": {"name": "Sams"}, "totalRuns": 54, "runs": 6, "faced": 30},
            "otherBatsman": {"athlete": {"name": "Green"}, "totalRuns": 16, "faced": 10},
            "bowler": {"athlete": {"name": "Stow"}, "overs": 4, "maidens": 0, "conceded": 43, "wickets": 3},
            "postText": "<b>Fastest fifty of the season!</b>"
        }
        ball = client._normalize_ball(play)
        self.assertEqual(ball['striker'], {'name': 'Sams', 'runs': 54, 'balls': 30})
        self.assertEqual(ball['non_striker'], {'name': 'Green', 'runs': 16, 'balls': 10})
        self.assertEqual(ball['bowler'], {'name': 'Stow', 'overs': 4, 'maidens': 0, 'runs': 43, 'wickets': 3})
        self.assertEqual(ball['highlights'], ['Sams: 50 runs', 'Fastest fifty of the season!'])
        play.update(postText='', dismissal={'dismissal': True, 'bowled': True})
        play['batsman']['runs'] = 0
        play['over']['complete'] = False
        self.assertEqual(client._normalize_ball(play)['highlights'], ['Stow: 3 wickets'])
        play['dismissal']['bowled'] = False
        self.assertNotIn('highlights', client._normalize_ball(play))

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

    def test_team_colours_hosts_and_the_session_break(self):
        event = _event([_competitor("Australia", 1), _competitor("New Zealand", 2)], summary="New Zealand lead by 118 runs")
        home, away = event["competitions"][0]["competitors"]
        home.update(homeAway="home")
        home["team"]["color"], away["team"]["color"] = "F3F702", "not a colour"
        event["competitions"][0]["status"].update(session="Day 3", type={"state": "in", "description": "Stumps"})
        match = client.normalize_match(event)
        self.assertEqual([(team["color"], team["home"]) for team in match["team_info"]], [("#f3f702", True), (None, False)])
        self.assertEqual(match["session"], "Stumps, Day 3")
        event["competitions"][0]["status"]["type"]["description"] = "In Progress"
        self.assertEqual(client.normalize_match(event)["session"], "Day 3")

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
        self.payload = {"scores": [{"leagues": [{"id": "9", "name": "Big Bash League"}], "events": [CHASE, CHASE]}]}

    def tearDown(self):
        client.clear_cache()

    PAGES = client.DAYS_BACK + client.DAYS_AHEAD + 2  # every day in the window plus the current panel

    def test_current_scores_do_not_wait_for_dates_or_replace_the_full_feed(self):
        future = _event([], state="pre", event_id="2")
        dated = {"scores": [{"leagues": [{"name": "BBL"}], "events": [future]}]}
        with patch.object(client, "_get", side_effect=lambda path, params: dated if params else self.payload) as fetch, \
                patch.object(client.time, "monotonic", return_value=0):
            panel = main.live_matches(Response(), current_only=True)
            fetch.assert_called_once_with("scorepanel", None)
            self.assertTrue(panel["current_only"])
            self.assertEqual([m["id"] for m in panel["matches"]], ["1"])
            full = main.live_matches(Response())
            self.assertEqual(fetch.call_count, self.PAGES)
            self.assertIn("window", full)
            self.assertEqual([m["id"] for m in full["matches"]], ["1", "2"])

    def test_internationals_refresh_without_refetching_every_day(self):
        panel = {"scores": [{"leagues": [{"name": "Australia in India"}], "events": [CHASE]}]}
        with patch.object(client, '_get', return_value=panel) as fetch, patch.object(client.time, 'monotonic') as clock:
            clock.return_value = 0
            feed = client.get_current_matches_feed()
            self.assertTrue(feed['matches'][0]['international'])
            self.assertEqual(feed['refresh_after_seconds'], 3)
            clock.return_value = 4
            client.get_current_matches_feed()
            self.assertEqual(fetch.call_count, self.PAGES + 1)

    def test_only_the_three_leagues_reach_the_fixture_list(self):
        groups = [
            {"name": "TATA Indian Premier League 2026"}, {"abbreviation": "BBL"}, {"name": "Betway SA20 2025/26"},
            {"name": "Women's Big Bash League", "abbreviation": "WBBL"}, {"name": "Indian Street Premier League"},
            {"name": "England tour of Australia"}, {"name": "SA20 Schools"}, {"name": "PSL"}, {},
        ]
        scores = [{"leagues": [league], "events": [_event([], intl="0", event_id=str(i))]} for i, league in enumerate(groups)]
        with patch.object(client, "_get", return_value={"scores": scores}):
            matches = main.live_matches(Response())["matches"]
        self.assertEqual([m["series"] for m in matches], ["Indian Premier League", "Big Bash League", "SA20"])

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
            return {"scores": [{"leagues": [{"id": "9", "name": "BBL"}], "events": [stale]}]}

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

    def test_open_live_match_tracks_the_last_page_and_keeps_away_score_in_sync(self):
        pages = [[_delivery(1, 75, 95)], [_delivery(2, 76, 96)]]
        fetched_pages = []

        def fetch(path, params):
            if path.endswith("/summary"):
                return {"header": CHASE, "matchcards": [{"headline": "Batting", "inningsNumber": "2",
                        "teamName": "Australia", "runs": "95", "playerDetails": []}]}
            fetched_pages.append(params["page"])
            return {"commentary": {"pageCount": len(pages), "items": pages[params["page"] - 1]}}

        with patch.object(client, "_get", side_effect=fetch), patch.object(client.time, "monotonic", return_value=0) as clock:
            response = Response()
            first = main.live_match_detail("9", "1", response)
            self.assertEqual(response.headers["Cache-Control"], "no-store")
            self.assertEqual(first["refresh_after_seconds"], 1.5)
            self.assertEqual(first["balls"][0]["batting_score"], "96/3")
            self.assertEqual(first["match"]["score"][-1]["o"], 12.4)
            self.assertEqual(first["scorecard"][0]["total"], "96/3 (12.4 ov)")
            self.assertEqual(first["match"]["team_info"][1]["score"], "96/3 (12.4 ov)")
            self.assertEqual(first["match"]["status"], "Australia need 85 runs from 44 balls")

            pages[1].append(_delivery(3, 76, 97, wide=True))
            clock.return_value = first["refresh_after_seconds"]
            with ThreadPoolExecutor(max_workers=4) as pool:
                results = list(pool.map(lambda _: client.get_match_detail("9", "1"), range(4)))
            self.assertEqual(fetched_pages, [1, 2, 2])
            self.assertTrue(all(detail["match"]["score"][-1]["r"] == 97 for detail in results))
            self.assertEqual([ball["id"] for ball in results[0]["balls"]], ["3", "2", "1"])
            self.assertEqual(first["match"]["score"][-1]["r"], 96)

            pages.append([_delivery(4, 77, 98)])
            clock.return_value = 6
            next_page = client.get_match_detail("9", "1")
            self.assertEqual(fetched_pages[-2:], [2, 3])
            self.assertEqual([ball["id"] for ball in next_page["balls"]], ["4", "3", "2"])

    def test_commentary_outage_keeps_previous_balls_until_a_newer_delivery_arrives(self):
        def commentary(delivery):
            return {"commentary": {"items": [delivery]}}

        replies = [commentary(_delivery(2, 76, 96)), client.LiveScoresError("timeout"),
                   commentary(_delivery(1, 75, 95)), commentary(_delivery(3, 77, 97))]

        def fetch(path, _params):
            if path.endswith("/summary"):
                return {"header": CHASE}
            reply = replies.pop(0)
            if isinstance(reply, Exception):
                raise reply
            return reply

        with patch.object(client, "_get", side_effect=fetch), patch.object(client.time, "monotonic", return_value=0) as clock:
            for index, (delivery, delayed) in enumerate([("2", False), ("2", True), ("2", True), ("3", False)]):
                clock.return_value = index * 3
                result = client.get_match_detail("9", "1")
                self.assertEqual(result["balls"][0]["id"], delivery)
                self.assertEqual(result["commentary_delayed"], delayed)
                self.assertEqual(result["match"]["score"][-1]["r"], 96 if delivery == "2" else 97)

    def test_summary_fills_missing_deliveries_without_repeating_the_overlap(self):
        plays = [_delivery(index, 74 + index, 94 + index) for index in (1, 2, 3)]
        recent = {str(play['id']): play for play in reversed(plays)}
        header = {**CHASE, 'competitions': [{**CHASE['competitions'][0], 'commentaries': recent}]}
        with patch.object(client, '_get', side_effect=[{'header': header}, {'commentary': {'items': plays[:1]}}]):
            result = client.get_match_detail('9', '1')
        self.assertEqual([ball['id'] for ball in result['balls']], ['3', '2', '1'])
        self.assertEqual(result['match']['score'][-1]['r'], 97)
        self.assertFalse(result['commentary_delayed'])

    def test_commentary_lag_does_not_overwrite_a_more_recent_score(self):
        commentary = {"commentary": {"items": [_delivery(1, 74, 94)]}}
        with patch.object(client, "_get", side_effect=[{"header": CHASE}, commentary]):
            result = client.get_match_detail("9", "1")
        self.assertTrue(result["commentary_delayed"])
        self.assertEqual(result["match"]["score"][-1]["r"], 95)
        self.assertEqual(result["balls"][0]["batting_score"], "94/3")

    def test_a_finished_match_is_not_reloaded_at_the_live_rate(self):
        finished = _event([_competitor("India", 1), _competitor("Australia", 2)], state="post", summary="India won by 10 runs")
        with patch.object(client, "_get", return_value={"header": finished}) as fetch, patch.object(client.time, "monotonic", return_value=0) as clock:
            client.get_match_detail("9", "1")
            calls = fetch.call_count
            clock.return_value = 10
            client.get_match_detail("9", "1")
            self.assertEqual(fetch.call_count, calls)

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
        feed = {"matches": [client.normalize_match(CHASE), client.normalize_match(domestic)]}
        with patch.object(client, "get_current_matches_feed", return_value=feed):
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
