import { pruneLogs } from './activity';
import { pruneCounts } from './assistant';
import { ensureListingsCurrent } from './listings';
import { getSettings } from './settings';
import { refreshUsage } from './usage';
import type { Env } from './types';

/**
 * The store's once-a-day jobs: the free-tier check, clearing old visit and activity rows, and keeping
 * listing data current. Run by the store's own cron when deployed by hand, or by the hub for stores
 * it hosts (POST /api/hub/daily). Each job's failure is logged and does not stop the others.
 */
export async function runDaily(env: Env) {
  const jobs: [string, () => Promise<unknown>][] = [
    ['usage check', () => refreshUsage(env)],
    ['clean-up', () => pruneLogs(env.DB)],
    ['assistant counters', () => pruneCounts(env.DB)],
    ['listing update', () => getSettings(env.DB).then((s) => ensureListingsCurrent(env.DB, s))],
  ];
  const failed: string[] = [];
  await Promise.all(jobs.map(([name, run]) => run().catch((e) => (console.error(`${name} failed`, e), failed.push(name)))));
  return { ok: failed.length === 0, failed };
}
