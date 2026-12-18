'use client';
import {useEffect,useRef,useState} from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import {createSuite,navigateSuite,readSuite,suiteDevice,type SuiteState} from '@/lib/rendering/browser-benchmark';

export function BrowserBenchmarkPage(){
 const [suite,setSuite]=useState<SuiteState|null>(null),[message,setMessage]=useState('');
 const reportRef=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{let cancelled=false;queueMicrotask(()=>{if(!cancelled)setSuite(readSuite())});return()=>{cancelled=true}},[]);
 function start(profile:SuiteState['profile']){
  try{navigateSuite(createSuite(profile,suiteDevice()));}catch(error){setMessage(String(error));}
 }
 const json=suite?JSON.stringify({version:suite.version,profile:suite.profile,startedAt:suite.startedAt,status:suite.status,device:suite.device,results:suite.results},null,2):'';
 async function copy(){
  try{
   if(!navigator.clipboard)throw Error('Clipboard unavailable');
   await navigator.clipboard.writeText(json);setMessage('Report copied.');
  }catch{reportRef.current?.focus();reportRef.current?.select();setMessage('Select and copy the report manually, or save the JSON file.');}
 }
 function download(){
  const href=URL.createObjectURL(new Blob([json],{type:'application/json'}));
  const a=document.createElement('a');a.href=href;a.download='postoccupancy-gpu-benchmark.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);
 }
 return <Box sx={{display:'grid',gap:2,maxWidth:760}}>
  <Typography variant="h5">GPU benchmark suite</Typography>
  <Typography>Runs both maximum-load Color Domains fixtures on this device, in one visible tab. No microphone or audio output. Auto is measured for 60 seconds, then fixed resolutions are screened for 12 seconds with a 60-second confirmation of the best passing resolution.</Typography>
  <Typography variant="body2">Keep the device awake, this tab visible, and the screen orientation unchanged. The suite stops escalating a renderer after the first failing fixed resolution. Results are kept in this tab only.</Typography>
  <Box sx={{display:'flex',flexWrap:'wrap',gap:1}}>
   <Button variant="contained" onClick={()=>start('device')}>Run display and mobile suite</Button>
   <Button variant="outlined" onClick={()=>start('extended')}>Run extended desktop suite</Button>
   {suite?.status==='running'&&<Button variant="outlined" onClick={()=>navigateSuite(suite)}>Resume interrupted suite</Button>}
  </Box>
  {suite&&<>
   <Typography variant="h6">Report · {suite.status} · {suite.results.length} tests</Typography>
   {suite.results.map(row=><Box key={row.id} sx={{borderBottom:1,borderColor:'divider',py:1}}>
    <Typography variant="body2">{row.instrument} · {row.resolution?row.resolution+' × '+row.resolution:'Auto'} · {row.kind}</Typography>
    <Typography variant="body2" color={row.passed?'success.main':'error.main'}>{row.passed?'Pass':'Not passed'} · {String(row.raster??'—')} · {typeof row.fps==='number'?row.fps.toFixed(2)+' FPS':String(row.reason??'No timing')}</Typography>
   </Box>)}
   <Box sx={{display:'flex',gap:1,flexWrap:'wrap'}}>
    <Button variant="contained" onClick={()=>void copy()}>Copy JSON report</Button>
    <Button variant="outlined" onClick={download}>Save JSON report</Button>
   </Box>
   <textarea ref={reportRef} aria-label="JSON benchmark report" readOnly value={json} rows={8} style={{width:'100%',fontFamily:'monospace',fontSize:12}}/>
  </>}
  {message&&<Typography role="status">{message}</Typography>}
 </Box>;
}
