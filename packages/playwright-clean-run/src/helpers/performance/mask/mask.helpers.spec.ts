import {
  describe,
  expect,
  it,
} from 'vitest';
import {
  maskMessage,
  maskOrigin,
  maskUrl,
} from '.';

/**
 * Name, input, masked input, and what of the input must not be left
 */
type Case = [string, string, string, string[]];

const appOrigins = ['https://app.test'];
const uuid = '0b8f4c1e-93d2-4f5a-8c77-1d2e3f4a5b6c';
const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.c2lnbmF0dXJl';
const opaque = 'Zk3Qp9Xw7Lm2Rt5Vb8Nc';

const urls: Case[] = [
  ['userinfo', 'https://ann:hunter2@api.test:8443/a', 'https://api.test:8443/a', ['ann', 'hunter2']],
  ['query', 'https://api.test/a?code=xyz', 'https://api.test/a', ['xyz']],
  ['hash', 'https://api.test/a#xyz', 'https://api.test/a', ['xyz']],
  ['app origin', 'https://app.test/cart?x=1', '/cart', ['x=1']],
  ['double slash after the app origin', `https://app.test//${opaque}`, '/:id', [opaque]],
  ['digits', 'https://app.test/items/2', '/items/:id', ['2']],
  ['UUID in a segment', `https://app.test/f-${uuid}.png`, '/:id', ['0b8f4c1e']],
  ['hexadecimal digits', 'https://app.test/app.3f2a1b9c.js', '/:id', ['3f2a1b9c']],
  ['long run', `https://app.test/reset/${opaque}/done`, '/reset/:id/done', [opaque]],
  ['JWT', `https://app.test/s/${jwt}`, '/s/:id', ['eyJ', 'c2ln']],
  ['encoded email', 'https://app.test/u/ann%40mail.test', '/u/:id', ['ann']],
  ['secret key in a segment', 'https://app.test/a;token=xyz/b', '/:id/b', ['xyz']],
  ['segment that cannot be decoded', 'https://app.test/a%E0%A4/b', '/:id/b', ['%E0']],
  ['websocket', 'wss://api.test/live?ticket=xyz', 'wss://api.test/live', ['xyz']],
  ['data URL', 'data:text/plain,xyz', 'data:', ['xyz']],
  ['blob URL', `blob:https://app.test/${uuid}`, 'blob:', ['0b8f4c1e']],
  ['file URL', 'file:///home/ann/a.html', 'file:', ['ann']],
  ['protocol-relative URL', '//cdn.test/a?sig=xyz', '//cdn.test/a', ['xyz']],
  ['protocol-relative URL of the app', '//app.test/a?sig=xyz', '/a', ['xyz']],
  ['no URL', 'hunter2', '[url]', ['hunter2']],
];

const origins: Case[] = [
  ['userinfo, port, path, query and hash', 'https://ann:hunter2@ads.test:8443/p?code=x#y', 'https://ads.test:8443', ['ann', 'hunter2', 'code', '#y']],
  ['default port and upper case', 'https://ADS.test:443/', 'https://ads.test', ['443']],
  ['hexadecimal digits', 'https://3f2a1b9c4d.cdn.test/x', 'https://:id.cdn.test', ['3f2a1b9c4d']],
  ['digits', 'https://48213.shop.test', 'https://:id.shop.test', ['48213']],
  ['only an id with a port', 'https://deadbeef12:3000', 'https://:id:3000', ['deadbeef12']],
  ['UUID', `https://${uuid}.cdn.test`, 'https://:id.cdn.test', ['0b8f4c1e', '1d2e3f4a5b6c']],
  ['several ids', 'https://a.48213.deadbeef12.test', 'https://a.:id.:id.test', ['48213', 'deadbeef12']],
  ['id that is masked already, in userinfo', 'https://ann.:id:hunter2@ads.test', 'https://ads.test', ['ann', 'hunter2']],
  ['IPv4', 'http://127.0.0.1:5173/a', 'http://127.0.0.1:5173', ['/a']],
  ['IPv6', 'http://[::1]:3000/', 'http://[::1]:3000', []],
  ['long IPv6', 'http://[2001:db8:12345678::1]/', '[url]', ['12345678']],
  ['IPv6 with long groups', 'http://[2001:db8:1234:5678::1]/', 'http://[2001:db8:1234:5678::1]', []],
  ['websocket', 'wss://live.test/a?ticket=xyz', 'wss://live.test', ['xyz']],
  ['data URL', 'data:text/plain,xyz', 'data:', ['xyz']],
  ['blob URL', `blob:https://ads.test/${uuid}`, 'blob:', ['0b8f4c1e']],
  ['no URL', 'hunter2', '[url]', ['hunter2']],
  ['nothing', '', '[url]', []],
  ['invalid port', 'https://ads.test:hunter2', '[url]', ['hunter2']],
];

