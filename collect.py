"""시세와 내부자 공시를 모아 site/data.json 을 만듭니다. 신호 계산은 index.html 이 합니다.

- 시세: Yahoo Finance (비공식 자료, 지연될 수 있음)
- 내부자 공시: 미국 증권거래위원회(SEC) Form 4 제출 목록 (매수·매도 구분 없음)
- 받지 못한 자료는 지어내지 않고, 이전 자료를 '이전 자료(stale)'로 표시하거나 비워 둡니다.
"""
import csv
import datetime as dt
import json
import os
import shutil
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

SITE = os.environ.get("SITE_URL", "")   # 이전 자료를 읽을 주소
START = {"SYM": "2022-06-08", "OUST": "2021-03-12"}   # 합병 상장 전 가격은 쓰지 않음
BARS = 480                              # 종목마다 보낼 거래일 수
DIVIDEND_ETF = ["SCHD", "DGRO"]         # 1차·2차 매수 기준을 확인할 ETF
INSIDER_DAYS = 45                       # 최근 며칠의 내부자 공시를 볼지
# SEC 회사 번호. 종목을 추가하면 sec.gov 에서 회사를 찾아 번호를 적음 (실행할 때 종목과 맞는지 확인함)
CIK = {"AAPL": 320193, "MSFT": 789019, "NVDA": 1045810, "AMZN": 1018724, "GOOGL": 1652044, "META": 1326801,
       "TSLA": 1318605, "AVGO": 1730168, "AMD": 2488, "NFLX": 1065280, "COST": 909832, "JPM": 19617,
       "LLY": 59478, "SYM": 1837240, "OUST": 1816581}
LOG = os.path.join("history", "market.csv")
NY = ZoneInfo("America/New_York")
SEOUL = ZoneInfo("Asia/Seoul")
# 시장 폭(200일선 위 비율)을 계산할 대형주 40개
LARGE = ("XOM CVX JNJ PG KO PEP WMT MCD HD LOW JPM BAC WFC AXP GS MRK PFE LLY ABT UNH MMM CAT HON GE BA UNP "
         "IBM MSFT AAPL INTC CSCO TXN DUK SO NEE T VZ DIS NKE F").split()
NOW = int(time.time())


def get(url, agent="Mozilla/5.0", tries=3):
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": agent})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except Exception as e:
            if n == tries - 1 or (isinstance(e, urllib.error.HTTPError) and e.code == 404):
                raise
            time.sleep(2 * (n + 1))


def yahoo(symbol, period="2y", zone=NY):
    """일봉과 현재 정보. 받지 못하면 None. 날짜는 그 시장의 시각(zone)으로 적음"""
    url = (f"https://query2.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}"
           f"?range={period}&interval=1d&events=div")
    try:
        r = json.loads(get(url))["chart"]["result"][0]
        q, bars = r["indicators"]["quote"][0], {}
        for i, s in enumerate(r["timestamp"]):
            row = [q[k][i] for k in ("open", "high", "low", "close", "volume")]
            if None not in row[:4]:
                day = dt.datetime.fromtimestamp(s, zone).date().isoformat()
                bars[day] = [day, *(round(x, 4) for x in row[:4]), int(row[4] or 0)]
        if not bars:
            raise ValueError("빈 자료")
        divs = {dt.datetime.fromtimestamp(d["date"], zone).date().isoformat(): d["amount"]
                for d in r.get("events", {}).get("dividends", {}).values()}
        return {"meta": r["meta"], "bars": [bars[d] for d in sorted(bars)], "divs": divs}
    except Exception as e:
        print(f"[실패] {symbol}: {e!r}")
        return None


