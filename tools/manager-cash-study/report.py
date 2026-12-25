"""Render the simulator's decimal-string results as an offline HTML report."""
import io
import json
import sys
from datetime import date, timedelta
from decimal import Decimal
from html import escape
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter, MaxNLocator

matplotlib.rcParams.update({
    "svg.fonttype": "none", "svg.hashsalt": "manager-cash",
    "font.family": "DejaVu Sans", "font.size": 10, "axes.unicode_minus": True,
})
INK, GREEN, RED, MUTED, LINE, PAPER = "#172a29", "#13705a", "#b94937", "#506563", "#d7ded7", "#fffef9"
HERE = Path(__file__).resolve().parent


def amount(value):
    return Decimal(str(value))


def fmt(value):
    return f"{amount(value):,.0f}".replace("-", "−")


def signed(value):
    return ("+" if amount(value) > 0 else "") + fmt(value)


def pct(a, b):
    return f"{100 * amount(a) / amount(b):.1f}%" if amount(b) else "—"


def html_table(head, rows):
    return ('<div class="scroll"><table><thead><tr>' +
            ''.join(f'<th scope="col">{col}</th>' for col in head) + '</tr></thead><tbody>' +
            ''.join('<tr>' + ''.join(f'<td>{item}</td>' for item in row) + '</tr>' for row in rows) +
            '</tbody></table></div>')


def series(rows, key):
    # Convert to plotting coordinates only after simulation and aggregation.
    return [float(row[key]) for row in rows]


def make_chart(rows, field, title, scenarios=None):
    fig, ax = plt.subplots(figsize=(9.4, 3.65), layout="constrained")
    fig.set_facecolor(PAPER)
    ax.set_facecolor(PAPER)
    days = [row["day"] for row in rows]
    if field == "cases":
        for key, label, color, style in [
            ("base", "All LT wins", RED, "-"),
            ("published", "Seven published LTs", "#846633", "--"),
            ("noevents", "No LTs", INK, ":"),
            ("cash", "All wins + gem-funded cash", GREEN, "-."),
        ]:
            ax.plot(days, series(scenarios[key]["rows"], "net"), lw=2, color=color, ls=style, label=label)
        ax.axhline(0, lw=1, color=MUTED)
    elif field == "coverage":
        ax.plot(days, series(rows, "demand"), lw=2.7, color=INK, label="Cost of levels backed by cards")
        ax.plot(days, series(rows, "earned"), lw=2.7, color=GREEN, label="Green cash earned")
    else:
        ax.fill_between(days, series(rows, "lo"), series(rows, "hi"), color="#e8c0ae",
                        alpha=.7, label="Middle 80% of players")
        ax.plot(days, series(rows, "net"), lw=2.5, color=RED, label="Median surplus or shortfall")
        ax.axhline(0, lw=1.05, color=MUTED)
    ax.grid(axis="y", color=LINE, lw=.7)
    ax.set_axisbelow(True)
    for edge in ax.spines.values():
        edge.set_visible(False)
    ax.set_xlim(1, days[-1])
    ax.set_xticks([d for d in [1, 30, 60, 90, 119, 150, days[-1]] if d <= days[-1]])
    ax.set_xlabel("Day since installation", color=MUTED)
    ax.tick_params(axis="both", colors=MUTED, length=0, pad=7)
    ax.yaxis.set_major_locator(MaxNLocator(nbins=5, integer=True))
    ax.yaxis.set_major_formatter(FuncFormatter(
        lambda v, _: ("0" if v == 0 else f"{v/1000:g}k" if abs(v) >= 1000 else f"{v:g}").replace("-", "−")))
    ax.set_ylabel("Green cash", color=MUTED)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1.03), ncol=2, frameon=False,
              borderaxespad=0, fontsize=10, labelcolor=INK)
    output = io.StringIO()
    fig.savefig(output, format="svg", metadata={"Date": None, "Title": title})
    plt.close(fig)
    svg = output.getvalue()
    svg = svg[svg.index("<svg"):].replace("<svg ", f'<svg role="img" aria-label="{escape(title)}" ', 1)
    # Matplotlib numbers some definitions identically in separate figures.
    import re
    ids = set(re.findall(r'\bid="([^"]+)"', svg))
    for item in sorted(ids, key=len, reverse=True):
        svg = svg.replace('id="' + item + '"', 'id="' + field + '-' + item + '"')
        svg = svg.replace('#' + item + '"', '#' + field + '-' + item + '"').replace('#' + item + ')', '#' + field + '-' + item + ')')
    return svg


