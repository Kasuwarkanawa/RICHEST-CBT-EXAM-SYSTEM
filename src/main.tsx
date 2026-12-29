import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './contrast.css';
import './design-system.css';

// Recover automatically when a cached GitHub Pages document references an old Vite chunk.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const recoveryKey = 'richest-vite-chunk-recovery';
  const lastRecovery = Number(sessionStorage.getItem(recoveryKey) || 0);
  // Retry once per minute to avoid reload loops if the deployment is genuinely broken.
  if (Date.now() - lastRecovery > 60_000) {
    sessionStorage.setItem(recoveryKey, String(Date.now()));
    const refreshedUrl = new URL(window.location.href);
    refreshedUrl.searchParams.set('_richest_refresh', String(Date.now()));
    window.location.replace(refreshedUrl.toString());
  } else {
    console.error('RICHEST could not load a dashboard module after automatic cache recovery.');
  }
});

// Force a genuine touch-first layout on phones, including Android Chrome when
// "Desktop site" is enabled and reports a wide CSS viewport.
const richestTouchDevice = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
document.documentElement.classList.toggle('richest-touch-device', richestTouchDevice);
const richestLayoutFix = document.createElement('style');
richestLayoutFix.id = 'richest-runtime-layout-fix';
richestLayoutFix.textContent = `
.app-shell{display:block!important;width:100%!important;max-width:none!important;min-width:0!important;overflow-x:clip!important}
.app-shell>.school-banner-dashboard{display:block!important;grid-column:1/-1!important;width:100%!important;max-width:none!important;height:auto!important;margin:0!important;padding:0!important}
.app-shell>.school-banner-dashboard img{display:block!important;width:100%!important;max-width:none!important;height:clamp(150px,24vw,280px)!important;max-height:none!important;object-fit:cover!important;object-position:center!important;margin:0!important}
.app-shell>.main{display:block!important;grid-column:1/-1!important;grid-row:auto!important;width:100%!important;max-width:none!important;min-width:0!important;margin:0!important;padding:clamp(14px,2.5vw,32px)!important;overflow-x:clip!important}
.app-shell .topbar-heading{min-width:0!important;flex:1 1 320px!important}
.app-shell .topbar-heading>div{min-width:0!important;width:auto!important;flex:1 1 auto!important}
.app-shell .topbar .dashboard-school-title{display:block!important;width:auto!important;max-width:100%!important;white-space:normal!important;overflow:visible!important;overflow-wrap:break-word!important;word-break:normal!important;-webkit-line-clamp:unset!important}
.app-shell .topbar h2:last-child{display:block!important;width:auto!important;white-space:normal!important;word-break:normal!important;overflow-wrap:normal!important}
@media(max-width:760px){
 .app-shell>.school-banner-dashboard img{height:clamp(140px,34vw,210px)!important;object-fit:cover!important}
 .app-shell>.main{padding:13px 11px 24px!important}
 .app-shell .topbar{display:flex!important;flex-direction:column!important;align-items:stretch!important}
 .app-shell .topbar-heading{display:grid!important;grid-template-columns:38px minmax(0,1fr)!important;gap:9px!important;width:100%!important}
 .app-shell .topbar .dashboard-school-title{font-size:16px!important;line-height:1.35!important}
 .app-shell .top-actions{display:flex!important;flex-wrap:wrap!important;width:100%!important;justify-content:flex-start!important}
 .app-shell .dashboard-nav{display:block!important;width:100%!important;overflow:hidden!important}
 .app-shell .dashboard-nav-links{display:flex!important;flex-wrap:nowrap!important;overflow-x:auto!important;overflow-y:hidden!important;max-width:100%!important}
 .app-shell .dashboard-nav-item{flex:0 0 auto!important;width:auto!important;white-space:nowrap!important}
}
.richest-touch-device .app-shell{display:block!important;grid-template-columns:minmax(0,1fr)!important}
.richest-touch-device .app-shell>.school-banner-dashboard{grid-column:1!important;grid-row:auto!important}
.richest-touch-device .app-shell>.main{grid-column:1!important;grid-row:auto!important;width:100%!important}
.richest-touch-device .app-shell>.sidebar{display:none!important}
.richest-touch-device .app-shell .topbar{display:flex!important;flex-direction:column!important;align-items:stretch!important}
.richest-touch-device .app-shell .topbar-heading{display:grid!important;grid-template-columns:38px minmax(0,1fr)!important;width:100%!important}
.richest-touch-device .app-shell .top-actions{display:flex!important;flex-wrap:wrap!important;justify-content:flex-start!important;width:100%!important}
.richest-touch-device .app-shell .dashboard-nav-links{display:flex!important;flex-wrap:nowrap!important;overflow-x:auto!important;max-width:100%!important}
.richest-touch-device .app-shell .dashboard-nav-item{flex:0 0 auto!important;width:auto!important;white-space:nowrap!important}
`;
document.head.appendChild(richestLayoutFix);

// Resolve the institutional watermark from Vite's configured deployment base.
document.documentElement.style.setProperty('--richest-school-logo', `url("${import.meta.env.BASE_URL}richest-school-logo.png")`);

class AppErrorBoundary extends Component<{children:ReactNode},{hasError:boolean;message:string}> {
  state={hasError:false,message:''};
  static getDerivedStateFromError(error:Error){return {hasError:true,message:error?.message||'Unexpected dashboard error'};}
  componentDidCatch(error:Error,info:ErrorInfo){console.error('RICHEST CBT dashboard render error:',error,info.componentStack);}
  render(){
    if(this.state.hasError)return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24,background:'#edf3ef',fontFamily:'Arial,sans-serif'}}><section style={{maxWidth:520,width:'100%',padding:28,borderRadius:16,background:'#fff',border:'1px solid #dce5de',boxShadow:'0 12px 40px #173c2b14'}}><h1 style={{color:'#174b36'}}>RICHEST Admin Dashboard</h1><p>The dashboard encountered an error after sign-in. Your administrator account is not deleted.</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',padding:12,background:'#f7faf7',borderRadius:8,color:'#8b342b'}}>{this.state.message}</pre><button style={{padding:'12px 18px',background:'#174b36',color:'#fff',border:0,borderRadius:8}} onClick={()=>window.location.reload()}>Reload dashboard</button></section></main>;
    return this.props.children;
  }
}
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><AppErrorBoundary><App /></AppErrorBoundary></React.StrictMode>);
