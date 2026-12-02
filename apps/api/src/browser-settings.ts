import type { BrowserSettings } from "@agora/core";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";

/** Settings › Browser (browser-exit.ts), in the company settings. */
const KEY = "browser";
const { setting } = schema;

export async function browserSettings(): Promise<BrowserSettings> {
  const [row] = await db.select({ value: setting.value }).from(setting).where(eq(setting.key, KEY));
  try {
    const v = row ? JSON.parse(row.value) : {};
    return { exitHostId: typeof v.exitHostId === "string" ? v.exitHostId : null };
  } catch {
    return { exitHostId: null };
  }
}

export async function saveBrowserSettings(next: BrowserSettings, userId: string | null) {
  const value = JSON.stringify(next);
  await db.insert(setting).values({ key: KEY, value, updatedBy: userId }).onConflictDoUpdate({ target: setting.key, set: { value, updatedBy: userId } });
}

/** The machine the browsers go out through, if any: it is theirs, the agents don't get it for their own SSH. */
export const browserExitHostId = async () => (await browserSettings()).exitHostId;
