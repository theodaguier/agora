import { common, connectors } from "@agora/core/i18n";
import type { McpEnvField } from "@agora/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ConnectorField } from "@/components/ConnectorField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldDescription, FieldGroup } from "@/components/ui/field";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { confirmAction } from "@/lib/confirm";
import { ErrorText } from "./ui";

/** A server of the instance as an agent sees it (GET /admin/hermes/agents/:id/mcp). */
export type AgentMcp = {
  name: string;
  url?: string;
  command?: string;
  instanceEnabled: boolean;
  enabled: boolean;
  /** A local server's variables: what the agent can have values of its own for. */
  fields: McpEnvField[];
  ownVariables: string[];
};

/** A bot's own credentials for a local connector, in place of the instance's (kept by Agora, whatever the bot's engine). */
export function AgentMcpCredentials({ agentId, botName, server, onClose }: { agentId: string; botName: string; server: AgentMcp | null; onClose: () => void }) {
  return (
    <Dialog open={!!server} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">{server && <Form key={server.name} agentId={agentId} botName={botName} server={server} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function Form({ agentId, botName, server, onClose }: { agentId: string; botName: string; server: AgentMcp; onClose: () => void }) {
  const t = useT(connectors);
  const c = useT(common);
  const qc = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [fileNames, setFileNames] = useState<Record<string, string>>({});
  const path = `/admin/hermes/agents/${agentId}/mcp/${encodeURIComponent(server.name)}/env`;
  const settled = () => qc.invalidateQueries({ queryKey: ["hermes", "agent-mcp", agentId] });

  const save = useMutation({
    mutationFn: () => api(path, { method: "PUT", body: JSON.stringify({ env: Object.fromEntries(Object.entries(values).filter(([, v]) => v)) }) }),
    onSuccess: onClose,
    onSettled: settled,
    // The row says the bot has its own credentials; a failure shows next to the button.
    meta: { error: false },
  });
  const reset = useMutation({
    mutationFn: () => api(path, { method: "DELETE" }),
    onSuccess: onClose,
    onSettled: settled,
    meta: { error: false },
  });
  const busy = save.isPending || reset.isPending;

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <DialogHeader>
        <DialogTitle>{t.credentialsName(server.name, botName)}</DialogTitle>
        <DialogDescription>{t.credentialsIntro}</DialogDescription>
      </DialogHeader>

      <FieldGroup className="gap-4">
        {server.fields.map((f) => (
          <ConnectorField
            key={f.name}
            id={`${server.name}-${f.name}`}
            field={{ ...f, placeholder: server.ownVariables.includes(f.name) ? t.ownValue : t.instanceValue }}
            value={values[f.name] ?? ""}
            fileName={fileNames[f.name]}
            onChange={(value, fileName) => {
              setValues((vs) => ({ ...vs, [f.name]: value }));
              if (fileName !== undefined) setFileNames((ns) => ({ ...ns, [f.name]: fileName }));
            }}
          />
        ))}
        <FieldDescription className="text-xs">
          {t.credentialsKeep} {t.credentialsNote}
        </FieldDescription>
      </FieldGroup>

      <ErrorText error={save.error ?? reset.error} />
      <DialogFooter>
        {server.ownVariables.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="sm:mr-auto"
            disabled={busy}
            onClick={async () => (await confirmAction({ title: t.useInstanceTitle(server.name), description: t.useInstanceBody, action: t.useInstance })) && reset.mutate()}
          >
            {t.useInstance}
          </Button>
        )}
        <DialogClose render={<Button variant="outline" />}>{c.cancel}</DialogClose>
        <Button type="submit" disabled={busy || !Object.values(values).some(Boolean)}>
          {save.isPending ? c.inProgress : c.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
