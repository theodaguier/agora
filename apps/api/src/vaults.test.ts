import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import { db, schema } from "./db";
import {
  answerLoginRequest,
  askLogin,
  botContact,
  botRequestStatus,
  botSearch,
  cardBrand,
  createItem,
  decideVaultRequest,
  getVaultRequest,
  listItems,
  listSharedItems,
  listVaults,
  mergeSecret,
  personalVault,
  publicFields,
  REQUEST_TTL_MS,
  requestLogin,
  revealItem,
  revokeGrant,
  routineAwaits,
  updateItem,
  updateVault,
  vaultTurn,
  type VaultTurn,
} from "./vaults";

describe("vault items", () => {
  test("a card keeps only its brand and last 4 digits in its public fields", () => {
    const secret = mergeSecret("card", { number: "4242 4242 4242 4242", cvc: "123" });
    expect(secret).toEqual({ number: "4242424242424242", cvc: "123" });
    const fields = publicFields("card", { holder: "Théo", expiry: "04/29", number: "4242424242424242", last4: "0000" }, secret.number);
    expect(fields).toEqual({ holder: "Théo", expiry: "04/29", brand: "Visa", last4: "4242" });
  });
  test("brands", () => {
    expect(cardBrand("5555555555554444")).toBe("Mastercard");
    expect(cardBrand("378282246310005")).toBe("American Express");
    expect(cardBrand("9999999999999")).toBe("");
  });
  test("an empty secret keeps its value, null clears it, other kinds' secrets are dropped", () => {
    const before = { password: "old", notes: "n" };
    expect(mergeSecret("login", { password: "", notes: null, number: "4242424242424242" }, before)).toEqual({ password: "old" });
  });
  test("invalid card details are refused", () => {
    expect(() => mergeSecret("card", { number: "12" })).toThrow();
    expect(() => mergeSecret("card", { cvc: "12a" })).toThrow();
    expect(() => publicFields("card", { expiry: "13/30" })).toThrow();
  });
  test("a turn nobody started can't use the vault", () => {
    expect(vaultTurn(null)).toHaveProperty("error", "no_turn");
    expect(vaultTurn({ conversationId: "c", agentId: "a", requestedBy: null })).toHaveProperty("error", "no_turn");
    expect(vaultTurn({ conversationId: "c", agentId: "a", requestedBy: "u" })).toEqual({ conversationId: "c", agentId: "a", requestedBy: "u" });
  });
  test("a routine's run uses the vault for the person who created it", () => {
    const routine = { jobId: "j1", conversationId: "c", agentId: "a", userId: "u" };
    expect(vaultTurn(null, routine)).toEqual({ conversationId: "c", agentId: "a", requestedBy: "u", routine: "j1" });
    expect(vaultTurn(null, null)).toHaveProperty("error", "no_turn");
  });
});

