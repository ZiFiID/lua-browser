'use strict';
const T = require('./test-lib');
const frame = (S) => T.get(S, 'lb/' + S.sid + '/f');

(async () => {
  const S = await T.open(4300000 + Math.floor(Math.random() * 99999), T.rnd());
  await T.send(S, { t: 'nav', u: 'https://en.wikipedia.org/wiki/Indonesia' });
  await T.sleep(7000);
  const a = await frame(S);
  await T.send(S, { t: 'w', x: 0.5, y: 0.5, dx: 0, dy: 600 });
  await T.sleep(3000);
  const b = await frame(S);
  T.check('wheel scrolls page (new frame differs)', !!a && !!b && b.n > a.n && a.d !== b.d, a && b && a.n + ' -> ' + b.n);
  T.done();
})().catch((e) => {
  console.log('ERR', e.message);
  process.exit(1);
});
