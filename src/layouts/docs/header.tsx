'use client';
import { useState } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { Box, Button, Breadcrumbs, Typography, Menu, MenuItem, Avatar, Alert } from '@mui/material';
import OpenInNew from '@mui/icons-material/OpenInNew';
import { authClient } from '@/lib/auth/client';

export function PageHeader({title, section, onPresentation, actions}: {title:string; section?:string; description?:string; onPresentation?:()=>void; actions?:React.ReactNode}) {
  const {data:session,isPending}=authClient.useSession();
  const router=useRouter();
  const [anchor,setAnchor]=useState<HTMLElement|null>(null);
  const [error,setError]=useState(false);
  return <Box component="header" sx={{px:{xs:3,sm:5,lg:7},pt:{xs:8,md:7},pb:4,borderBottom:1,borderColor:'divider',display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:2,flexWrap:'wrap'}}>
    <Box sx={{minWidth:0,flex:1}}>
      <Breadcrumbs aria-label="Breadcrumb" separator="/" sx={{mb:3,fontSize:12,'& .MuiBreadcrumbs-separator':{mx:1.25,color:'divider'}}}>{section&&<Typography component="span" sx={{fontSize:'inherit'}}>{section}</Typography>}<Typography component="span" aria-current="page" sx={{fontSize:'inherit',color:'text.primary'}}>{title}</Typography></Breadcrumbs>
      <Typography component="h1" variant="h1" sx={{mb:2}}>{title}</Typography>
    </Box>
    <Box sx={{display:'flex',flexDirection:'column',alignItems:'flex-end',gap:1}}>
    <Box sx={{display:'flex',alignItems:'center',gap:1}}>
      {onPresentation&&<Button size="small" startIcon={<OpenInNew/>} onClick={onPresentation}>Presentation</Button>}
      {isPending?<Box sx={{width:64}}/>:session?.user?<Button aria-label="Profile menu" aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={e=>setAnchor(e.currentTarget)} endIcon={<span>⌄</span>}><Avatar sx={{width:28,height:28,fontSize:12}}>{session.user.name?.slice(0,2).toUpperCase()||'U'}</Avatar></Button>:<Button component={NextLink} href="/account/sign-in" size="small">Sign in</Button>}
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={()=>setAnchor(null)}>
        <MenuItem component={NextLink} href="/account" onClick={()=>setAnchor(null)}>Account</MenuItem>
        <MenuItem component={NextLink} href="/account/sketches" onClick={()=>setAnchor(null)}>My Sketches</MenuItem>
        <MenuItem onClick={async()=>{setAnchor(null);try{const result=await authClient.signOut();if(result.error)throw new Error();router.refresh();}catch{setError(true)}}}>Sign out</MenuItem>
      </Menu>
    </Box>
    {actions&&<Box sx={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:1,flexWrap:'wrap'}}>{actions}</Box>}
    </Box>
    {error&&<Alert severity="error" onClose={()=>setError(false)}>Unable to sign out. Please try again.</Alert>}
  </Box>;
}
