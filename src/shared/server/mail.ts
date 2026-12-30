/** Sending email. The only file that knows the mail service (Maileroo). */

export type Mail = { to: { address: string; name: string }; subject: string; text: string };
export type Mailer = { send(mail: Mail): Promise<void> };

export class MailError extends Error {
  /** True: the service refused this email, trying again does not help. */
  constructor(message: string, public readonly permanent: boolean) {
    super(message);
    this.name = "MailError";
  }
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** https://maileroo.com/docs/api-reference/emails/send-email */
export function createMaileroo(apiKey: string, from: string, fetcher: Fetcher = (url, init) => fetch(url, init)): Mailer {
  return {
    async send({ to, subject, text }) {
      let response: Response;
      try {
        response = await fetcher("https://smtp.maileroo.com/api/v2/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({
            from: { address: from, display_name: "Helpdesk" },
            to: [{ address: to.address, display_name: to.name }],
            subject: subject.slice(0, 255),
            plain: text,
            tracking: false, // no tracking pixel or rewritten links in internal mail
          }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        throw new MailError("Maileroo could not be reached", false);
      }
      const body = (await response.json().catch(() => null)) as { success?: unknown; message?: unknown } | null;
      if (response.ok && body?.success === true) return;
      // A wrong key (401, 403) or a busy service (429, 5xx) can be fixed. A refused email cannot.
      const permanent = response.status === 400 || response.status === 422 || (response.ok && body?.success === false);
      throw new MailError(`Maileroo answered ${response.status}: ${String(body?.message ?? "").slice(0, 200)}`, permanent);
    },
  };
}