def yahoo_bars(symbol, interval, period):
    """1분봉(최근 5일)이나 월봉(상장 뒤 전체). 날짜는 미국 동부 시각. 1분보다 짧은 봉은 제공되지 않음
    1분봉에는 장전·장후도 들어 있고, 그런 봉은 끝에 1을 붙임 (장전·장후 거래량은 자료가 없어 0으로 옴)"""
    r = json.loads(get(f"https://query2.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}"
                       f"?{period}&interval={interval}"))["chart"]["result"][0]
    if r["meta"].get("dataGranularity") != interval:
        raise ValueError(f"{interval} 대신 {r['meta'].get('dataGranularity')} 을 받음")
    q, bars, style = r["indicators"]["quote"][0], {}, "%Y-%m-%d %H:%M" if interval == "1m" else "%Y-%m-%d"
    regular = [p for day in (r["meta"].get("tradingPeriods") or {}).get("regular", [])
               for p in day] if interval == "1m" else []
    for i, s in enumerate(r["timestamp"]):
        row = [q[k][i] for k in ("open", "high", "low", "close", "volume")]
        if None not in row[:4]:
            day = dt.datetime.fromtimestamp(s, NY).strftime(style)
            bars[day] = [day, *(round(x, 4) for x in row[:4]), int(row[4] or 0)]
            if regular and not any(p["start"] <= s <= p["end"] for p in regular):
                bars[day].append(1)
    if not bars:
        raise ValueError("빈 자료")
    return [bars[d] for d in sorted(bars)]


def extended(bars):
    """마지막 1분봉이 장전·장후면 그 가격. 정규장 가격이 마지막이면 None"""
    b = bars[-1]
    if len(b) < 7:
        return None
    return {"price": b[4], "time": b[0], "kind": "pre" if b[0][11:] < "09:30" else "post"}


def drop_unopened(d, today, start):
    """장이 열리기 전에 오늘 날짜의 일봉이 섞여 오면 버림 (장전 가격을 일봉으로 착각하지 않게)"""
    if d and NOW < start:
        d["bars"] = [b for b in d["bars"] if b[0] < today]
    return d


def write_extra(name):
    """1분봉은 매번, 월봉은 하루 한 번 받음. 받지 못하면 이전에 올린 파일을 그대로 씀. 장전·장후 가격을 돌려줌"""
    ext, today = None, dt.datetime.fromtimestamp(NOW, NY).date().isoformat()
    for kind, interval, period in (("1m", "1m", "range=5d&includePrePost=true"), ("1mo", "1mo", f"period1=0&period2={NOW}")):
        if kind == "1mo" and name in START:     # 합병 전 가격은 쓰지 않으므로 일봉만으로 월봉을 만듦
            write(f"site/hist/{name}.1mo.json", {"day": today, "stale": False, "bars": []})
            continue
        path, old = f"hist/{name}.{kind}.json", None
        try:
            if kind == "1mo":
                try:
                    old = json.loads(get(f"{SITE}/{path}?t={NOW}")) if SITE else None
                except Exception:
                    old = None
            if not (old and old.get("day") == today and not old.get("stale")):
                old = {"day": today, "stale": False, "bars": yahoo_bars(name, interval, period)}
        except Exception as e:
            print(f"[실패] {name} {kind}: {e!r}")
            try:
                old = {**(old or json.loads(get(f"{SITE}/{path}?t={NOW}"))), "stale": True}
            except Exception:
                old = None
        if old:
            write(f"site/{path}", old)
            if kind == "1m" and not old["stale"]:
                ext = extended(old["bars"])
    return ext


def previous():
    if not SITE:
        return {}
    try:
        return json.loads(get(f"{SITE}/data.json?t={NOW}"))
    except Exception as e:
        print(f"이전 자료 없음: {e!r}")
        return {}


def write(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, separators=(",", ":"))


def write_history(name, d):
    """종목별 최대 10년 일봉. 이번에 받지 못하면 이전에 올린 파일을 그대로 씀"""
    try:
        if d:
            value = {"time": d["meta"]["regularMarketTime"], "stale": False,
                     "bars": [b for b in d["bars"] if b[0] >= START.get(name, "")]}
        else:
            value = {**json.loads(get(f"{SITE}/hist/{name}.json?t={NOW}")), "stale": True}
        write(f"site/hist/{name}.json", value)
    except Exception as e:
        print(f"[실패] {name} 과거 자료: {e!r}")


