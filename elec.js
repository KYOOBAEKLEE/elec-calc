// 주택용 전기요금 계산 — 기준: 한국전력 전기요금표(주택용 저압·고압, 2023-11-09 시행, 2026-12-07 한전 사이버지점에서 확인)
// 기후환경요금 9원/kWh·연료비조정단가 +5원/kWh(2026년 4분기, 한전 2026-09-21 발표 동결)
// 전력산업기반기금 = 전기요금의 1천분의 27(전기사업법 시행령 제36조, 2024-06-04 개정)
var TARIFF = {  // [구간 상한 kWh, 기본요금 원, 전력량요금 원/kWh]
  low:  { summer: [[300, 910, 120.0], [450, 1600, 214.6], [Infinity, 7300, 307.3]],
          other:  [[200, 910, 120.0], [400, 1600, 214.6], [Infinity, 7300, 307.3]], superRate: 736.2 },
  high: { summer: [[300, 730, 105.0], [450, 1260, 174.0], [Infinity, 6060, 242.3]],
          other:  [[200, 730, 105.0], [400, 1260, 174.0], [Infinity, 6060, 242.3]], superRate: 593.3 }
};
var CLIMATE = 9, FUEL = 5, FUND = 0.027;
// 하계 7~8월, 동계 12~2월(슈퍼유저 요금만 다름), 나머지 기타계절
function season(month) { return month === 7 || month === 8 ? 'summer' : (month === 12 || month <= 2 ? 'winter' : 'other'); }
// shortcut: 검침 기간이 계절 경계(6/30·8/31 등)에 걸치면 한전은 일할 계산하지만 여기서는 한 계절로 계산. 복지·대가족 할인 미반영
function elecBill(kwh, month, voltage, fundRate) {
  var t = TARIFF[voltage || 'low'], s = season(month), steps = s === 'summer' ? t.summer : t.other;
  var r = { season: s, kwh: kwh }, prev = 0, energy = 0;
  for (var i = 0; i < steps.length; i++) {
    var top = steps[i][0], use = Math.max(0, Math.min(kwh, top) - prev);
    energy += use * steps[i][2];
    if (kwh <= top) { r.tier = i + 1; r.basic = steps[i][1]; break; }
    prev = top;
  }
  if (s !== 'other' && kwh > 1000) energy += (kwh - 1000) * (t.superRate - steps[2][2]);  // 슈퍼유저: 1,000kWh 초과분
  r.energy = Math.floor(energy + 1e-9);
  r.climate = Math.floor(kwh * CLIMATE);
  r.fuel = Math.floor(kwh * FUEL);
  r.sub = r.basic + r.energy + r.climate + r.fuel;                    // 전기요금계
  r.vat = Math.round(r.sub * 0.1);                                    // 부가세: 원 미만 반올림
  r.fund = Math.floor(r.sub * (fundRate === undefined ? FUND : fundRate) / 10) * 10;  // 기반기금: 10원 미만 절사
  r.total = Math.floor((r.sub + r.vat + r.fund) / 10) * 10;           // 청구금액: 10원 미만 절사
  return r;
}
// 목표 요금 → 쓸 수 있는 최대 사용량(정수 kWh)
function maxKwh(budget, month, voltage) { var k = 0; while (k < 5000 && elecBill(k + 1, month, voltage).total <= budget) k++; return k; }

// 검증: node elec.js [table.json] — 표 파일이 있으면 한전 사용량별 요금표(1~1000kWh, 저압·고압, 기타·하계, 4,000행)와 전부 대조
if (typeof require !== 'undefined' && require.main === module) {
  var a = require('assert'), fs = require('fs'), f = process.argv[2];
  if (f && fs.existsSync(f)) {
    var tb = JSON.parse(fs.readFileSync(f, 'utf8')), n = 0;
    ['low', 'high'].forEach(function (v) {
      tb[v].forEach(function (row) {
        [[0, 1], [9, 7]].forEach(function (p) {  // [열 시작, 월] 기타계절은 1월... 동계 슈퍼유저는 1000 이하라 영향 없음
          var x = row.slice(p[0], p[0] + 9), r = elecBill(x[0], p[1], v, 0.037);  // 한전 엑셀은 2023년 기금 3.7% 기준
          a.deepStrictEqual([r.basic, r.energy, r.climate, r.fuel, r.sub, r.vat, r.fund, r.total], x.slice(1), v + ' ' + p[1] + '월 ' + x[0] + 'kWh');
          n++;
        });
      });
    });
    console.log('한전 요금표 대조 ' + n + '행 일치');
  }
  // 현재 기금 2.7% 손계산 예시
  var r = elecBill(350, 11, 'low');  // 기타계절 350kWh: 200×120 + 150×214.6 = 56,190
  a.deepStrictEqual([r.tier, r.basic, r.energy, r.climate, r.fuel, r.sub, r.vat, r.fund, r.total], [2, 1600, 56190, 3150, 1750, 62690, 6269, 1690, 70640]);
  r = elecBill(450, 8, 'low');       // 하계 450kWh: 300×120 + 150×214.6 = 68,190
  a.deepStrictEqual([r.tier, r.sub, r.total], [2, 1600 + 68190 + 4050 + 2250, Math.floor((76090 + 7609 + 2050) / 10) * 10]);
  a.strictEqual(elecBill(451, 8, 'low').tier, 3);
  a.strictEqual(elecBill(1100, 1, 'low').energy, Math.floor(200 * 120 + 200 * 214.6 + 600 * 307.3 + 100 * 736.2));  // 동계 슈퍼유저
  a.strictEqual(elecBill(1100, 4, 'low').energy, Math.floor(200 * 120 + 200 * 214.6 + 700 * 307.3));              // 봄은 슈퍼유저 없음
  a.strictEqual(elecBill(0, 4, 'low').total, 1020);  // 사용량 0이어도 기본요금 910 + 부가세 91 + 기금 20 = 1,021 → 1,020
  a.strictEqual(maxKwh(elecBill(300, 5, 'low').total, 5, 'low'), 300);
  // 페이지 본문 예시 2~4
  a.strictEqual(elecBill(200, 5, 'low').total, 31220);
  a.strictEqual(elecBill(450, 8, 'low').total, 85740);
  a.strictEqual(elecBill(398, 11, 'low').total - elecBill(350, 11, 'low').total, 12360);  // 200W×8h×30일 = 48kWh
  console.log('ok 전기요금 검증 통과');
}
