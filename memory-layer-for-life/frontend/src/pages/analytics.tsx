/**
 * Product analytics (ADR-066): what people do in Zoop, from the app's own events, never what
 * they wrote. Insights first, then the numbers behind them: who uses it and how often, who
 * comes back, which features people find, where they stop on the way through, how fast it
 * feels and what breaks, and each tester's own timeline.
 */

import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  analyticsKeys,
  type Funnel,
  type Insight,
  type Person,
  useFeatures,
  useFunnels,
  useInsights,
  useOverview,
  usePeople,
  usePerformance,
  useRetention,
  useTimeline,
} from "@/api/analytics";
import { operatorKey, setOperatorKey } from "@/api/client";
import { BarList } from "@/components/shared/charts";
import { FilterSelect } from "@/components/shared/filter-select";
import { PageHeader, SectionTitle } from "@/components/shared/page-header";
import { Stat, StatRow } from "@/components/shared/stat";
import { EmptyState, QueryState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, formatDuration, formatInteger, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

const RANGES = [
  { value: "7", label: "Last 7 days" },
  { value: "14", label: "Last 14 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

type Section = "overview" | "retention" | "features" | "funnels" | "speed" | "people";

const SEVERITY: Record<Insight["severity"], string> = {
  good: "border-l-emerald-500",
  info: "border-l-sky-500",
  warning: "border-l-amber-500",
  bad: "border-l-rose-500",
};

const pct = (value: number) => `${value.toFixed(value >= 10 || value === 0 ? 0 : 1)}%`;
const ms = (value: number | null) => (value === null ? "–" : formatDuration(value));
const minutes = (seconds: number) =>
  seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;

function OperatorKey() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(() => operatorKey() ?? "");
  const queryClient = useQueryClient();
  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <KeyRound className="size-4" />
        {operatorKey() ? "Operator key set" : "Operator key"}
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        setOperatorKey(value.trim() || null);
        setOpen(false);
        void queryClient.invalidateQueries();
      }}
    >
      <Input
        type="password"
        autoFocus
        placeholder="X-Operator-Key for the deployed API"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="h-8 w-72"
      />
      <Button type="submit" size="sm">
        Save
      </Button>
    </form>
  );
}

function Insights() {
  const insights = useInsights();
  return (
    <QueryState query={insights}>
      {(items) => (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <div key={item.title} className={cn("rounded-lg border border-l-4 bg-card p-3", SEVERITY[item.severity])}>
              <div className="text-sm font-medium">{item.title}</div>
              <div className="mt-1 text-xs text-muted-foreground">{item.detail}</div>
            </div>
          ))}
        </div>
      )}
    </QueryState>
  );
}

