'use client';
import { useRef, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import Box from '@mui/material/Box';
import { PageHeader } from './header';
import { openDashboardPresentation } from './presentation';

export function DocsPage({ title, section, children, mode = 'article' }: {
  title: string; section?: string; children: ReactNode; mode?: 'article' | 'dashboard' | 'viewport';
}) {
  const pathname = usePathname();
  const surface = useRef<HTMLDivElement>(null);
  if(mode==='viewport')return <Box aria-label={title} sx={{width:'100%',height:'100%',minHeight:0}}>{children}</Box>;
  const presenting = pathname.endsWith('/presentation');
  const present = () => {
    if (surface.current) openDashboardPresentation(surface.current, title);
  };
  return <Box component="article" sx={{minHeight:presenting?'100dvh':'100%'}}>
    {!presenting && <PageHeader title={title} section={section} contentMaxWidth={mode==='article'?960:'none'} onPresentation={mode==='dashboard'?present:undefined}/>}
    <Box ref={surface} sx={{maxWidth:mode==='dashboard'?'none':960,mx:'auto',px:{xs:2,md:3},pt:presenting?3:0,pb:3,bgcolor:'background.default'}}>{children}</Box>
  </Box>;
}
