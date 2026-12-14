import config from './config.js';
import state, { getTweetId, loadState, saveState } from './state.js';
import { reconcile } from './delivery.js';
import { selfParent } from './processor.js';

async function main() {
  if (config.dryRun || config.destination !== 'x') throw new Error('Use the stopped X mirror configuration');
  const [action = 'list', uri, id, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error('Too many arguments');
  await loadState({ resume: false });
  if (action === 'list') {
    for (const [key, item] of Object.entries(state.pending)) {
      const parent = selfParent(item.commit);
      console.log(JSON.stringify({ uri: key, status: item.status,
        waitingFor: parent && !getTweetId(parent) ? parent : null }));
    }
    return;
  }
  reconcile(action, uri, id);
  await saveState();
  console.log('Recorded locally. Restart the mirror to continue.');
}

main().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
