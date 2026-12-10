import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './contrast.css';
import './design-system.css';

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
