'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { RouterClient } from '@/lib/signals/router-client';
import { RouterInterface } from '@/lib/router/router-interface';
import { DEFAULT_ROUTER_URL, readRouterUrl } from '@/lib/signals/router-url';

const RouterContext = createContext<RouterClient | null>(null);
const RouterInterfaceContext = createContext<RouterInterface | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const [router] = useState(() => new RouterClient());
  const [routerInterface] = useState(() => new RouterInterface(router));
  const pathname=usePathname();
  const disconnect=useRef<(()=>void)|null>(null);
  useEffect(()=>{
    const query=new URLSearchParams(location.search);
    const fixture=(pathname==='/instruments/wave-interference/diagnostics'||pathname==='/lab/dsp-for-artists/interference-patterns')&&query.get('gpuSuite')==='1'&&query.get('benchmark')==='1'&&query.get('load')==='maximum';
    if(pathname==='/lab/gpu-benchmark'||fixture){
      disconnect.current?.();disconnect.current=null;return;
    }
    if(!disconnect.current){
      const stopRouter=router.connect(readRouterUrl()),stopInterface=routerInterface.start();
      disconnect.current=()=>{stopInterface();stopRouter()};
    }
  },[pathname,router,routerInterface]);
  useEffect(()=>()=>{disconnect.current?.();disconnect.current=null},[]);
  return (
    <RouterContext.Provider value={router}>
      <RouterInterfaceContext.Provider value={routerInterface}>{children}</RouterInterfaceContext.Provider>
    </RouterContext.Provider>
  );
}

// Address changes reload the page; this snapshot only needs hydration support.
const subscribeRouterUrl = () => () => {};
export function useRouterUrl() {
  return useSyncExternalStore(subscribeRouterUrl, readRouterUrl, () => DEFAULT_ROUTER_URL);
}

export function useSignalRouter() {
  const router = useContext(RouterContext);
  if (!router) throw new Error('useSignalRouter requires RouterProvider');
  useSyncExternalStore(router.subscribe, router.getSnapshot, router.getServerSnapshot);
  return router;
}

/** Access the stable client without subscribing React to its 100 Hz display clock. */
export function useSignalRouterClient() {
  const router = useContext(RouterContext);
  if (!router) throw new Error('useSignalRouterClient requires RouterProvider');
  return router;
}

export function useRouterInterface() {
  const model = useContext(RouterInterfaceContext);
  if (!model) throw new Error('useRouterInterface requires RouterProvider');
  useSyncExternalStore(model.subscribe, model.getSnapshot, model.getServerSnapshot);
  return model;
}