const messages: Case[] = [
  ['absolute URL', `GET https://api.test/u/${opaque}?code=xyz failed`, 'GET https://api.test/u/:id failed', [opaque, 'xyz']],
  ['userinfo in a URL', 'at https://ann:hunter2@api.test/a.', 'at https://api.test/a.', ['hunter2']],
  ['URL in quotes and brackets', 'fetch("https://app.test/a?code=xyz"), (https://api.test/b#xyz).', 'fetch("/a"), (https://api.test/b).', ['xyz']],
  ['URL with an escaped ampersand', String.raw`{"next":"https://api.test/a?b=1\u0026code=xyz"}`, '{"next":"https://api.test/a"}', ['xyz']],
  ['URL after an equals sign', 'url=https://api.test/a?code=xyz', 'url=https://api.test/a', ['xyz']],
  ['port of a URL', 'http://localhost:3000/a', 'http://localhost:3000/a', []],
  ['secret word in a host', 'http://tokens.test:8080/a', 'http://tokens.test:8080/a', []],
  ['data URL', 'image data:image/png;base64,xyz+/= broke', 'image data: broke', ['xyz']],
  ['relative URLs', 'GET /items/42?code=xyz ./a#xyz ../b?code=xyz', 'GET /items/:id ./a ../b', ['42', 'xyz']],
  ['query of a path without a leading slash', 'GET api/login?code=xyz path=/login?code=xyz', 'GET api/login path=/login', ['xyz']],
  ['quote in a query', 'GET https://api.test/s?name=O\'Brien&code=xyz failed', 'GET https://api.test/s failed', ['Brien', 'xyz']],
  ['quote in the last value of a query', 'GET https://api.test/s?name=O\'xyz failed', 'GET https://api.test/s failed', ['xyz']],
  ['space in a query', 'GET https://api.test/s?q=hello world&code=xyz failed', 'GET https://api.test/s failed', ['world', 'xyz']],
  ['space in a query without a key', 'GET https://api.test/s?hello world&xyz failed', 'GET https://api.test/s failed', ['world', 'xyz']],
  ['space before an escaped ampersand', String.raw`{"next":"https://api.test/a?b=c d\u0026code=xyz"}`, '{"next":"https://api.test/a"}', ['xyz']],
  ['JSON in a query', 'GET https://api.test/s?filter={"a":1}&code=xyz failed', 'GET https://api.test/s failed', ['xyz']],
  ['JSON at the end of a query', 'GET https://api.test/s?filter={"a":["dear","xyz"]} failed', 'GET https://api.test/s failed', ['dear', 'xyz']],
  ['JSON in the query of a quoted URL', 'fetch("https://api.test/s?filter={"a":["dear","xyz"]}") failed', 'fetch("https://api.test/s") failed', ['dear', 'xyz']],
  ['double quotes in a query', 'GET https://api.test/s?a="x"&sig=xyz failed', 'GET https://api.test/s failed', ['xyz']],
  ['quoted last value of a query', 'GET https://api.test/s?a=1&sig="xyz" failed', 'GET https://api.test/s" failed', ['xyz']],
  ['angle brackets in a query', 'GET https://api.test/s?a=<x>&sig=xyz failed', 'GET https://api.test/s failed', ['xyz']],
  ['backtick in a query', 'GET https://api.test/s?a=`x`&sig=xyz failed', 'GET https://api.test/s failed', ['xyz']],
  ['quote in the query of a quoted URL', 'fetch(\'https://api.test/s?name=O\'xyz\') failed', 'fetch(\'https://api.test/s\') failed', ['xyz']],
  ['quote in the query of a relative URL', 'GET /s?name=O\'Brien&code=xyz failed', 'GET /s failed', ['Brien', 'xyz']],
  ['quote in the query of a path', 'GET api/s?name=O\'Brien&code=xyz, failed', 'GET api/s, failed', ['Brien', 'xyz']],
  ['quotes in a path and its query', 'GET https://api.test/O\'Brien?name=O\'Neil&code=xyz failed', 'GET https://api.test/O\'Brien failed', ['Neil', 'xyz']],
  ['field after a quoted URL', '{"url":"https://api.test/a?code=xyz","error":"boom"}', '{"url":"https://api.test/a","error":"boom"}', ['xyz']],
  ['secrets after a query', 'at https://api.test/a?b=1, password="R&D dear xyz"', 'at https://api.test/a, password=[masked]', ['dear', 'xyz']],
  ['credentials after a query', '{"message":"at https://api.test/a?b=1","sent":"Bearer xyz"}', '{"message":"at https://api.test/a', ['xyz']],
  ['quote in a password', 'GET https://user:pa\'xyz@api.test/ failed', 'GET https://api.test/ failed', ['user', 'pa\'', 'xyz']],
  ['space in a password', 'GET https://user:pa xyz@api.test/ failed', 'GET https://api.test/ failed', ['user', 'xyz']],
  ['quote in a user name', 'GET //dear"xyz@api.test/ failed', 'GET //api.test/ failed', ['dear', 'xyz']],
  ['digits and a space in a password', 'GET https://user:12ab xyz@api.test/ failed', 'GET https://api.test/ failed', ['user', '12ab', 'xyz']],
  ['port before an @', 'Request to http://localhost:3000 failed: Cannot find module @angular/core', 'Request to http://localhost:3000/ failed: Cannot find module @angular/core', []],
  ['port and a colon before an @', 'http://localhost:3000: Cannot find module @angular/core', 'http://localhost:3000/: Cannot find module @angular/core', []],
  ['port of a quoted URL before an @', 'fetch("http://localhost:3000") failed: no module @angular/core', 'fetch("http://localhost:3000/") failed: no module @angular/core', []],
  ['default port before an @', 'https://api.test:443 decorator @Injectable missing', 'https://api.test/ decorator @Injectable missing', []],
  ['colon after a host before an email', 'https://api.test: retry, contact ann@corp.test', 'https://api.test/: retry, contact [email]', ['ann']],
  ['field with an @ after a quoted URL', '{"url":"https://api.test","error":"no module @angular/core"}', '{"url":"https://api.test/","error":"no module @angular/core"}', []],
  ['field with an @ after a port', '{"url":"http://localhost:3000","error":"no module @angular/core"}', '{"url":"http://localhost:3000/","error":"no module @angular/core"}', []],
  ['field with an ampersand after a query', '{"url":"https://api.test/?q=xyz","error":"boom&crash"}', '{"url":"https://api.test/","error":"boom&crash"}', ['xyz']],
  ['field with a parameter after a query', '{"url":"https://api.test/?q=xyz","error":"boom&crash=1"}', '{"url":"https://api.test/","error":"boom&crash=1"}', ['xyz']],
  ['queries in two fields', '{"url":"https://api.test/a?b=1","next":"https://api.test/c?d=dear e&code=xyz"}', '{"url":"https://api.test/a","next":"https://api.test/c"}', ['dear', 'xyz']],
  ['JSON with spaces in a query', 'GET https://api.test/s?filter={"a": "dear b", "c": "d"}&code=xyz failed', 'GET https://api.test/s failed', ['dear', 'xyz']],
  ['ampersand in the text after a query', 'GET https://api.test/s?a=xyz failed with status 500 for R&D', 'GET https://api.test/s failed with status 500 for R&D', ['xyz']],
  ['query without a key after one with a key', 'GET https://api.test/s?a=1 or /b?dear world&xyz failed', 'GET https://api.test/s failed', ['dear', 'world', 'xyz']],
  ['JWT on the first line', `bad ${jwt}!`, 'bad [jwt]!', ['eyJ', 'c2ln']],
  ['JWT on line 2', `bad session\n${jwt}`, 'bad session', ['eyJ']],
  ['Bearer', 'sent Bearer abc.def-g now', 'sent [masked] now', ['abc', 'def']],
  ['Basic', 'sent basic YW5uOnB3 now', 'sent [masked] now', ['YW5u']],
  ['repeated scheme', 'Bearer Bearer xyz', '[masked]', ['xyz']],
  ['key=value', 'accessToken=xyz&b=1', 'accessToken=[masked]&b=1', ['xyz']],
  ['key: value', 'x-api-key: xyz failed', 'x-api-key=[masked] failed', ['xyz']],
  ['key in brackets and single quotes', 'headers[\'x-api-key\'] = \'dear xyz\' failed', 'headers[\'x-api-key=[masked] failed', ['dear', 'xyz']],
  ['key in brackets and double quotes', 'config["password"]: "dear xyz" failed', 'config["password=[masked] failed', ['dear', 'xyz']],
  ['key in brackets and escaped quotes', String.raw`"config[\"password\" ] = \"dear xyz\""`, String.raw`"config[\"password=[masked]"`, ['dear', 'xyz']],
  ['header in brackets', 'headers["Authorization"] = Digest dear, xyz', 'headers["Authorization=[masked]', ['dear', 'xyz']],
  ['value with a comma', 'password=ab,xyz failed', 'password=[masked] failed', ['ab', 'xyz']],
  ['value with a comma and a colon', 'password=ab,cd:xyz failed', 'password=[masked] failed', ['ab', 'cd', 'xyz']],
  ['value with a comma and an equals sign', 'login failed, password: ab,cd=xyz', 'login failed, password=[masked]', ['ab', 'cd', 'xyz']],
  ['value with a semicolon and an equals sign', 'password=a;b=xyz failed', 'password=[masked] failed', ['b=', 'xyz']],
  ['value with an ampersand and a colon', 'password=a&b:xyz failed', 'password=[masked] failed', ['b:', 'xyz']],
  ['value with an authentication scheme', 'token: Digest xyz failed', 'token=[masked] failed', ['xyz']],
  ['quoted JSON', String.raw`{"pinToken":123,"password":"my \"dear xyz","b":1}`, '{"pinToken=[masked],"password=[masked],"b":1}', ['123', 'dear', 'xyz']],
  ['escaped JSON', String.raw`"{\"password\":\"dear xyz\",\"b\":1}"`, String.raw`"{\"password=[masked],\"b\":1}"`, ['dear', 'xyz']],
  ['quoted value with spaces', 'password=\'dear xyz\' failed', 'password=[masked] failed', ['dear', 'xyz']],
  ['object as a value', 'secrets: {a: "dear xyz"}', 'secrets=[masked]', ['dear', 'xyz']],
  ['URL as a value', 'token: https://api.test/xyz failed', 'token=[masked] failed', ['xyz']],
  ['value on the next line', 'password:\nxyz', 'password=[masked]', ['xyz']],
  ['cookie header', 'Set-Cookie: sid=xyz; Path=/; dear', 'Set-Cookie=[masked]', ['xyz', 'dear']],
  ['authorization header', 'Authorization: Digest user="ann", nonce="xyz"', 'Authorization=[masked]', ['ann', 'xyz']],
  ['email', 'no user ann.lee+x@mail.test found', 'no user [email] found', ['ann', 'lee']],
  ['UUID', `no order ${uuid}`, 'no order :id', ['0b8f', '1d2e']],
  ['hexadecimal digits', 'commit 3f2a1b9c', 'commit :id', ['3f2a']],
  ['long run', `got ${opaque}`, 'got :id', [opaque]],
  ['base64 with padding and slashes', 'got image=/9j/QUJD/REVG/R0hJ/SktMTQ==', 'got image=:id', ['9j', 'QUJD', 'SktM']],
  ['base64 with a plus', 'got ab/cd+/ef/gh/ij/kl/mn/op', 'got :id', ['ab', 'op']],
  ['digits', 'order 1234 of 12', 'order :id of 12', ['1234']],
  ['number after a secret name', 'invalid token 123456', 'invalid token=[masked]', ['123456']],
  ['blank first lines and whitespace', '\n \t\n  a \t b  \nc', 'a b', []],
  ['words with a slash', 'and/or', 'and/or', []],
  ['short numbers', 'status 404', 'status 404', []],
];

