import {useMemo, useState} from 'react';
import {Download, ExternalLink, Search, Trash2} from 'lucide-react';
import {downloadAnalysisPdfReport} from '../lib/pdfReport';
import type {ChangeAnalysisRecord, ChangeType, SeverityLevel} from '../types/satchange';

interface AnalyticsDashboardProps {
  analyses: ChangeAnalysisRecord[];
  isLoading: boolean;
  onLoadAnalysis: (analysis: ChangeAnalysisRecord) => void;
  onDeleteAnalysis: (id: string) => void;
  onGoToAnalyzer: () => void;
}

const CHANGE_TYPES: ChangeType[] = [
  'Urban expansion',
  'Deforestation',
  'Waterbody variation',
  'Agricultural transformation',
];

const SEVERITIES: SeverityLevel[] = ['Low', 'Medium', 'High'];

export function AnalyticsDashboard({
  analyses,
  isLoading,
  onLoadAnalysis,
  onDeleteAnalysis,
  onGoToAnalyzer,
}: AnalyticsDashboardProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'All' | SeverityLevel>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | ChangeType>('All');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const stats = useMemo(() => {
    const totalLocations = analyses.length;
    const totalRegions = analyses.reduce((acc, a) => acc + (a.changedRegionsCount || 0), 0);
    const avgChangePct =
      totalLocations > 0
        ? analyses.reduce((acc, a) => acc + a.changePercentage, 0) / totalLocations
        : 0;

    const severityCounts: Record<SeverityLevel, number> = {Low: 0, Medium: 0, High: 0};
    const typeCounts: Record<ChangeType, number> = {
      'Urban expansion': 0,
      Deforestation: 0,
      'Waterbody variation': 0,
      'Agricultural transformation': 0,
    };

    for (const item of analyses) {
      severityCounts[item.severity] = (severityCounts[item.severity] || 0) + 1;
      typeCounts[item.changeType] = (typeCounts[item.changeType] || 0) + 1;
    }

    const chronological = [...analyses]
      .sort((a, b) => a.date2.localeCompare(b.date2))
      .slice(-12);

    return {
      totalLocations,
      totalRegions,
      avgChangePct,
      severityCounts,
      typeCounts,
      chronological,
    };
  }, [analyses]);

  const filteredAnalyses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return analyses.filter((item) => {
      if (severityFilter !== 'All' && item.severity !== severityFilter) return false;
      if (typeFilter !== 'All' && item.changeType !== typeFilter) return false;
      if (q && !item.locationName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [analyses, searchTerm, severityFilter, typeFilter]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (analyses.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <h2 className="text-lg font-semibold text-slate-900">No saved analyses yet</h2>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
          Run your first bitemporal satellite change detection analysis and save it to populate severity statistics, classification trends, and historical reports.
        </p>
        <button
          type="button"
          onClick={onGoToAnalyzer}
          className="mt-6 px-4 py-2 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer"
        >
          Run First Analysis
        </button>
      </div>
    );
  }

  // SVG chart dimensions
  const chartW = 720;
  const chartH = 220;
  const padL = 44;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const points = stats.chronological;
  const maxVal = Math.max(40, ...points.map((p) => Math.ceil(p.changePercentage / 10) * 10));

  const coords = points.map((p, idx) => {
    const x = points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
    const y = padT + plotH - (p.changePercentage / maxVal) * plotH;
    return {x, y, item: p};
  });

  const linePath = coords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  return (
    <div className="space-y-8">
      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Analyzed Locations</div>
          <div className="mt-2 text-3xl font-semibold text-slate-900 font-mono-tabular">
            {stats.totalLocations}
          </div>
          <div className="mt-1 text-xs text-slate-500">Saved bitemporal runs</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Detected Change Regions</div>
          <div className="mt-2 text-3xl font-semibold text-slate-900 font-mono-tabular">
            {stats.totalRegions}
          </div>
          <div className="mt-1 text-xs text-slate-500">Connected U-Net spatial clusters</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Mean Change Percentage</div>
          <div className="mt-2 text-3xl font-semibold text-slate-900 font-mono-tabular">
            {stats.avgChangePct.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-500">Across all analyzed regions</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">High Severity Detections</div>
          <div className="mt-2 text-3xl font-semibold text-rose-700 font-mono-tabular">
            {stats.severityCounts.High}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono-tabular">
            {stats.severityCounts.Medium} Medium · {stats.severityCounts.Low} Low
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Change Percentage Over Time</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Recent comparison target dates across saved locations
              </p>
            </div>
            {hoverIdx !== null && coords[hoverIdx] && (
              <div className="text-xs font-mono-tabular text-slate-700 text-right">
                <div className="font-semibold">{coords[hoverIdx].item.locationName}</div>
                <div>
                  {coords[hoverIdx].item.date2} · {coords[hoverIdx].item.changePercentage.toFixed(1)}% ({coords[hoverIdx].item.severity})
                </div>
              </div>
            )}
          </div>

          <div className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-56 select-none">
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const gy = padT + plotH * (1 - t);
                const labelVal = Math.round(maxVal * t);
                return (
                  <g key={t}>
                    <line
                      x1={padL}
                      y1={gy}
                      x2={chartW - padR}
                      y2={gy}
                      stroke="#e2e8f0"
                      strokeDasharray={t === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 8}
                      y={gy + 4}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {labelVal}%
                    </text>
                  </g>
                );
              })}

              {areaPath && <path d={areaPath} fill="#0284c7" fillOpacity="0.09" />}
              {linePath && (
                <path d={linePath} fill="none" stroke="#0369a1" strokeWidth="2.25" strokeLinejoin="round" />
              )}

              {coords.map((pt, idx) => (
                <g key={pt.item.id}>
                  {hoverIdx === idx && (
                    <line
                      x1={pt.x}
                      y1={padT}
                      x2={pt.x}
                      y2={padT + plotH}
                      stroke="#94a3b8"
                      strokeDasharray="2 2"
                    />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoverIdx === idx ? 5.5 : 4}
                    fill={
                      pt.item.severity === 'High'
                        ? '#dc2626'
                        : pt.item.severity === 'Medium'
                          ? '#d97706'
                          : '#16a34a'
                    }
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                    onClick={() => onLoadAnalysis(pt.item)}
                  />
                  <text
                    x={pt.x}
                    y={chartH - 10}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {pt.item.date2.slice(0, 7)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Change Classification Statistics</h3>
            <div className="mt-4 space-y-3">
              {CHANGE_TYPES.map((type) => {
                const count = stats.typeCounts[type];
                const pct = stats.totalLocations > 0 ? (count / stats.totalLocations) * 100 : 0;
                const barColor =
                  type === 'Urban expansion'
                    ? 'bg-red-600'
                    : type === 'Deforestation'
                      ? 'bg-amber-600'
                      : type === 'Waterbody variation'
                        ? 'bg-sky-600'
                        : 'bg-green-600';
                return (
                  <div key={type}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700">{type}</span>
                      <span className="font-mono-tabular text-slate-500">
                        {count} ({pct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full ${barColor} rounded-full`} style={{width: `${pct}%`}} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Severity Statistics</h3>
            <div className="mt-3 grid grid-cols-3 gap-3">
              {SEVERITIES.map((sev) => {
                const count = stats.severityCounts[sev];
                const tone =
                  sev === 'High'
                    ? 'text-rose-700'
                    : sev === 'Medium'
                      ? 'text-amber-700'
                      : 'text-emerald-700';
                return (
                  <div key={sev} className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className={`text-xs font-semibold ${tone}`}>{sev}</div>
                    <div className="mt-1 text-xl font-semibold text-slate-900 font-mono-tabular">
                      {count}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Historical Change Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Historical Change Analyses</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select any past run to inspect imagery or export a PDF report
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter by location..."
                className="pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'All' | ChangeType)}
              aria-label="Filter by change type"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Classifications</option>
              {CHANGE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'All' | SeverityLevel)}
              aria-label="Filter by severity"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Severities</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-6">Location</th>
                <th className="py-3 px-4">Coordinates</th>
                <th className="py-3 px-4">Comparison Dates</th>
                <th className="py-3 px-4">Classification</th>
                <th className="py-3 px-4 text-right">Change %</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredAnalyses.map((item) => {
                const sevClass =
                  item.severity === 'High'
                    ? 'text-rose-700'
                    : item.severity === 'Medium'
                      ? 'text-amber-700'
                      : 'text-emerald-700';
                return (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-6 font-medium text-slate-900 max-w-[220px] truncate">
                      {item.locationName}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {item.date1} → {item.date2}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {item.changeType}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      {item.changePercentage.toFixed(1)}%
                    </td>
                    <td className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${sevClass}`}>
                      {item.severity}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onLoadAnalysis(item)}
                          title="Inspect analysis"
                          className="p-1.5 text-slate-500 hover:text-sky-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadAnalysisPdfReport(item)}
                          title="Download PDF report"
                          className="p-1.5 text-slate-500 hover:text-sky-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAnalysis(item.id)}
                          title="Delete analysis"
                          className="p-1.5 text-slate-500 hover:text-rose-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredAnalyses.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                    No analyses match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
