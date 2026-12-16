'use client';
import { useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { Box, Button, Breadcrumbs, Typography, Menu, MenuItem, Avatar, Alert } from '@mui/material';
import OpenInNew from '@mui/icons-material/OpenInNew';
import { authClient } from '@/lib/auth/client';

export function PageHeader({title, section, description, onPresentation}: {title:string; section?:string; description?:string; onPresentation?:()=>void}) {
  const {data:session,isPending}=authClient.useSession();
  const router=useRouter();
  const [anchor,setAnchor]=useState<HTMLElement|null>(null);
  const [error,setError]=useState(false);
  return <Box component="header" sx={{px:{xs:2,md:3},pl:{xs:'calc(16px + var(--navigation-opener-offset, 0px))',md:'calc(24px + var(--navigation-opener-offset, 0px))'},pt:2,pb:2,borderBottom:1,borderColor:'divider',flexShrink:0}}>
    <Box sx={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:2,minHeight:32}}>
      <Breadcrumbs aria-label="Breadcrumb" separator="/" sx={{fontSize:12}}>{section&&<Typography component="span" variant="caption">{section}</Typography>}<Typography component="span" variant="caption" aria-current="page">{title}</Typography></Breadcrumbs>
      {isPending?<Box sx={{width:64}}/>:session?.user?<Button aria-label="Profile menu" aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={e=>setAnchor(e.currentTarget)} endIcon={<span>⌄</span>}><Avatar sx={{width:28,height:28,fontSize:12}}>{session.user.name?.slice(0,2).toUpperCase()||'U'}</Avatar></Button>:<Button component={NextLink} href="/account/sign-in" size="small">Sign in</Button>}
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={()=>setAnchor(null)}>
        <MenuItem component={NextLink} href="/account" onClick={()=>setAnchor(null)}>Account</MenuItem>
        <MenuItem component={NextLink} href="/account/sketches" onClick={()=>setAnchor(null)}>My Sketches</MenuItem>
        <MenuItem onClick={async()=>{setAnchor(null);try{const result=await authClient.signOut();if(result.error)throw new Error();router.refresh();}catch{setError(true)}}}>Sign out</MenuItem>
      </Menu>
    </Box>
    <Box sx={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:2,flexWrap:'wrap'}}>
      <Typography component="h1" variant="h1" sx={{fontSize:{xs:'1.75rem',md:'2rem'},lineHeight:1.2}}>{title}</Typography>
      {onPresentation&&<Button size="small" startIcon={<OpenInNew/>} onClick={onPresentation}>Presentation</Button>}
    </Box>
    {description&&<Typography variant="body2" color="text.secondary" sx={{mt:.75}}>{description}</Typography>}
    {error&&<Alert severity="error" onClose={()=>setError(false)}>Unable to sign out. Please try again.</Alert>}
  </Box>;
}