def yield_now(d):
    """최근 4번 배당 기준 배당률(%)과 최근 5년 중 위치(높을수록 쌈)"""
    paid, last_paid, out = [], None, []
    for i, b in enumerate(d["bars"]):
        if b[0] in d["divs"]:
            paid.append(d["divs"][b[0]])
            last_paid = i
        out.append(sum(paid[-4:]) / b[4] * 100 if len(paid) >= 4 else None)
    if last_paid is None or len(out) - 1 - last_paid > 80 or out[-1] is None:
        return None
    w = [x for x in out[-1260:] if x is not None]
    if len(w) < 1000:
        return None
    return {"yield": round(out[-1], 3), "rank": round(sum(x < out[-1] for x in w) / len(w) * 100, 1)}


def dividend_facts(d):
    """배당 화면에 쓸 숫자. 1년치 배당은 달력 연도가 아니라 '마지막 지급에서 거슬러 350일'로 묶음
    (배당락일이 연말을 넘나들어 한 해에 3번이나 5번 잡히는 것을 막음)"""
    day = dt.date.fromisoformat
    bars, paid = d["bars"], sorted(d["divs"].items())
    if len(paid) < 3:
        return None
    first, last = day(paid[0][0]), day(paid[-1][0])
    gap = statistics.median((day(b[0]) - day(a[0])).days for a, b in zip(paid[-13:], paid[-13:][1:]))

    def year(end):
        """end 까지의 1년치 지급. 자료가 1년이 안 되면 None"""
        if (end - first).days < 350 - gap * 1.3:
            return None
        return [x for x in paid if 0 <= (end - day(x[0])).days < 350]

    sums, end = [], last
    while (got := year(end)):
        sums.append(round(sum(a for _, a in got), 4))
        before = [day(x[0]) for x in paid if day(x[0]) < day(got[0][0])]
        if not before:
            break
        end = before[-1]
    if not sums:
        return None
    # 날마다의 배당률 → 최근 5년 중 지금 위치 (높을수록 평소보다 배당률이 높음)
    at = {k: (sum(a for _, a in w) if (w := year(day(k))) else None) for k, _ in paid}
    now, rates = None, []
    for b in bars:
        now = at.get(b[0], now)
        rates.append(now / b[4] * 100 if now else None)
    price, w = bars[-1][4], [x for x in rates[-1260:] if x]
    rate = sums[0] / price * 100
    # 배당을 다시 투자한 수익과 가장 크게 떨어진 폭 (최대 5년)
    part = bars[-1261:]
    total, top, dd = 1.0, 1.0, 0.0
    for a, b in zip(part, part[1:]):
        total *= (b[4] + d["divs"].get(b[0], 0)) / a[4]
        top = max(top, total)
        dd = min(dd, total / top - 1)
    years = (day(part[-1][0]) - day(part[0][0])).days / 365.25
    return {"day": bars[-1][0], "price": price, "yield": round(rate, 2),
            "rank": round(sum(x < rate for x in w) / len(w) * 100) if len(w) >= 750 else None,
            "high": round((price / max(b[2] for b in bars[-252:]) - 1) * 100, 1),
            "sums": sums, "paid": [[k, round(a, 4)] for k, a in year(last)], "gap": gap, "years": round(years, 1),
            "total": round((total ** (1 / years) - 1) * 100, 1) if years >= 1 else None, "dd": round(dd * 100, 1)}


