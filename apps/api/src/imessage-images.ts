/**
 * Charts, key figures and tables a bot shows, drawn as a PNG for Messages (imessage.ts): the app's
 * card (its title, a hairline, the subtitle, the data) on a white rounded card, in Geist. Drawn by
 * satori (layout to SVG) and resvg (SVG to PNG): no browser, nothing leaves the server.
 */
import { CHART_COLORS, chartLabel, funnelSteps, pieSlices, withUnit, type ChartView, type StatsView, type TableView, type ViewBlock } from "@agora/core";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import type { Locale } from "./i18n";
import { MAX_IMAGE_COLUMNS as MAX_COLUMNS, MAX_IMAGE_ROWS as MAX_ROWS } from "./imessage-views";

/** Layout width: 270 points on the phone, drawn twice as large, rendered at twice that. */
const WIDTH = 540;
const SCALE = 2;
const INNER = WIDTH - 56;

const INK = "#0A0A0A";
const MUTED = "#737373";
const LINE = "#EBEBEB";
const TRACK = "#F0F0F0";

type Node = { type: string; props: { style?: Record<string, unknown>; children?: unknown; [key: string]: unknown } };
type Child = Node | string | null | false | undefined;

const div = (style: Record<string, unknown>, ...children: Child[]): Node => ({
  type: "div",
  props: { style: { display: "flex", ...style }, children: children.filter((c) => c !== null && c !== false && c !== undefined && c !== "") },
});

/** Emoji aren't in the font: left out rather than drawn as boxes. */
const clean = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").trim();
const clip = (s: string, max: number) => {
  const t = clean(s);
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

let fonts: Promise<{ name: string; data: ArrayBuffer; weight: 400 | 500; style: "normal" }[]> | null = null;
const loadFonts = () =>
  (fonts ??= Promise.all(
    (["latin", "latin-ext"] as const).flatMap((subset) =>
      ([400, 500] as const).map(async (weight) => ({
        name: "Geist",
        weight,
        style: "normal" as const,
        data: await Bun.file(Bun.resolveSync(`@fontsource/geist/files/geist-${subset}-${weight}-normal.woff`, import.meta.dir)).arrayBuffer(),
      })),
    ),
  ));

const numbers = (locale: Locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const valueText = (n: number, unit: string | undefined, locale: Locale) => withUnit(numbers(locale).format(n), unit, locale, n);

/** lucide « chart-column », the app's icon for a chart of no known source. */
const ICON = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#737373" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>',
)}`;

function card(view: ViewBlock, content: Node) {
  return div(
    { flexDirection: "column", width: WIDTH, background: "#FFFFFF", border: "2px solid #E5E5EA", borderRadius: 36, overflow: "hidden", fontFamily: "Geist", color: INK },
    div(
      { alignItems: "flex-start", gap: 16, padding: "24px 28px", borderBottom: `2px solid ${LINE}` },
      { type: "img", props: { src: ICON, width: 32, height: 32, style: { marginTop: 2 } } },
      div({ flex: 1, fontSize: 26, fontWeight: 500, lineHeight: 1.4 }, clip(view.title ?? "", 160)),
    ),
    div(
      { flexDirection: "column", gap: 24, padding: "24px 28px 28px" },
      view.subtitle ? div({ fontSize: 24, lineHeight: 1.35, color: MUTED }, clip(view.subtitle, 200)) : null,
      content,
    ),
  );
}

const bar = (share: number, color: string) =>
  div({ height: 16, width: "100%", borderRadius: 8, background: TRACK }, div({ height: 16, width: `${Math.max(0, Math.min(1, share)) * 100}%`, borderRadius: 8, background: color }));

const legend = (series: { name: string; color: string }[]) =>
  div(
    { flexWrap: "wrap", gap: 24, fontSize: 22, color: MUTED },
    ...series.map((s) => div({ alignItems: "center", gap: 10 }, div({ width: 16, height: 16, borderRadius: 4, background: s.color }), clip(s.name, 30))),
  );

/** One row per label, its value written out and its bar under it: the app's BarRows. */
function rowsChart(view: ChartView, locale: Locale) {
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  if (view.chart === "pie") {
    const slices = pieSlices(view, locale === "fr" ? "Autres" : "Others");
    const total = slices.reduce((s, x) => s + x.value, 0) || 1;
    return div(
      { flexDirection: "column", gap: 20 },
      ...slices.map((s) =>
        div(
          { flexDirection: "column", gap: 8 },
          div({ fontSize: 26, gap: 24 }, div({ flex: 1 }, clip(chartLabel(s.label, locale), 32)), `${percent.format(s.value / total)}`),
          bar(s.value / total, s.color.light),
        ),
      ),
    );
  }
  const series = view.series.map((s, i) => ({ name: s.name, color: CHART_COLORS[i]!.light, values: s.values.map((v) => v ?? 0) }));
  const several = series.length > 1;
  const max = Math.max(0, ...series.flatMap((s) => s.values)) || 1;
  const steps = view.chart === "funnel" && !several ? funnelSteps(view, 0) : null;
  const shown = view.labels.slice(0, MAX_ROWS);
  return div(
    { flexDirection: "column", gap: 20 },
    several ? legend(series) : null,
    ...shown.map((label, j) => {
      const figure = several
        ? ""
        : valueText(series[0]!.values[j]!, view.unit, locale) + (steps && j > 0 ? ` (${percent.format(steps[j]!.ofFirst)})` : "");
      return div(
        { flexDirection: "column", gap: 8 },
        div({ fontSize: 26, gap: 24 }, div({ flex: 1 }, clip(chartLabel(label, locale), 32)), figure),
        ...series.map((s) => bar(s.values[j]! / max, s.color)),
      );
    }),
  );
}

/** A line or area over time: the curve, its top and bottom values, the first and last dates. */
function lineChart(view: ChartView, locale: Locale) {
  const H = 240;
  const series = view.series.map((s, i) => ({ name: s.name, color: CHART_COLORS[i]!.light, values: s.values }));
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const top = Math.max(0, ...all);
  const bottom = Math.min(0, ...all);
  const span = top - bottom || 1;
  const n = view.labels.length;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * INNER : INNER / 2);
  const y = (v: number) => H - ((v - bottom) / span) * H;
  const grid = [0, 0.5, 1].map((f) => `<line x1="0" x2="${INNER}" y1="${H * f}" y2="${H * f}" stroke="${TRACK}" stroke-width="2"/>`).join("");
  const paths = series
    .map((s) => {
      const points = s.values.flatMap((v, i) => (v === null ? [] : [`${x(i).toFixed(1)},${y(v).toFixed(1)}`]));
      if (!points.length) return "";
      const line = `<polyline points="${points.join(" ")}" fill="none" stroke="${s.color}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (view.chart !== "area") return line;
      const first = points[0]!.split(",")[0];
      const last = points.at(-1)!.split(",")[0];
      return `<polygon points="${first},${y(bottom)} ${points.join(" ")} ${last},${y(bottom)}" fill="${s.color}" fill-opacity="0.15"/>${line}`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${INNER}" height="${H}" viewBox="-2 -2 ${INNER + 4} ${H + 4}">${grid}${paths}</svg>`;
  const ends = n > 1 ? [view.labels[0]!, view.labels[n - 1]!] : [view.labels[0] ?? ""];
  return div(
    { flexDirection: "column", gap: 12 },
    series.length > 1 ? legend(series) : null,
    div({ fontSize: 22, color: MUTED }, div({}, valueText(top, view.unit, locale))),
    { type: "img", props: { src: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, width: INNER, height: H } },
    div({ justifyContent: "space-between", fontSize: 22, color: MUTED }, ...ends.map((l) => div({}, clip(chartLabel(l, locale), 20)))),
  );
}

