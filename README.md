# 미국 주식 신호판

화면: https://chansook9.github.io/stock-dashboard/

신호는 참고용이며 투자 권유가 아닙니다.

| 바꾸고 싶은 것 | 고칠 파일 |
|---|---|
| 신호 기준 숫자, 화면 | `index.html` (맨 위 `설정`) |
| 종목 | `tickers.txt` (내부자 공시도 보려면 `collect.py` 의 `CIK` 에 회사 번호 추가) |
| 예측 장부 | `ledger.cjs` 가 마감 뒤 예측을 `history/forecast.csv` 에 저장하고 20거래일 뒤 채점 |
| 모의투자 | `beta/contest.js` 계산, `beta/mock.js` 화면. 실제 주문 기능 없음 |
| 비서 화면 | `beta/facts.js` 계산, `beta/desk.js` 화면. 개인 금액은 브라우저에만 저장 |
| 시험판 화면 | `beta/` (차트 `chart.js`, 지표 계산 `calc.js`, 직접 그리기 `draw.js`와 `draw-core.js`, 확률과 검증 `prob.js`와 `forecast.js`, 나머지 `app.js`) |
| 이전 화면 백업 | `backup/` |
| 수집 시간 | `.github/workflows/update.yml` |

이 저장소는 누구나 볼 수 있습니다. 보유 수량, 매수가, 계좌번호, 비밀번호, API 키를 넣지 마세요.

차트: KLineChart 10.1.1 (Apache-2.0, `vendor/klinecharts-LICENSE.txt`)
