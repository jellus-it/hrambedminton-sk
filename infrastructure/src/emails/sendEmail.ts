import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

const sesClient = new SESv2Client({});

export interface EmailAttachment {
  fileName: string;
  contentType: string;
  content: string;
}

export interface Email {
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

/**
 * Address with a display name for email headers, e.g. "HramBedminton.sk" <noreply@hrambedminton.sk>.
 * The name is quoted, because characters like the dot are not allowed unquoted. A name with non-ASCII characters
 * is encoded as an RFC 2047 encoded word, which SES requires. Without a name, returns the address as it is.
 */
export function formatAddress(address: string, name?: string): string {
  const trimmedName = (name || '').trim();

  if (trimmedName === '') {
    return address;
  }

  const isPrintableAscii = [...trimmedName].every((char) => char >= ' ' && char <= '~');

  if (isPrintableAscii) {
    return `"${trimmedName.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}" <${address}>`;
  }

  return `=?UTF-8?B?${Buffer.from(trimmedName, 'utf8').toString('base64')}?= <${address}>`;
}

/**
 * Sends one email through Amazon SES. Used by all email templates. from can include a display name,
 * see formatAddress.
 */
export async function sendEmail(from: string, to: string, email: Email): Promise<void> {
  await sesClient.send(
    new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: email.subject, Charset: 'UTF-8' },
          Body: {
            Html: { Data: email.html, Charset: 'UTF-8' },
            Text: { Data: email.text, Charset: 'UTF-8' },
          },
          Attachments: email.attachments?.map((attachment) => ({
            FileName: attachment.fileName,
            ContentType: attachment.contentType,
            RawContent: new TextEncoder().encode(attachment.content),
          })),
        },
      },
    })
  );
}

/**
 * Escapes text for use in HTML, so user input (match name, description, ...) cannot add markup.
 */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
