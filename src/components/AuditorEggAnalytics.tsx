import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Package,
  BarChart3,
  CalendarDays,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import { EGG_SIZES, EggHarvestLog, EggSize, IgpSale } from '../types';
import {
  EGG_SIZE_SHORT_LABELS,
  EggHarvestStatusFilter,
  computeEggCollectionAnalytics,
} from '../utils/eggInventory';

interface AuditorEggAnalyticsProps {
  harvests: EggHarvestLog[];
  sales: IgpSale[];
}

const SIZE_COLORS: Record<EggSize, string> = {
  'Small': '#60A5FA',
  'Medium': '#34D399',
  'Large': '#1B4332',
  'Extra Large (XL)': '#F59E0B',
  'Jumbo': '#7C3AED',
  'Cracked / Slightly Broken': '#E11D48',
};

const SIZE_BADGE_CLASSES: Record<EggSize, string> = {
  'Small': 'bg-blue-50 text-blue-800 border-blue-200',
  'Medium': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Large': 'bg-[#EAF4EC] text-[#1B4332] border-[#B7D9BF]',
  'Extra Large (XL)': 'bg-amber-50 text-amber-900 border-amber-200',
  'Jumbo': 'bg-violet-50 text-violet-800 border-violet-200',
  'Cracked / Slightly Broken': 'bg-rose-50 text-rose-800 border-rose-200',
};

function formatTrays(eggs: number): string {
  const safe = Math.max(0, Math.floor(eggs));
  const trays = Math.floor(safe / 30);
  const loose = safe % 30;
  if (trays === 0) return `${loose} pc${loose === 1 ? '' : 's'}`;
  if (loose === 0) return `${trays} tray${trays === 1 ? '' : 's'}`;
  return `${trays} tray${trays === 1 ? '' : 's'} + ${loose}`;
}

export default function AuditorEggAnalytics({ harvests, sales }: AuditorEggAnalyticsProps) {
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30 | 'all'>(14);
  const [statusFilter, setStatusFilter] = useState<EggHarvestStatusFilter>('all');

  const analytics = useMemo(
    () => computeEggCollectionAnalytics(harvests, sales, { rangeDays, statusFilter }),
    [harvests, sales, rangeDays, statusFilter]
  );

  const rangeLabel = rangeDays === 'all' ? 'All Time' : `${rangeDays}D`;
  const statusLabel =
    statusFilter === 'verified'
      ? 'Verified Only'
      : statusFilter === 'pending'
        ? 'Pending Only'
        : 'All Batches';

  const dateWindowLabel = useMemo(() => {
    if (!analytics.rangeStartDate || !analytics.rangeEndDate) return 'No harvest dates recorded';
    if (rangeDays === 'all') {
      return `${analytics.rangeStartDate} to ${analytics.rangeEndDate} (All recorded dates)`;
    }
    return `${analytics.rangeStartDate} to ${analytics.rangeEndDate} (${rangeDays}-day window)`;
  }, [analytics.rangeStartDate, analytics.rangeEndDate, rangeDays]);

  const sizeChartData = useMemo(
    () =>
      analytics.sizeRows.map((row) => ({
        name: row.shortLabel,
        fullLabel: row.size,
        Collected: row.periodHarvested,
        Available: row.available,
        Sold: row.periodSold,
      })),
    [analytics.sizeRows]
  );

  const hasUnsegregatedDaily = useMemo(
    () => analytics.dailySeries.some((d) => d.unsegregated > 0),
    [analytics.dailySeries]
  );

  const dailyChartData = useMemo(
    () =>
      analytics.dailySeries.map((row) => ({
        date: row.date,
        label: row.label,
        Small: row.bySize['Small'],
        Medium: row.bySize['Medium'],
        Large: row.bySize['Large'],
        XL: row.bySize['Extra Large (XL)'],
        Jumbo: row.bySize['Jumbo'],
        Cracked: row.bySize['Cracked / Slightly Broken'],
        Unsegregated: row.unsegregated,
        Total: row.totalEggs,
      })),
    [analytics.dailySeries]
  );

  const dailyTableRows = useMemo(
    () => [...analytics.dailyHarvests].reverse(),
    [analytics.dailyHarvests]
  );

  const totalNonReturnedBatches = analytics.verifiedBatchCount + analytics.pendingBatchCount;

  return (
    <section className="space-y-5" aria-label="Live egg inventory and collection analytics">
      {/* HEADER + CONTROLS */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl border border-amber-200 bg-white p-2.5 shrink-0">
              <Package className="h-5 w-5 text-amber-700" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-black text-[#1B4332]">
                Live Egg Inventory &amp; Collection Analytics
              </h2>
              <p className="text-xs sm:text-sm text-[#4A5F57]">
                Auditor-verified egg stock segregated by size, daily harvest volume, and breakage audit metrics.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Date Window Selector */}
            <div
              className="inline-flex rounded-xl border border-amber-200 bg-white p-1"
              role="group"
              aria-label="Analytics date window"
            >
              {([
                { value: 7 as const, label: '7D' },
                { value: 14 as const, label: '14D' },
                { value: 30 as const, label: '30D' },
                { value: 'all' as const, label: 'All' },
              ]).map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  aria-pressed={rangeDays === opt.value}
                  onClick={() => setRangeDays(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                    rangeDays === opt.value
                      ? 'bg-[#1B4332] text-white shadow-xs'
                      : 'text-[#4A5F57] hover:bg-[#EAF4EC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Verification Status Filter */}
            <div
              className="inline-flex rounded-xl border border-amber-200 bg-white p-1"
              role="group"
              aria-label="Harvest verification filter"
            >
              {([
                { value: 'all' as const, label: `All (${totalNonReturnedBatches})` },
                { value: 'verified' as const, label: `Verified (${analytics.verifiedBatchCount})` },
                { value: 'pending' as const, label: `Pending (${analytics.pendingBatchCount})` },
              ]).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={statusFilter === opt.value}
                  onClick={() => setStatusFilter(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === opt.value
                      ? 'bg-[#1B4332] text-white shadow-xs'
                      : 'text-[#4A5F57] hover:bg-[#EAF4EC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ACTIVE FILTER SUMMARY STRIP */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white/80 px-3 py-1.5 text-[11px] font-semibold text-[#354B40]">
          <span>
            Active Scope: <strong className="text-[#1B4332]">{dateWindowLabel}</strong> •{' '}
            <strong className="text-[#1B4332]">{statusLabel}</strong>
          </span>
          <span className="font-mono text-[#1B4332] font-bold">
            {analytics.periodHarvestedTotal.toLocaleString()} eggs across {analytics.dailyHarvests.length} harvest day{analytics.dailyHarvests.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* 4 KPI CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="rounded-xl border border-amber-200/90 bg-white p-3.5 shadow-2xs">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#4A5F57]">
              <span>Live Available Stock</span>
              <Package className="w-4 h-4 text-amber-700" aria-hidden="true" />
            </div>
            <p className="mt-1.5 text-2xl sm:text-3xl font-black text-amber-900 font-mono" aria-live="polite">
              {analytics.availableTotal.toLocaleString()}
              <span className="ml-1.5 text-xs font-bold text-[#4A5F57] font-sans">eggs</span>
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#4A5F57]">
              {formatTrays(analytics.availableTotal)} • {analytics.totalSold.toLocaleString()} sold deducted
            </p>
          </div>

          <div className="rounded-xl border border-[#D5CFC1] bg-white p-3.5 shadow-2xs">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#4A5F57]">
              <span>Collected ({rangeLabel})</span>
              <CalendarDays className="w-4 h-4 text-[#2D6A4F]" aria-hidden="true" />
            </div>
            <p className="mt-1.5 text-2xl sm:text-3xl font-black text-[#1B4332] font-mono">
              {analytics.periodHarvestedTotal.toLocaleString()}
              <span className="ml-1.5 text-xs font-bold text-[#4A5F57] font-sans">eggs</span>
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#4A5F57]">
              {analytics.dailyHarvests.length > 0
                ? `Avg ${analytics.avgDailyHarvest.toLocaleString()}/harvest day • Latest: ${analytics.latestHarvestEggs.toLocaleString()} (${analytics.latestHarvestDate})`
                : `No ${statusFilter === 'pending' ? 'pending' : statusFilter === 'verified' ? 'verified' : ''} harvests in this window`}
            </p>
          </div>

          <div className={`rounded-xl border p-3.5 shadow-2xs ${analytics.pendingBatchCount > 0 ? 'border-amber-300 bg-amber-50/70' : 'border-[#D5CFC1] bg-white'}`}>
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#4A5F57]">
              <span>Pending Audit Batches</span>
              <Clock className={`w-4 h-4 ${analytics.pendingBatchCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`} aria-hidden="true" />
            </div>
            <p className={`mt-1.5 text-2xl sm:text-3xl font-black font-mono ${analytics.pendingBatchCount > 0 ? 'text-amber-900' : 'text-emerald-800'}`}>
              {analytics.pendingBatchCount.toLocaleString()}
              <span className="ml-1.5 text-xs font-bold text-[#4A5F57] font-sans">
                batch{analytics.pendingBatchCount === 1 ? '' : 'es'}
              </span>
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#4A5F57]">
              {analytics.pendingBatchCount > 0
                ? `${analytics.pendingEggsTotal.toLocaleString()} eggs awaiting Auditor check`
                : 'All logged harvests verified'}
            </p>
          </div>

          <div className={`rounded-xl border p-3.5 shadow-2xs ${analytics.periodCrackedRatePct >= 8 ? 'border-rose-300 bg-rose-50/60' : 'border-[#D5CFC1] bg-white'}`}>
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-[#4A5F57]">
              <span>Cracked Rate ({rangeLabel})</span>
              <AlertTriangle className={`w-4 h-4 ${analytics.periodCrackedRatePct >= 8 ? 'text-rose-600' : 'text-amber-600'}`} aria-hidden="true" />
            </div>
            <p className={`mt-1.5 text-2xl sm:text-3xl font-black font-mono ${analytics.periodCrackedRatePct >= 8 ? 'text-rose-700' : 'text-[#1B4332]'}`}>
              {analytics.periodCrackedRatePct.toFixed(1)}%
            </p>
            <p className="mt-1 text-[11px] font-semibold text-[#4A5F57]">
              {analytics.periodCrackedCount.toLocaleString()} cracked of {analytics.periodHarvestedTotal.toLocaleString()} ({statusLabel.toLowerCase()})
            </p>
          </div>
        </div>

        <p className="text-[11px] text-[#4A5F57]">
          Only Auditor-verified harvests count toward live sellable stock. Egg sales recorded by the Treasurer are deducted automatically by grade.
        </p>
      </div>

      {/* EGG COLLECTION & STOCK BY SIZE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Per-size stock breakdown table */}
        <div className="xl:col-span-7 rounded-2xl border border-[#D5CFC1] bg-white p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-[#1B4332] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#2D6A4F]" aria-hidden="true" />
                <span>Segregated Egg Stock &amp; Collection by Size</span>
              </h3>
              <p className="text-xs text-[#4A5F57]">
                Collected &amp; sold reflect <strong>{rangeLabel} • {statusLabel}</strong>; Live Stock shows total remaining inventory (1 tray = 30 eggs).
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D5CFC1] text-[10px] font-extrabold uppercase tracking-wider text-[#4A5F57] bg-[#FAF8F5]">
                  <th className="py-2 px-2.5">Egg Size</th>
                  <th className="py-2 px-2 text-right">Collected ({rangeLabel})</th>
                  <th className="py-2 px-2 text-right">Sold ({rangeLabel})</th>
                  <th className="py-2 px-2 text-right">Live Stock</th>
                  <th className="py-2 px-2.5 text-right">Tray Equiv.</th>
                  <th className="py-2 px-2 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE7DC]">
                {analytics.sizeRows.map((row) => (
                  <tr key={row.size} className="hover:bg-[#F5FAF6]/70 transition-colors">
                    <td className="py-2.5 px-2.5 font-bold text-[#1B4332]">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: SIZE_COLORS[row.size] }}
                          aria-hidden="true"
                        />
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-extrabold ${SIZE_BADGE_CLASSES[row.size]}`}>
                          {row.shortLabel}
                        </span>
                        <span className="hidden sm:inline text-[#354B40] font-semibold">{row.size}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-[#1B4332]">
                      {row.periodHarvested.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#5D6B54]">
                      {row.periodSold.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-black text-amber-900">
                      {row.available.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono text-[11px] text-[#4A5F57]">
                      {formatTrays(row.available)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[11px] text-[#4A5F57]">
                      {row.periodSharePct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
                {(analytics.periodUnsegregatedHarvested > 0 || analytics.unsegregatedAvailable > 0) && (
                  <tr className="bg-slate-50/70">
                    <td className="py-2.5 px-2.5 font-bold text-slate-700">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
                        <span>Unsegregated (Legacy)</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-700">
                      {analytics.periodUnsegregatedHarvested.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-500">—</td>
                    <td className="py-2.5 px-2 text-right font-mono font-black text-slate-800">
                      {analytics.unsegregatedAvailable.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono text-[11px] text-slate-600">
                      {formatTrays(analytics.unsegregatedAvailable)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[11px] text-slate-600">
                      {analytics.periodHarvestedTotal > 0
                        ? `${((analytics.periodUnsegregatedHarvested / analytics.periodHarvestedTotal) * 100).toFixed(1)}%`
                        : '0.0%'}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#D5CFC1] bg-[#FAF8F5] font-black text-[#1B4332]">
                  <td className="py-2.5 px-2.5">Total</td>
                  <td className="py-2.5 px-2 text-right font-mono">{analytics.periodHarvestedTotal.toLocaleString()}</td>
                  <td className="py-2.5 px-2 text-right font-mono">{analytics.periodSoldTotal.toLocaleString()}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-amber-900">{analytics.availableTotal.toLocaleString()}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono text-[11px]">{formatTrays(analytics.availableTotal)}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-[11px]">
                    {analytics.periodHarvestedTotal > 0 ? '100%' : '0%'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Size comparison bar chart */}
        <div className="xl:col-span-5 rounded-2xl border border-[#D5CFC1] bg-white p-4 sm:p-5 flex flex-col justify-between space-y-3">
          <div>
            <h3 className="text-sm font-black text-[#1B4332] flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-[#2D6A4F]" aria-hidden="true" />
              <span>Collected ({rangeLabel}) vs. Live Stock</span>
            </h3>
            <p className="text-xs text-[#4A5F57]">
              Compares eggs collected in the selected filter against current remaining stock per grade.
            </p>
          </div>

          {analytics.periodHarvestedTotal === 0 && analytics.availableTotal === 0 ? (
            <div className="flex-1 min-h-[220px] flex items-center justify-center rounded-xl border border-dashed border-[#D5CFC1] bg-[#FAF8F5] text-xs font-semibold text-[#5D6B54] p-6 text-center">
              No egg harvest data recorded for this filter.
            </div>
          ) : (
            <div className="w-full h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sizeChartData} margin={{ top: 8, right: 10, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#354B40', fontWeight: 700 }} />
                  <YAxis tick={{ fontSize: 11, fill: '#4A5F57' }} allowDecimals={false} />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      `${Number(value || 0).toLocaleString()} eggs`,
                      String(name || ''),
                    ]}
                    labelFormatter={(label, payload) => {
                      const item = payload?.[0]?.payload as { fullLabel?: string } | undefined;
                      return item?.fullLabel || String(label);
                    }}
                    contentStyle={{
                      borderRadius: '12px',
                      borderColor: '#D5CFC1',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="Collected" name={`Collected (${rangeLabel})`} fill="#1B4332" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Available" name="Live Stock" fill="#D97706" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* DAILY EGG HARVEST ANALYTICS CHART (STACKED BY SIZE) */}
      <div className="rounded-2xl border border-[#D5CFC1] bg-white p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-[#1B4332] flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-[#2D6A4F]" aria-hidden="true" />
              <span>Daily Egg Harvest Trend (Segregated by Size)</span>
            </h3>
            <p className="text-xs text-[#4A5F57]">
              {dateWindowLabel} • {statusLabel}
            </p>
          </div>
          <span className="text-xs font-bold text-[#1B4332] bg-[#EAF4EC] border border-[#B7D9BF] px-2.5 py-1 rounded-lg self-start sm:self-auto">
            {dailyChartData.length} day{dailyChartData.length === 1 ? '' : 's'} on chart • {analytics.dailyHarvests.length} with harvests
          </span>
        </div>

        {dailyChartData.length === 0 || analytics.dailyHarvests.length === 0 ? (
          <div className="min-h-[220px] flex items-center justify-center rounded-xl border border-dashed border-[#D5CFC1] bg-[#FAF8F5] text-xs font-semibold text-[#5D6B54] p-6 text-center">
            {statusFilter === 'pending'
              ? 'No pending harvest batches in this date window — all logged harvests are verified.'
              : 'No daily harvest records match the selected filter.'}
          </div>
        ) : (
          <div className="w-full h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyChartData} margin={{ top: 10, right: 12, left: -10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#354B40', fontWeight: 600 }}
                  interval={rangeDays === 30 ? 2 : rangeDays === 14 ? 1 : 0}
                />
                <YAxis tick={{ fontSize: 11, fill: '#4A5F57' }} allowDecimals={false} />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    `${Number(value || 0).toLocaleString()} eggs`,
                    String(name || ''),
                  ]}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload as { date?: string; Total?: number } | undefined;
                    if (!row) return String(label);
                    return `${row.date} — Total: ${Number(row.Total || 0).toLocaleString()} eggs (${formatTrays(Number(row.Total || 0))})`;
                  }}
                  contentStyle={{
                    borderRadius: '12px',
                    borderColor: '#D5CFC1',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="Small" stackId="eggs" fill={SIZE_COLORS['Small']} />
                <Bar dataKey="Medium" stackId="eggs" fill={SIZE_COLORS['Medium']} />
                <Bar dataKey="Large" stackId="eggs" fill={SIZE_COLORS['Large']} />
                <Bar dataKey="XL" stackId="eggs" fill={SIZE_COLORS['Extra Large (XL)']} />
                <Bar dataKey="Jumbo" stackId="eggs" fill={SIZE_COLORS['Jumbo']} />
                <Bar dataKey="Cracked" stackId="eggs" fill={SIZE_COLORS['Cracked / Slightly Broken']} />
                {hasUnsegregatedDaily && (
                  <Bar dataKey="Unsegregated" stackId="eggs" fill="#94A3B8" />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* DAILY HARVEST SUMMARY TABLE */}
      <div className="rounded-2xl border border-[#D5CFC1] bg-white p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-[#1B4332]">Daily Harvest Breakdown Log</h3>
            <p className="text-xs text-[#4A5F57]">
              Showing <strong>{statusLabel}</strong> within <strong>{rangeLabel}</strong> grouped per harvest date.
            </p>
          </div>
        </div>

        {dailyTableRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D5CFC1] bg-[#FAF8F5] p-5 text-center text-xs font-semibold text-[#5D6B54]">
            {statusFilter === 'pending'
              ? 'No pending harvest batches in this period — all logged harvests are verified.'
              : 'No daily harvest entries found for this filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#D5CFC1] bg-[#FAF8F5] text-[10px] font-extrabold uppercase tracking-wider text-[#4A5F57]">
                  <th className="py-2 px-2.5">Date</th>
                  <th className="py-2 px-2 text-center">Batches</th>
                  {EGG_SIZES.map((size) => (
                    <th key={size} className="py-2 px-2 text-right">
                      {EGG_SIZE_SHORT_LABELS[size]}
                    </th>
                  ))}
                  {hasUnsegregatedDaily && <th className="py-2 px-2 text-right">Ungraded</th>}
                  <th className="py-2 px-2.5 text-right">Daily Total</th>
                  <th className="py-2 px-2.5 text-right">Audit Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE7DC]">
                {dailyTableRows.map((row) => (
                  <tr key={row.date} className="hover:bg-[#F5FAF6]/70 transition-colors">
                    <td className="py-2.5 px-2.5 font-mono font-bold text-[#1B4332] whitespace-nowrap">
                      {row.date}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#4A5F57]">
                      {row.batchCount}
                    </td>
                    {EGG_SIZES.map((size) => (
                      <td key={size} className="py-2.5 px-2 text-right font-mono text-[#354B40]">
                        {row.bySize[size] > 0 ? row.bySize[size].toLocaleString() : '—'}
                      </td>
                    ))}
                    {hasUnsegregatedDaily && (
                      <td className="py-2.5 px-2 text-right font-mono text-slate-600">
                        {row.unsegregated > 0 ? row.unsegregated.toLocaleString() : '—'}
                      </td>
                    )}
                    <td className="py-2.5 px-2.5 text-right font-mono font-black text-[#1B4332] whitespace-nowrap">
                      {row.totalEggs.toLocaleString()}
                      <span className="block text-[10px] font-semibold text-[#5D6B54]">
                        {formatTrays(row.totalEggs)}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        {row.verifiedCount > 0 && row.pendingCount === 0 && row.returnedCount === 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            Verified
                          </span>
                        )}
                        {row.verifiedCount > 0 && (row.pendingCount > 0 || row.returnedCount > 0) && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            {row.verifiedCount} Verified
                          </span>
                        )}
                        {row.pendingCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300">
                            {row.pendingCount} Pending
                          </span>
                        )}
                        {row.returnedCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                            {row.returnedCount} Returned
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