describe.skipIf(process.env.AGORA_DB_TESTS !== "1")("vault access against PostgreSQL", () => {
  const p = crypto.randomUUID();
  const me = `${p}-me`, colleague = `${p}-colleague`, outsider = `${p}-outsider`;
  const dev = `${p}-dev`, other = `${p}-other-bot`;
  const conv = `${p}-conv`;
  const users = [me, colleague, outsider];
  let migrated = false;
  const announced: unknown[] = [];
  const announce = async (_c: string, e: unknown) => void announced.push(e);
  let loginId = "", cardId = "", contactId = "", colleagueVault = "", privateContactId = "";

  beforeAll(async () => {
    const result = await db.execute<{ name: string }>(sql`select current_database() as name`);
    if (result[0]?.name !== "agora_test") throw new Error("Database tests require an isolated database named agora_test");
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    migrated = true;
    await db.insert(schema.user).values(users.map((id) => ({ id, name: id.slice(-5), email: `${id}@example.invalid` })));
    await db.insert(schema.agent).values([dev, other].map((id) => ({ id, name: id.endsWith("dev") ? "Dev" : "Other", hermesProfile: id, avatarShape: "circle" as never, avatarColor: "blue" })));
    await db.insert(schema.agentAccess).values([{ userId: me, agentId: dev }]);
    await db.insert(schema.conversation).values({ id: conv, kind: "direct", createdBy: me });
    await db.insert(schema.conversationMember).values({ conversationId: conv, userId: me });

    const own = await personalVault(me);
    // Every bot reads it but the one excluded.
    await updateVault({ id: me }, own.id, { excludedAgentIds: [other] });
    loginId = (await createItem(me, own.id, { kind: "login", title: "mon-marche.fr", website: "https://mon-marche.fr", fields: { username: "theo" }, secret: { password: "hunter2" }, shared: false })).id;
    cardId = (await createItem(me, own.id, { kind: "card", title: "Carte pro", website: null, fields: { holder: "Théo", expiry: "04/29" }, secret: { number: "4242424242424242", cvc: "123" }, shared: false })).id;
    colleagueVault = (await personalVault(colleague)).id;
    contactId = (await createItem(colleague, colleagueVault, { kind: "contact", title: "Siège", website: null, fields: { name: "E-do", email: "a@b.c" }, secret: { notes: "private" }, shared: true })).id;
    privateContactId = (await createItem(colleague, colleagueVault, { kind: "contact", title: "Perso", website: null, fields: { name: "Moi" }, secret: {}, shared: false })).id;
  }, 60_000);

  // The connection is shared by every test file of the run: it isn't closed here.
  afterAll(async () => {
    if (!migrated) return;
    await db.delete(schema.vault).where(inArray(schema.vault.ownerId, users));
    await db.delete(schema.conversation).where(eq(schema.conversation.id, conv));
    await db.delete(schema.agent).where(inArray(schema.agent.id, [dev, other]));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
  }, 30_000);

  const turn = (agentId = dev, requestedBy = me): VaultTurn => ({ conversationId: conv, agentId, requestedBy });

  test("a person has one vault, their own: nobody else reads its items", async () => {
    const mine = await listVaults(me);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "personal", excludedAgentIds: [other] });
    await expect(listItems(outsider, colleagueVault)).rejects.toMatchObject({ status: 404 });
    await expect(listItems(me, colleagueVault)).rejects.toMatchObject({ status: 404 });
  });

  test("a colleague's shared item is listed for the others, without its secrets nor their private items", async () => {
    const seen = await listSharedItems(me);
    expect(seen.map((i) => i.id)).toEqual([contactId]);
    expect(seen[0]).toMatchObject({ shared: true, owner: { id: colleague } });
    expect(JSON.stringify(seen)).not.toContain("private");
    // Its owner doesn't get it twice, and only they reveal or change it.
    expect((await listSharedItems(colleague)).map((i) => i.id)).not.toContain(contactId);
    await expect(revealItem(me, colleagueVault, contactId)).rejects.toMatchObject({ status: 404 });
    await expect(updateItem(me, colleagueVault, contactId, { title: "x" })).rejects.toMatchObject({ status: 404 });
  });

  test("a bot the person excluded sees nothing, not even the organization's shared items", async () => {
    expect(await botSearch(turn(other))).toEqual([]);
    await expect(requestLogin(turn(other), loginId, "x", announce)).rejects.toMatchObject({ status: 404 });
    await expect(botContact(turn(other), contactId)).rejects.toMatchObject({ status: 404 });
  });

  test("any other bot reads the person's vault and the shared items, never a colleague's private ones", async () => {
    // `dev` was never added anywhere: a bot is allowed by default.
    const found = (await botSearch(turn(dev, me))).map((i) => i.id);
    expect(found).toEqual(expect.arrayContaining([loginId, cardId, contactId]));
    expect(found).not.toContain(privateContactId);
    await expect(botContact(turn(dev, me), privateContactId)).rejects.toMatchObject({ status: 404 });
    const contact = await botContact(turn(dev, me), contactId);
    expect(contact).toMatchObject({ name: "E-do", email: "a@b.c" });
    expect(JSON.stringify(contact)).not.toContain("private");
    // An item stops being shared: the others' bots lose it.
    await updateItem(colleague, colleagueVault, contactId, { shared: false });
    await expect(botContact(turn(dev, me), contactId)).rejects.toMatchObject({ status: 404 });
    await updateItem(colleague, colleagueVault, contactId, { shared: true });
  });

  test("a card's number and security code never reach a bot", async () => {
    const items = await botSearch(turn(), undefined, "card");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ last4: "4242", brand: "Visa", holder: "Théo", expiry: "04/29" });
    const raw = JSON.stringify(await botSearch(turn()));
    expect(raw).not.toContain("4242424242424242");
    expect(raw).not.toMatch(/"(number|cvc|password|notes)"/);
    expect(raw).not.toContain("hunter2");
    await expect(requestLogin(turn(), cardId, "pay", announce)).rejects.toMatchObject({ status: 400 });
    await expect(botContact(turn(), cardId)).rejects.toMatchObject({ status: 400 });
    // The person sees them.
    expect(await revealItem(me, (await listVaults(me))[0]!.id, cardId)).toEqual({ number: "4242424242424242", cvc: "123" });
  });

  test("an update without a new number keeps the card's last 4 digits", async () => {
    const own = (await listVaults(me))[0]!.id;
    const next = await updateItem(me, own, cardId, { fields: { holder: "T. Daguier", expiry: "05/30" }, secret: { number: "", cvc: "" } });
    expect(next.fields).toEqual({ holder: "T. Daguier", expiry: "05/30", brand: "Visa", last4: "4242" });
    expect(await revealItem(me, own, cardId)).toEqual({ number: "4242424242424242", cvc: "123" });
  });

  test("using a login asks the person: approve", async () => {
    const req = await requestLogin(turn(), loginId, "Commander les courses", announce);
    expect(announced.at(-1)).toEqual({ type: "vault.request", bot: "Dev", item: "mon-marche.fr", requestId: req.id });
    expect(await botRequestStatus(turn(), req.id)).toEqual({ status: "pending" });
    // Asking again reuses the pending request.
    expect((await requestLogin(turn(), loginId, "again", announce)).id).toBe(req.id);
    const dto = await getVaultRequest({ id: me }, req.id);
    expect(dto).toMatchObject({ status: "pending", agentName: "Dev", item: { title: "mon-marche.fr", username: "theo" }, requestedBy: me });
    expect(JSON.stringify(dto)).not.toContain("hunter2");
    // Nobody else answers.
    await expect(decideVaultRequest({ id: outsider }, req.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(decideVaultRequest({ id: outsider, role: "admin" }, req.id, true)).rejects.toMatchObject({ status: 403 });
    expect((await decideVaultRequest({ id: me }, req.id, true)).status).toBe("approved");
    expect(await botRequestStatus(turn(), req.id)).toEqual({ status: "approved", website: "https://mon-marche.fr", username: "theo", password: "hunter2" });
    // Another bot or conversation can't collect it.
    await expect(botRequestStatus(turn(other), req.id)).rejects.toMatchObject({ status: 404 });
    await expect(decideVaultRequest({ id: me }, req.id, false)).rejects.toMatchObject({ status: 409 });
  });

  test("using a login asks the person: deny", async () => {
    const req = await requestLogin(turn(), loginId, "x", announce);
    expect((await decideVaultRequest({ id: me }, req.id, false)).status).toBe("denied");
    expect(await botRequestStatus(turn(), req.id)).toEqual({ status: "denied" });
  });

  test("an unanswered request expires, and so does an answer the bot no longer waits for", async () => {
    const req = await requestLogin(turn(), loginId, "x", announce);
    await db.update(schema.vaultRequest).set({ createdAt: new Date(Date.now() - REQUEST_TTL_MS - 1000) }).where(eq(schema.vaultRequest.id, req.id));
    expect(await botRequestStatus(turn(), req.id)).toEqual({ status: "expired" });
    await expect(decideVaultRequest({ id: me }, req.id, true)).rejects.toMatchObject({ status: 409 });

    const gone = await requestLogin(turn(), loginId, "x", announce);
    await expect(decideVaultRequest({ id: me }, gone.id, true, () => false)).rejects.toMatchObject({ status: 409 });
    expect(await botRequestStatus(turn(), gone.id)).toEqual({ status: "expired" });
  });

  test("a login the bot doesn't have: the person types it on the card, it is saved and handed over", async () => {
    const own = (await listVaults(me))[0]!.id;
    await expect(askLogin(turn(), "pas une adresse", "x", announce)).rejects.toMatchObject({ status: 400 });
    // A bot that may read none of the person's vaults can't ask either.
    await expect(askLogin(turn(other), "https://impots.gouv.fr", "x", announce)).rejects.toMatchObject({ status: 403 });
    const req = await askLogin(turn(), "www.impots.gouv.fr/connexion", "Télécharger l'avis d'imposition", announce);
    expect(announced.at(-1)).toEqual({ type: "vault.request", bot: "Dev", item: "impots.gouv.fr", requestId: req.id, ask: true });
    // Asking again for the same site reuses it.
    expect((await askLogin(turn(), "https://www.impots.gouv.fr", "again", announce)).id).toBe(req.id);
    expect(await botRequestStatus(turn(), req.id)).toEqual({ status: "pending" });
    const dto = await getVaultRequest({ id: me }, req.id);
    expect(dto).toMatchObject({ kind: "ask", status: "pending", item: { id: null, title: "impots.gouv.fr", website: "https://www.impots.gouv.fr" } });
    expect(dto.vaults?.map((v) => v.id)).toEqual([own]);
    // Plain approval has nothing to give; only its person answers, in a vault the bot may read.
    await expect(decideVaultRequest({ id: me }, req.id, true)).rejects.toMatchObject({ status: 400 });
    await expect(answerLoginRequest({ id: outsider, role: "admin" }, req.id, { vaultId: own, username: "u", password: "p" })).rejects.toMatchObject({ status: 403 });
    await expect(answerLoginRequest({ id: me }, req.id, { vaultId: colleagueVault, username: "u", password: "p" })).rejects.toMatchObject({ status: 403 });
    const done = await answerLoginRequest({ id: me }, req.id, { vaultId: own, username: "theo.d", password: "s3cret" });
    expect(done).toMatchObject({ status: "approved", item: { title: "impots.gouv.fr", username: "theo.d" } });
    expect(JSON.stringify(done)).not.toContain("s3cret");
    expect(await botRequestStatus(turn(), req.id)).toEqual({ status: "approved", website: "https://www.impots.gouv.fr", username: "theo.d", password: "s3cret" });
    expect((await listItems(me, own)).map((i) => i.title)).toContain("impots.gouv.fr");
    await expect(answerLoginRequest({ id: me }, req.id, { vaultId: own, username: "u", password: "p" })).rejects.toMatchObject({ status: 409 });
  });

  test("a login typed after the bot gave up is kept, the request expires", async () => {
    const own = (await listVaults(me))[0]!.id;
    const req = await askLogin(turn(), "https://ameli.fr", "x", announce);
    expect((await answerLoginRequest({ id: me }, req.id, { vaultId: own, username: "u", password: "p" }, () => false)).status).toBe("expired");
    expect((await listItems(me, own)).map((i) => i.title)).toContain("ameli.fr");
    expect(await botRequestStatus(turn(), req.id)).toEqual({ status: "expired" });
  });

  test("a colleague's shared login is used with the approval of the person who asked the bot", async () => {
    const shared = await createItem(colleague, colleagueVault, { kind: "login", title: "compta.fr", website: "https://compta.fr", fields: { username: "edo" }, secret: { password: "team-pass" }, shared: true });
    const req = await requestLogin(turn(), shared.id, "Exporter les factures", announce);
    const dto = await getVaultRequest({ id: me }, req.id);
    expect(dto.vaultName).toBe(colleague.slice(-5));
    expect((await decideVaultRequest({ id: me }, req.id, true)).status).toBe("approved");
    expect(await botRequestStatus(turn(), req.id)).toMatchObject({ status: "approved", password: "team-pass" });
  });

  test("an item shared with one colleague reaches them and their bots only, and only its owner sees with whom", async () => {
    const own = (await listVaults(me))[0]!.id;
    const item = await createItem(me, own, { kind: "login", title: "orange.fr", website: "https://orange.fr", fields: { username: "theo" }, secret: { password: "box-pass" }, shared: false, sharedWith: [colleague, me, "nobody"] });
    // Unknown people and its owner are dropped.
    expect(item.sharedWith).toEqual([colleague]);
    const seen = (await listSharedItems(colleague)).find((i) => i.id === item.id);
    expect(seen).toMatchObject({ owner: { id: me }, sharedWith: [] });
    expect((await listSharedItems(outsider)).map((i) => i.id)).not.toContain(item.id);
    await db.insert(schema.agentAccess).values({ userId: colleague, agentId: dev }).onConflictDoNothing();
    expect((await botSearch(turn(dev, colleague))).map((i) => i.id)).toContain(item.id);
    expect((await botSearch(turn(dev, outsider))).map((i) => i.id)).not.toContain(item.id);
    // Its colleague's bot uses it with the colleague's approval, never seeing it otherwise.
    const req = await requestLogin(turn(dev, colleague), item.id, "Facture du mois", announce);
    expect((await decideVaultRequest({ id: colleague }, req.id, true)).status).toBe("approved");
    expect(await botRequestStatus(turn(dev, colleague), req.id)).toMatchObject({ status: "approved", password: "box-pass" });
    await expect(revealItem(colleague, own, item.id)).rejects.toMatchObject({ status: 404 });
    // Shared with the organization instead: the list of colleagues goes.
    expect((await updateItem(me, own, item.id, { shared: true })).sharedWith).toEqual([]);
    expect((await botSearch(turn(dev, outsider))).map((i) => i.id)).toContain(item.id);
    // Made private again: nobody else.
    await updateItem(me, own, item.id, { shared: false, sharedWith: [] });
    expect((await botSearch(turn(dev, colleague))).map((i) => i.id)).not.toContain(item.id);
  });

  test("allowed once and for all: the bot's next requests are approved at once and said, until taken back", async () => {
    const req = await requestLogin(turn(), loginId, "Relevé du mois", announce);
    expect((await decideVaultRequest({ id: me }, req.id, true, () => true, true)).status).toBe("approved");
    const own = (await listVaults(me))[0]!.id;
    expect((await listItems(me, own)).find((i) => i.id === loginId)?.grants).toEqual([{ agentId: dev, agentName: "Dev" }]);
    const next = await requestLogin(turn(), loginId, "Relevé du mois suivant", announce);
    expect(next.status).toBe("approved");
    expect(announced.at(-1)).toEqual({ type: "vault.used", bot: "Dev", item: "mon-marche.fr" });
    expect(await botRequestStatus(turn(), next.id)).toMatchObject({ status: "approved", password: "hunter2" });
    // For this person only: a colleague's turn with the same bot still asks.
    await revokeGrant(outsider, loginId, dev);
    expect((await listItems(me, own)).find((i) => i.id === loginId)?.grants).toHaveLength(1);
    await revokeGrant(me, loginId, dev);
    expect((await requestLogin(turn(), loginId, "x", announce)).status).toBe("pending");
  });

  test("a code session its person started themself (no bot) reads their vault, through the same cards, without a standing permission", async () => {
    const session: VaultTurn = { conversationId: conv, agentId: null, requestedBy: me };
    // Excluding a bot doesn't concern it: the person runs it.
    expect((await botSearch(session)).map((i) => i.id)).toEqual(expect.arrayContaining([loginId, contactId]));
    await expect(requestLogin(session, cardId, "x", announce)).rejects.toMatchObject({ status: 400 });
    const req = await requestLogin(session, loginId, "Se connecter", announce);
    expect(req).toMatchObject({ status: "pending", agentId: null });
    expect(announced.at(-1)).toMatchObject({ type: "vault.request", bot: expect.stringMatching(/session/i) });
    // Asked again: the same card; a bot's request isn't mixed with it.
    expect((await requestLogin(session, loginId, "Encore", announce)).id).toBe(req.id);
    await expect(botRequestStatus(turn(), req.id)).rejects.toMatchObject({ status: 404 });
    expect((await getVaultRequest({ id: me }, req.id)).agentId).toBeNull();
    // « Don't ask again » has no bot to hold: the next request still asks.
    expect((await decideVaultRequest({ id: me }, req.id, true, () => true, true)).status).toBe("approved");
    expect(await botRequestStatus(session, req.id)).toMatchObject({ status: "approved", password: "hunter2" });
    expect((await requestLogin(session, loginId, "Plus tard", announce)).status).toBe("pending");
    // A site with no login: typed on the card, saved in the person's vault, handed to the session.
    const own = (await listVaults(me))[0]!.id;
    const ask = await askLogin(session, "https://www.cosmos.so/login", "Chercher des références", announce);
    const done = await answerLoginRequest({ id: me }, ask.id, { vaultId: own, username: "theo", password: "cosmos-pass", always: true });
    expect(done).toMatchObject({ status: "approved", agentId: null });
    expect(await botRequestStatus(session, ask.id)).toMatchObject({ status: "approved", username: "theo", password: "cosmos-pass" });
  });

  test("a routine's run: its requests wait on the card, then a standing permission lets it run alone", async () => {
    const run: VaultTurn = { ...turn(), routine: "job-1" };
    const own = (await listVaults(me))[0]!.id;
    const ask = await askLogin(run, "https://www.sosh.fr", "Facture mensuelle", announce);
    expect(routineAwaits(ask.id)).toBe(true);
    // Answered with « don't ask again »: saved, handed over, and the next runs use it at once.
    const done = await answerLoginRequest({ id: me }, ask.id, { vaultId: own, username: "theo", password: "sosh-pass", always: true }, (r) => routineAwaits(r.id));
    expect(done.status).toBe("approved");
    const next = await requestLogin(run, done.item.id!, "Facture du mois suivant", announce);
    expect(next.status).toBe("approved");
    expect(await botRequestStatus(run, next.id)).toMatchObject({ status: "approved", password: "sosh-pass" });
  });
});
