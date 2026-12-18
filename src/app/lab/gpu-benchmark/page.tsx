import type {Metadata} from 'next';
import {DocsPage} from '@/layouts/docs/page';
import {BrowserBenchmarkPage} from '@/components/rendering/browser-benchmark-page';

export const metadata:Metadata={title:'GPU Benchmarks | Post Occupancy Media',robots:{index:false,follow:false}};
export default function Page(){return <DocsPage title="GPU Benchmarks" section="Lab"><BrowserBenchmarkPage/></DocsPage>;}
