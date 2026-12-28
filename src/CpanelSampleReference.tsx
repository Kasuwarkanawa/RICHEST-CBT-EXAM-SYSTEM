import {useEffect,useMemo,useState} from 'react';
import {Download,ExternalLink,FileText,RefreshCw} from 'lucide-react';
import {getCpanelSamples} from './cloud';
import type {CpanelSampleCategory} from './cloud';
import './cpanel-sample-reference.css';

type Sample={category:CpanelSampleCategory;original_filename:string;content_type:string;file_size:number;uploaded_at:string;signed_url?:string};
type Props={token:string;category:CpanelSampleCategory;title?:string;fields?:Record<string,string|number|null|undefined>;tableHtml?:string};
const escapeHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
const sizeLabel=(n:number)=>n<1024*1024?(n/1024).toFixed(0)+' KB':(n/1024/1024).toFixed(2)+' MB';
function safeTemplate(source:string,fields:Record<string,string|number|null|undefined>,tableHtml:string){
 const values={...fields,'results.table':tableHtml};
 let html=source.replace(/{{\s*([a-zA-Z0-9_.-]+)\s*}}/g,(_match,key:string)=>key==='results.table'?'%%RICHEST_RESULTS_TABLE%%':escapeHtml(values[key]));
 html=html.replace(/%%RICHEST_RESULTS_TABLE%%/g,tableHtml);
 const parsed=new DOMParser().parseFromString(html,'text/html');
 parsed.querySelectorAll('script,iframe,object,embed,form,input,button,meta[http-equiv],base').forEach(node=>node.remove());
 parsed.querySelectorAll('*').forEach(node=>{
  [...node.attributes].forEach(attr=>{
   const name=attr.name.toLowerCase(),value=attr.value.trim().toLowerCase();
   if(name.startsWith('on')||((name==='href'||name==='src'||name==='xlink:href')&&(value.startsWith('javascript:')||value.startsWith('data:'))))node.removeAttribute(attr.name);
  });
 });
 parsed.querySelectorAll('style').forEach(node=>{if(/@import|expression\s*\(|javascript:/i.test(node.textContent||''))node.remove();});
 return '<!doctype html>'+parsed.documentElement.outerHTML;
}
export default function CpanelSampleReference({token,category,title,fields={},tableHtml=''}:Props){
 const [sample,setSample]=useState<Sample|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[source,setSource]=useState('');
 useEffect(()=>{let alive=true;setLoading(true);setError('');setSource('');getCpanelSamples(token).then(async result=>{
  if(!alive)return;
  const found=(result.samples||[]).find((item:Sample)=>item.category===category)||null;setSample(found);
  if(found?.content_type==='text/html'&&found.signed_url){const response=await fetch(found.signed_url,{cache:'no-store'});if(!response.ok)throw new Error('The uploaded HTML template could not be loaded.');const text=await response.text();if(alive)setSource(text);}
 }).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Could not load the sample.');}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[token,category]);
 const rendered=useMemo(()=>source?safeTemplate(source,fields,tableHtml):'', [source,fields,tableHtml]);
 if(loading)return <aside className="cpanel-sample-reference"><span>Loading {title||'sample'}…</span></aside>;
 return <aside className="cpanel-sample-reference">
  <div className="csr-head"><div><FileText size={18}/><b>{title||'Reference sample'}</b></div>{sample?.signed_url&&<a href={sample.signed_url} target="_blank" rel="noreferrer"><Download size={15}/> View / Download</a>}</div>
  {error?<p className="csr-muted">{error}</p>:sample?<><p className="csr-meta">{sample.original_filename} · {sizeLabel(sample.file_size)} · Updated {new Date(sample.uploaded_at).toLocaleString()}</p>{source&&<><div className="csr-template-label">Editable HTML template preview</div><iframe className="csr-preview" title={(title||'Sample')+' dynamic template preview'} sandbox="allow-same-origin" srcDoc={rendered}/><p className="csr-hint">Template fields are populated from the selected record. Use {{student.name}}, {{student.reg_no}}, {{student.department}}, {{student.programme}}, {{session}}, {{semester}}, {{college.name}}, and {{results.table}} where applicable.</p></>}</>:<p className="csr-muted">No sample has been uploaded for this workspace yet. The built-in college document remains in use.</p>}
 </aside>;
}
