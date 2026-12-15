import type { Settings } from '../../lib/types';
import { tr } from '../../lib/i18n';
import { words } from '../../lib/wording';
import { Monogram } from '../site/layout';
import { AdminShell } from './layout';

/**
 * AI assistant (template 1.12): the approval page an AI app opens after the person signs in, and the
 * refusals shown instead when this person cannot connect one.
 */
export function ConsentPage({ s, app, who, refusal, returnHost, knownReturn }: { s: Settings; app: string; who: string; refusal?: string; returnHost?: string; knownReturn?: boolean }) {
  const t = tr(s);
  const heading = `Catalogger · ${s.storeName}`;
  return (
    <AdminShell s={s} title={heading}>
      <body class="auth">
        <main class="auth-card consent">
          <a class="brand" href="/">
            <Monogram s={s} size={44} />
            <span class="brand-name">{s.storeName}</span>
          </a>
          <h1>{heading}</h1>
          {refusal ? (
            <div class="alert alert-err" role="alert">{refusal}</div>
          ) : (
            <>
              <p class="lead">{t('{app} wants to manage your {many} and read your numbers.', { app, many: words(s).many })}</p>
              <ul class="consent-list">
                <li>{t('Find, add, change, show or hide, and delete {many}', words(s))}</li>
                <li>{t('See recent views and enquiries')}</li>
                <li>{t('Only what you can do in the admin yourself')}</li>
              </ul>
              {returnHost && (
                <p class="small">{t('After you allow it, you go back to {host}.', { host: returnHost })}</p>
              )}
              {returnHost && !knownReturn && (
                <div class="alert alert-warn" role="alert" data-unknown-return>
                  {t('{host} is not Claude or ChatGPT on the web. Only allow this if you started connecting yourself, from an app you trust (for example one on this computer).', { host: returnHost })}
                </div>
              )}
              <p class="muted small">{t('Signed in as {who}. You can disconnect it at any time on the AI assistant page of your admin.', { who })}</p>
              <form method="post" class="form consent-actions">
                <button class="btn btn-brand btn-lg btn-block" type="submit" name="action" value="allow">{t('Allow')}</button>
                <button class="btn btn-lg btn-block" type="submit" name="action" value="deny">{t('Deny')}</button>
              </form>
            </>
          )}
          <a class="link small" href="/admin">{t('Go to the admin')}</a>
        </main>
      </body>
    </AdminShell>
  );
}

/** A request the store cannot use (unknown app, wrong return address…). Nothing is sent anywhere. */
export function ConsentError({ s, text }: { s: Settings; text: string }) {
  return <ConsentPage s={s} app="" who="" refusal={text} />;
}
