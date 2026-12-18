import type { Metadata } from 'next';
import { DocsPage } from '@/layouts/docs/page';
import { WaveDiagnostics } from '@/components/wave-interference/diagnostics';

export const metadata: Metadata = {
  title: 'Wave Interference Diagnostics | Post Occupancy Media',
  robots: { index: false, follow: false },
};

export default function Page() {
  return <DocsPage title="Wave Interference Diagnostics" section="Instruments" mode="viewport"><WaveDiagnostics /></DocsPage>;
}
