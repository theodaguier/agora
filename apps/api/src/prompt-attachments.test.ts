import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withAttachments, type AttachmentRow } from "./prompt";

const file = (path: string, mime: string, name = "f"): AttachmentRow =>
  ({ id: name, path, mime, name, size: 2048 }) as unknown as AttachmentRow;

describe("withAttachments", () => {
  test("no Whisper (dev, tests): a voice message reaches the bot as a file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agora-voice-"));
    const path = join(dir, "Audio Message.caf");
    await writeFile(path, "not really audio");
    const out = await withAttachments("", [file(path, "audio/x-caf", "Audio Message.caf")]);
    expect(out.text).toContain("read_attachment");
    expect(out.text).toContain(path);
    expect(out.text).not.toContain("transcribed");
  });

  test("text alone is left as is", async () => {
    expect(await withAttachments("Salut", [])).toEqual({ text: "Salut", images: [] });
  });
});
