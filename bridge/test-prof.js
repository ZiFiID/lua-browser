'use strict';
const T = require('./test-lib');

(async () => {
  const before = await T.profileKeys({ fb: T.FB });
  const uid = 4000000 + Math.floor(Math.random() * 99999);
  const A = await T.open(uid, T.rnd());
  const B = await T.open(uid + 1, T.rnd());
  T.check('two separate sessions', A.sid !== B.sid);
  await T.send(A, { t: 'nav', u: 'https://httpbin.org/cookies/set?userA=secretA' });
  await T.send(B, { t: 'nav', u: 'https://example.com/' });
  await T.keep([A, B], 72000);
  const hA = JSON.stringify((await T.hist(A)).map((x) => x.u));
  const hB = JSON.stringify((await T.hist(B)).map((x) => x.u));
  T.check('live hist A has httpbin', hA.includes('httpbin.org'), hA);
  T.check('live hist B has example.com', hB.includes('example.com'), hB);
  T.check('live hist differ', hA !== hB && !hA.includes('example.com') && !hB.includes('httpbin'));
  const P = await T.freshProfiles(A, before);
  const count = (w) => P.filter((p) => JSON.stringify([p.data.h, p.data.t]).includes(w)).length;
  T.check('exactly one new profile per test user', count('httpbin.org') === 1 && count('example.com') === 1, P.length + ' new profiles');
  const pa = P.find((p) => JSON.stringify([p.data.h, p.data.t]).includes('httpbin.org'));
  const pb = P.find((p) => JSON.stringify([p.data.h, p.data.t]).includes('example.com'));
  T.check('profiles identified and distinct', !!pa && !!pb && pa.k !== pb.k);
  if (pa && pb) {
    const has = (p) => (p.data.c || []).some((c) => c.name === 'userA' && c.value === 'secretA');
    T.check('raw blob A hides secretA', !pa.raw.includes('secretA') && !Buffer.from(pa.raw, 'base64').includes('secretA'));
    T.check('cookie userA in profile A', has(pa));
    T.check('cookie userA not in profile B', !(pb.data.c || []).some((c) => c.name === 'userA'));
    T.check('profile A has no example.com', !JSON.stringify([pa.data.h, pa.data.t]).includes('example.com'));
    T.check('profile B has no httpbin', !JSON.stringify([pb.data.h, pb.data.t]).includes('httpbin'));
  }
  T.done();
})().catch((e) => {
  console.log('ERR', e.message);
  process.exit(1);
});
