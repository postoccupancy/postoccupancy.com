'use client';
import { useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import Box from '@mui/material/Box';
import { pages } from '@/content/site';
import { PageHeader } from './header';

export function DocsPage({ title, section, children, mode = 'article' }: {
  title: string; section?: string; children: ReactNode; mode?: 'article' | 'dashboard' | 'viewport';
}) {
  const pathname=usePathname();
  const surface=useRef<HTMLDivElement>(null);
  const description=pages.find(page=>page.href===pathname)?.description;
  if(mode==='viewport')return <Box aria-label={title} sx={{width:'100%',height:'100%',minHeight:0}}>{children}</Box>;
  const present=()=>{if(surface.current?.requestFullscreen)void surface.current.requestFullscreen().catch(()=>{});};
  return <Box component="article" sx={{minHeight:'100%'}}>
    <PageHeader title={title} section={section} description={description} onPresentation={mode==='dashboard'?present:undefined}/>
    <Box ref={surface} sx={{maxWidth:mode==='dashboard'?'none':960,mx:'auto',px:{xs:2,md:3},py:3,bgcolor:'background.default','&:fullscreen':{overflow:'auto',maxWidth:'none',width:'100%',height:'100%'}}}>{children}</Box>
  </Box>;
}
