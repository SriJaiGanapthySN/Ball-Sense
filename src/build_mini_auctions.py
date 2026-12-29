"""Build the auction-day IPL mini presets offline: python -m src.build_mini_auctions."""
import json
import re
from pathlib import Path

import requests
from pypdf import PdfReader

from .build_retention_squads import CACHE, IPL, ROOT, TEAMS, USER_AGENT, contract_name, retained_players, tables


# Published balances in crore, not the salary cap minus contract fees. Retention deductions,
# transfers and late withdrawals can all change the amount available on auction day.
PURSES = {
    2023: dict(csk=20.45, dc=19.45, gt=19.25, kkr=7.05, lsg=23.35, mi=20.55, pbks=32.20, rr=13.20, rcb=8.75, srh=42.25),
    2024: dict(csk=31.40, dc=28.95, gt=38.15, kkr=32.70, lsg=13.15, mi=17.75, pbks=29.10, rr=14.50, rcb=23.25, srh=34),
    2026: dict(csk=43.40, dc=21.80, gt=12.90, kkr=64.30, lsg=22.95, mi=2.75, pbks=11.50, rr=16.05, rcb=16.40, srh=25.50),
    2027: dict(csk=34.05, dc=39.50, gt=9.05, kkr=41.65, lsg=50.85, mi=30.25, pbks=24.60, rr=27.05, rcb=14.15, srh=40.15),
}
LISTS = {
    2023: "i84JgHWTXB1sBKJnnYTJQ/ae2c10e65b6b601f4f065e0aed45deec/TATA_IPL_2023_Player_Auction_List.pdf",
    2024: "4uWL0ZpUcDe51UAfaVq45m/44a89146cc35057b6e4cd1349761a012/IPL_2024_Auction_List_Nov_12.pdf",
    2026: "6I7aEzrceYYpeUVi2qZm3/ce1814c9d6d5b2a8e112f45202804884/TATA-IPL-2026-Auction-List-8.12.25.pdf",
    2027: "1C2rzkzPKzoAooxX6DUxJ2/315745fb3787fc1463c336b0e14e108b/TATA_IPL_2027_Auction_List_15th_December.pdf",
}
SET_ROLES = {"BA": "BAT", "AL": "AR", "WK": "WK", "FA": "BOWL", "SP": "BOWL"}
ROW = re.compile(r"^(\d+)\s+\d+\s+U?([A-Z]+)\d+\s*(.+)")
COUNTRY = re.compile(r"(India|England|New Zealand|Australia|Afghanistan|Ireland|Sri Lanka|West Indies|South Africa|"
                     r"Bangladesh|Zimbabwe|Netherlands?|Namibia|UAE|USA|Malaysia)\s")
PRICE = re.compile(r"(?:[Cc]apped|[Aa]ssociate)\s*(\d{2,3})\b")
COUNTRY_NAMES = {"Netherland": "Netherlands", "UAE": "United Arab Emirates", "USA": "United States of America"}
EXPECTED = {
    # Published shortlist size and retained counts in TEAMS order.
    2023: (405, [18, 20, 18, 14, 15, 16, 16, 16, 18, 12]),
    2024: (333, [19, 16, 17, 13, 19, 17, 17, 17, 19, 19]),
    2026: (369, [16, 17, 20, 12, 19, 20, 21, 16, 17, 15]),
    2027: (296, [18, 16, 22, 17, 17, 16, 18, 19, 20, 18]),
}

# The published registers include distinct players with the same name, sometimes even
# a namesake of a retained player. Identify these entries by auction and list serial.
NAMESAKES = {
    (2023, 185): "Akash Singh (ARCA)", (2023, 369): "Prince Yadav (UPCA)",
    (2023, 146): "Shivam Sharma (UPCA)", (2024, 328): "Shivam Sharma (UPCA)",
    (2024, 175): "Shashank Singh (CAB)", (2024, 310): "Lalit Yadav (VCA)",
    (2027, 237): "Lalit Yadav (OCA)",
}
ALIASES = {
    "N. Jagadeesan": "Narayan Jagadeesan", "K.S. Bharat": "Kona Bharat", "Upendra Singh Yadav": "Upendra Yadav",
    "Harpreet Bhatia": "Harpreet Singh", "Joshua Little": "Josh Little", "Akash Vashisht": "Akash Vasisht",
    "Abdul P A": "Abdul Basith", "P.A. Abdul": "Abdul Basith", "Abdul Bazith": "Abdul Basith",
    "M. Siddharth": "Manimaran Siddharth", "Vishwanath Pratap Singh": "Vishwanath Singh",
    "Tanay Thyagarajann": "Tanay Thyagarajan", "Prince Choudhary": "Prince Choudary",
    "Mujeeb Rahman": "Mujeeb Ur Rahman", "Mohd. Arshad Khan": "Arshad Khan", "Saurav Chuahan": "Saurav Chauhan",
    "Auqib Dar": "Auqib Nabi", "Aman Rao Perala": "Aman Rao", "Aman Rao Perla": "Aman Rao",
    "Prithviraj Yarra": "Prithvi Raj", "Dushmanta Chameera": "Dushmantha Chameera",
    "Philip Salt": "Phil Salt", "Murgan Ashwin": "Murugan Ashwin", "Mayank Agarawal": "Mayank Agarwal",
    "William Orourke": "Will O'Rourke", "Mohammed Izhar": "Mohammad Izhar", "Aryaman Singh": "Aryaman Singh Dhaliwal",
    "PV.Satyanarayana Raju": "Satyanarayana Raju", "Gurnoor Singh Brar": "Gurnoor Brar",
    "William O'Rourke": "Will O'Rourke", "Prithvi Raj Yarra": "Prithvi Raj",
    "Allah Mohammad Ghazanfar": "AM Ghazanfar", "Allah Mohammad": "AM Ghazanfar",
    "Pathum Nissaanka": "Pathum Nissanka", "Hritik Shokeen": "Hrithik Shokeen",
    "Sheldon Cottrel": "Sheldon Cottrell", "R.Sonu Yadav": "Sonu Yadav",
    "C. Hari Nishaanth": "C. Hari Nishanth", "Manvanth Kumar": "Manvanth Kumar L",
}
# Match the model's expanded first names without changing the auction display names.
CARD_NAMES = {
    "Timothy Southee": "Tim Southee", "Pramod Rajapaksa": "Bhanuka Rajapaksa",
    "Joseph Root": "Joe Root", "Benjamin Stokes": "Ben Stokes", "Christopher Jordan": "Chris Jordan",
    "James Neesham": "Jimmy Neesham", "Hendrik van der Dussen": "Rassie van der Dussen",
    "Christopher Lynn": "Chris Lynn", "Thomas Curran": "Tom Curran", "Steven Smith": "Steve Smith",
    "Christopher Woakes": "Chris Woakes", "Samuel Billings": "Sam Billings", "Joshua Philippe": "Josh Philippe",
    "Dollin Jansen": "Duan Jansen",
}


