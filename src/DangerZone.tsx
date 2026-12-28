import { useState } from 'react';
import { AlertTriangle, DatabaseBackup, Download, RefreshCcw, ShieldAlert } from 'lucide-react';
import './danger-zone.css';

type Props = { token?: string; onRecordsDeleted?: () => void };

export default function DangerZone(_props: Props) {
 const [notice,setNotice]=useState('');
 const reserved=()=>setNotice('An tanadi wannan maɓalli ne don amfani a nan gaba. Ba a kunna aikin ba, kuma babu wani bayanan makaranta da aka canza.');
 return <section className="danger-zone">
  <header className="danger-zone-header"><span className="danger-zone-kicker"><ShieldAlert size={15}/> SUPER ADMIN ONLY</span><h1>Danger Zone</h1><p>Maɓallan gudanarwa da aka tanada domin amfani a nan gaba. A halin yanzu babu wani aikin da ke gudana.</p></header>
  {notice&&<p className="danger-zone-message" role="status">{notice}</p>}
  <article className="danger-zone-card"><div className="danger-zone-card-title"><span className="danger-zone-icon"><DatabaseBackup size={21}/></span><div><h2>Backup All Data</h2><p>Maɓallin tanadi ne domin yin cikakken backup a nan gaba.</p></div></div><button type="button" className="danger-zone-button danger-zone-neutral" onClick={reserved}><Download size={17}/>Backup All Data</button></article>
  <article className="danger-zone-card"><div className="danger-zone-card-title"><span className="danger-zone-icon"><RefreshCcw size={21}/></span><div><h2>Reset System Settings</h2><p>Maɓallin tanadi ne domin mayar da system settings zuwa default a nan gaba.</p></div></div><p className="danger-zone-safe-note">Ba zai goge students, staff, courses, exams, results ko sauran bayanan makaranta ba.</p><button type="button" className="danger-zone-button danger-zone-warning" onClick={reserved}><RefreshCcw size={17}/>Reset System Settings</button></article>
  <article className="danger-zone-card danger-zone-destructive"><div className="danger-zone-card-title"><span className="danger-zone-icon danger-zone-icon-red"><AlertTriangle size={21}/></span><div><h2>Delete All Records</h2><p>Maɓallin tanadi ne domin share bayanan portal gaba ɗaya a nan gaba idan an ba da izini.</p></div></div><p className="danger-zone-critical-copy">Ba a kunna wannan aikin ba. Danna maɓallin ba zai share ko canza wani record ba.</p><button type="button" className="danger-zone-button danger-zone-delete" onClick={reserved}><AlertTriangle size={17}/>Delete All Records</button></article>
  <p className="danger-zone-footnote">All three controls are placeholders only. No backup, reset, deletion or database operation is connected.</p>
 </section>;
}
