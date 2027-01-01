import { useMessages } from "./i18n/runtime.ts";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { Provider, ProviderInfo } from "@rofoundry/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Clock3, Info, LoaderCircle, RefreshCw } from "./icons.tsx";
import { type ComponentProps, useMemo, useState } from "react";
import { Select } from "./ui/select.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip.tsx";
import { curve } from "./curve.ts";
import { ProviderMark } from "./ProviderControls.tsx";
import { summarize, type Total, type Data, type SummaryData } from "./usageSummary.ts";
import {
  ids,
  useReportAtom,
  colors,
  useProviderNames,
  usePreferences,
  type Filter,
  type Days,
  type Metric,
} from "./providers.ts";
import { IconButton } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { DialogClose } from "./ui/dialog.tsx";
import { Segment, SegmentItem } from "./ui/segment.tsx";
import { SettingsHeader } from "./ui/settings.tsx";

function Choices<T extends number | string>({
  items,
  current,
  choose,
  format,
  label,
}: {
  items: readonly T[];
  current: T;
  choose: (item: T) => void;
  format: (item: T) => string;
  label: string;
}) {
  return (
    <Segment aria-label={label}>
      {items.map((item) => (
        <SegmentItem key={item} aria-pressed={item === current} onClick={() => choose(item)}>
          {format(item)}
        </SegmentItem>
      ))}
    </Segment>
  );
}

function CloseUsage() {
  return <DialogClose label={useMessages().settings.close} />;
}

export function Usage() {
  const t = useMessages().models;
  const prefs = usePreferences();
  const names = useProviderNames();
  const [filter, select] = useState<Filter>("all");
  const [metric, choose] = useState<Metric>("Limits");
  const [days, setDays] = useState<Days>(7);
  const allowed = ids.filter((id) => prefs[id].enabled && prefs[id].usage);
  const single = allowed.length === 1 ? allowed[0] : undefined;
  const selected = single ?? filter;
  if (!allowed.length)
    return (
      <section className="flex flex-1 flex-col">
        <SettingsHeader>
          <strong className="mr-auto font-semibold">{t.usage}</strong>
          <CloseUsage />
        </SettingsHeader>
        <div className="m-auto grid justify-items-center gap-4">
          <p>{t.enableUsage}</p>
        </div>
      </section>
    );
  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <Report selected={selected} metric={metric} days={days}>
        <span className="font-medium text-muted">{t.usage}</span>
        <span aria-hidden className="ml-1 text-muted">
          /
        </span>
        {single ? (
          <strong className="font-semibold">{names[single]}</strong>
        ) : (
          <Select<Filter>
            label={t.filterProvider}
            variant="ghost"
            value={selected}
            onValueChange={select}
            items={[
              { value: "all", label: t.allProviders },
              ...allowed.map((id) => ({ value: id, label: names[id] })),
            ]}
          />
        )}
        <div className="ml-auto" />
        {metric !== "Limits" && (
          <Choices
            label={t.period}
            items={[1, 7, 30, 90] as const}
            current={days}
            choose={setDays}
            format={t.days}
          />
        )}
        <Choices
          label={t.metric}
          items={["Cost", "Tokens", "Limits"] as const}
          current={metric}
          choose={choose}
          format={(item) => t.metrics[item]}
        />
      </Report>
    </section>
  );
}

function Report({
  selected,
  metric,
  days,
  children,
}: {
  selected: Filter;
  metric: Metric;
  days: Days;
  children: React.ReactNode;
}) {
  const t = useMessages().models;
  const [group, groupBy] = useState<"Model" | "Day">("Model");
  const period = metric === "Limits" ? 0 : days;
  const left = useReportAtom("codex", selected, period);
  const right = useReportAtom("claude", selected, period);
  const codex = useAtomValue(left);
  const claude = useAtomValue(right);
  const refreshCodex = useAtomRefresh(left);
  const refreshClaude = useAtomRefresh(right);
  const refresh = () => {
    if (selected !== "claude") refreshCodex();
    if (selected !== "codex") refreshClaude();
  };
  const loading =
    codex.waiting ||
    claude.waiting ||
    AsyncResult.isInitial(codex) ||
    AsyncResult.isInitial(claude);
  const data = useMemo(
    () =>
      AsyncResult.isSuccess(codex) && AsyncResult.isSuccess(claude)
        ? [codex.value, claude.value].filter((v) => v !== null)
        : null,
    [codex, claude],
  );
  return (
    <>
      <SettingsHeader>
        {children}
        <IconButton
          aria-label={t.refreshUsage}
          title={t.refreshUsage}
          disabled={loading}
          onClick={refresh}
        >
          <RefreshCw className={loading ? "animate-spin" : ""} size={15} />
        </IconButton>
        <CloseUsage />
      </SettingsHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1060px] px-10 py-7 tabular-nums max-lg:px-6">
          {data ? (
            metric === "Limits" ? (
              <div className="space-y-7">
                {data.map(
                  ({ provider, info }) =>
                    info && <Limits key={provider} provider={provider} info={info} />,
                )}
              </div>
            ) : (
              <Summary group={group} groupBy={groupBy} data={data} metric={metric} days={days} />
            )
          ) : loading ? (
            <div
              className="grid min-h-64 place-content-center justify-items-center gap-3 text-muted"
              role="status"
            >
              <LoaderCircle size={23} className="animate-spin text-ember" />
              {metric === "Limits" ? t.checkingLimits : t.readingUsage}
            </div>
          ) : (
            <p role="alert">{t.usageError}</p>
          )}
        </div>
      </div>
    </>
  );
}

