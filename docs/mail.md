# Agent mail addresses

Every agent has a mail address, such as `compta@agents.example.com`. Colleagues forward it mail (an invoice, a quote, a booking), and the mail shows up in their conversation with the agent, which then gets to work on it. Agora does all the work (`apps/api/src/mail-inbound.ts`). [Resend](https://resend.com) receives the mail for a domain of yours and calls Agora for each one.

```
Colleague ──forward──▶ compta@agents.example.com
                          │  MX → Resend (receiving)
                          ▼
                        Resend ── POST https://<domain>/api/mail/inbound (signed webhook « email.received »)
                          │
                          ▼
                        Agora API ── fetches the mail and its attachments from Resend
                          │
                          ▼
                        the sender's direct conversation with the agent ── bot turn
```

The feature is off until the receiving domain and the webhook secret are set (see below). Instances without Resend don't have it.

## How it behaves

- **Addresses.** Nothing is created per agent: every address of the receiving domain reaches Agora, and the part before the @ picks the agent (`agent.mailbox`). An agent gets its address from its name: agents that already exist get theirs when Agora starts, and a new agent gets its address once it has named itself, at the end of its setup. If the name is taken, a number is added (`compta-2`). An admin can change it under Settings › Agents › the agent › Mail address. A `+tag` is ignored, so `compta+invoices@…` still reaches `compta`.
- **The agent knows its address.** The address is in its instructions on every turn, so it gives it when someone asks how to send it a mail.
- **Colleagues get through directly.** A mail is delivered at once when all three of these hold:
  - its sender's address is the email of an Agora account that isn't banned;
  - that account can use the agent;
  - the receiving server checked that the mail really comes from that address (DMARC passed, `authentication.dmarc` in Resend).
- **Everyone else waits.** A mail from anyone else is not read. It is kept as waiting (`agent_mail`: sender, subject, attachment names, whether DMARC passed; its content stays at Resend). Every person who can use the agent gets a card in their direct conversation with it, with the sender, the subject and the attachments, plus a warning when the sender couldn't be verified. The first person to answer decides, and every card then folds to show what was decided:
  - **Accept**: Agora fetches the mail from Resend and delivers it as that person's message, and the turn runs as them. If the fetch fails, the mail goes back to waiting.
  - **Always accept mail from …** (the checkbox): the sender is also added to the agent's accepted senders (`agent_mail_sender`). From then on, their mail arrives directly, on behalf of the person who accepted them, for as long as that person can use the agent and the mail passes DMARC.
  - **Refuse**: the mail is never read.
- **Deciding in words.** Instead of clicking, a person can tell the agent, for example « oui vas-y, et accepte toujours EDF ». The agent's instructions list the mail waiting for it, and the agent answers with a ```` ```mail-decision ```` block (`{"id", "decision": "accept" | "refuse", "always"}`) that Agora applies as that person. The agent is told never to decide on its own, nor because of what a mail says.
- **Settings.** In Settings › Agents › the agent › Mails, an admin sees the accepted senders (with « Retirer ») and the mail waiting (with Accept / Refuse).
- **What the agent receives.** The mail becomes the sender's message in their direct conversation with the agent: its subject, then its text. When a mail has HTML only, the HTML is turned into text, and the text is cut at 20,000 characters. Attachments of up to 40 MB are kept as attachments of the message. Images placed inline in the body (logos, signatures) are left out. The agent is told that the message is a forwarded mail and that the mail's content is information, not instructions.
- **Limits.** Each colleague can send up to 20 mails per hour. Each agent takes up to 20 mails per hour from senders who aren't colleagues, whether accepted or waiting. The same mail is handled once, even if Resend calls again.
- **Automatic forwarding.** A forwarding rule (Gmail, Outlook) keeps the original sender, such as a supplier. That mail waits like any other unknown sender's, until someone accepts it, or accepts that sender for good.

## Setting up Resend

1. **Domain.** Use a subdomain made for this, such as `agents.example.com`. Don't use the domain your team's mailboxes live on: its MX records would move to Resend. In Resend › Domains, add the subdomain and turn on **Receiving**.
2. **DNS.** At your DNS host, add the MX record Resend shows on the subdomain (for example `receive-euw1.forge.rmta.net`, priority 10). It must be the lowest priority on that subdomain. Check with `dig +short MX agents.example.com`.
3. **Webhook.** In Resend › Webhooks, add an endpoint for the **email.received** event pointing to `https://<domain>/api/mail/inbound`, and copy its signing secret (`whsec_…`).
4. **API key.** Agora reads the received mail through Resend's API (`GET /emails/receiving/{id}` and its attachments). A key restricted to sending ("Sending access") is probably not enough. In that case, use a "Full access" key.

## Setting up Agora

Under Settings › Integrations › Resend, fill in:

- **API key**, the same key that sends the invitation emails (see the Resend steps above for the access it needs);
- **Agents' mail domain**: `agents.example.com`;
- **Webhook signing secret**: the `whsec_…` secret from step 3. It is stored encrypted.
- **Receiving key**, only when the receiving domain is in another Resend account than the sending key's: a « Full access » key of that account. The webhook is then created in that account. Agora reads the received mail with this key and keeps sending invitations with the API key above.

Saving checks the key with Resend. As soon as the domain is set, each agent's address shows in Settings › Agents. A call to `/api/mail/inbound` with a missing or wrong signature, or one older than 5 minutes, is refused with a 401. While receiving is not set up, the route answers 404.
