'use client';

import React from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

export interface BandwidthDataPoint {
  time: string;
  rx: number; // in bps
  tx: number; // in bps
}

interface BandwidthChartProps {
  data: BandwidthDataPoint[];
}

// Helper to format bits per second to human readable format
export function formatBps(bps: number): string {
  if (bps === 0) return '0 bps';
  const units = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'];
  const i = Math.floor(Math.log(bps) / Math.log(1000));
  const val = bps / Math.pow(1000, i);
  return `${val.toFixed(1)} ${units[Math.min(i, units.length - 1)]}`;
}

export function BandwidthChart({ data }: BandwidthChartProps) {
  // Pad data if we don't have enough points yet to keep chart visual stable
  const paddedData = [...data];
  while (paddedData.length < 10) {
    const timeStr = new Date(Date.now() - (10 - paddedData.length) * 10000)
      .toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    paddedData.unshift({ time: timeStr, rx: 0, tx: 0 });
  }

  return (
    <div className="w-full h-[320px] bg-card border border-border rounded-xl p-4 shadow-sm relative overflow-hidden">
      <div className="flex justify-between items-center mb-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Grafik Real-Time Bandwidth</h3>
          <p className="text-xs text-muted-foreground">Menampilkan trafik masuk (download) dan keluar (upload)</p>
        </div>
        <div className="flex gap-4 text-xs font-medium">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#3b82f6] opacity-80" />
            <span className="text-foreground">Download</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#f97316] opacity-80" />
            <span className="text-foreground">Upload</span>
          </div>
        </div>
      </div>

      <div className="w-full h-[240px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={paddedData}
            margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
          >
            <defs>
              <linearGradient id="colorRx" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2}/>
                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
              </linearGradient>
              <linearGradient id="colorTx" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f97316" stopOpacity={0.2}/>
                <stop offset="95%" stopColor="#f97316" stopOpacity={0}/>
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border opacity-50" vertical={false} />
            <XAxis
              dataKey="time"
              tickLine={false}
              axisLine={false}
              className="text-[10px] fill-muted-foreground font-medium"
              dy={10}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              className="text-[10px] fill-muted-foreground font-medium"
              tickFormatter={formatBps}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--card)',
                borderColor: 'var(--border)',
                borderRadius: '8px',
                color: 'var(--foreground)',
                fontSize: '12px',
              }}
              formatter={(value: any, name: any) => {
                const label = name === 'rx' ? 'Download' : 'Upload';
                return [formatBps(Number(value)), label] as [string, string];
              }}
              labelClassName="text-foreground font-semibold mb-1"
            />
            <Area
              type="monotone"
              dataKey="rx"
              stroke="#3b82f6"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#colorRx)"
              name="rx"
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="tx"
              stroke="#f97316"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#colorTx)"
              name="tx"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