function Limits({ provider, info }: { provider: Provider; info: ProviderInfo }) {
  const { models: t, tag } = useMessages();
  const names = useProviderNames();
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <ProviderMark id={provider} size={17} />
        <h3 className="font-semibold">{names[provider]}</h3>
        <span className="text-xs text-muted">{info.plan}</span>
      </div>
      {!info.limits.length && (
        <p className="rounded-lg border border-line p-4 text-sm text-muted">
          {info.status === "signedOut"
            ? t.loginLimits
            : info.status === "notInstalled"
              ? t.installLimits
              : info.status === "connected"
                ? t.noLimits
                : t.unreachable}
        </p>
      )}
      {info.limits.map(({ label: windowLabel, used, reset }) => {
        const label = t.window(windowLabel);
        const left = Math.round(Math.max(0, Math.min(100, 100 - used)));
        const color = left < 10 ? "var(--color-danger)" : colors[provider];
        return (
          <div
            key={windowLabel}
            role="meter"
            aria-label={t.remaining(names[provider], label)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={left}
            className="grid grid-cols-[170px_minmax(0,1fr)] items-center gap-6 rounded-lg border border-line p-4"
          >
            <div>
              <strong className="font-semibold">{label}</strong>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight">
                  {t.percent(left.toLocaleString(tag))}
                </span>
                <span className="text-sm text-muted">{t.left(left)}</span>
              </div>
            </div>
            <div className="relative flex h-8 items-center justify-end overflow-hidden rounded-md bg-panel stripes-line">
              <div
                className="absolute inset-y-0 left-0 w-(--left) rounded-r-md bg-canvas"
                style={{ "--left": left + "%" }}
              >
                <div
                  className="size-full rounded-r-md bg-(--color) opacity-40"
                  style={{ "--color": color }}
                />
              </div>
              {reset !== null && (
                <span className="relative mr-2 flex items-center gap-1.5 rounded-xs bg-canvas/85 px-2 py-0.5 text-2xs font-medium">
                  <Clock3 size={12} />
                  {t.resets(
                    new Date(reset).toLocaleString(tag, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    }),
                  )}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

const cell = "truncate border-b border-line px-2 py-2.5 first:w-[48%] first:text-left";
function HeadCell(props: ComponentProps<"th">) {
  return <th className={cn(cell, "font-normal text-muted")} {...props} />;
}
function Cell(props: ComponentProps<"td">) {
  return <td className={cell} {...props} />;
}

const partKeys = ["Input", "Cache read", "Cache write", "Output"] as const;
const value = (m: Metric, t: Total) => (m === "Cost" ? t.cost : t.tokens);
function Summary({
  data,
  metric,
  days,
  group,
  groupBy,
}: {
  group: "Model" | "Day";
  groupBy: (value: "Model" | "Day") => void;
  data: readonly Data[];
  metric: Metric;
  days: Days;
}) {
  const names = useProviderNames();
  const { models: t, tag } = useMessages();
  const money = useMemo(
    () => new Intl.NumberFormat(tag, { style: "currency", currency: "USD" }),
    [tag],
  );
  const compact = useMemo(
    () => new Intl.NumberFormat(tag, { notation: "compact", maximumFractionDigits: 2 }),
    [tag],
  );
  const formatValue = (n: number) => (metric === "Cost" ? money.format(n) : compact.format(n));
  const formatPercent = (amount: number) =>
    t.percent(amount.toLocaleString(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const summary = useMemo(() => summarize(data, days, undefined, tag), [data, days, tag]);
  const { all, providers, sessions, models, parts, buckets } = summary;
  const format = (total: Total) =>
    metric === "Cost" && total.missing > 0 && total.missing === total.tokens
      ? "—"
      : formatValue(value(metric, total));
  const share = (total: Total) =>
    value(metric, all) ? (100 * value(metric, total)) / value(metric, all) : 0;
  const byType = partKeys.map((key, index) => ({
    name: t.parts[key],
    amount: metric === "Cost" ? summary.costs[key] : parts[key],
    opacity: [0.5, 0.16, 0.7, 1][index],
  }));
  const skipped = data.reduce((sum, d) => sum + d.skipped, 0);
  const breakdown =
    group === "Model"
      ? models.toSorted((a, b) => value(metric, b[1]) - value(metric, a[1]))
      : buckets.toReversed().map((b) => [b.label, b.all] as const);
  return (
    <div>
      {skipped > 0 && <p className="mb-4 text-xs text-warning">{t.skipped(skipped)}</p>}
      {!sessions ? (
        <p className="py-16 text-center text-muted">{t.emptyUsage}</p>
      ) : (
        <>
          <div className="mb-8 grid grid-cols-[minmax(245px,30%)_minmax(0,1fr)] gap-8">
            <div>
              <div className="text-4xl font-semibold tracking-tight">{format(all)}</div>
              <div className="mt-1 flex items-center gap-1 text-xs text-muted">
                {t.sessions(sessions)}
                {metric === "Cost" && (
                  <Tooltip>
                    <TooltipTrigger delay={150} className="flex items-center gap-1 hover:text-ink">
                      · {t.estimate}{" "}
                      <Info size={12} className={all.missing ? "text-warning" : ""} />
                    </TooltipTrigger>
                    <TooltipContent>
                      {t.estimateHint}
                      {all.missing > 0 &&
                        " " + t.excluded(compact.format(all.missing), all.missing === 1)}
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
              {providers
                .toSorted((a, b) => value(metric, b.counts) - value(metric, a.counts))
                .map(({ provider, counts, sessions: n }) => (
                  <div key={provider} className="mt-5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="size-2 rounded-full bg-(--color)"
                        style={{ "--color": colors[provider] }}
                      />
                      <ProviderMark id={provider} size={16} />
                      <span className="truncate font-medium">{names[provider]}</span>
                      <span className="text-2xs text-muted">{t.sessions(n)}</span>
                      <strong className="ml-auto font-semibold">{format(counts)}</strong>
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      {t.shareOf(formatPercent(share(counts)), metric === "Cost")} ·{" "}
                      {metric === "Cost"
                        ? t.tokens(compact.format(counts.tokens), counts.tokens)
                        : counts.missing && counts.missing === counts.tokens
                          ? t.unpriced
                          : money.format(counts.cost)}
                    </div>
                  </div>
                ))}
            </div>
            <div>
              <h3 className="mb-5 font-semibold">{t.chartTitle(days === 1, metric === "Cost")}</h3>
              <Chart summary={summary} metric={metric} formatValue={formatValue} />
            </div>
          </div>
          <h3 className="mb-3 font-semibold">{t.totals}</h3>
          <div className="grid grid-cols-5 gap-4">
            {[
              [t.processed, all.tokens] as const,
              ...partKeys.map((key) => [t.parts[key], parts[key]] as const),
            ].map(([name, n]) => (
              <div key={name}>
                <span className="text-xs text-muted">{name}</span>
                <div className="mt-1 text-base font-semibold" title={n.toLocaleString(tag)}>
                  {compact.format(n)}
                </div>
              </div>
            ))}
          </div>
          {value(metric, all) > 0 && (
            <section className="mt-7 max-w-[500px]">
              <h3 className="font-semibold">{t.byType(metric === "Cost")}</h3>
              <div aria-hidden className="my-2 flex h-2 gap-0.5 overflow-hidden rounded-sm">
                {byType.map(
                  ({ name, amount, opacity }) =>
                    amount > 0 && (
                      <span
                        key={name}
                        className="w-(--share) rounded-xs bg-ink opacity-(--opacity)"
                        style={{
                          "--share": (amount / value(metric, all)) * 100 + "%",
                          "--opacity": opacity,
                        }}
                      />
                    ),
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {byType.map(({ name, amount, opacity }) => (
                  <span key={name} className="flex items-center gap-1">
                    <span
                      className="size-2 rounded-xs bg-ink opacity-(--opacity)"
                      style={{ "--opacity": opacity }}
                    />
                    <span className="text-muted">{name}</span>
                    {formatValue(amount)}
                  </span>
                ))}
              </div>
            </section>
          )}
          <div className="mt-8 mb-2 flex items-center justify-between">
            <h3 className="font-semibold">{t.breakdown}</h3>
            <Choices
              items={["Model", "Day"] as const}
              current={group}
              choose={groupBy}
              format={(item) => t.groups[item]}
              label={t.groupBy}
            />
          </div>
          <table className="w-full table-fixed text-right text-sm">
            <thead>
              <tr>
                <HeadCell>{group === "Day" && days === 1 ? t.hour : t.groups[group]}</HeadCell>
                <HeadCell>{t.metrics.Cost}</HeadCell>
                <HeadCell>{t.share}</HeadCell>
                <HeadCell>{t.metrics.Tokens}</HeadCell>
              </tr>
            </thead>
            <tbody>
              {breakdown.map(([label, total], index) => {
                const provider = group === "Model" ? summary.modelProviders.get(label) : null;
                return (
                  <tr key={label}>
                    <Cell>
                      <div className="flex items-center gap-2">
                        <span className="w-5 shrink-0 text-xs text-muted">
                          {(index + 1).toLocaleString(tag)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {provider && <ProviderMark id={provider} size={14} />}
                            <span className="truncate" title={label}>
                              {label}
                            </span>
                          </div>
                          <div
                            className="mt-1 h-0.5 w-(--share) bg-(--color)"
                            style={{
                              "--share": share(total) + "%",
                              "--color": provider ? colors[provider] : "var(--color-ember)",
                            }}
                          />
                        </div>
                      </div>
                    </Cell>
                    <Cell>
                      {total.missing > 0 && total.tokens === total.missing
                        ? "—"
                        : money.format(total.cost)}
                    </Cell>
                    <Cell>{formatPercent(share(total))}</Cell>
                    <Cell title={total.tokens.toLocaleString(tag)}>
                      {compact.format(total.tokens)}
                    </Cell>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

function Chart({
  summary,
  metric,
  formatValue,
}: {
  summary: SummaryData;
  metric: Metric;
  formatValue: (n: number) => string;
}) {
  const t = useMessages().models;
  const names = useProviderNames();
  const { buckets, providers } = summary;
  const [hover, setHover] = useState<number>();
  const peak = Math.max(
    ...providers.flatMap(({ provider }) => buckets.map((b) => value(metric, b[provider]))),
  );
  const unit = 10 ** Math.floor(Math.log10(Math.max(peak, metric === "Cost" ? 0.04 : 4) / 4));
  const max = 4 * unit * Math.max(1, Math.ceil(peak / (4 * unit)));
  const step = 720 / (buckets.length - 1);
  const chosen = hover === undefined ? undefined : buckets[hover];
  return (
    <div className="relative mb-6 ml-16 h-48">
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          style={{ "--top": i * 25 + "%" }}
          className="absolute top-(--top) w-full border-t border-line"
        >
          <span className="absolute right-full mr-3 -translate-y-1/2 text-2xs text-muted">
            {formatValue((max * (4 - i)) / 4)}
          </span>
        </div>
      ))}
      <svg
        viewBox="0 0 720 160"
        preserveAspectRatio="none"
        className="absolute size-full"
        role="img"
        aria-label={t.chartLabel(buckets.length === 24, metric === "Cost")}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setHover(Math.round(((event.clientX - rect.left) / rect.width) * (buckets.length - 1)));
        }}
        onPointerLeave={() => setHover(undefined)}
      >
        {providers.map(({ provider }) => {
          const points = buckets.map((b) => 160 - (160 * value(metric, b[provider])) / max);
          const path = curve(points, step);
          return (
            <g key={provider}>
              <path d={path + " L720 160 L0 160 Z"} fill={colors[provider]} opacity={0.09} />
              <path
                d={path}
                fill="none"
                stroke={colors[provider]}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}
        {hover !== undefined && (
          <line
            x1={step * hover}
            x2={step * hover}
            y1={0}
            y2={160}
            stroke="var(--color-muted)"
            strokeDasharray="3 3"
          />
        )}
      </svg>
      {chosen && (
        <div
          className={cn(
            "surface-glass pointer-events-none absolute top-0 rounded-lg border border-edge p-3 text-xs shadow-lg",
            (hover ?? 0) > buckets.length / 2 ? "left-0" : "right-0",
          )}
        >
          <strong className="font-semibold">
            {chosen.label} · {formatValue(value(metric, chosen.all))}
          </strong>
          {providers.map(({ provider }) => (
            <div
              className="mt-1 text-(--color)"
              key={provider}
              style={{ "--color": colors[provider] }}
            >
              {names[provider]} · {formatValue(value(metric, chosen[provider]))}
            </div>
          ))}
        </div>
      )}
      <div className="absolute top-full mt-1 flex w-full justify-between text-2xs text-muted uppercase">
        <span>{buckets[0]?.label}</span>
        <span>{buckets[Math.floor(buckets.length / 2)]?.label}</span>
        <span>{buckets.at(-1)?.label}</span>
      </div>
    </div>
  );
}