def cash_health(rows):
    last = rows[-1]
    in_red = [row for row in rows if amount(row['net']) < 0]
    last_funded = max((row['day'] for row in rows if amount(row['net']) >= 0), default=0)
    if not in_red:
        return "The median player can fund every card-backed upgrade at each daily checkpoint."
    first = in_red[0]["day"]
    length = last['day'] - last_funded
    if length == 0:
        tail = "The median player catches up before the study ends."
    elif length == last["day"] or first == last_funded + 1:
        tail = f"The median stays below zero through day {last['day']}."
    else:
        tail = f"After brief recoveries, the median stays below zero from day {last_funded + 1} onward."
    return f"The median first runs short on day {first}. {tail}"


def scenario_table(scenarios):
    rows = []
    for key in ["base", "published", "noevents", "stop", "mandatory", "ads", "big", "cash"]:
        if key not in scenarios:
            continue
        case = scenarios[key]
        end = case["rows"][-1]
        rows.append([f'<strong>{escape(case["label"])}</strong><span class="case">{escape(case.get("description", ""))}</span>', fmt(end["wins"]), fmt(end["earned"]), fmt(end["demand"]),
                     signed(end["net"]), fmt(end["blocked"])])
    return html_table(["Player or calendar", "LT wins", "Cash earned¹", "Upgrade cost", "Net", "Unpaid levels"], rows)


def sources_table(sources):
    total = sum((amount(v) for v in sources.values()), Decimal(0))
    rows = []
    for label, value in sorted(sources.items(), key=lambda item: -amount(item[1])):
        if amount(value) > 0:
            rows.append([escape(label), fmt(value), pct(value, total)])
    return html_table(["Source", "Green cash", "Share"], rows)


def calendar_table(packs):
    rows = []
    for pack in packs:
        cards = pack["cards"]
        if isinstance(cards, dict):
            cards = sum(cards.values())
        rows.append([escape(pack["name"]), fmt(pack["stages"]), fmt(pack["cash"]), fmt(cards),
                     fmt(pack["small"]), fmt(pack["big"]), fmt(pack["levels"]), fmt(pack["gems"])])
    return html_table(["Event", "Stages", "Green", "Fixed cards", "Small boxes", "Big boxes", "Free levels", "Gems"], rows)


def milestones(rows):
    days = {1, 2, 7, 14, 20, 30, 60, 90, 119, 150, rows[-1]["day"]}
    rows = [[f"Day {r['day']}", fmt(r["completedCities"]), fmt(r["wins"]), fmt(r["earned"]), fmt(r["demand"]),
             signed(r["net"]), fmt(r["blocked"]), f'{float(r["blockedPct"]):.1f}%']
            for r in rows if r["day"] in days]
    return html_table(["Checkpoint", "Cities cleared", "LT wins", "Cash earned", "Upgrade cost", "Net", "Unpaid levels", "Players short"], rows)


def period_table(rows):
    prev_day = 0
    prev_earn = prev_cost = Decimal(0)
    data = []
    for end in [d for d in [7, 30, 60, 90, 119, 150, rows[-1]["day"]] if d <= len(rows)]:
        row = rows[end - 1]
        earn, cost = amount(row["earned"]), amount(row["demand"])
        length = end - prev_day
        earned, required = earn - prev_earn, cost - prev_cost
        data.append([f"{prev_day+1}–{end}", fmt(earned), fmt(required), signed((earned - required) / length), pct(earned, required)])
        prev_day, prev_earn, prev_cost = end, earn, cost
    return html_table(["Days", "Additional cash", "Additional cost", "Net per day", "New costs covered"], data)


