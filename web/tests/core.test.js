import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseMbox, parseOwners, parseAddresses, normalizeAddress, analyze, detectOwners, classifyDomain, hostnameMatches } from '../core.js';
const dataset = JSON.parse(await readFile('src/chatcontrol_exposure/data/providers.json'));
const fallback = JSON.parse(await readFile('src/chatcontrol_exposure/data/mx_fallback.json'));
const fixture = async name => new Blob([await readFile(`tests/fixtures/${name}.mbox`)]);
const record = (headers, body = 'Body not retained') => `From sender Tue Nov 24 10:00:00 2026\n${headers}\n\n${body}\n`;
function chunked(text, size) {
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  return { size: bytes.length, stream: () => new ReadableStream({ pull(controller) {
    if (i >= bytes.length) { controller.close(); return; }
    controller.enqueue(bytes.slice(i, i += size));
  } }) };
}
test('mixed mailbox matches CLI oracle, including unknown-only messages', async () => {
  const { messages, warnings } = await parseMbox(await fixture('mixed'));
  const r = analyze(messages, null, dataset, fallback);
  assert.equal(warnings, 0);
  assert.deepEqual([r.messages, r.sent, r.received, r.contacts, r.exposed, r.exposedContacts, r.unknownMessages, r.unknownContacts], [6, 3, 3, 9, 4, 3, 2, 4]);
  assert.deepEqual(r.own, ['alice@example.org']);
  assert.equal(r.topContacts.find(c => c.address === 'bob@gmail.com').messages, 2);
  assert(!JSON.stringify(messages).includes('BODYTOKEN'));
});
test('fixture identities and unresolved ties', async () => {
  for (const name of ['inbox_only', 'sent_only']) {
    assert.deepEqual(detectOwners((await parseMbox(await fixture(name))).messages), ['alice@example.org']);
  }
  assert.deepEqual(detectOwners((await parseMbox(await fixture('tie'))).messages), []);
  assert.deepEqual(detectOwners(Array(3).fill({ from: 'sender@gmail.com', recipients: ['me@proton.me'] })), []);
});
test('streaming handles split UTF-8, CRLF, folds, groups, Bcc, EOF, body header-like lines', async () => {
  const text = record('From: Me <me@proton.me>\nTo: "Döe, Jane" <jane@gmail.com>,\n Friend <friend@tuta.com>\nCc: Friends: jane@gmail.com, other@icloud.com;\nBcc: hidden@yahoo.com\nSubject: SECRET-SUBJECT', 'From: not-a-header@gmail.com\n>From escaped body\nSECRET-BODY').trimEnd().replaceAll('\n', '\r\n');
  for (const size of [1, 2, 3, 5, 7, 65536]) {
    const parsed = await parseMbox(chunked(text, size));
    assert.equal(parsed.messages.length, 1); assert.equal(parsed.warnings, 0);
    assert.deepEqual(parsed.messages[0].recipients, ['jane@gmail.com', 'friend@tuta.com', 'other@icloud.com', 'hidden@yahoo.com']);
    assert(!JSON.stringify(parsed).includes('SECRET'));
  }
});
test('large unbroken body is skipped without becoming header state', async () => {
  const parsed = await parseMbox(chunked(record('From: me@proton.me\nTo: a@gmail.com', 'x'.repeat(3_000_000)) + record('From: a@tuta.com\nTo: me@proton.me'), 65536));
  assert.equal(parsed.messages.length, 2);
  assert(JSON.stringify(parsed).length < 500);
});
test('malformed, empty, Content-Length and oversize header inputs fail with safe codes', async () => {
  for (const [content, code] of [['', 'empty'], ['not an mbox', 'format'], [record('Subject: only'), 'headers'], [record('From: a@gmail.com\nContent-Length: 4'), 'mboxcl'], [record('From: a@gmail.com\nX-Large: ' + 'a'.repeat(300_000)), 'limit']]) {
    await assert.rejects(parseMbox(new Blob([content])), error => error.code === code);
  }
});
test('address parsing supports RFC local punctuation and IDNA without dropping other contacts', () => {
  assert.deepEqual(parseAddresses('accounts/de%?#+@proton.me, bob@gmail.com').addresses, ['accounts/de%?#+@proton.me', 'bob@gmail.com']);
  assert.equal(normalizeAddress('User@bücher.de'), 'user@xn--bcher-kva.de');
  assert.equal(normalizeAddress('"a b"@gmail.com'), 'a b@gmail.com');
  for (const address of ['a@example..com', '<a@gmail.com', 'a@gmail.com>', 'bad']) assert.equal(normalizeAddress(address), null);
  for (const value of [' , ; ', 'bad', 'a@gmail.com, broken']) assert.throws(() => parseOwners(value), /owners/);
  assert.equal(parseOwners('  '), null);
  assert.deepEqual(parseOwners('me@proton.me; other@tuta.com, me@proton.me'), ['me@proton.me', 'other@tuta.com']);
});
test('unparseable/missing senders and undisclosed outgoing recipients remain unknown', async () => {
  for (const headers of ['From: broken\nTo: me@proton.me', 'To: me@proton.me', 'From: me@proton.me\nTo: Undisclosed recipients:;', 'From: me@proton.me\nTo: bad']) {
    const { messages } = await parseMbox(new Blob([record(headers)]));
    const r = analyze(messages, ['me@proton.me'], dataset, fallback);
    assert.equal(r.unknownMessages, 1); assert.equal(r.exposed, 0);
  }
});
test('strict tri-state counting, multiple aliases, deduplication and unique impact', () => {
  const messages = [
    { from: 'me@proton.me', recipients: ['alias@tuta.com', 'a@gmail.com', 'a@gmail.com', 'b@custom.example'] },
    { from: 'alias@tuta.com', recipients: ['a@gmail.com', 'b@outlook.com'] },
    { from: 'a@icloud.com', recipients: ['me@proton.me'] },
    { from: 'me@proton.me', recipients: ['alias@tuta.com'] }
  ];
  const r = analyze(messages, ['me@proton.me', 'alias@tuta.com'], dataset, fallback);
  assert.deepEqual([r.exposed, r.unknownMessages, r.contacts, r.topContactImpact], [2, 1, 4, 1]);
  assert.equal(r.providers.find(p => p.id === 'google').volume, 2);
  assert(!r.topContacts.some(c => c.address === 'alias@tuta.com'));
});
test('provider matching does not guess custom domains or suffix lookalikes', () => {
  assert.equal(classifyDomain('gmail.com', dataset, fallback).id, 'google');
  for (const domain of ['sub.gmail.com', 'gmail.com.evil.test', 'constructor', '__proto__', 'custom.example']) assert.equal(classifyDomain(domain, dataset, fallback).id, 'unknown');
  assert(hostnameMatches('*.google.com', 'smtp.google.com'));
  assert(!hostnameMatches('*.google.com', 'google.com'));
  assert(!hostnameMatches('*.google.com', 'evilgoogle.com'));
});
test('all-self mail has no exposure and missing manual owner is flagged', () => {
  const messages = [{ from: 'me@proton.me', recipients: ['me@proton.me'] }];
  const r = analyze(messages, ['me@proton.me', 'typo@proton.me'], dataset, fallback);
  assert.deepEqual([r.contacts, r.exposed, r.unknownMessages], [0, 0, 0]);
  assert.deepEqual(r.absentOwners, ['typo@proton.me']);
});
test('quoted owner separators are preserved and missing sender has indeterminate direction', () => {
  assert.deepEqual(parseOwners('"a;b"@proton.me'), ['a;b@proton.me']);
  const r = analyze([{ from: null, recipients: ['me@proton.me'] }], ['me@proton.me'], dataset, fallback);
  assert.deepEqual([r.sent, r.received, r.undetermined, r.unknownMessages], [0, 0, 1, 1]);
});
