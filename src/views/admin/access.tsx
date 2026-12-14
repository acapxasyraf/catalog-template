import type { Child } from 'hono/jsx';
import { tr } from '../../lib/i18n';
import type { Settings } from '../../lib/types';
import { Monogram } from '../site/layout';
import { AdminShell } from './layout';

function Card({ s, title, children }: { s: Settings; title: string; children: Child }) {
  const t = tr(s);
  return (
    <AdminShell s={s} title={title}>
      <body class="auth">
        <main class="auth-card">
          <a class="brand" href="/">
            <Monogram s={s} size={44} />
            <span class="brand-name">{s.storeName}</span>
          </a>
          <h1>{title}</h1>
          {children}
          <a class="link small" href="/admin/login">{t('Back to login')}</a>
        </main>
      </body>
    </AdminShell>
  );
}

/** "Forgot password?": the request goes to whoever looks after the store, who sends a one-time link. */
export function ForgotPage({ s, connected, sent }: { s: Settings; connected: boolean; sent?: boolean }) {
  const t = tr(s);
  if (!connected) {
    return (
      <Card s={s} title={t('Forgot your password?')}>
        <p class="muted">{t('Ask the person who set up this website to reset it for you.')}</p>
      </Card>
    );
  }
  if (sent) {
    return (
      <Card s={s} title={t('Request sent')}>
        <div class="alert alert-ok" role="status">
          {t('The person who looks after this website has been told. They will send you a link to set a new password, usually by WhatsApp or email.')}
        </div>
        <p class="muted small">{t('The link works once and only for a day. Nobody will ask you for your old password.')}</p>
      </Card>
    );
  }
  return (
    <Card s={s} title={t('Forgot your password?')}>
      <p class="muted">{t('Send a request to the person who looks after this website. They will send you a link to set a new password.')}</p>
      <form method="post" class="form">
        <label class="field">
          <span>{t('Your login email')}</span>
          <input type="email" name="email" autocomplete="username" required autofocus />
        </label>
        <button class="btn btn-brand btn-lg btn-block" type="submit">{t('Send request')}</button>
      </form>
    </Card>
  );
}

export function ResetPage({ s, token, email, error }: { s: Settings; token: string; email?: string; error?: string }) {
  const t = tr(s);
  if (!email) {
    return (
      <Card s={s} title={t('This link no longer works')}>
        <p class="muted">{t('Reset links work once and only for a day. Ask for a new one with “Forgot password?” on the login page.')}</p>
        <a class="btn btn-brand btn-block" href="/admin/forgot">{t('Forgot password?')}</a>
      </Card>
    );
  }
  return (
    <Card s={s} title={t('Set a new password')}>
      <p class="muted">{t('For {email}', { email })}</p>
      {error && <div class="alert alert-err" role="alert">{error}</div>}
      <form method="post" action="/admin/reset" class="form">
        <input type="hidden" name="token" value={token} />
        <label class="field">
          <span>{t('New password')}</span>
          <input type="password" name="password" required minlength={8} autocomplete="new-password" autofocus />
          <small class="muted">{t('At least 8 characters.')}</small>
        </label>
        <button class="btn btn-brand btn-lg btn-block" type="submit">{t('Save and log in')}</button>
      </form>
    </Card>
  );
}
