"""Builds final/serves.js: where each player's serves and aces go (wide, body, T), by court side.
Source: Jeff Sackmann's Match Charting Project (CC BY-NC-SA 4.0), point-by-point files in data/raw_mcp/.
Run: python3 scripts/build_serves.py"""
import json, os, re, unicodedata
import pandas as pd
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RAW = lambda f: os.path.join(ROOT, "data", "raw_mcp", f)
DATA = json.loads(open(os.path.join(ROOT, "shared", "data.js")).read().split("=", 1)[1].rstrip().rstrip(";"))

def key(name):   # ignore accents, hyphens and case when matching names between the two sources
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z]", "", s)

ids = {key(p["name"]): p["id"] for p in DATA["players"]}
m = pd.read_csv(RAW("charting-m-matches.csv"), usecols=lambda c: c in ("match_id", "Player 1", "Player 2", "Date", "Surface"), on_bad_lines="skip", encoding="utf-8", encoding_errors="replace")
m["year"] = pd.to_numeric(m["Date"], errors="coerce") // 10000
m["surf"] = m["Surface"].astype(str).str.extract(r"(Hard|Clay|Grass)", expand=False)
m = m[m.year.between(2015, 2024) & m.surf.notna()].drop_duplicates("match_id")
pts = pd.concat([pd.read_csv(RAW(f), usecols=["match_id", "Gm1", "Gm2", "Pts", "Svr", "1st", "2nd"], dtype=str, encoding_errors="replace")
                 for f in ("charting-m-points-2010s.csv", "charting-m-points-2020s.csv")])
pts = pts.merge(m[["match_id", "Player 1", "Player 2", "surf"]], on="match_id")

# the serve that started the point: the second serve if there was one, otherwise the first
serve = pts["2nd"].where(pts["2nd"].notna() & (pts["2nd"] != ""), pts["1st"]).fillna("").str.lstrip("c")   # leading c = let cord
direction = serve.str[0].map({"4": 0, "5": 1, "6": 2})               # 4 wide, 5 body, 6 down the T
fault = serve.str.match(r"^[0456]\+?[nwdxge!]")                       # a fault here means a double fault
ace = serve.str.match(r"^[456]\+?\*")
# deuce (right) or ad (left) side, from the number of points played in the game
step = {"0": 0, "15": 1, "30": 2, "40": 3, "AD": 4}
def side(score):
    a, _, b = str(score).partition("-")
    try:
        total = step[a] + step[b] if a in step and b in step else int(a) + int(b)   # else: tiebreak count
    except ValueError:
        return None
    return total % 2                                                   # 0 = deuce, 1 = ad
pts["side"] = pts["Pts"].map(side)
pts["server"] = pts["Player 1"].where(pts["Svr"] == "1", pts["Player 2"])
pts["pid"] = pts["server"].map(lambda n: ids.get(key(n)))
ok = direction.notna() & ~fault & pts.side.notna() & pts.pid.notna() & pts.Svr.isin(["1", "2"])
d = pts[ok].copy()
d["zone"] = (d.side.astype(int) * 3 + direction[ok].astype(int))       # 0-2 deuce wide/body/T, 3-5 ad wide/body/T
d["ace"] = ace[ok].astype(int)

out = {}
for pid, g in d.groupby("pid"):
    courts = {}
    for surf, s in g.groupby("surf"):
        courts[surf] = {"m": int(s.match_id.nunique()),
                        "in": [int((s.zone == z).sum()) for z in range(6)],
                        "ace": [int(s.ace[s.zone == z].sum()) for z in range(6)]}
    out[int(pid)] = courts
with open(os.path.join(ROOT, "final", "serves.js"), "w") as f:
    f.write("// built by scripts/build_serves.py from the Match Charting Project (CC BY-NC-SA 4.0), 2015-2024\n")
    f.write("const SERVES = " + json.dumps(out, separators=(",", ":")) + ";\n")

# checks and a first look at the question
players = {p["id"]: p for p in DATA["players"]}
tot = {pid: sum(c["m"] for c in v.values()) for pid, v in out.items()}
print("matches used", d.match_id.nunique(), "serves", len(d), "aces", int(d.ace.sum()))
print("players with 5+ charted matches:", sum(t >= 5 for t in tot.values()), "of", len(players))
chk = pd.DataFrame([(players[p]["name"], tot[p], players[p]["ace"],
                     round(100 * sum(sum(c["ace"]) for c in out[p].values()) / sum(sum(c["in"]) for c in out[p].values()), 1))
                    for p in out if tot[p] >= 15], columns=["name", "charted", "official_ace", "charted_ace_per_serve_in"])
print("correlation with official ace rate:", round(chk.official_ace.corr(chk.charted_ace_per_serve_in), 3))
def share(group, what):
    z = [0] * 6
    for pid in group:
        for c in out.get(pid, {}).values():
            z = [a + b for a, b in zip(z, c[what])]
    return [round(100 * v / sum(z)) for v in z[:3]], [round(100 * v / sum(z[3:])) for v in z[3:]], None if not sum(z) else sum(z)
def share2(group, what):
    z = [0] * 6
    for pid in group:
        for c in out.get(pid, {}).values():
            z = [a + b for a, b in zip(z, c[what])]
    return "deuce w/b/T " + str([round(100 * v / sum(z[:3])) for v in z[:3]]) + "  ad w/b/T " + str([round(100 * v / sum(z[3:])) for v in z[3:]]) + f"  n={sum(z)}"
big = [p for p in out if players[p]["ace"] >= 10]
low = [p for p in out if players[p]["ace"] < 6 and players[p]["win"] >= 55]
for label, g in (("big servers", big), ("low-ace winners", low), ("everyone", list(out))):
    print(label, len(g), "\n  aces  ", share2(g, "ace"), "\n  serves", share2(g, "in"))
for n in ["David Goffin", "Alex Michelsen", "Roberto Bautista Agut", "Alex Molcan", "John Isner", "David Ferrer", "Rafael Nadal", "Matteo Berrettini", "Diego Schwartzman"]:
    p = ids[key(n)]
    print(n, tot.get(p, 0), share2([p], "ace") if p in out else "")
