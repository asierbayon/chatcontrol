import { parseMbox, parseOwners, analyze, ImportError } from './core.js';
import dataset from '../src/chatcontrol_exposure/data/providers.json';
import fallback from '../src/chatcontrol_exposure/data/mx_fallback.json';
self.onmessage = async ({ data }) => {
  try {
    const owners = parseOwners(data.owners);
    let last = -1;
    const { messages, warnings } = await parseMbox(data.file, percent => {
      if (percent !== last) { last = percent; self.postMessage({ type: 'progress', percent }); }
    });
    const report = analyze(messages, owners, dataset, fallback);
    self.postMessage({ type: 'result', report: { ...report, warnings } });
  } catch (error) {
    // Never serialize parser errors, file paths, or personal header text.
    self.postMessage({ type: 'error', code: error instanceof ImportError ? error.code : 'read' });
  } finally { self.close(); }
};
