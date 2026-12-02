import emailAddresses from 'email-addresses';

export const LIMITS = { headerBytes: 256 * 1024, messages: 100_000, retainedBytes: 32 * 1024 * 1024 };
const fields = new Set(['from', 'to', 'cc', 'bcc']);
export class ImportError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function normalizedParts(item) {
  const local = item.local?.toLowerCase();
  const domain = item.domain?.toLowerCase().replace(/\.$/, '');
  if (!local || !domain || /[\s\/\\@?#%]/u.test(domain)) return null;
  try {
    const ascii = new URL(`https://${domain}`).hostname;
    if (!ascii || !/^[a-z0-9.-]+$/.test(ascii) || ascii.split('.').some(label => !label || label.startsWith('-') || label.endsWith('-'))) return null;
    return `${local}@${ascii}`;
  } catch { return null; }
}
export function normalizeAddress(raw) {
  if (typeof raw !== 'string') return null;
  const item = emailAddresses.parseOneAddress({ input: raw.trim(), rfc6532: true });
  return item && item.type !== 'group' ? normalizedParts(item) : null;
}

export function parseAddresses(value) {
  const parsed = emailAddresses.parseAddressList({ input: value, rfc6532: true });
  if (!parsed) return { addresses: [], incomplete: true };
  const result = [];
  let incomplete = false;
  function collect(items) {
    for (const item of items) {
      if (item.type === 'group') collect(item.addresses);
      else {
        const address = normalizedParts(item);
        if (address) result.push(address); else incomplete = true;
      }
    }
  }
  collect(parsed);
  return { addresses: [...new Set(result)], incomplete };
}

export function parseOwners(value) {
  if (!value.trim()) return null;
  let parsed = parseAddresses(value);
  if (parsed.incomplete) parsed = parseAddresses(value.replace(/;/g, ','));
  if (parsed.incomplete || !parsed.addresses.length) throw new ImportError('owners');
  return parsed.addresses;
}

// Only address header text survives this parser. Body lines retain at most five
// bytes while finding the next mbox envelope; attachments/subjects are discarded.
export async function parseMbox(file, onProgress = () => {}) {
  if (!file.size) throw new ImportError('empty');
  const reader = file.stream().getReader();
  let inHeaders = false, started = false, line = [], headerBytes = 0;
  let currentField = null, selected = [], retained = 0, offset = 0, warnings = 0;
  const messages = [];
  const decoder = new TextDecoder('utf-8');
  const finishMessage = () => {
    if (!started) return;
    const values = new Map();
    let incomplete = false;
    for (const [key, value] of selected) {
      if (values.has(key)) { warnings++; incomplete = true; }
      if (!values.has(key)) values.set(key, []);
      values.get(key).push(value);
    }
    const addresses = key => {
      const result = [];
      for (const value of values.get(key) || []) {
        const parsed = parseAddresses(value);
        if (parsed.incomplete) { warnings++; incomplete = true; }
        result.push(...parsed.addresses);
      }
      return [...new Set(result)];
    };
    const from = addresses('from');
    const recipients = [...new Set(['to', 'cc', 'bcc'].flatMap(addresses))];
    if (from.length > 1) { warnings++; incomplete = true; }
    if (!from.length && !recipients.length) warnings++;
    messages.push({ from: from[0] || null, recipients, incomplete });
    if (messages.length > LIMITS.messages) throw new ImportError('limit');
    selected = []; currentField = null;
  };
  const finishLine = () => {
    // Standard mboxo/mboxrd envelope: unescaped "From " at start of line.
    const envelope = line.length >= 5 && line[0] === 70 && line[1] === 114 && line[2] === 111 && line[3] === 109 && line[4] === 32;
    if (envelope) {
      finishMessage(); started = true; inHeaders = true; headerBytes = 0;
    } else if (inHeaders) {
      if (line.at(-1) === 13) line.pop();
      if (!line.length) { inHeaders = false; currentField = null; }
      else if (line[0] === 32 || line[0] === 9) {
        if (currentField !== null) selected[currentField][1] += ` ${decoder.decode(Uint8Array.from(line)).trim()}`;
      } else {
        const text = decoder.decode(Uint8Array.from(line));
        const colon = text.indexOf(':');
        const key = text.slice(0, colon).toLowerCase();
        currentField = null;
        if (colon > 0 && fields.has(key)) {
          selected.push([key, text.slice(colon + 1).trim()]);
          currentField = selected.length - 1;
        }
        if (key === 'content-length') throw new ImportError('mboxcl');
      }
    }
    line = [];
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      let start = 0;
      while (start < value.length) {
        const newline = value.indexOf(10, start);
        const end = newline < 0 ? value.length : newline;
        if (inHeaders) {
          headerBytes += end - start + (newline < 0 ? 0 : 1);
          retained += end - start;
          if (headerBytes > LIMITS.headerBytes || retained > LIMITS.retainedBytes) throw new ImportError('limit');
        }
        const keep = inHeaders ? end - start : Math.min(end - start, 5 - line.length);
        for (let i = start; i < start + keep; i++) line.push(value[i]);
        if (newline < 0) break;
        finishLine(); start = newline + 1;
      }
      offset += value.length;
      onProgress(Math.min(99, Math.floor(100 * offset / file.size)));
    }
    if (line.length) finishLine();
    finishMessage();
    if (!messages.length) throw new ImportError('format');
    if (!messages.some(m => m.from || m.recipients.length)) throw new ImportError('headers');
    return { messages, warnings };
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function detectOwners(messages) {
  if (messages.length < 3) return [];
  const presence = new Map();
  for (const message of messages) {
    for (const address of new Set([message.from, ...message.recipients].filter(Boolean))) {
      presence.set(address, (presence.get(address) || 0) + 1);
    }
  }
  let maximum = 0, leaders = [];
  for (const [address, count] of presence) {
    if (count > maximum) { maximum = count; leaders = [address]; }
    else if (count === maximum) leaders.push(address);
  }
  // Ties stay unresolved: sender frequency cannot establish mailbox ownership.
  return maximum >= Math.ceil(messages.length / 2) && leaders.length === 1 ? leaders : [];
}

export function hostnameMatches(pattern, host) {
  pattern = pattern.toLowerCase().replace(/\.$/, '');
  host = host.toLowerCase().replace(/\.$/, '');
  return pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) && host !== pattern.slice(2) : host === pattern;
}
const unknown = { id: 'unknown', name: 'Unrecognized provider', known_voluntary_scanning: { value: 'unknown', sources: [], detail: 'This domain is absent from the bundled map. No DNS lookup was made.' } };
export function classifyDomain(domain, dataset, fallback) {
  const hosts = Object.hasOwn(fallback.domains, domain) ? fallback.domains[domain] : [];
  for (const host of [...hosts].sort()) {
    const matches = dataset.providers.flatMap(provider => provider.mx_patterns.filter(pattern => hostnameMatches(pattern, host)).map(pattern => ({ provider, length: pattern.length })));
    matches.sort((a, b) => b.length - a.length || a.provider.id.localeCompare(b.provider.id));
    if (matches.length) return matches[0].provider;
  }
  return unknown;
}

export function analyze(messages, owners, dataset, fallback) {
  const own = owners ?? detectOwners(messages), ownSet = new Set(own);
  const contacts = new Map(), domains = new Map(), providers = new Map();
  let exposed = 0, unknownMessages = 0, sent = 0, undetermined = 0;
  const soleExposure = new Map();
  for (const message of messages) {
    const outgoing = ownSet.has(message.from);
    if (!message.from) undetermined++;
    else if (outgoing) sent++;
    const parties = [...new Set([message.from, ...message.recipients].filter(a => a && !ownSet.has(a)))];
    const exposedParties = [];
    let hasUnknown = Boolean(message.incomplete) || !message.from || (outgoing && !message.recipients.length);
    for (const address of parties) {
      let contact = contacts.get(address);
      if (!contact) {
        const domain = address.slice(address.lastIndexOf('@') + 1);
        if (!domains.has(domain)) domains.set(domain, classifyDomain(domain, dataset, fallback));
        const provider = domains.get(domain);
        contact = { address, providerId: provider.id, provider: provider.name, scanning: provider.known_voluntary_scanning.value, sent: 0, received: 0, messages: 0 };
        contacts.set(address, contact);
        if (!providers.has(provider.id)) providers.set(provider.id, { ...provider, contacts: 0, volume: 0 });
        providers.get(provider.id).contacts++;
      }
      contact.messages++;
      if (outgoing) contact.sent++; else contact.received++;
      providers.get(contact.providerId).volume++;
      if (contact.scanning === true) exposedParties.push(address);
      else if (contact.scanning === 'unknown') hasUnknown = true;
    }
    if (exposedParties.length) exposed++;
    else if (hasUnknown) unknownMessages++;
    if (exposedParties.length === 1) soleExposure.set(exposedParties[0], (soleExposure.get(exposedParties[0]) || 0) + 1);
  }
  const ordered = [...contacts.values()].sort((a, b) => b.messages - a.messages || a.address.localeCompare(b.address));
  const scanning = ordered.filter(c => c.scanning === true);
  const observed = new Set(messages.flatMap(m => [m.from, ...m.recipients]));
  return {
    messages: messages.length, sent, received: messages.length - sent - undetermined, undetermined,
    contacts: contacts.size, exposed, unknownMessages,
    exposedContacts: scanning.length, unknownContacts: ordered.filter(c => c.scanning === 'unknown').length,
    own, absentOwners: own.filter(a => !observed.has(a)), ownSource: owners ? 'provided' : own.length ? 'suggested' : 'unresolved',
    topContactImpact: scanning.length ? soleExposure.get(scanning[0].address) || 0 : 0,
    providers: [...providers.values()].sort((a, b) => b.volume - a.volume || a.name.localeCompare(b.name)),
    // Send at most 100 contacts to the UI. The aggregate report covers all contacts.
    topContacts: ordered.slice(0, 100), checked: dataset.checked, mapDate: fallback.observed
  };
}