function statsGrid(view: StatsView, locale: Locale) {
  const width = (INNER - 24) / 2;
  return div(
    { flexWrap: "wrap", gap: 24 },
    ...view.stats.map((s) =>
      div(
        { flexDirection: "column", gap: 6, width },
        div({ fontSize: 22, color: MUTED, lineHeight: 1.3 }, clip(s.label, 50)),
        div(
          { alignItems: "baseline", flexWrap: "wrap", columnGap: 8 },
          div({ fontSize: 52, fontWeight: 500 }, typeof s.value === "number" ? numbers(locale).format(s.value) : clip(s.value, 16)),
          s.unit ? div({ fontSize: 26, color: MUTED }, clip(s.unit, 16)) : null,
        ),
        s.note ? div({ fontSize: 22, color: MUTED, lineHeight: 1.3 }, clip(s.note, 80)) : null,
      ),
    ),
  );
}

function table(view: TableView, locale: Locale) {
  const columns = view.columns.slice(0, MAX_COLUMNS);
  const cell = (v: unknown) =>
    v === null || v === undefined ? "" : typeof v === "number" ? numbers(locale).format(v) : clip(chartLabel(String(v), locale), Math.floor(48 / columns.length) + 4);
  const row = (cells: unknown[], head = false) =>
    div(
      { gap: 16, padding: "12px 0", borderBottom: `2px solid ${TRACK}`, fontSize: 22, ...(head && { color: MUTED, fontWeight: 500 }) },
      ...columns.map((_, i) => div({ flex: 1, minWidth: 0, overflow: "hidden", wordBreak: "break-word" }, cell(cells[i]))),
    );
  return div({ flexDirection: "column" }, row(columns, true), ...view.rows.slice(0, MAX_ROWS).map((r) => row(r)));
}

/** The view as a PNG, or null for a view that isn't drawn. */
export async function viewImage(view: ViewBlock, locale: Locale): Promise<Uint8Array | null> {
  const content =
    view.kind === "chart"
      ? view.chart === "line" || view.chart === "area"
        ? lineChart(view, locale)
        : rowsChart(view, locale)
      : view.kind === "stats"
        ? statsGrid(view, locale)
        : view.kind === "table"
          ? table(view, locale)
          : null;
  if (!content) return null;
  // A margin around the card: its border isn't cut at the image's edge.
  const svg = await satori(div({ padding: 2 }, card(view, content)) as never, { width: WIDTH + 4, fonts: await loadFonts() });
  return new Resvg(svg, { fitTo: { mode: "width", value: (WIDTH + 4) * SCALE }, background: "rgba(0,0,0,0)" }).render().asPng();
}
