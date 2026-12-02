import { describe, expect, test } from "bun:test";
import { CODE_LENGTH, actualType, newLinkCode, normalizeHandle, plainText, readLinkCode } from "./imessage-text";

describe("plainText", () => {
  test("drops markdown marks, keeps the words", () => {
    expect(plainText("## Plan\n\n**Bold** and *italic*, `code` and ~~gone~~.")).toBe("Plan\n\nBold and italic, code and gone.");
  });

  test("lists become bullets, links keep their address", () => {
    expect(plainText("- one\n* two\n  - nested\n\nSee [the doc](https://x.dev/a).")).toBe("• one\n• two\n  • nested\n\nSee the doc (https://x.dev/a).");
  });

  test("code blocks keep their content without fences", () => {
    expect(plainText("Run:\n```bash\npnpm test\n```\nDone")).toBe("Run:\npnpm test\nDone");
  });

  test("a bare link stays as is, snake_case and 2*3 are untouched", () => {
    expect(plainText("[https://a.b](https://a.b) my_var_name 2*3*4")).toBe("https://a.b my_var_name 2*3*4");
  });
});

describe("handles and codes", () => {
  test("phone numbers and emails normalize", () => {
    expect(normalizeHandle(" +33 6 12-34-56-78 ")).toBe("+33612345678");
    expect(normalizeHandle("0033612345678")).toBe("+33612345678");
    expect(normalizeHandle("Lea@iCloud.com")).toBe("lea@icloud.com");
  });

  test("a code reads back whatever the spacing or case", () => {
    const code = newLinkCode();
    expect(code).toHaveLength(CODE_LENGTH);
    expect(readLinkCode(code.toLowerCase())).toBe(code);
    expect(readLinkCode(`${code.slice(0, 3)} - ${code.slice(3)}`)).toBe(code);
  });

  test("ordinary text is not a code", () => {
    expect(readLinkCode("Salut !")).toBeNull();
    expect(readLinkCode("bonjour")).toBeNull();
    expect(readLinkCode("ABC0O1")).toBeNull();
  });
});

describe("actualType", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
  test("an iPhone photo the bridge converted to JPEG but still calls HEIC", () => {
    expect(actualType(jpeg, "IMG_1234.heic", "image/heic")).toEqual({ name: "IMG_1234.jpg", mime: "image/jpeg" });
  });

  test("a file that is what it says, or that isn't recognized, is left alone", () => {
    expect(actualType(jpeg, "photo.jpg", "image/jpeg")).toEqual({ name: "photo.jpg", mime: "image/jpeg" });
    expect(actualType(new Uint8Array([0x25, 0x50, 0x44, 0x46]), "doc.pdf", "application/pdf")).toEqual({ name: "doc.pdf", mime: "application/pdf" });
  });

  test("a name without extension gets one", () => {
    expect(actualType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "piece-jointe", "application/octet-stream")).toEqual({ name: "piece-jointe.png", mime: "image/png" });
  });
});
