import { common, connectors } from "@agora/core/i18n";
import { connectorName } from "@agora/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Button, Description, Typography } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import { AdminGate, ErrorAlert, LoadingRows, SettingsScroll } from "@/components/admin/ui";
import { confirmAction } from "@/components/confirm-action";
import { ConnectorField } from "@/components/connector-field";
import { adminAgentsQuery, agentMcpQuery, type AgentMcp } from "@/lib/agents-admin";
import { api } from "@/lib/api";
import { withTap } from "@/lib/haptics";
import { tr } from "@/lib/i18n";

/* apps/web/src/components/admin/AgentMcpCredentials.tsx, as a form sheet. */

export default function AgentMcpCredentialsScreen() {
  const { agentId, name = "" } = useLocalSearchParams<{ agentId: string; name?: string }>();
  const agent = useQuery(adminAgentsQuery).data?.find((a) => a.id === agentId);
  const mcp = useQuery(agentMcpQuery(agentId));
  const server = mcp.data?.find((m) => m.name === name);
  return (
    <>
      <Stack.Screen options={{ title: tr(connectors).credentialsName(connectorName(name), agent?.name ?? "") }} />
      <AdminGate>
        <SettingsScroll>
          {server ? <Form key={server.name} agentId={agentId} server={server} /> : mcp.error ? <ErrorAlert error={mcp.error} /> : <LoadingRows rows={2} avatar={false} />}
        </SettingsScroll>
      </AdminGate>
    </>
  );
}

function Form({ agentId, server }: { agentId: string; server: AgentMcp }) {
  const t = tr(connectors);
  const c = tr(common);
  const qc = useQueryClient();
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [fileNames, setFileNames] = useState<Record<string, string>>({});
  const path = `/admin/hermes/agents/${agentId}/mcp/${encodeURIComponent(server.name)}/env`;
  const settled = () => qc.invalidateQueries({ queryKey: agentMcpQuery(agentId).queryKey });

  // The tools screen says the bot has its own credentials: no toast on success.
  const save = useMutation({
    mutationFn: () => api(path, { method: "PUT", body: JSON.stringify({ env: Object.fromEntries(Object.entries(values).filter(([, v]) => v)) }) }),
    onSuccess: () => router.back(),
    onSettled: settled,
  });
  const reset = useMutation({
    mutationFn: () => api(path, { method: "DELETE" }),
    onSuccess: () => router.back(),
    onSettled: settled,
  });
  const busy = save.isPending || reset.isPending;

  return (
    <>
      <Typography.Paragraph className="px-1">{t.credentialsIntro}</Typography.Paragraph>

      <View className="gap-3">
        {server.fields.map((f) => (
          <ConnectorField
            key={f.name}
            field={{ ...f, placeholder: server.ownVariables.includes(f.name) ? t.ownValue : t.instanceValue }}
            value={values[f.name] ?? ""}
            fileName={fileNames[f.name]}
            onChange={(value, fileName) => {
              setValues((vs) => ({ ...vs, [f.name]: value }));
              if (fileName !== undefined) setFileNames((ns) => ({ ...ns, [f.name]: fileName }));
            }}
          />
        ))}
        <Description>
          {t.credentialsKeep} {t.credentialsNote}
        </Description>
      </View>

      <ErrorAlert error={save.error ?? reset.error} />
      <Button size="lg" isDisabled={busy || !Object.values(values).some(Boolean)} onPress={withTap(() => save.mutate())}>
        {save.isPending ? c.inProgress : c.save}
      </Button>
      {server.ownVariables.length > 0 && (
        <Button
          size="lg"
          variant="ghost"
          isDisabled={busy}
          onPress={withTap(async () => {
            if (await confirmAction({ title: t.useInstanceTitle(connectorName(server.name)), description: t.useInstanceBody, action: t.useInstance })) reset.mutate();
          })}
        >
          {t.useInstance}
        </Button>
      )}
    </>
  );
}