describe('mask', () => {
  it.each(urls)('should mask a URL: %s', (_name, url, masked, secrets) => {
    const actual = maskUrl(url, appOrigins);

    expect(actual).toBe(masked);
    expect(secrets.filter(secret => actual.includes(secret))).toStrictEqual([]);
    expect(maskUrl(actual, appOrigins)).toBe(masked);
  });

  it.each(origins)('should mask an origin: %s', (_name, url, masked, secrets) => {
    const actual = maskOrigin(url);

    expect(actual).toBe(masked);
    expect(secrets.filter(secret => actual.includes(secret))).toStrictEqual([]);
    expect(maskOrigin(actual)).toBe(masked);
  });

  it.each(messages)('should mask a message: %s', (_name, message, masked, secrets) => {
    const actual = maskMessage(message, appOrigins);

    expect(actual).toBe(masked);
    expect(secrets.filter(secret => actual.includes(secret))).toStrictEqual([]);
    expect(maskMessage(actual, appOrigins)).toBe(masked);
  });

  it('should not tell two items apart, the blind spot of masked ids', () => {
    expect(maskUrl('https://app.test/items/2', appOrigins)).toBe(maskUrl('https://app.test/items/1', appOrigins));
  });

  it('should keep a long message whole', () => {
    const message = 'word '.repeat(1000).trim();

    expect(maskMessage(message, [])).toBe(message);
  });

  it.each([
    'a', 'eyJ', 'token', 'token ', 'token=', 'token:"', 'token=,', 'token"] ', String.raw`token:\"`, 'cookie', 'basic ', 'a@', 'a.', '/', ')', 'https://', 'https://a?b ', 'https://a:', 'https://a:1 ', '"https://a","b":', '/?a=","b":"', '/?a b&c ', '", "', '"/?="', '?a= ', '/?a&', 'https://a/)', ' ', '\n', '?a', '1', '+', '\\', 'ab/',
  ])('should mask a huge message of %j in linear time', part => {
    const start = performance.now();
    maskMessage(part.repeat(Math.ceil(50_000 / part.length)), appOrigins);

    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('should change nothing when masking any mix of these parts again', () => {
    const parts = [
      'token', 'cookie', 'Basic', 'data', 'blob', 'id', 'https://app.test', 'https://api.test/a', 'ftp://b', '//', '/', '..', '?a=', '#', '=', ':', ',', ';', '"', '\'', '\\', ' ', '\n', '[', ']', '{', '(', ')', '+', '12', '12345', 'abcdef12', 'eyJhb.c', opaque, uuid, 'a@b.test', '%', '%40', '-', '.',
    ];
    // A fixed sequence, so a failure can be repeated
    let seed = 1;
    const next = () => {
      seed = (seed * 48_271) % 2_147_483_647;
      return parts[seed % parts.length];
    };

    const changed = Array.from({length: 5000}, () => Array.from({length: 7}, next).join(''))
      .map(message => ({message, once: maskMessage(message, appOrigins)}))
      .map(({message, once}) => ({message, once, twice: maskMessage(once, appOrigins)}))
      .filter(({once, twice}) => once !== twice);

    expect(changed.slice(0, 8)).toStrictEqual([]);
  });

  it('should never throw for an origin and change nothing when masking it again, whatever the parts', () => {
    const parts = ['https:', 'data:', '//', ':', '.', '/', '@', ':id', 'id', 'ads.test', '48213', 'deadbeef12', '127.0.0.1', '[::1]', '%', '?', '#', ' ', 'ä', opaque];
    const urlsOfParts = parts.flatMap(a => parts.flatMap(b => parts.flatMap(c => [`${a}${b}${c}`, `https://${a}${b}${c}`])));

    const changed = urlsOfParts.filter(url => maskOrigin(maskOrigin(url)) !== maskOrigin(url));

    expect(changed).toStrictEqual([]);
  });
});