def dividends(done):
    """배당 후보 목록 (미국, 국내). 시장마다 하루 한 번만 받고, 못 받은 종목은 이전 자료를 '이전 자료(stale)'로 남김"""
    with open("dividends.txt", encoding="utf-8") as f:
        rows = [x.split(None, 2) for x in f if x.strip() and not x.startswith("#")]
    kinds, names = {r[0]: r[1] for r in rows}, {r[0]: r[2].strip() for r in rows if len(r) > 2}
    now = dt.datetime.fromtimestamp(NOW, SEOUL)     # 국내장은 오후 4시가 지나야 그날 자료를 씀 (장중 가격 제외)
    korea = (now.date() - dt.timedelta(days=now.hour < 16)).isoformat()
    try:
        old = json.loads(get(f"{SITE}/dividends.json?t={NOW}")) if SITE else {}
    except Exception:
        old = {}
    items = old.get("items", {})
    until = {t: korea if t.endswith(".KS") else done for t in kinds}

    def fresh(t):
        got = old.get("korea") if t.endswith(".KS") else old.get("day")
        return got == until[t] and t in items and not items[t].get("stale")
    need = [t for t in kinds if not fresh(t)]

    def one(t):
        local = t.endswith(".KS")
        d = yahoo(t, "10y", SEOUL if local else NY)
        try:
            if d and d["meta"].get("currency") != ("KRW" if local else "USD"):
                raise ValueError(f"통화가 다름: {d['meta'].get('currency')}")
            if d:
                d["bars"] = [b for b in d["bars"] if b[0] <= until[t]]
                d["divs"] = {k: a for k, a in d["divs"].items() if k <= until[t]}
                x = dividend_facts(d)
                if x:
                    return {"name": names.get(t) or d["meta"].get("longName") or d["meta"].get("shortName") or t,
                            "cur": "KRW" if local else "USD", "stale": False, **x}
        except Exception as e:
            print(f"[실패] {t} 배당: {e!r}")
        return {**items[t], "stale": True} if t in items else None

    with ThreadPoolExecutor(5) as pool:
        new = dict(zip(need, pool.map(one, need)))
    out = {t: {**x, "kind": k} for t, k in kinds.items() if (x := new[t] if t in new else items.get(t))}
    print(f"배당 {len(out)}/{len(kinds)}, 새로 받음 {len(need)}")
    return {"day": done, "korea": korea, "items": out}


def breadth(day):
    """day 종가 기준으로 200일 평균 위에 있는 대형주 비율"""
    with ThreadPoolExecutor(6) as pool:
        got = [d for d in pool.map(yahoo, LARGE) if d]
    above = []
    for d in got:
        c = [b[4] for b in d["bars"] if b[0] <= day][-200:]
        if len(c) == 200:
            above.append(c[-1] > sum(c) / 200)
    if len(above) < 30:
        return None
    return {"value": round(sum(above) / len(above) * 100, 1), "count": len(above), "date": day}


def insider(ticker, cik, old):
    """내부자 지분 변동 공시(Form 4)가 제출된 날짜와 건수. 매수·매도 구분은 이 목록에 없음"""
    try:
        time.sleep(0.5)     # 동시 3개 → 초당 6회 이하 (SEC 제한은 초당 10회)
        r = json.loads(get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json", agent="stock-dashboard/1.0"))
        if ticker not in r["tickers"]:
            raise ValueError(f"회사 번호 {cik} 가 {ticker} 와 다름: {r['tickers']}")
        since = (dt.date.today() - dt.timedelta(days=INSIDER_DAYS)).isoformat()
        x, days = r["filings"]["recent"], {}
        for form, acc, doc, day in zip(x["form"], x["accessionNumber"], x["primaryDocument"], x["filingDate"]):
            if form == "4" and day >= since:
                url = f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc.replace('-', '')}/{doc}"
                days.setdefault(day, {"date": day, "count": 0, "url": url})["count"] += 1
        return {"ok": True, "checkedAt": NOW, "filings": list(days.values())}
    except Exception as e:
        print(f"[실패] {ticker} 내부자 공시: {e!r}")
        return {**(old or {"filings": [], "checkedAt": None}), "ok": False}


def all_insiders(companies, old):
    known = [t for t in companies if t in CIK]
    with ThreadPoolExecutor(3) as pool:
        got = dict(zip(known, pool.map(lambda t: insider(t, CIK[t], old.get(t)), known)))
    return got      # 회사 번호가 없는 종목은 화면에 "데이터 없음"으로 표시됨


def save_log(row):
    """하루에 한 줄씩 시장 상태를 남김 (나중에 분석할 때 사용)"""
    rows = []
    if os.path.exists(LOG):
        with open(LOG, encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
    if any(r["date"] == row["date"] for r in rows):
        return
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(row))
        w.writeheader()
        w.writerows([*rows, row])


