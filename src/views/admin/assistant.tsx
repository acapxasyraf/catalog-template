import type { Settings } from '../../lib/types';
import type { Connection } from '../../lib/assistant';
import { dateLocale, tr, ui } from '../../lib/i18n';
import { words } from '../../lib/wording';
import { AdminLayout } from './layout';

/**
 * AI assistant (template 1.12): the address to add in an AI app, how to add it, and the apps
 * connected. The owner sees everyone's connections; a salesperson only their own.
 */
export function AssistantPage({ s, address, connections, owner, notice, missingKv }: { s: Settings; address: string; connections: Connection[]; owner: boolean; notice?: string; missingKv?: boolean }) {
  const t = tr(s);
  const w = words(s);
  const locale = dateLocale(ui(s).lang);
  const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(iso)) : t('not yet'));
  const whose = (c: Connection) => (c.role === 'owner' ? t('You') : c.who || t('Salesperson'));
  return (
    <AdminLayout s={s} title={t('AI assistant')} section="assistant" notice={notice}>
      <p class="lede muted">{t('Connect an AI app such as Claude or ChatGPT to your store. Then ask it to find, add or change {many}, mark them sold, or tell you what buyers looked at this week.', w)}</p>

      {missingKv ? (
        <div class="alert alert-warn" role="alert" data-missing-kv>
          <p>{t('The AI assistant is switched on for your store, but the store was deployed without its sign-in storage (a Cloudflare KV namespace), so AI apps cannot connect yet.')}</p>
          <p>{t('Deploy the store again with npm run deploy: it creates the storage (named after the store, ending in -oauth). If your store is looked after for you, ask that person.')}</p>
        </div>
      ) : (<>

      <section class="panel">
        <h2>{t('Connection address')}</h2>
        <div class="copy-row">
          <input readonly value={address} data-copy-source data-mcp-address aria-label={t('Connection address')} />
          <button type="button" class="btn btn-outline" data-copy data-done={t('Copied')}>{t('Copy')}</button>
        </div>
        <p class="muted small">{t('The app asks you to log in to this store and approve. It can only do what you can do in this admin.')}</p>
      </section>

      <section class="panel">
        <h2>{t('How to connect')}</h2>
        <h3>Claude</h3>
        <ol class="guide-steps">
          <li>{t('Open Settings, then Connectors.')}</li>
          <li>{t('Choose Add custom connector. Name it “Catalogger” and paste the connection address.')}</li>
          <li>{t('Choose Connect, log in with your store login and press Allow.')}</li>
        </ol>
        <h3>ChatGPT</h3>
        <ol class="guide-steps">
          <li>{t('Open Settings, then Connectors (on some plans: Apps, with developer mode on).')}</li>
          <li>{t('Choose Create, name it “Catalogger”, paste the connection address and choose OAuth.')}</li>
          <li>{t('Log in with your store login and press Allow.')}</li>
        </ol>
        <p class="muted small">{t('Then ask, for example: “Mark the blue vase sold”, “Drop the price of the Civic by RM 2,000”, or “What did buyers look at this week?”. The app asks before deleting anything.')}</p>
      </section>

      <section class="panel">
        <h2>{t('Connected apps')}</h2>
        {connections.length === 0 ? (
          <p class="muted">{t('No apps connected yet.')}</p>
        ) : (
          <div class="vtable-wrap">
          <table class="vtable assistant-table">
            <thead>
              <tr>
                <th>{t('App')}</th>
                {owner && <th>{t('Who')}</th>}
                <th>{t('Connected')}</th>
                <th>{t('Last used')}</th>
                <th><span class="sr-only">{t('Disconnect')}</span></th>
              </tr>
            </thead>
            <tbody>
              {connections.map((c) => (
                <tr data-connection={c.id}>
                  <td>{c.client}</td>
                  {owner && <td>{whose(c)}</td>}
                  <td>{when(c.createdAt)}</td>
                  <td>{when(c.lastUsedAt)}</td>
                  <td>
                    <form method="post" action={`/admin/assistant/${c.id}/disconnect`} data-confirm={t('Disconnect {app}? It stops working at once; it can be connected again later.', { app: c.client })}>
                      <button type="submit" class="btn btn-sm btn-outline">{t('Disconnect')}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
      </>)}
    </AdminLayout>
  );
}
