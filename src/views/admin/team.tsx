import type { Settings } from '../../lib/types';
import { dateLocale, tr, ui } from '../../lib/i18n';
import { words } from '../../lib/wording';
import type { Member, Perms } from '../../lib/team';
import { DEFAULT_PERMS } from '../../lib/team';
import { IconWhatsapp } from '../icons';
import { intlNumber } from '../../lib/util';
import { AdminLayout } from './layout';

export type TeamDraft = { name: string; email: string; whatsapp: string; phone: string; perms: Perms };
export type NewLink = { member: Member; url: string };

/** Initials or photo, for lists and the salesperson bar. */
export function Avatar({ m, size = 40 }: { m: Pick<Member, 'name' | 'photo'>; size?: number }) {
  if (m.photo) return <img class="avatar" src={`/media/${m.photo}`} alt="" width={size} height={size} loading="lazy" />;
  const initials = m.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  return <span class="avatar avatar-initials" style={`width:${size}px;height:${size}px`} aria-hidden="true">{initials}</span>;
}

function PermFields({ s, p, id }: { s: Settings; p: Perms; id: string }) {
  const t = tr(s);
  const w = words(s);
  return (
    <fieldset class="perm-fields">
      <legend>{t('What they can see and do')}</legend>
      <label class="switch switch-sm"><input type="checkbox" name="perm_hidden" value="1" checked={p.hidden} /> <span>{t('See {many} hidden from the store', w)}</span></label>
      <label class="switch switch-sm"><input type="checkbox" name="perm_lowest" value="1" checked={p.lowest} /> <span>{t('See the lowest price')}</span></label>
      <label class="switch switch-sm"><input type="checkbox" name="perm_notes" value="1" checked={p.notes} /> <span>{t('See private notes')}</span></label>
      <label class="switch switch-sm"><input type="checkbox" name="perm_edit" value="1" checked={p.edit} /> <span>{t('Add and edit {many}', w)}</span></label>
      {/* AI assistant (1.12): shown while the hub has it on; kept as it is while off. */}
      {s.admin?.assistant
        ? <label class="switch switch-sm"><input type="checkbox" name="perm_assistant" value="1" checked={p.assistant} /> <span>{t('May connect an AI assistant')}</span></label>
        : p.assistant && <input type="hidden" name="perm_assistant" value="1" />}
      <label class="field field-inline">
        <span>{t('Leads')}</span>
        <select name="perm_leads" id={`${id}-leads`}>
          <option value="own" selected={p.leads === 'own'}>{t('Only the buyers they bring')}</option>
          <option value="all" selected={p.leads === 'all'}>{t("Everyone's leads")}</option>
          <option value="none" selected={p.leads === 'none'}>{t('None')}</option>
        </select>
      </label>
      {p.edit && <p class="muted small">{t('{Many} they add stay hidden until you show them. They cannot delete, hide or feature {many}.', w)}</p>}
    </fieldset>
  );
}

function ContactFields({ s, d }: { s: Settings; d: Pick<TeamDraft, 'name' | 'email' | 'whatsapp' | 'phone'> }) {
  const t = tr(s);
  return (
    <>
      <div class="field-row">
        <label class="field"><span>{t('Name')}</span><input name="name" value={d.name} required maxlength={60} autocomplete="off" /></label>
        <label class="field"><span>{t('Login email')}</span><input type="email" name="email" value={d.email} required maxlength={120} autocomplete="off" /></label>
      </div>
      <div class="field-row">
        <label class="field"><span>{t('WhatsApp number')}</span><input name="whatsapp" value={d.whatsapp} required inputmode="tel" placeholder="012-345 6789" /></label>
        <label class="field"><span>{t('Phone for calls')}</span><input name="phone" value={d.phone} inputmode="tel" placeholder={t('Same as WhatsApp')} /></label>
      </div>
      <label class="field"><span>{t('Photo')}</span><input type="file" name="photo" accept="image/*" /><small class="muted">{t('Shown to buyers who come through their link. Optional.')}</small></label>
    </>
  );
}