function OverviewSection({ days }: { days: number }) {
  const overview = useOverview(days);
  return (
    <QueryState query={overview}>
      {(data) => {
        const series = data.series.map((point) => ({ ...point, label: formatDate(point.day) }));
        return (
          <div className="space-y-8">
            <StatRow>
              <Stat label="Active today" value={formatInteger(data.dau)} />
              <Stat label="Active this week" value={formatInteger(data.wau)} />
              <Stat label="Active this month" value={formatInteger(data.mau)} />
              <Stat label="Stickiness" value={pct(data.stickiness)} hint="Daily ÷ monthly" />
              <Stat label="Sessions" value={formatInteger(data.sessions)} />
              <Stat label="Typical session" value={minutes(data.session_median_seconds)} hint={`Mean ${minutes(data.session_mean_seconds)}`} />
            </StatRow>
            <div>
              <SectionTitle hint="People with any event that day, and people seen for the first time">Active people</SectionTitle>
              <div className="h-64 rounded-lg border p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="label" fontSize={11} tickLine={false} />
                    <YAxis allowDecimals={false} fontSize={11} tickLine={false} width={28} />
                    <Tooltip />
                    <Area type="monotone" dataKey="active" name="Active" stroke="var(--chart-2)" fill="var(--chart-2)" fillOpacity={0.25} />
                    <Area type="monotone" dataKey="new_people" name="New" stroke="var(--chart-3)" fill="var(--chart-3)" fillOpacity={0.25} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <SectionTitle hint="Messages sent to Zoop and cards decided on Moves">What people did</SectionTitle>
              <div className="h-56 rounded-lg border p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="label" fontSize={11} tickLine={false} />
                    <YAxis allowDecimals={false} fontSize={11} tickLine={false} width={28} />
                    <Tooltip />
                    <Bar dataKey="messages" name="Messages" fill="var(--chart-1)" />
                    <Bar dataKey="moves" name="Cards" fill="var(--chart-4)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        );
      }}
    </QueryState>
  );
}

function RetentionSection() {
  const retention = useRetention(8);
  return (
    <QueryState query={retention} isEmpty={(data) => data.people === 0} empty={<EmptyState title="No one yet" />}>
      {(data) => {
        const width = Math.max(1, ...data.cohorts.map((cohort) => cohort.weeks.length));
        return (
          <div className="space-y-8">
            <StatRow>
              <Stat label="Back the next day" value={pct(data.day1)} />
              <Stat label="Back within a week" value={pct(data.day7)} />
              <Stat label="Back in weeks 2–4" value={pct(data.day30)} />
              <Stat label="People" value={formatInteger(data.people)} />
            </StatRow>
            <div>
              <SectionTitle hint="Each row is the people first seen that week; each column, how many were active N weeks later">Weekly cohorts</SectionTitle>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>First week</TableHead>
                    <TableHead className="text-right">People</TableHead>
                    {Array.from({ length: width }, (_, index) => (
                      <TableHead key={index} className="text-center">W{index}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.cohorts.map((cohort) => (
                    <TableRow key={cohort.cohort}>
                      <TableCell>{formatDate(cohort.cohort)}</TableCell>
                      <TableCell className="tabular text-right">{cohort.size}</TableCell>
                      {Array.from({ length: width }, (_, index) => {
                        const value = cohort.weeks[index];
                        return (
                          <TableCell key={index} className="tabular p-1 text-center text-xs">
                            {value === undefined ? null : (
                              <div
                                className="rounded px-1 py-1.5"
                                style={{ background: `color-mix(in oklch, var(--chart-2) ${Math.round(value)}%, transparent)` }}
                              >
                                {pct(value)}
                              </div>
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        );
      }}
    </QueryState>
  );
}

function FeaturesSection({ days }: { days: number }) {
  const features = useFeatures(days);
  return (
    <QueryState query={features}>
      {(data) => (
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <SectionTitle hint={`Share of the ${data.active_people} people active in the range`}>Features people found</SectionTitle>
            <BarList
              items={[...data.features]
                .sort((a, b) => b.adoption - a.adoption)
                .map((item) => ({ key: item.key, label: item.label, value: item.adoption, hint: `${item.people} people · ${item.events}×` }))}
              format={pct}
              max={100}
            />
          </div>
          <div>
            <SectionTitle hint="Views, people, and total time on screen">Screens</SectionTitle>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Screen</TableHead>
                  <TableHead className="text-right">Views</TableHead>
                  <TableHead className="text-right">People</TableHead>
                  <TableHead className="text-right">Minutes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.screens.map((row) => (
                  <TableRow key={row.screen}>
                    <TableCell className="font-mono text-xs">{row.screen}</TableCell>
                    <TableCell className="tabular text-right">{row.views}</TableCell>
                    <TableCell className="tabular text-right">{row.people}</TableCell>
                    <TableCell className="tabular text-right">{row.minutes}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div>
            <SectionTitle hint="Buttons, chips, and tiles, by what they say">Most tapped</SectionTitle>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>What</TableHead>
                  <TableHead>Where</TableHead>
                  <TableHead className="text-right">Taps</TableHead>
                  <TableHead className="text-right">People</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.taps.map((row) => (
                  <TableRow key={`${row.screen}-${row.kind}-${row.label}`}>
                    <TableCell className="max-w-56 truncate">{row.label}</TableCell>
                    <TableCell className="font-mono text-xs">{row.screen}</TableCell>
                    <TableCell className="tabular text-right">{row.taps}</TableCell>
                    <TableCell className="tabular text-right">{row.people}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div>
            <SectionTitle hint="Every event name, most frequent first">Events</SectionTitle>
            <BarList
              items={data.events.map((row) => ({ key: row.name, label: <span className="font-mono text-xs">{row.name}</span>, value: row.events, hint: `${row.people} people` }))}
              format={formatInteger}
            />
          </div>
        </div>
      )}
    </QueryState>
  );
}

function FunnelView({ funnel }: { funnel: Funnel }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="mb-3 text-sm font-medium">{funnel.title}</div>
      <ol className="space-y-3">
        {funnel.steps.map((step, index) => (
          <li key={step.label}>
            <div className="flex items-baseline justify-between text-sm">
              <span>
                <span className="mr-2 text-muted-foreground">{index + 1}</span>
                {step.label}
              </span>
              <span className="tabular text-xs text-muted-foreground">
                {step.people} people · {pct(step.of_start)} of start
                {index > 0 && <span className={cn("ml-2", step.of_previous < 50 ? "text-rose-600" : "")}>{pct(step.of_previous)} of previous</span>}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ width: `${Math.max(step.of_start, step.people ? 1.5 : 0)}%`, background: "var(--chart-2)" }} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function FunnelsSection({ days }: { days: number }) {
  const funnels = useFunnels(days);
  return (
    <QueryState query={funnels}>
      {(data) => (
        <div className="grid gap-4 lg:grid-cols-3">
          {data.map((funnel) => (
            <FunnelView key={funnel.title} funnel={funnel} />
          ))}
        </div>
      )}
    </QueryState>
  );
}

function SpeedSection({ days }: { days: number }) {
  const performance = usePerformance(days);
  return (
    <QueryState query={performance}>
      {(data) => (
        <div className="space-y-10">
          <StatRow>
            <Stat label="Replies" value={formatInteger(data.replies.count)} hint={`${pct(data.replies.failure_rate)} failed`} />
            <Stat label="First words, typical" value={ms(data.replies.first_words_p50_ms)} />
            <Stat label="First words, slow 5%" value={ms(data.replies.first_words_p95_ms)} />
            <Stat label="Whole reply, typical" value={ms(data.replies.total_p50_ms)} />
            <Stat label="Whole reply, slow 5%" value={ms(data.replies.total_p95_ms)} />
          </StatRow>
          <div className="grid gap-10 lg:grid-cols-2">
            <div>
              <SectionTitle hint="Slowest first, by the slow 5%">Requests</SectionTitle>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Request</TableHead>
                    <TableHead className="text-right">Calls</TableHead>
                    <TableHead className="text-right">Failed</TableHead>
                    <TableHead className="text-right">Typical</TableHead>
                    <TableHead className="text-right">Slow 5%</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...data.requests]
                    .sort((a, b) => (b.p95_ms ?? 0) - (a.p95_ms ?? 0))
                    .map((row) => (
                      <TableRow key={`${row.method} ${row.path}`}>
                        <TableCell className="font-mono text-xs">
                          {row.method} {row.path}
                        </TableCell>
                        <TableCell className="tabular text-right">{row.calls}</TableCell>
                        <TableCell className={cn("tabular text-right", row.failure_rate >= 5 && "text-rose-600")}>{pct(row.failure_rate)}</TableCell>
                        <TableCell className="tabular text-right">{ms(row.p50_ms)}</TableCell>
                        <TableCell className={cn("tabular text-right", (row.p95_ms ?? 0) > 2500 && "text-amber-600")}>{ms(row.p95_ms)}</TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </div>
            <div className="space-y-10">
              <div>
                <SectionTitle hint="From opening a screen to its content; how often the saved copy was there">Screens ready</SectionTitle>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Screen</TableHead>
                      <TableHead className="text-right">Loads</TableHead>
                      <TableHead className="text-right">From cache</TableHead>
                      <TableHead className="text-right">Typical</TableHead>
                      <TableHead className="text-right">Slow 5%</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.screens.map((row) => (
                      <TableRow key={row.screen}>
                        <TableCell className="font-mono text-xs">{row.screen}</TableCell>
                        <TableCell className="tabular text-right">{row.loads}</TableCell>
                        <TableCell className="tabular text-right">{pct(row.from_cache)}</TableCell>
                        <TableCell className="tabular text-right">{ms(row.p50_ms)}</TableCell>
                        <TableCell className="tabular text-right">{ms(row.p95_ms)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div>
                <SectionTitle hint="Requests by the connection the phone had">Networks</SectionTitle>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Network</TableHead>
                      <TableHead className="text-right">Calls</TableHead>
                      <TableHead className="text-right">Failed</TableHead>
                      <TableHead className="text-right">Typical</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.networks.map((row) => (
                      <TableRow key={row.network}>
                        <TableCell>{row.network}</TableCell>
                        <TableCell className="tabular text-right">{row.calls}</TableCell>
                        <TableCell className="tabular text-right">{pct(row.failure_rate)}</TableCell>
                        <TableCell className="tabular text-right">{ms(row.p50_ms)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
          <div>
            <SectionTitle hint="Grouped by kind, message, and the first line of the stack">App errors</SectionTitle>
            {data.errors.length === 0 ? (
              <EmptyState title="No app errors in this range" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Error</TableHead>
                    <TableHead>Where</TableHead>
                    <TableHead className="text-right">Times</TableHead>
                    <TableHead className="text-right">People</TableHead>
                    <TableHead>Versions</TableHead>
                    <TableHead>Last seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.errors.map((row) => (
                    <TableRow key={`${row.error}-${row.message}-${row.frame}`}>
                      <TableCell className="max-w-md">
                        <div className="font-medium">{row.error}</div>
                        <div className="truncate text-xs text-muted-foreground">{row.message}</div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">{row.frame}</div>
                      </TableCell>
                      <TableCell>{row.where}</TableCell>
                      <TableCell className="tabular text-right">{row.count}</TableCell>
                      <TableCell className="tabular text-right">{row.people}</TableCell>
                      <TableCell className="text-xs">{row.versions}</TableCell>
                      <TableCell className="text-xs">{formatRelative(row.last_seen)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      )}
    </QueryState>
  );
}

function Timeline({ person, onClose }: { person: Person; onClose: () => void }) {
  const timeline = useTimeline(person.actor);
  return (
    <div className="rounded-lg border p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="text-sm font-medium">{person.name}</div>
          <div className="text-xs text-muted-foreground">
            {person.device ?? person.platform} · v{person.app_version} · newest first
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      <QueryState query={timeline} isEmpty={(items) => items.length === 0}>
        {(items) => (
          <ol className="max-h-[32rem] space-y-1 overflow-auto font-mono text-xs">
            {items.map((item, index) => (
              <li key={`${item.at}-${index}`} className="grid grid-cols-[9rem_10rem_8rem_1fr] gap-2 border-b py-1 last:border-0">
                <span className="text-muted-foreground">{new Date(item.at).toLocaleString()}</span>
                <span className="font-medium">{item.name}</span>
                <span className="truncate text-muted-foreground">{item.screen}</span>
                <span className="truncate text-muted-foreground">
                  {Object.entries(item.props)
                    .map(([key, value]) => `${key}=${String(value)}`)
                    .join(" ")}
                </span>
              </li>
            ))}
          </ol>
        )}
      </QueryState>
    </div>
  );
}

function PeopleSection({ days }: { days: number }) {
  const people = usePeople(days);
  const [open, setOpen] = useState<Person | null>(null);
  return (
    <QueryState query={people} isEmpty={(items) => items.length === 0} empty={<EmptyState title="No one in this range" />}>
      {(items) => (
        <div className="space-y-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead className="text-right">Days</TableHead>
                <TableHead className="text-right">Sessions</TableHead>
                <TableHead className="text-right">Messages</TableHead>
                <TableHead className="text-right">Cards</TableHead>
                <TableHead className="text-right">Errors</TableHead>
                <TableHead>Phone</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((person) => (
                <TableRow key={person.actor} className="cursor-pointer" onClick={() => setOpen(person)}>
                  <TableCell>
                    <div className="font-medium">{person.name}</div>
                    {person.email && person.email !== person.name && <div className="text-xs text-muted-foreground">{person.email}</div>}
                  </TableCell>
                  <TableCell className="text-xs">{formatRelative(person.last_seen)}</TableCell>
                  <TableCell className="tabular text-right">{person.days_active}</TableCell>
                  <TableCell className="tabular text-right">{person.sessions}</TableCell>
                  <TableCell className="tabular text-right">{person.messages}</TableCell>
                  <TableCell className="tabular text-right">{person.moves}</TableCell>
                  <TableCell className={cn("tabular text-right", person.errors > 0 && "text-rose-600")}>{person.errors}</TableCell>
                  <TableCell className="text-xs">
                    {person.device ?? person.platform} · v{person.app_version}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {open && <Timeline key={open.actor} person={open} onClose={() => setOpen(null)} />}
        </div>
      )}
    </QueryState>
  );
}

export function AnalyticsPage() {
  const [range, setRange] = useState("14");
  const [section, setSection] = useState<Section>("overview");
  const queryClient = useQueryClient();
  const days = Number(range);
  return (
    <>
      <PageHeader
        title="Product analytics"
        description="What testers do in Zoop, from the app's own events: screens, taps, timings, and errors. Never what anyone wrote."
        actions={
          <>
            <FilterSelect value={range} onChange={setRange} options={RANGES} label="Range" />
            <Button variant="outline" size="sm" onClick={() => void queryClient.invalidateQueries({ queryKey: analyticsKeys.all })}>
              <RefreshCw className="size-4" />
              Refresh
            </Button>
            <OperatorKey />
          </>
        }
      />
      <section>
        <SectionTitle hint="Comparisons of this week with last, slow or failing requests, errors, and drop-offs">What stands out</SectionTitle>
        <Insights />
      </section>
      <section className="mt-10">
        <Tabs value={section} onValueChange={(value) => setSection(value as Section)}>
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="retention">Retention</TabsTrigger>
            <TabsTrigger value="features">Features</TabsTrigger>
            <TabsTrigger value="funnels">Funnels</TabsTrigger>
            <TabsTrigger value="speed">Speed & errors</TabsTrigger>
            <TabsTrigger value="people">People</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="mt-6">
          {section === "overview" && <OverviewSection days={days} />}
          {section === "retention" && <RetentionSection />}
          {section === "features" && <FeaturesSection days={days} />}
          {section === "funnels" && <FunnelsSection days={days} />}
          {section === "speed" && <SpeedSection days={days} />}
          {section === "people" && <PeopleSection days={days} />}
        </div>
      </section>
    </>
  );
}
