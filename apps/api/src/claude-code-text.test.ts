import { describe, expect, test } from "bun:test";
import { replyText } from "./claude-code";

const start = (type: string) => ({ type: "content_block_start", content_block: { type } });
const delta = (text: string) => ({ type: "content_block_delta", delta: { type: "text_delta", text } });

describe("replyText", () => {
  test("a text block written after a tool call starts a new paragraph", () => {
    const text = replyText();
    const events = [start("text"), delta("Je cherche"), delta(" dans ton coffre-fort."), start("tool_use"), start("text"), delta("Aucun identifiant.")];
    expect(events.map(text).filter(Boolean).join("")).toBe("Je cherche dans ton coffre-fort.\n\nAucun identifiant.");
  });

  test("the first block gets no leading break, other events give no text", () => {
    const text = replyText();
    expect(text(start("tool_use"))).toBeNull();
    expect(text(start("text"))).toBeNull();
    expect(text(delta("Bonjour"))).toBe("Bonjour");
  });
});