def auction_pdf(year: int) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / Path(LISTS[year]).name
    if not path.exists():
        response = requests.get("https://www.iplt20.com/cms/files/jot2qw8s50z1/" + LISTS[year],
                                headers={"User-Agent": USER_AGENT}, timeout=30)
        response.raise_for_status()
        if not response.content.startswith(b"%PDF"):
            raise ValueError(f"Expected the IPL {year} auction list PDF")
        path.write_bytes(response.content)
    return path


def shortlist(year: int):
    seen = set()
    for page in PdfReader(auction_pdf(year)).pages:
        for line in page.extract_text().splitlines():
            row = ROW.match(line)
            if not row:
                continue
            serial, group, fields = row.groups()
            country, price = COUNTRY.search(fields), PRICE.search(fields)
            if not country or not price or group not in SET_ROLES or serial in seen:
                raise ValueError(f"Check IPL {year} auction entry {serial}: {fields}")
            seen.add(serial)
            name = contract_name(" ".join(fields[:country.start()].split()))
            name = NAMESAKES.get((year, int(serial)), ALIASES.get(name, name))
            yield name, COUNTRY_NAMES.get(country[1], country[1]), SET_ROLES[group], int(price[1]) / 100


def name_key(name: str) -> str:
    return re.sub("[^a-z0-9]", "", CARD_NAMES.get(name, name).casefold())


def build(year: int, rosters: dict) -> dict:
    # A newcomer may debut later. Reuse the ID across careers, never a future rating.
    sources = [*rosters.values(), *(auction["pool"] for auction in IPL["auctions"].values())]
    names = {(name_key(p["name"]), p["country"]): pid for source in sources for pid, p in source.items()}

    def roster(season):
        return {names[name_key(p["name"]), p["country"]]: p for p in rosters[str(season)].values()}

    cards = {}
    for season in sorted(IPL["auctions"]):
        if int(season) <= year:
            cards.update(IPL["auctions"][season]["pool"])
    contracts = roster(min(year, IPL["year"]))
    former = roster(year - 1)
    squads = {team: {} for team in TEAMS}
    pool = {}

    def add(name, country, role, base=None):
        key = name_key(name)
        pid = names.get((key, country), "ipl-" + key)
        if pid in pool:
            raise ValueError(f"Duplicate IPL {year} player: {name} ({pid})")
        card = cards.get(pid)
        if not role:
            if pid not in contracts and not card:
                raise ValueError(f"Missing IPL {year} retained player profile: {name}")
            role = (contracts.get(pid) or card)["role"]
        slot = ("BOWL" if card and card["slot"] == "BOWL" else "BAT") if role == "AR" else role
        entry = dict(name=name, country=country, role=role, slot=slot, year=card["year"] if card else None,
                     rating=card["rating"] if card else 50, former=former.get(pid, {}).get("team"))
        if base is not None:
            entry["base"] = base
        pool[pid] = entry
        return pid

    for team, raw, country, salary, _ in retained_players(year, tables(year)):
        name = contract_name(raw)
        name = ALIASES.get(name, name)
        pid = add(name, country, None)
        squads[team][pid] = salary
    retained = len(pool)
    for player in shortlist(year):
        add(*player)
    lots, sizes = EXPECTED[year]
    if (len(pool) - retained != lots or [len(squads[t]) for t in TEAMS] != sizes
            or any(sum(pool[pid]["country"] != "India" for pid in squad) > 8 for squad in squads.values())):
        raise ValueError(f"Check IPL {year} retained squads and auction list against the source sheets")
    return {"purse": PURSES[year], "squads": squads, "pool": pool}


if __name__ == "__main__":
    rosters = json.loads((ROOT / "data" / "retention_squads.json").read_text(encoding="utf-8"))
    presets = {year: build(year, rosters) for year in LISTS}
    (ROOT / "data" / "mini_auctions.json").write_text(
        json.dumps(presets, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
