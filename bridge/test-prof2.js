'use strict';
const T = require('./test-lib');
const tabs = async (o) => JSON.stringify((((await T.meta(o)) || {}).tabs || []).map((t) => t.u));

(async () => {
  const before = await T.profileKeys({ fb: T.FB });
  const uid = 4100000 + Math.floor(Math.random() * 99999);
  const pkA = T.rnd();
  const A = await T.open(uid, pkA);
  await T.send(A, { t: 'nav', u: 'https://httpbin.org/cookies/set?userA=secretA' });
  await T.keep([A], 10000);
  console.log('waiting for idle close');
  await T.sleep(90000);
  T.check('session A closed after idle', (await T.meta(A)) === null);
  const saved = await T.freshProfiles(A, before);
  T.check('profile saved on close', saved.length === 1, saved.length);
  const A2 = await T.open(uid, pkA);
  const B = await T.open(uid + 1, T.rnd());
  const C = await T.open(uid, T.rnd(), 'lb-test-wrong-pk');
  await T.keep([A2, B, C], 70000);
  const a = await tabs(A2);
  const b = await tabs(B);
  const c = await tabs(C);
  T.check('A restored tab httpbin', a.includes('httpbin.org'), a);
  T.check('A restored history', (await T.hist(A2)).some((x) => x.u.includes('httpbin.org')));
  T.check('B has no httpbin tab', !b.includes('httpbin'), b);
  T.check('wrong pk same uid gets no httpbin tab', !c.includes('httpbin'), c);
  T.check('wrong pk same uid gets no history', !(await T.hist(C)).some((x) => x.u.includes('httpbin')));
  const now = await T.freshProfiles(A, before);
  const mine = saved[0] && now.find((p) => p.k === saved[0].k);
  T.check('cookie still in A profile after restore and resave', !!mine && mine.raw !== saved[0].raw && mine.data.c.some((x) => x.name === 'userA' && x.value === 'secretA'));
  const others = now.filter((p) => !saved[0] || p.k !== saved[0].k);
  T.check('other profiles exist and lack userA cookie', others.length >= 2 && others.every((p) => !(p.data.c || []).some((x) => x.name === 'userA')), others.length);
  T.done();
})().catch((e) => {
  console.log('ERR', e.message);
  process.exit(1);
});
