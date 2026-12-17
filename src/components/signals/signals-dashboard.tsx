'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useSettings } from '@/components/settings/settings-provider';
import { useSignalRouter } from './router-provider';
import { ScopePlot } from './scope-plot';
import { SpectrumPlot } from './spectrum-plot';
import { SpectrogramPlot } from './spectrogram-plot';
import { ScalagramPlot } from './scalagram-plot';
import { estimateAnalysisSampleRate } from '@/lib/signals/spectrum-analysis';
import type { Channel, NodeClock } from '@/lib/signals/router-client';

// Presentation hints only: incoming metadata determines which channels exist.
const labels: Record<string, string> = { temperature: 'Temperature', humidity: 'Humidity', pressure: 'Pressure', power: 'Power', 'solar-power': 'Solar input power', rms: 'Microphone RMS' };
const colors: Record<string, string> = { temperature: '#66ddff', humidity: '#75ee99', pressure: '#dd99ff', power: '#ffcc66', 'solar-power': '#ff9f43', rms: '#ff6688' };
const units: Record<string, string> = { celsius: '°C', percent: '%', hpa: 'hPa', dbfs: 'dBFS', volts: 'V', ma: 'mA', mw: 'W' };
const hiddenSignals = new Set(['solar-voltage', 'solar-current']);
const nodeLabel = (node: string) => node.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
const windowChoices = [.05, .1, .25, .5, 1, 2, 5, 10, 30, 60] as const;
const aggregationChoices = [0, 10, 20, 50, 100, 250, 500, 1000] as const;
const aggregationLabel = (milliseconds: number) => milliseconds === 0
  ? 'Off'
  : `${milliseconds === 1000 ? '1 s (1000 ms)' : `${milliseconds} ms`} · ${(1000 / milliseconds).toFixed(1)} Hz`;

export function formatAnalysisSampleRate(rate: number) {
  const nearestInteger = Math.round(rate);
  const value = Math.abs(rate - nearestInteger) < 0.05 ? nearestInteger : Number(rate.toFixed(1));
  return `${value} Hz`;
}

function WaveformRateReporter({ channel, clock, delay, windowSeconds, aggregationMs, refreshKey, onAnalysisRate }: {
  channel: Channel;
  clock?: NodeClock;
  delay: number;
  windowSeconds: number;
  aggregationMs: number;
  refreshKey: number;
  onAnalysisRate: (channelId: string, aggregationMs: number, rate: number) => void;
}) {
  useEffect(() => {
    void refreshKey;
    if (!clock) return;
    const end = clock.timeUs + (performance.now() - clock.atMs) * 1000 - delay * 1e6;
    const start = end - windowSeconds * 1e6;
    const aggregationUs = aggregationMs * 1000;
    const collectionStart = aggregationUs ? Math.floor(start / aggregationUs) * aggregationUs : start;
    const samples: Array<{ seq: number; t: number; v: number }> = [];
    channel.ring.visitRange(collectionStart, end, (sample) => samples.push(sample));
    const rate = estimateAnalysisSampleRate(samples, aggregationMs);
    if (!rate) return;
    onAnalysisRate(channel.id, aggregationMs, rate);
  }, [aggregationMs, channel, clock, delay, onAnalysisRate, refreshKey, windowSeconds]);
  return null;
}

