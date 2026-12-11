import ical, { ICalCalendarMethod } from 'ical-generator';
import { Email, escapeHtml } from '../sendEmail';

// Brand link in the header and footer, the same in every environment
const SITE_URL = 'https://hrambedminton.sk';

const BUTTON_STYLE =
  'display:inline-block;margin:4px 8px;padding:12px 24px;color:#ffffff;text-decoration:none;' +
  'border-radius:6px;font-weight:bold;';
const ACCEPT_COLOR = '#16a34a';
const DECLINE_COLOR = '#dc2626';

export interface MatchInvitationData {
  playerName: string;
  // Invited to the match (pending), rather than added to it as a player
  isInvited?: boolean;
  match: {
    id: string;
    name: string;
    description: string;
    place: string;
    court: string;
    startsAt: string;
    timeZone: string;
    duration: number;
  };
  matchUrl: string;
  // Links with the invitation token, only for pending invitations. Never put them in the calendar attachment,
  // because calendar entries are synced and shared.
  acceptUrl?: string;
  declineUrl?: string;
}

/**
 * Escaped text with line breaks kept, for multi-line user input like the description.
 */
function escapeMultiline(value: string): string {
  return escapeHtml(value).split('\n').join('<br>');
}

function button(url: string, label: string, color: string): string {
  return `<a href="${escapeHtml(url)}" style="${BUTTON_STYLE}background-color:${color};" target="_blank">${label}</a>`;
}

/**
 * Email sent to a player (the creator or an invited player) when they are added to a match,
 * with a calendar invitation (.ics) attached. Invited players also get buttons to accept or decline.
 */
export function matchInvitation({
  playerName,
  isInvited = false,
  match,
  matchUrl,
  acceptUrl,
  declineUrl,
}: MatchInvitationData): Email {
  const start = new Date(match.startsAt);
  const end = new Date(start.getTime() + match.duration * 60 * 1000);
  const when = new Intl.DateTimeFormat('sk-SK', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: match.timeZone,
  }).format(start);
  const location = `${match.place}, kurt ${match.court}`;
  const greeting = playerName ? `Ahoj ${playerName},` : 'Ahoj,';
  const action = isInvited ? 'bol si pozvaný do zápasu' : 'bol si pridaný do zápasu';

  const calendar = ical({ prodId: '//hrambedminton.sk//Zapasy//SK', method: ICalCalendarMethod.PUBLISH });
  calendar.createEvent({
    // Stable ID, so a later update or cancellation of this match replaces the same calendar entry
    id: `event-${match.id}@hrambedminton.sk`,
    start,
    end,
    summary: match.name,
    description: match.description ? `${match.description}\n\n${matchUrl}` : matchUrl,
    location,
    url: matchUrl,
  });

  const text = [
    greeting,
    '',
    `${action} ${match.name}.`,
    '',
    `Kedy: ${when} (${match.duration} min)`,
    `Kde: ${location}`,
    ...(match.description ? ['', 'Popis:', match.description] : []),
    '',
    'Pozvánku do kalendára nájdeš v prílohe.',
    '',
    ...(acceptUrl ? [`Prijať pozvánku: ${acceptUrl}`] : []),
    ...(declineUrl ? [`Odmietnuť pozvánku: ${declineUrl}`] : []),
    ...(acceptUrl || declineUrl ? [''] : []),
    `Zobraziť zápas: ${matchUrl}`,
    '',
    '--',
    'HramBedminton.sk',
    'Tento e-mail bol vygenerovaný automaticky. Prosím, neodpovedaj naň.',
  ].join('\n');

  const buttons = [
    declineUrl ? button(declineUrl, 'Odmietnuť pozvánku', DECLINE_COLOR) : '',
    acceptUrl ? button(acceptUrl, 'Prijať pozvánku', ACCEPT_COLOR) : '',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="sk">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(`Pozvánka na zápas: ${match.name}`)}</title>
</head>
<body style="margin:0;padding:0;">
<table role="presentation" style="width:100%;border-collapse:collapse;border:0;border-spacing:0;background:#F8F9F9;font-size:16px;">
  <tr>
    <td style="padding:20px;background:#343a40;" align="center">
      <a href="${SITE_URL}" style="color:#ffffff;text-decoration:none;font-size:22px;">HramBedminton.sk</a>
    </td>
  </tr>
  <tr>
    <td align="center" style="padding:0;">
      <table role="presentation" style="width:100%;max-width:600px;border-collapse:collapse;border-spacing:0;text-align:left;font-size:19px;">
        <tr>
          <td style="padding:20px;">
            <p>${escapeHtml(greeting)}</p>
            <p>${action} <strong>${escapeHtml(match.name)}</strong>.</p>
            <p><strong>Kedy:</strong> ${escapeHtml(when)} (${match.duration} min)</p>
            <p><strong>Kde:</strong> ${escapeHtml(location)}</p>
            ${match.description ? `<p><strong>Popis:</strong><br>${escapeMultiline(match.description)}</p>` : ''}
            <p style="font-size:16px;color:#333333;">Pozvánku do kalendára nájdeš v prílohe.</p>
          </td>
        </tr>
        ${
          acceptUrl || declineUrl
            ? `<tr>
          <td align="center" style="padding:20px;">
            ${buttons}
          </td>
        </tr>`
            : ''
        }
        <tr>
          <td align="center">
            <p><a href="${escapeHtml(matchUrl)}" target="_blank">Zobraziť zápas</a></p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
  <tr>
    <td>
      <hr>
      <p style="text-align:center;"><a href="${SITE_URL}" style="color:#000000;font-size:19px;text-decoration:none;">HramBedminton.sk</a></p>
      <p style="text-align:center;font-size:13px;">Tento e-mail bol vygenerovaný automaticky. Prosím, neodpovedaj naň.</p>
    </td>
  </tr>
</table>
</body>
</html>`;

  return {
    subject: `Pozvánka na zápas: ${match.name}`,
    html,
    text,
    attachments: [
      { fileName: 'zapas.ics', contentType: 'text/calendar; method=PUBLISH', content: calendar.toString() },
    ],
  };
}