def main():
    with open("tickers.txt", encoding="utf-8") as f:
        tickers = [x.strip().upper() for x in f if x.strip() and not x.startswith("#")]
    old = previous()
    with ThreadPoolExecutor(5) as pool:
        got = dict(zip(tickers, pool.map(lambda t: yahoo(t, "10y"), tickers)))
    if not any(got.values()):
        raise SystemExit("시세를 하나도 받지 못했습니다. 화면에는 이전 자료가 그대로 남습니다.")

    ref = next(d for d in [got.get("SPY"), *got.values()] if d)
    periods = ref["meta"]["currentTradingPeriod"]
    period, today = periods["regular"], dt.datetime.fromtimestamp(NOW, NY).date().isoformat()
    for d in got.values():
        drop_unopened(d, today, period["start"])

    out, companies = {}, []
    for t in tickers:
        d = got[t]
        if d:
            m = d["meta"]
            out[t] = {"name": m.get("shortName") or t, "type": m.get("instrumentType"),
                      "time": m["regularMarketTime"], "stale": False, "bars": d["bars"][-BARS:]}
        elif t in old.get("tickers", {}):
            out[t] = {**old["tickers"][t], "stale": True}
        else:
            out[t] = None
        if out[t] and out[t]["type"] == "EQUITY":
            companies.append(t)

    is_open = period["start"] <= NOW < period["end"]
    done = [b[0] for b in ref["bars"] if b[0] < today or NOW >= period["end"]][-1]    # 마감된 마지막 거래일

    vix = yahoo("^VIX", "1mo")
    fx = yahoo("KRW=X", "10y")
    wide = old.get("breadth")
    if not wide or wide["date"] != done:
        wide = breadth(done) or wide
    etf = {t: (yield_now(got[t]) if got.get(t) else None) for t in DIVIDEND_ETF}
    data = {"generatedAt": NOW, "market": {"open": is_open, "start": period["start"], "end": period["end"],
                                           "preStart": periods["pre"]["start"], "postEnd": periods["post"]["end"],
                                           "lastDone": done},
            "tickers": out, "breadth": wide, "etf": etf,
            "vix": {"value": round(vix["bars"][-1][4], 2), "time": vix["meta"]["regularMarketTime"]} if vix else None,
            "fx": {"value": fx["bars"][-1][4], "time": fx["meta"]["regularMarketTime"]} if fx else old.get("fx"),
            "insider": all_insiders(companies, old.get("insider", {}))}

    shutil.rmtree("site", ignore_errors=True)
    os.makedirs("site")
    shutil.copy("index.html", "site/index.html")
    for folder in ("beta", "vendor", "backup"):
        if os.path.isdir(folder):
            shutil.copytree(folder, f"site/{folder}")
    for name, d in [*got.items(), ("KRW", fx)]:
        write_history(name, d)
    with ThreadPoolExecutor(5) as pool:
        for t, ext in zip(tickers, pool.map(write_extra, tickers)):
            if out[t]:
                out[t]["ext"] = ext
    try:
        write("site/dividends.json", dividends(done))
    except Exception as e:      # 배당 자료 때문에 시세 화면까지 멈추지 않게 함
        print(f"[실패] 배당 목록: {e!r}")
    write("site/data.json", data)
    write("site/status.json", {"generatedAt": NOW})

    if not is_open and vix and wide and wide["date"] == done and vix["bars"][-1][0] == done:
        save_log({"date": done, "vix": data["vix"]["value"], "breadth": wide["value"],
                  **{f"{t}_{k}": (etf[t] or {}).get(k, "") for t in DIVIDEND_ETF for k in ("yield", "rank")}})

    filings = sum(f["count"] for x in data["insider"].values() for f in x["filings"])
    print(f"시세 {sum(1 for d in got.values() if d)}/{len(tickers)}, 마감일 {done}, 장중 {is_open}, "
          f"VIX {data['vix']}, 시장 폭 {wide}, 배당 {etf}, 내부자 공시 {filings}건")


if __name__ == "__main__":
    main()