STYLE = """
*{box-sizing:border-box}body{margin:0;color:#172a29;background:#f5f4ec;font:16px/1.55 'Helvetica Neue',Arial,sans-serif}main{max-width:1080px;margin:auto;padding:42px 44px 70px}header{border-top:5px solid #13705a;padding:24px 0 10px}.brand,.overline{font-size:.74rem;letter-spacing:.13em;text-transform:uppercase;color:#466560;font-weight:750}.brand{display:flex;justify-content:space-between;gap:12px}h1,h2,h3,p{margin:0}h1,h2{font-family:Georgia,'Times New Roman',serif;letter-spacing:-.04em;font-weight:500;line-height:1.08}h1{font-size:clamp(3.2rem,7vw,5.75rem);margin:32px 0 18px}h2{font-size:clamp(2rem,4vw,3rem);margin-bottom:13px}h3{font-size:1.16rem;margin-bottom:9px}p{margin-bottom:12px;max-width:80ch}.lead{max-width:72ch;font-size:1.18rem;color:#3e5450}section{padding-top:42px;margin-top:10px;border-top:1px solid #bac8bd}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin:26px 0 25px}.kpi{padding:4px 13px;border-left:3px solid #bdc8bd}.kpi:first-child{border-color:#13705a}.kpi:last-child{border-color:#b94937}.kpi .value{font-size:clamp(1.6rem,4vw,2.9rem);font-weight:650;letter-spacing:-.055em;line-height:1.2;display:block;font-variant-numeric:tabular-nums}.kpi small{color:#526460}.case{display:block;max-width:300px;color:#516460;font-size:.81rem;line-height:1.35;margin-top:3px}.green{color:#13705a}.rust{color:#a43a2a}.callout{padding:20px 23px;background:#e4ece1;border-left:4px solid #317258;margin:16px 0 26px}.callout p:last-child,figure p:last-child{margin:0}figure{background:#fffef9;border:1px solid #d6ddd1;padding:18px 18px 14px;margin:20px 0 24px;border-radius:5px}figure svg{display:block;max-width:100%;height:auto;width:100%}figcaption,.note,small{font-size:.86rem;color:#516460}figcaption{padding:10px 12px 0}.scroll{overflow:auto;margin:16px 0 24px;border-top:1px solid #b4c4b7}table{width:100%;border-collapse:collapse;font-size:.91rem;font-variant-numeric:tabular-nums}td,th{padding:9px 10px;border-bottom:1px solid #d3dcd0;text-align:right;white-space:nowrap}th{font-size:.77rem;font-weight:700;color:#465d55;background:#e7ece2}td:first-child,th:first-child{text-align:left}td:first-child{white-space:normal}td:nth-last-child(1){padding-right:12px}.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}.cols>div{min-width:0}.sources{display:flex;flex-wrap:wrap;gap:7px 17px}details{margin:17px 0}summary{cursor:pointer;color:#235b48;font-weight:650}a{color:#24694f;text-underline-offset:3px}li{margin-bottom:6px}code{overflow-wrap:anywhere;color:#294a42;font-size:.88em}footer{border-top:1px solid #bac8bd;margin-top:35px;padding-top:18px}.method-list{padding-left:20px}strong{font-weight:670} @media(max-width:700px){main{padding:20px 16px 40px}.brand{flex-wrap:wrap}.cols{grid-template-columns:1fr;gap:2px}.kpis{grid-template-columns:1fr;gap:15px}.kpi{display:flex;flex-direction:row-reverse;align-items:center;justify-content:space-between;padding-right:0}.kpi .value{font-size:2rem}.scroll{margin-right:-4px}figure{padding:9px 2px}figcaption{padding:5px 9px}section{padding-top:26px}.lead{font-size:1.05rem}} @media print{body{background:white}main{padding:0}figure,.callout,tr{break-inside:avoid}section{break-before:auto}details>*{display:block}.scroll{overflow:visible}table{font-size:8pt}td,th{padding:3pt}}
"""