export function SignalsDashboard() {
  const router = useSignalRouter();
  const settings = useSettings();
  const { presentationDelay } = settings;
  const spectralSettings = useMemo(() => ({
    fftSize: settings.spectralFftSize,
    welchSegments: settings.spectralWelchSegments,
    bandAverage: settings.spectralBandAverage,
    mode: settings.spectralMode,
    frequencyScale: settings.spectralFrequencyScale,
  }), [settings.spectralFftSize, settings.spectralWelchSegments, settings.spectralBandAverage, settings.spectralMode, settings.spectralFrequencyScale]);
  const [view, setView] = useState<'waveform' | 'spectrum' | 'spectrogram' | 'scalagram'>('waveform');
  const [windowIndex, setWindowIndex] = useState(7);
  const [aggregationIndex, setAggregationIndex] = useState(0);
  const [analysisRates, setAnalysisRates] = useState<Record<string, number>>({});
  const reportAnalysisRate = useCallback((channelId: string, aggregation: number, rate: number) => {
    const key = `${channelId}/${aggregation}`;
    setAnalysisRates((current) => current[key] && formatAnalysisSampleRate(current[key]) === formatAnalysisSampleRate(rate)
      ? current
      : { ...current, [key]: rate });
  }, []);
  const windowSeconds = windowChoices[windowIndex];
  const aggregationMs = aggregationChoices[aggregationIndex];
  const channels = [...router.channels.values()].filter((channel) => !hiddenSignals.has(channel.param));
  channels.sort((a, b) => {
    const nodeOrder = a.node.localeCompare(b.node);
    if (nodeOrder) return nodeOrder;
    const order = Object.keys(labels);
    const rank = (param: string) => order.includes(param) ? order.indexOf(param) : order.length;
    return rank(a.param) - rank(b.param) || a.param.localeCompare(b.param);
  });
  const now = router.now;
  const lastReceived = Math.max(0, ...channels.map((channel) => channel.receivedAt));
  const fresh = lastReceived > 0 && now - lastReceived < 5000;
  const status = router.status !== 'connected' ? `Router ${router.status}` : !lastReceived ? 'Router connected · waiting for signals' : fresh ? 'Live' : 'Router connected · signal data stale';

  return (
    <Box>
      <Stack spacing={2} sx={{ mb: 3 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
          <Typography role="status" aria-label="Connection status" variant="body2" sx={{ color: fresh && router.status === 'connected' ? 'primary.main' : 'text.secondary' }}>{status}</Typography>
          <Typography variant="body2" color="text.secondary">· {Number(presentationDelay.toFixed(2))}s delay</Typography>
        </Stack>
        <ToggleButtonGroup exclusive size="small" value={view} aria-label="Visualization view" onChange={(_, next) => { if (next) setView(next); }}>
          <ToggleButton value="waveform">Waveform</ToggleButton>
          <ToggleButton value="spectrum">Spectrum</ToggleButton>
          <ToggleButton value="spectrogram">Spectrogram</ToggleButton>
          <ToggleButton value="scalagram">Scalagram</ToggleButton>
        </ToggleButtonGroup>
        <Box sx={{ maxWidth: 420 }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Typography id="signals-time-window" variant="body2">Time Window</Typography>
            <Typography variant="body2" color="text.secondary">{windowSeconds} s</Typography>
          </Stack>
          <Slider aria-labelledby="signals-time-window" value={windowIndex} min={0} max={windowChoices.length - 1} step={1} size="small"
            onChange={(_, next) => setWindowIndex(Number(next))} valueLabelDisplay="auto" valueLabelFormat={(index) => `${windowChoices[index]} s`} />
        </Box>
        <Box sx={{ maxWidth: 420 }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Typography id="signals-aggregation" variant="body2">Aggregation</Typography>
            <Typography variant="body2" color="text.secondary">{aggregationLabel(aggregationMs)}</Typography>
          </Stack>
          <Slider aria-labelledby="signals-aggregation" value={aggregationIndex} min={0} max={aggregationChoices.length - 1} step={1} size="small"
            onChange={(_, next) => setAggregationIndex(Number(next))} valueLabelDisplay="auto" valueLabelFormat={(index) => aggregationLabel(aggregationChoices[index])} />
        </Box>
      </Stack>
      {!channels.length && <Typography color="text.secondary">Waiting for signal channels. Plots appear as data arrives.</Typography>}
      <Box data-presentation-output sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {channels.map((channel) => {
          const name = labels[channel.param] || channel.param.replaceAll('-', ' ');
          const source = nodeLabel(channel.node);
          const unit = units[channel.unit.toLowerCase()] ?? channel.unit;
          const scale = channel.unit.toLowerCase() === 'mw' ? 0.001 : 1;
          const decimals = channel.param === 'rms' ? 2 : 4;
          const latest = channel.ring.latest();
          const stale = channel.receivedAt === 0 || now - channel.receivedAt >= 5000 || router.status !== 'connected';
          const value = latest ? `${(latest.v * scale).toFixed(decimals)} ${unit}`.trim() : '—';
          const analysisRate = analysisRates[`${channel.id}/${aggregationMs}`];
          return (
            <Box component="section" aria-label={`${source} ${name}`} key={channel.id} sx={{ minWidth: 0, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
              <Stack direction="row" spacing={1} sx={{ px: 1.5, py: 1, justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap' }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
                  <Typography component="h2" variant="body2" sx={{ fontWeight: 600 }}>
                    {name}
                    {analysisRate && <Box component="span" data-analysis-sample-rate="true" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                      {' · '}{formatAnalysisSampleRate(analysisRate)}
                    </Box>}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">{source}</Typography>
                </Stack>
                <Typography component="output" aria-live="off" variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', color: stale ? 'text.secondary' : 'text.primary' }}>{value}{stale && latest ? ' · stale' : ''}</Typography>
              </Stack>
              {view === 'waveform' && <><WaveformRateReporter channel={channel} clock={router.clocks.get(channel.node)} delay={presentationDelay} windowSeconds={windowSeconds} aggregationMs={aggregationMs} refreshKey={channel.receivedAt} onAnalysisRate={reportAnalysisRate} /><ScopePlot channel={channel} clock={router.clocks.get(channel.node)} delay={presentationDelay} color={colors[channel.param] || '#9bc9d8'} scale={scale} decimals={decimals} windowSeconds={windowSeconds} aggregationMs={aggregationMs} label={`${source} ${name}: ${value}. Last ${windowSeconds} seconds. Aggregation ${aggregationLabel(aggregationMs)}${stale ? ', stale data' : ''}.`} /></>}
              {view === 'spectrum' && <SpectrumPlot channel={channel} clock={router.clocks.get(channel.node)} delay={presentationDelay} color={colors[channel.param] || '#9bc9d8'} windowSeconds={windowSeconds} aggregationMs={aggregationMs} spectralSettings={spectralSettings} refreshKey={channel.receivedAt} label={`${source} ${name}`} onAnalysisRate={reportAnalysisRate} />}
              {view === 'spectrogram' && <SpectrogramPlot channel={channel} clock={router.clocks.get(channel.node)} delay={presentationDelay} windowSeconds={windowSeconds} aggregationMs={aggregationMs} spectralSettings={spectralSettings} refreshKey={channel.receivedAt} label={`${source} ${name}`} onAnalysisRate={reportAnalysisRate} />}
              {view === 'scalagram' && <ScalagramPlot channel={channel} clock={router.clocks.get(channel.node)} delay={presentationDelay} windowSeconds={windowSeconds} aggregationMs={aggregationMs} refreshKey={channel.receivedAt} label={`${source} ${name}`} onAnalysisRate={reportAnalysisRate} />}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
