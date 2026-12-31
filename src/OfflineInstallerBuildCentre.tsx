import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Download, HardDrive, LoaderCircle, MonitorDown, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { downloadOfflineInstallerArtifact, getOfflineInstallerBuildStatus, requestOfflineInstallerBuild } from './cloud';
import './offline-installer-build.css';

type BuildStatus = Awaited<ReturnType<typeof getOfflineInstallerBuildStatus>>;
type Artifact = BuildStatus['artifacts'][number];

const artifactTitle = (name: string) => {
  if (name.includes('10-11-x64')) return 'Windows 10 / 11 — 64-bit';
  if (name.includes('legacy-ia32')) return 'Windows 7 / 8 / 8.1 / 10 — 32-bit';
  if (name.includes('legacy-x64')) return 'Windows 7 / 8 / 8.1 — 64-bit';
  return name;
};
const formatSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  return bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB';
};
const statusLabel = (status: string, conclusion?: string | null) => {
  if (status === 'completed') return conclusion === 'success' ? 'Completed successfully' : 'Build failed';
  if (status === 'queued') return 'Queued';
  if (status === 'in_progress') return 'Building';
  return status || 'Waiting';
};

export default function OfflineInstallerBuildCentre({ token }: { token: string }) {
  const [build, setBuild] = useState<BuildStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const result = await getOfflineInstallerBuildStatus(token);
      setBuild(result);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check installer build status.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const startBuild = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await requestOfflineInstallerBuild(token);
      setMessage(result.message || 'Offline Windows installer build request accepted.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the offline installer build.');
    } finally {
      setBusy(false);
    }
  };

  const downloadArtifact = async (artifact: Artifact) => {
    setDownloading(artifact.id);
    setError('');
    try {
      const blob = await downloadOfflineInstallerArtifact(token, artifact.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = artifact.name + '.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Installer artifact download failed.');
    } finally {
      setDownloading(null);
    }
  };

  const active = Boolean(build?.run && build.run.status !== 'completed');
  const successful = build?.run?.status === 'completed' && build.run.conclusion === 'success';
  const failed = build?.run?.status === 'completed' && build.run.conclusion !== 'success';

  return <div className="offline-installer-centre">
    <section className="panel offline-installer-hero">
      <div className="offline-installer-hero-icon"><MonitorDown size={27}/></div>
      <div className="offline-installer-hero-copy">
        <span className="eyebrow">RICHEST · DESKTOP DEPLOYMENT</span>
        <h2>Windows Offline Installer Build Centre</h2>
        <p>Generate the complete RICHEST CBT Windows setup from this portal. The installer runs locally and does not require internet or Supabase to operate.</p>
      </div>
      <div className="offline-installer-hero-action">
        <button className="primary" type="button" onClick={()=>void startBuild()} disabled={busy || active}>
          {busy ? <LoaderCircle size={17} className="offline-spin"/> : <HardDrive size={17}/>}
          {busy ? 'Starting build…' : active ? 'Build in progress' : 'Build Windows Offline Installers'}
        </button>
        <button className="secondary" type="button" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={15}/> Refresh status</button>
      </div>
    </section>

    <section className="offline-installer-targets">
      <article className="panel offline-installer-target">
        <div><b>Windows 7 / 8 / 8.1</b><span>32-bit and 64-bit legacy builds</span></div>
        <ShieldCheck size={20}/>
      </article>
      <article className="panel offline-installer-target">
        <div><b>Windows 10</b><span>32-bit legacy and 64-bit modern builds</span></div>
        <ShieldCheck size={20}/>
      </article>
      <article className="panel offline-installer-target">
        <div><b>Windows 11</b><span>64-bit modern build</span></div>
        <ShieldCheck size={20}/>
      </article>
    </section>

    {message && <p className="offline-installer-message" role="status"><CheckCircle2 size={17}/>{message}</p>}
    {error && <p className="offline-installer-error" role="alert"><AlertCircle size={17}/>{error}</p>}

    <section className="panel offline-installer-status">
      <div className="panel-title">
        <div><h3>Latest offline build</h3><p className="muted">Build progress and downloadable Windows setup packages.</p></div>
        {build?.run && <span className={'offline-build-state '+(successful?'success':failed?'failed':active?'running':'')}>{statusLabel(build.run.status,build.run.conclusion)}</span>}
      </div>
      {loading && !build ? <p className="muted">Checking the latest build…</p> : !build?.run ? <div className="offline-installer-empty"><Clock3 size={22}/><p>No offline installer build has been started yet.</p><small>Use “Build Windows Offline Installers” to generate the setup files.</small></div> : <>
        <div className="offline-installer-run-meta">
          <span>Build #{build.run.runNumber}</span>
          <span>{new Date(build.run.createdAt).toLocaleString()}</span>
          <span>{build.run.status === 'completed' ? build.run.conclusion || 'completed' : build.run.status.replace('_',' ')}</span>
        </div>
        {build.jobs.length > 0 && <div className="offline-installer-jobs">
          {build.jobs.map(job=><div className="offline-installer-job" key={job.id}>
            <span>{job.name.replace('windows-installer-','').replace('web-build','application build').replace(/-/g,' ')}</span>
            <b className={job.conclusion==='success'?'success':job.conclusion==='failure'?'failed':job.status==='in_progress'?'running':''}>{statusLabel(job.status,job.conclusion)}</b>
          </div>)}
        </div>}
        {failed && <p className="offline-installer-error"><XCircle size={16}/>The build did not complete successfully. Review the failed job status before starting another build.</p>}
      </>}
    </section>

    <section className="panel offline-installer-artifacts">
      <div className="panel-title"><div><h3>Windows setup downloads</h3><p className="muted">Download each architecture package and keep a backup copy.</p></div></div>
      {!build?.artifacts?.length ? <p className="muted">Installer downloads will appear here after the build finishes successfully.</p> : <div className="offline-installer-artifact-list">
        {build.artifacts.map(artifact=><div className="offline-installer-artifact" key={artifact.id}>
          <div className="offline-installer-artifact-icon"><HardDrive size={20}/></div>
          <div className="offline-installer-artifact-copy"><b>{artifactTitle(artifact.name)}</b><small>{formatSize(artifact.sizeInBytes)} · {artifact.expired?'Expired':'Ready'}</small></div>
          <button className="secondary" type="button" disabled={artifact.expired||downloading===artifact.id} onClick={()=>void downloadArtifact(artifact)}>
            {downloading===artifact.id?<LoaderCircle size={15} className="offline-spin"/>:<Download size={15}/>}
            {downloading===artifact.id?'Preparing…':'Download'}
          </button>
        </div>)}
      </div>}
    </section>

    <p className="offline-installer-footnote">Windows 7 / 8 / 8.1 and 32-bit builds use an older Electron runtime that no longer receives upstream security fixes. Keep those installations offline and use a supported Windows 10 / 11 64-bit computer wherever possible.</p>
  </div>;
}
