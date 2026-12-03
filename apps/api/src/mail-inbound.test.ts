import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { addressOf, dmarcPassed, htmlText, MAILBOX, mailboxesFor, mailboxSlug, signatureMatches } from "./mail-inbound";

const SECRET = `whsec_${Buffer.from("a-secret-of-thirty-two-bytes-ok!").toString("base64")}`;
const sign = (id: string, timestamp: string, body: string) =>
  `v1,${createHmac("sha256", Buffer.from(SECRET.slice(6), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64")}`;

describe("signatureMatches", () => {
  const body = '{"type":"email.received","data":{"email_id":"e1"}}';
  const now = 1_700_000_000_000;
  const timestamp = String(now / 1000);

  test("accepts Resend's signature", () => {
    expect(signatureMatches(SECRET, { id: "msg_1", timestamp, signature: sign("msg_1", timestamp, body) }, body, now)).toBe(true);
  });
  test("accepts one of several signatures", () => {
    expect(signatureMatches(SECRET, { id: "msg_1", timestamp, signature: `v1,AAAA ${sign("msg_1", timestamp, body)}` }, body, now)).toBe(true);
  });
  test("refuses a changed body, another id, or no signature", () => {
    const signature = sign("msg_1", timestamp, body);
    expect(signatureMatches(SECRET, { id: "msg_1", timestamp, signature }, body.replace("e1", "e2"), now)).toBe(false);
    expect(signatureMatches(SECRET, { id: "msg_2", timestamp, signature }, body, now)).toBe(false);
    expect(signatureMatches(SECRET, { id: "msg_1", timestamp }, body, now)).toBe(false);
  });
  test("refuses a replay", () => {
    expect(signatureMatches(SECRET, { id: "msg_1", timestamp, signature: sign("msg_1", timestamp, body) }, body, now + 10 * 60_000)).toBe(false);
  });
});

describe("addresses", () => {
  test("an agent's name gives its mailbox", () => {
    expect(mailboxSlug("Compta & Factures")).toBe("compta-factures");
    expect(mailboxSlug("Élodie")).toBe("elodie");
    expect(mailboxSlug("🤖")).toBe("agent");
    expect(MAILBOX.test(mailboxSlug("A very long agent name that goes on and on and on"))).toBe(true);
  });
  test("the recipients at the agents' domain give the mailboxes", () => {
    expect(
      mailboxesFor(["Théo <theo@e-do.studio>", "Compta <Compta+factures@agents.e-do.studio>", "rh@agents.e-do.studio", "x@other.agents.e-do.studio"], "agents.e-do.studio"),
    ).toEqual(["compta", "rh"]);
  });
  test("the sender's address", () => {
    expect(addressOf("Théo Daguier <Theo@E-Do.Studio>")).toBe("theo@e-do.studio");
    expect(addressOf("theo@e-do.studio")).toBe("theo@e-do.studio");
  });
});

test("DMARC must have passed", () => {
  expect(dmarcPassed({ spf: "pass", dkim: "pass", dmarc: "pass" })).toBe(true);
  expect(dmarcPassed({ dmarc: { result: "pass" } })).toBe(true);
  expect(dmarcPassed({ spf: "pass", dmarc: "fail" })).toBe(false);
  expect(dmarcPassed({ spf: "pass", dkim: "pass" })).toBe(false);
  expect(dmarcPassed(null)).toBe(false);
});

test("an HTML-only mail reads as text", () => {
  expect(htmlText("<style>p{}</style><p>Bonjour&nbsp;Théo</p><p>Facture <b>n°12</b></p>")).toBe("Bonjour Théo\nFacture n°12\n");
});

describe("mail decisions", () => {
  test("a mail-decision block is read and leaves the text", async () => {
    const { parseReply } = await import("./onboarding");
    const parsed = parseReply('C\'est fait.\n\n```mail-decision\n{"id": "m1", "decision": "accept", "always": true}\n```\n```mail-decision\n{"id": "m2", "decision": "refuse"}\n```');
    expect(parsed.text).toBe("C'est fait.");
    expect(parsed.mailDecisions).toEqual([
      { id: "m1", decision: "accept", always: true },
      { id: "m2", decision: "refuse" },
    ]);
  });
  test("a decision the block can't carry stays in the text", async () => {
    const { parseReply } = await import("./onboarding");
    const parsed = parseReply('```mail-decision\n{"id": "m1", "decision": "maybe"}\n```');
    expect(parsed.mailDecisions).toBeUndefined();
  });
  test("the note says whose mail it is", async () => {
    const { forwardedMailNote } = await import("./mail-inbound");
    expect(forwardedMailNote()).toContain("forwarded you a mail");
    expect(forwardedMailNote("factures@edf.fr")).toContain("A mail from factures@edf.fr reached your address");
  });
});
