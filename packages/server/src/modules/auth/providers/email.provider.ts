import { Inject, Injectable, Scope } from 'graphql-modules';
import type { EmailMessage } from '../../../auth/emails.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';

const SEND_TIMEOUT_MS = 10_000;

/** The email was not sent. Says how the provider answered, never who the email was for. */
export class EmailNotSentError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'EmailNotSentError';
  }
}

type EmailSettings = NonNullable<Environment['email']>;

/** The request that sends `message` with each provider. */
const REQUESTS = {
  postmark: ({ apiKey, from }: EmailSettings, message: EmailMessage) => ({
    url: 'https://api.postmarkapp.com/email',
    headers: { 'X-Postmark-Server-Token': apiKey, Accept: 'application/json' },
    body: {
      From: from,
      To: message.to,
      Subject: message.subject,
      TextBody: message.text,
      HtmlBody: message.html,
      MessageStream: 'outbound',
      // Tracking would send the reader, and the secret in the link, through the provider's servers.
      TrackOpens: false,
      TrackLinks: 'None',
    },
  }),
  resend: ({ apiKey, from }: EmailSettings, message: EmailMessage) => ({
    url: 'https://api.resend.com/emails',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: {
      from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html,
    },
  }),
};

/** Sends the emails of `src/auth/emails.ts` through the provider `EMAIL_PROVIDER` names. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class EmailProvider {
  constructor(@Inject(ENVIRONMENT) private env: Environment) {}

  /** Whether this server can send email at all. */
  public get isConfigured(): boolean {
    return !!this.env.email;
  }

  /** Resolves once the provider accepted the email, and throws {@link EmailNotSentError} if not. */
  public async send(message: EmailMessage): Promise<void> {
    const settings = this.env.email;
    if (!settings) {
      throw new EmailNotSentError('EMAIL_PROVIDER is not configured');
    }
    if (settings.provider === 'console') {
      // Local development only (`environment.ts` sees to that). Not through the logger, which
      // would redact the address and the link, the two things this is for.
      // oxlint-disable-next-line no-console
      console.log(`\n--- Email to ${message.to}: ${message.subject}\n${message.text}---\n`);
      return;
    }

    const { url, headers, body } = REQUESTS[settings.provider](settings, message);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch (error) {
      throw new EmailNotSentError(`The email provider ${settings.provider} could not be reached`, {
        cause: error,
      });
    }
    if (!response.ok) {
      // The answer's text may repeat the address, so only its status is kept.
      await response.body?.cancel();
      throw new EmailNotSentError(
        `The email provider ${settings.provider} answered with status ${response.status}`,
      );
    }
  }
}
