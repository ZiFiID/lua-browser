'use strict';
const T = require('./test-lib');

(async () => {
  const S = await T.open(4200000 + Math.floor(Math.random() * 99999), T.rnd());
  const move = { t: 'm', a: 'move', x: 0.4, y: 0.4 };
  const wheel = { t: 'w', x: 0.5, y: 0.5, dx: 0, dy: 40 };
  const jobs = [];
  const start = Date.now();
  let acc = 0;
  while (Date.now() - start < 40000) {
    acc += 3.6;
    const e = [];
    while (acc >= 1) {
      e.push(e.length % 2 ? wheel : move);
      acc -= 1;
    }
    jobs.push(T.post('/api/input', { e }, { 'x-t': S.token }));
    await T.sleep(100);
  }
  const res = await Promise.all(jobs);
  await T.sleep(4000);
  const m = await T.meta(S);
  T.check('no http rejects', res.every((r) => r.s === 200), res.filter((r) => r.s !== 200).length);
  T.check('bridge dropped nothing at legit rate', !!m && m.dr === 0 && !m.blk, m && 'ok ' + m.ok + ' dropped ' + m.dr);
  T.done();
})().catch((e) => {
  console.log('ERR', e.message);
  process.exit(1);
});
