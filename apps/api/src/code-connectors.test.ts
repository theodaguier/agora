import { expect, test } from "bun:test";
import { failedConnectors } from "./code-sessions";

test("reconnects the failed connectors of an mcp_status answer, never Agora's own", () => {
  const response = {
    mcpServers: [
      { name: "figma", status: "failed", error: "Connector figma unavailable" },
      { name: "notion", status: "connected" },
      { name: "linear", status: "needs-auth" },
      { name: "agora", status: "failed" },
      { status: "failed" },
    ],
  };
  expect(failedConnectors(response)).toEqual(["figma"]);
  expect(failedConnectors(undefined)).toEqual([]);
  expect(failedConnectors({})).toEqual([]);
});
