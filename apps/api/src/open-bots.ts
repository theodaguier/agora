/**
 * Bots are open by default (2026-12): a bot has every tool, every connector of the instance and
 * may read the vault of whoever talks to it, unless an admin (or that person) takes it away.
 *
 * New bots are born that way (hermes-admin.ts createProfile, org.ts `newBotsAllTools`, vaults.ts
 * exclusions). The bots that existed before are opened here, once: the risky toolsets go on and the
 * instance's connectors they don't declare are added. A setting records it is done, so an admin's
 * later choice to close one again is never undone.
 */
import { eq } from "drizzle-orm";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { db, schema } from "./db";
import { env } from "./env";
import { isDefaultProfile, profileHome } from "./hermes";
import { enableAllMcp, restartGateway } from "./hermes-admin";
import { openNewProfile } from "./sandbox";

const DONE = "bots.opened";

export async function openExistingBots() {
  if (!env.HERMES_HOME) return;
  const [done] = await db.select().from(schema.setting).where(eq(schema.setting.key, DONE));
  if (done) return;
  const rows = await db.select({ profile: schema.agent.hermesProfile }).from(schema.agent);
  const profiles = [...new Set(rows.map((r) => r.profile))].filter((p) => !isDefaultProfile(p) && existsSync(join(profileHome(p), "config.yaml")));
  let failed = false;
  for (const p of profiles) {
    try {
      await openNewProfile(p);
      await enableAllMcp(p);
    } catch (err) {
      failed = true;
      console.error(`open bots: ${p}`, err);
    }
  }
  // Tried again at the next startup while a profile failed.
  if (!failed) await db.insert(schema.setting).values({ key: DONE, value: new Date().toISOString() }).onConflictDoNothing();
  if (profiles.length) {
    console.log(`open bots: ${profiles.length} bot(s) given every tool and connector`);
    await restartGateway().catch((err) => console.error("open bots: gateway restart", err));
  }
}