export function TeamPage({ s, origin, members, leads, newLink, notice, error, draft }: {
  s: Settings; origin: string; members: Member[]; leads: Record<number, number>; newLink?: NewLink; notice?: string; error?: string; draft?: TeamDraft;
}) {
  const t = tr(s);
  const locale = dateLocale(ui(s).lang);
  const max = s.features.team.max;
  const active = members.filter((m) => m.active).length;
  const full = max != null && active >= max;
  const asked = members.filter((m) => m.resetAskedAt);
  const d = draft ?? { name: '', email: '', whatsapp: '', phone: '', perms: DEFAULT_PERMS };
  const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso.replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z'))) : t('never'));
  return (
    <AdminLayout s={s} title={t('Sales team')} section="team" notice={notice} error={error}>
      <p class="lede muted">{t('Add the people who sell for you. Each one gets a login and a personal link: buyers who open it reach that person on WhatsApp, and you see who brought every lead.')}</p>
      <p class="team-count" data-team-count>
        {max != null ? t('{n} of {max} salespeople', { n: active, max }) : t('{n} salespeople', { n: active })}
      </p>

      {newLink && (
        <section class="panel panel-highlight" data-new-link>
          <h2>{t('Send {name} this link', { name: newLink.member.name })}</h2>
          <p class="muted small">{t('It sets their password and signs them in. It works once, within a day. Nobody else should open it.')}</p>
          <div class="copy-row">
            <input readonly value={newLink.url} data-copy-source aria-label={t('Link')} />
            <button type="button" class="btn btn-outline" data-copy data-done={t('Copied')}>{t('Copy')}</button>
          </div>
          {newLink.member.whatsapp && (
            <a class="btn btn-brand" target="_blank" rel="noopener" data-wa-send
              href={`https://wa.me/${intlNumber(newLink.member.whatsapp, s.countryCode)}?text=${encodeURIComponent(t('Hi {name}, this is your login for {store}: {link} — open it to set your password. It works once, within a day.', { name: newLink.member.name, store: s.storeName, link: newLink.url }))}`}>
              <IconWhatsapp /> {t('Send on WhatsApp')}
            </a>
          )}
        </section>
      )}

      {asked.map((m) => (
        <div class="alert alert-warn" role="status" data-asked={m.id}>
          <span>{t('{name} asked for a new password.', { name: m.name })}</span>
          <form method="post" action={`/admin/team/${m.id}/link`} class="inline-form"><button class="btn btn-sm btn-outline" type="submit">{t('Make a new link')}</button></form>
        </div>
      ))}

      {members.length > 0 && (
        <ul class="team-list">
          {members.map((m) => (
            <li class={`team-member${m.active ? '' : ' is-off'}`} data-member={m.code}>
              <details>
                <summary>
                  <Avatar m={m} />
                  <span class="team-who">
                    <strong>{m.name}</strong>
                    <span class="muted small">{origin}/s/{m.code}</span>
                  </span>
                  <span class="team-stats muted small">{t('{n} leads in 7 days', { n: leads[m.id] ?? 0 })}</span>
                  <span class={`chip ${m.active ? 'chip-ok' : 'chip-muted'}`}>{m.active ? t('Active') : t('Switched off')}</span>
                </summary>
                <div class="team-body">
                  <p class="muted small">{t('Last signed in: {when}', { when: when(m.lastLoginAt) })}</p>
                  <form method="post" action={`/admin/team/${m.id}`} enctype="multipart/form-data" class="form">
                    <ContactFields s={s} d={m} />
                    {m.photo && <label class="check"><input type="checkbox" name="remove_photo" value="1" /> {t('Remove photo')}</label>}
                    <PermFields s={s} p={m.perms} id={`m${m.id}`} />
                    <div class="form-actions"><button class="btn btn-brand" type="submit">{t('Save')}</button></div>
                  </form>
                  <div class="team-actions">
                    <form method="post" action={`/admin/team/${m.id}/link`}><button class="btn btn-outline btn-sm" type="submit">{t('New password link')}</button></form>
                    <form method="post" action={`/admin/team/${m.id}/active`}>
                      <input type="hidden" name="active" value={m.active ? '0' : '1'} />
                      <button class="btn btn-outline btn-sm" type="submit" disabled={!m.active && full}>{m.active ? t('Switch off') : t('Switch on')}</button>
                    </form>
                    <form method="post" action={`/admin/team/${m.id}/remove`} data-confirm={t('Remove {name}? Their login and link stop working. Their past leads keep their name.', { name: m.name })}>
                      <button class="btn btn-ghost btn-sm btn-danger" type="submit">{t('Remove')}</button>
                    </form>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}

      <section class="panel" id="add">
        <h2>{t('Add a salesperson')}</h2>
        {full ? (
          <p class="muted">{t('Your plan allows {max} salespeople. Switch someone off, or ask the person who looks after your store for more.', { max: max! })}</p>
        ) : (
          <form method="post" action="/admin/team" enctype="multipart/form-data" class="form">
            <ContactFields s={s} d={d} />
            <PermFields s={s} p={d.perms} id="new" />
            <div class="form-actions"><button class="btn btn-brand" type="submit">{t('Add salesperson')}</button></div>
          </form>
        )}
      </section>
    </AdminLayout>
  );
}
