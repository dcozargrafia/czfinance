import * as m from '@dqfinance/i18n/messages';
import type { Locale } from '../../shared/locale.ts';

export type InviteEmailMessage = {
  subject: string;
  text: string;
  html: string;
};

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/** The invitation email, in the admin's current language. Only the HTML version escapes the link. */
export function inviteMessage(locale: Locale, url: string): InviteEmailMessage {
  return {
    subject: m.email_invite_subject({}, { locale }),
    text: m.email_invite_text({ url }, { locale }),
    html: `<p>${m.email_invite_html({ url: escapeHtml(url) }, { locale })}</p>`,
  };
}