def render(data):
    scenarios = data["scenarios"]
    base = scenarios["base"]
    rows = base["rows"]
    end = rows[-1]
    deficit = -amount(end["net"])
    n = end["day"]
    start = date.fromisoformat(data["start"])
    finish = start + timedelta(days=n-1)
    period = f'{start:%d %b %Y} – {finish:%d %b %Y}'
    title = "Manager cash falls short" if deficit > 0 else "Manager cash covers the earned cards"
    result = "Additional cash needed" if deficit > 0 else "Green cash left over"
    gap = abs(deficit)
    covered = pct(end["earned"], end["demand"])
    if deficit > 0:
        verdict = (f'At six months the median player still has <strong>{fmt(end["blocked"])} levels</strong> backed by cards '
                   f'across <strong>{fmt(end["blockedManagers"])} managers</strong>. Paying for cheaper levels first funds {fmt(end["paid"])} out of roughly {fmt(end["paid"] + end["blocked"])} levels ({pct(end["paid"], end["paid"] + end["blocked"])} by count), covering {covered} of their cash cost.')
    else:
        verdict = f'The median player has funded {fmt(end["paid"])} card-backed upgrades and retains {fmt(end["wallet"])} green cash.'
    income = make_chart(rows, "coverage", "Accumulated green cash earned and cost of upgrades unlocked by collected cards")
    net = make_chart(rows, "net", "Daily median surplus or shortfall with the tenth-to-ninetieth percentile range")
    cases = make_chart(rows, "cases", "Cash surplus or shortfall under four event and spending policies", scenarios)
    trial = ""
    if deficit > 0:
        trial = (f'<div class="callout"><strong>Budget for full coverage.</strong> Holding card drops and play fixed, the end gap '
                 f'averages <strong>{fmt(deficit / n)} additional green per player-day</strong>. '
                 'This is a six-month budget equivalent. Use the period table to place the additional cash when cards arrive, then rerun the ledger because caps can change conversion income.</div>')
    campaign_only = scenarios["noevents"]["rows"][-1]
    no_event_gap = max(Decimal(0), -amount(campaign_only["net"]))
    event_gap = deficit - no_event_gap
    if event_gap > 0 and end["wins"] and no_event_gap:
        lt_cash = amount(end["earned"]) - amount(campaign_only["earned"])
        lt_cost = amount(end["demand"]) - amount(campaign_only["demand"])
        trial += (f'<p><strong>Winning the events explains most of the gap.</strong> Compared with the same campaign player skipping LTs, '
                  f'the all-wins player earns {fmt(lt_cash)} more green and unlocks {fmt(lt_cost)} more green in median upgrade cost. '
                  f'The additional cash funds {pct(lt_cash, lt_cost)} of that additional cost. This includes direct prize money and level-cap conversions.</p>')
        campaign_budget = no_event_gap / Decimal(end["completedCities"])
        trial += (f'<p><strong>Two places to test.</strong> Campaign play alone ends {fmt(no_event_gap)} green short. '
                  f'Across {end["completedCities"]} completed cities plus part of the next, this is roughly {fmt(campaign_budget)} green per completed city. '
                  f'Adding {end["wins"]} perfect event finishes increases the gap by another {fmt(event_gap)}, or <strong>{fmt(event_gap / end["wins"])} green per win</strong>. '
                  'For a full-coverage target, test cash in venue finishes and alongside card-heavy event prizes. A flat daily grant would also reach players who never earn those event cards.</p>')
    opening = base.get("opening", [])
    early = ""
    if len(opening) >= 3:
        early = (f'<p><strong>The first upgrade is funded.</strong> City 1, venue 2 grants the Conductor and the duplicate for level 2. '
                 f'The player earns {fmt(opening[1]["earned"])} green by then, spends {fmt(opening[1]["spent"])}, and has {fmt(opening[1]["wallet"])} left. '
                 f'After venue 3 the wallet is {fmt(opening[2]["wallet"])}. At the end of day 1 the median has {fmt(rows[0]["net"])} spare, with '
                 f'{float(rows[0]["blockedPct"]):.1f}% of accounts short.</p>')
    last_below_all = max((r["day"] for r in rows if float(r["blockedPct"]) < 100), default=0)
    if last_below_all < n:
        early += (f'<p>Every one of the {data["samples"]:,} simulated players has unpaid upgrades at every day-end '
                  f'from day {last_below_all + 1} through day {n}.</p>')
    capped = next((r["day"] for r in rows if r["eventLevels"] == 90), None)
    cap_note = "" if capped is None else (f'<p>The median player has all nine exclusive managers at level 10 by day {capped}. '
               'Further whole-level awards add green cash. Ordinary card upgrades can still queue up.</p>')
    notes = ''.join(f'<li>{escape(note)}</li>' for note in data.get('notes', []) if isinstance(note, str))
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Get Them Out · Campaign manager cash</title><style>{STYLE}</style></head><body><main>
<header><div class="brand"><span>Get Them Out / Economy study</span><span>{period}</span></div><h1>{title}</h1>
<p class="lead">A fresh player clears City 1 on day 1, then one city every two days. They collect all campaign quests, open every free box, finish every limited-time event (LT) in first place, and keep their gems.</p>
<div class="kpis"><div class="kpi"><span class="value green">{fmt(end["earned"])}</span><small>Green cash earned</small></div><div class="kpi"><span class="value">{fmt(end["demand"])}</span><small>Cost of card-backed levels</small></div><div class="kpi"><span class="value {'rust' if deficit > 0 else 'green'}">{fmt(gap)}</span><small>{result}</small></div></div>
<div class="callout"><p><strong>{cash_health(rows)}</strong> {verdict}</p></div></header>
<section><h2>Cash over six months</h2><p>Each duplicate only creates a cash requirement once a manager holds enough copies for a complete level. The cost line includes previous purchases and every further level backed by cards. At day {n}, the median player has spent {fmt(end["spent"])} green on {fmt(end["paid"])} upgrades and still holds {fmt(end["wallet"])} green. An LT-exclusive whole level arrives fully paid.</p>
<figure>{income}<figcaption>Median cumulative amounts across {data["samples"]:,} seeded players. Day 119 completes the first pass through all 60 named cities. The baseline continues into the next rotation.</figcaption></figure>
<h3>When does the player run short?</h3>{early}
<figure>{net}<figcaption>Surplus or shortfall equals lifetime green cash earned minus the cost of all levels supported by the cards. The shaded range covers the 10th to 90th percentiles of box outcomes each day. A negative number measures the cash needed to catch up.</figcaption></figure>
{milestones(rows)}<p class="note">“Unpaid levels” includes chains of upgrades the cards can support. “Players short” is the share with at least one such unpaid level. Each column is a separate median unless stated. Percentiles describe random draws under one play policy.</p>
</section><section><h2>Where the pressure builds</h2><p>Read each row as a new period. Below 100% coverage, that period adds more upgrade cost than cash. Above 100%, the player can work down an earlier backlog.</p>
{period_table(rows)}<p class="note">Period amounts are differences between cumulative medians. Net per day is the period’s additional cash less additional cost, divided by days.</p>{trial}
</section><section><h2>What pays for upgrades?</h2><div class="cols"><div><h3>Six-month cash income</h3>{sources_table(base["sources"])}</div><div><h3>How managers enter the collection</h3>
<p>City 1 gifts guarantee <strong>15 ordinary managers</strong>. Later free venue boxes roll common, rare and epic cards. Big boxes add a 5% legendary chance per draw and six draws per box. They can recruit the President and Director. Winning LTs supplies Big boxes for free.</p>
<p>The nine reward packs directly target eight more card-upgraded event managers. Nine exclusive managers gain one free level from the final milestone and another from first place. Once an exclusive reaches level 10, excess awards go to another eligible owned exclusive, then convert to 300 green each.</p>
{cap_note}<p>Across the modeled rotation, <strong>34 of 36</strong> managers are available to free players. Nasser requires a premium purchase. Astronaut is outside the ordinary box pool and absent from all nine reward packs.</p></div></div>
</section><section><h2>What changes the verdict?</h2><p>Each row changes one part of the baseline. The cash and box purchase rows spend only earned gems. A player who stops after one map pass keeps collecting the modeled recurring rewards and playing LTs.</p>
<figure>{cases}<figcaption>Median cumulative surplus or shortfall by scenario. The two lines for all wins and published-only wins coincide until their event schedules diverge. The gem-funded cash policy steps upward when the player redeems a pack.</figcaption></figure>{scenario_table(scenarios)}
<p class="note">¹ Cash earned includes redeemed cash packs in the cash-purchase scenario. The cash-pack policy buys 3,000 green for 500 gems. The box policy buys Big boxes for 150 gems. Both reserve all modeled earned gems for that purpose.</p></section>
<section><h2>What an LT win delivers</h2><p>The production snapshot has nine consecutive three-day events and seven still collectible from December 7. December 26 is the final published close. The baseline repeats those nine packages in order every 27 days thereafter. The published-only row ends future event rewards there.</p>
{calendar_table(data["packs"])}<p class="note">Complete milestone track plus first place, before level-cap conversions. Fixed cards exclude random box draws. Only permanent campaign rewards enter these totals. Event blue cash stays in the event.</p></section>
<section><h2>Simulation rules</h2><ul class="method-list"><li>City pace, event completion and first-place finish are fixed inputs. The {data["samples"]} seeds vary box draws only. The results measure affordability for this player profile. Fresh account, current campaign rules, {n} end-of-day snapshots in the Yerevan time zone. The schedule assumes the player finishes even the partially elapsed first event. Event milestones and rank prizes are booked together at closing time.</li>
<li>Daily free shop cash is claimed. Each return from day 2 settles 20 hours away. The baseline skips ads and purchases, banks gems, and takes all free rewards modeled here. Campaign cash and boxes are booked on venue completion.</li>
<li>The first card recruits a manager for free. Subsequent levels use the game’s duplicate ladder and rarity prices per card. Common costs 35 green, rare 90, epic 220, legendary 550 and card-upgraded event rarity 300. Each player buys the cheapest card-ready level first. Fully funded event levels cost zero.</li>
<li>Each daily ledger checks all further levels supported by the cards already in hand. Quotes use the game’s cap and overflow behavior. Cash supply, upgrades completed, wallet, and unfunded demand are recorded separately.</li>
{notes}</ul><details><summary>Source files and reproduction</summary><p>Run <code>node --import tsx tools/manager-cash-study/run.ts</code> from the repository root.</p><div class="sources">
<a href="../../tools/manager-cash-study/run.ts">Simulator</a><a href="../../tools/manager-cash-study/events.json">Production reward snapshot</a><a href="https://get-them-out-api-production.up.railway.app/admin">Production calendar</a><a href="../../src/game/data/managers.json">Roster, odds and upgrade prices</a><a href="../../src/game/managers/ManagerEconomy.ts">Card and upgrade rules</a><a href="../../src/game/rewards/RewardPayload.ts">Campaign reward settlement</a><a href="../../src/game/economy/CampaignQuestPayouts.ts">Quest payouts</a><a href="../../tools/manager-cash-study/campaign.ts">City and venue schedule</a><a href="../../tools/manager-cash-study/recurring.ts">Recurring income</a></div></details></section>
<footer class="note">Get Them Out · Campaign economy · Production calendar snapshot, 7 December 2026</footer></main></body></html>'''


if __name__ == "__main__":
    input_path, output_path = map(Path, sys.argv[1:])
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(render(json.loads(input_path.read_text())), encoding="utf-8")
