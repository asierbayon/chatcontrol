import { initMailSculpture } from './hero.js';
import { initSectionReveals } from './presentation.js';

const $ = id => document.getElementById(id);
let file = null, report = null, worker = null, workerURL = null, generation = 0, isDemo = false;
const errors = {
  owners: 'Enter valid email addresses separated by commas. No data was sent.',
  empty: 'This file is empty. Choose an mbox export containing messages.',
  format: 'No mbox messages were found. Choose an uncompressed mbox export, not a ZIP, EML, or PST file.',
  headers: 'No usable address headers were found in this file.',
  mboxcl: 'This export uses Content-Length (mboxcl), which this version cannot reliably analyze. Re-export as standard mbox or mboxrd.',
  limit: 'This export exceeds the processing limits (100,000 messages, 256 KB per header, or 32 MB of headers). Export a smaller folder or date range.',
  read: 'The file could not be processed. Try a smaller, standard mbox export in a current browser.'
};
const nf = new Intl.NumberFormat('en');
const count = n => nf.format(n);
const status = text => { $('status').textContent = text; };
function stopWorker() {
  generation++;
  if (worker) { worker.terminate(); worker.onmessage = null; worker.onerror = null; worker = null; }
  if (workerURL) { URL.revokeObjectURL(workerURL); workerURL = null; }
}
function clearReport() {
  report = null;
  $('results').hidden = true;
  for (const id of ['provider-list', 'contact-rows']) $(id).replaceChildren();
  for (const id of ['identity-note', 'parse-warning', 'message-count', 'contact-count', 'exposed-percent', 'exposed-count', 'unknown-count', 'contacts-note', 'impact', 'dataset-note']) $(id).textContent = '';
  $('show-addresses').checked = false;
}
function setBusy(busy) {
  $('analyze').disabled = busy || !file;
  $('owners').disabled = busy;
  $('demo').disabled = busy;
  $('progress-area').hidden = !busy;
  $('analyze').textContent = busy ? 'Analyzing…' : 'Analyze locally';
}
function reset() {
  stopWorker(); clearReport(); file = null; isDemo = false;
  $('mailbox').value = ''; $('owners').value = ''; $('file-info').textContent = '';
  $('selection').hidden = true; $('error').hidden = true; $('error').textContent = '';
  $('progress').value = 0; $('drop-zone').classList.remove('drag-over');
  setBusy(false); status('Session cleared. No email data is saved by this app.');
}
function selectFile(selected, demo = false) {
  stopWorker(); clearReport();
  if (isDemo && !demo) $('owners').value = '';
  file = selected; isDemo = demo;
  $('error').hidden = true; $('error').textContent = '';
  $('selection').hidden = !file;
  $('file-info').textContent = file ? `${demo ? 'Sample mailbox' : file.name} · ${count(Math.ceil(file.size / 1024))} KB` : '';
  $('mailbox').value = '';
  setBusy(false);
  status(file ? 'File selected locally. Ready to analyze.' : 'Choose a mailbox export to begin.');
}
function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}
const scanningLabel = value => value === true ? 'Documented scanning' : value === false ? 'Not documented' : 'Unknown';
function badge(value) { return node('span', scanningLabel(value), `badge ${value === true ? 'yes' : value === false ? 'no' : ''}`); }
function renderContacts() {
  $('contact-rows').replaceChildren();
  if (!report) return;
  const reveal = $('show-addresses').checked;
  for (const contact of report.topContacts) {
    const row = node('tr');
    const address = reveal ? contact.address : `***@${contact.address.slice(contact.address.lastIndexOf('@') + 1)}`;
    row.append(node('td', address), node('td', contact.provider), node('td', count(contact.messages)));
    const cell = node('td'); cell.append(badge(contact.scanning)); row.append(cell);
    $('contact-rows').append(row);
  }
}
function render() {
  $('results').hidden = false;
  $('report-label').textContent = isDemo ? 'SAMPLE REPORT · FICTIONAL CORRESPONDENCE' : 'YOUR LOCAL REPORT';
  const owners = report.own.join(', ');
  $('identity-note').textContent = report.ownSource === 'unresolved'
    ? 'Your own address could not be identified. Enter your addresses above and analyze again. Until then, every address is counted as a correspondent; this is a provisional report.'
    : report.ownSource === 'suggested'
      ? `Suggested owner: ${owners}. Check this carefully. If it is wrong or you use aliases, enter your addresses above and analyze again.`
      : `Your addresses are excluded: ${owners}. ${count(report.sent)} sent and ${count(report.received)} received messages${report.undetermined ? `; ${count(report.undetermined)} with undetermined direction` : ''}.`;
  if (report.absentOwners.length) $('identity-note').textContent += ' Some provided owner addresses were not found in this export. Check for typos or a different mailbox.';
  $('parse-warning').hidden = !report.warnings;
  $('parse-warning').textContent = report.warnings ? `${count(report.warnings)} address-header issues were found. Some addresses may be missing or ambiguous; treat these counts as incomplete.` : '';
  $('message-count').textContent = count(report.messages);
  $('contact-count').textContent = `${count(report.contacts)} unique correspondents`;
  $('exposed-percent').textContent = `${(100 * report.exposed / report.messages).toFixed(1)}%`;
  $('exposed-count').textContent = `${count(report.exposed)} messages · ${count(report.exposedContacts)} contacts`;
  $('unknown-count').textContent = count(report.unknownMessages);
  $('contacts-note').textContent = `Showing ${count(report.topContacts.length)} of ${count(report.contacts)} contacts. Addresses are masked by default.`;
  $('provider-list').replaceChildren();
  for (const provider of report.providers) {
    const row = node('div', undefined, 'provider-row');
    row.append(node('span', provider.name, 'provider-name'), badge(provider.known_voluntary_scanning.value));
    row.append(node('span', `${count(provider.contacts)} contacts · ${count(provider.volume)} contact-messages`, 'provider-volume'));
    const detail = node('details');
    detail.append(node('summary', 'Evidence and classification'));
    detail.append(node('p', provider.known_voluntary_scanning.detail));
    const links = node('div', undefined, 'source-links');
    for (const [index, source] of provider.known_voluntary_scanning.sources.entries()) {
      // Only static provider evidence URLs, never mailbox-derived links.
      if (!/^https:\/\//.test(source)) continue;
      const link = node('button', `Open source ${index + 1}`, 'text-button'); link.type = 'button';
      link.addEventListener('click', () => window.open(source, '_blank', 'noopener,noreferrer')); links.append(link);
    }
    detail.append(links); row.append(detail); $('provider-list').append(row);
  }
  if (!report.providers.length) $('provider-list').append(node('p', 'No correspondents remain after excluding your own addresses.'));
  $('impact').textContent = report.exposedContacts
    ? `If the highest-volume contact at a documented scanning provider moved to a provider without documented scanning, ${count(report.topContactImpact)} fewer messages would count as exposed, assuming every other contact stayed put.`
    : 'No correspondents were classified at documented scanning providers. Check the unknown category before drawing conclusions.';
  $('dataset-note').textContent = `Provider evidence snapshot: ${report.checked}. Domain map: ${report.mapDate}. No live DNS lookups were made.`;
  renderContacts();
  $('results-title').focus({ preventScroll: true });
  $('results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
}
function analyzeFile() {
  if (!file) return;
  stopWorker(); clearReport();
  $('error').hidden = true; $('error').textContent = ''; $('progress').value = 0;
  setBusy(true); status('Reading address headers locally…');
  const ticket = generation;
  try {
    // Build-time source only. Blob workers inherit this page's connect-src 'none'.
    workerURL = URL.createObjectURL(new Blob([__WORKER_SOURCE__], { type: 'text/javascript' }));
    worker = new Worker(workerURL);
    const fail = code => {
      if (ticket !== generation) return;
      stopWorker(); setBusy(false);
      $('error').textContent = errors[code] || errors.read; $('error').hidden = false;
      status('Analysis stopped. Nothing was uploaded.');
    };
    worker.onerror = event => { event.preventDefault(); fail('read'); };
    worker.onmessage = ({ data }) => {
      if (ticket !== generation) return;
      if (data.type === 'progress') { $('progress').value = data.percent; status(`Reading locally… ${data.percent}%`); }
      else if (data.type === 'error') fail(data.code);
      else if (data.type === 'result') {
        report = data.report; stopWorker(); setBusy(false); render();
        status('Analysis complete. Results exist only in this tab’s memory.');
      }
    };
    worker.postMessage({ file, owners: $('owners').value });
  } catch {
    stopWorker(); setBusy(false); $('error').hidden = false; $('error').textContent = errors.read;
    status('Analysis stopped. Nothing was uploaded.');
  }
}
$('mailbox').addEventListener('change', event => selectFile(event.target.files[0] || null));
$('analyze').addEventListener('click', analyzeFile);
$('clear').addEventListener('click', reset);
$('remove').addEventListener('click', () => selectFile(null));
$('show-addresses').addEventListener('change', renderContacts);
$('owners').addEventListener('input', () => { clearReport(); });
for (const type of ['dragenter', 'dragover']) $('drop-zone').addEventListener(type, event => { event.preventDefault(); $('drop-zone').classList.add('drag-over'); });
$('drop-zone').addEventListener('dragleave', () => $('drop-zone').classList.remove('drag-over'));
$('drop-zone').addEventListener('drop', event => {
  event.preventDefault(); $('drop-zone').classList.remove('drag-over');
  if (event.dataTransfer.files.length !== 1) { $('error').hidden = false; $('error').textContent = 'Choose one mbox file at a time.'; return; }
  selectFile(event.dataTransfer.files[0]);
});
// Prevent a dropped export from navigating the browser away from the app.
window.addEventListener('dragover', event => event.preventDefault());
window.addEventListener('drop', event => event.preventDefault());
window.addEventListener('pagehide', reset);
window.addEventListener('pageshow', event => { if (event.persisted) reset(); });
// Clear form values that a browser may restore during reload/history navigation.
$('owners').value = ''; $('mailbox').value = ''; $('show-addresses').checked = false;
$('demo').addEventListener('click', () => {
  reset();
  const parties = [['you@proton.me', 'friend@gmail.com'], ['friend@gmail.com', 'you@proton.me'], ['you@proton.me', 'team@outlook.com'], ['writer@yahoo.com', 'you@proton.me'], ['you@proton.me', 'friend@tuta.com'], ['news@custom.example', 'you@proton.me']];
  const sample = parties.map(([from, to]) => `From ${from} Tue Nov 24 10:00:00 2026\nFrom: ${from}\nTo: ${to}\n\nFictional sample message.\n`).join('\n');
  selectFile(new File([sample], 'sample.mbox', { type: 'application/mbox' }), true);
  $('owners').value = 'you@proton.me'; analyzeFile();
});

// Decorative rendering must never prevent mailbox controls from initializing.
initMailSculpture();
initSectionReveals();
