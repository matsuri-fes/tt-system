import { useRef, useState } from 'react';
import type { ReportProps, ReportSource } from '../../version-report-contract';
import { publicNeedsConfirmation, renderReport, reportTitles, suggestedFilename } from '../../report/model';
import './report.css';

export function ReportPreview(props: ReportProps) {
  const { source, mode, includeInternalProvenance } = props;
  try {
    const html = renderReport(source, mode, includeInternalProvenance);
    return <Preview key={html} {...props} html={html}/>;
  } catch (error) {
    return <p role="alert" className="tt-report-alert">レポートを生成できません：{error instanceof Error ? error.message : String(error)}</p>;
  }
}
function Preview({source, mode, html}: ReportProps & {html:string}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready,setReady] = useState(false);
  const [confirmed,setConfirmed] = useState(false);
  const [error,setError] = useState('');
  const internal = mode === 'operations-internal';
  const needsReview = !internal && publicNeedsConfirmation(source);
  function print() {
    if (!ready || (!internal&&!confirmed)) return;
    try {
      const win=frame.current?.contentWindow;
      if (!win) throw new Error('印刷用画面がありません');
      win.focus();
      win.print();
    } catch (e) { setError(e instanceof Error?e.message:String(e)); }
  }
  return <section aria-label="印刷レポート" className="tt-report-section">
    <h2>{reportTitles[mode]}</h2>
    <p>{internal?'運営限定：外部配布禁止':'公開用：内部項目は非表示'}</p>
    <p className="tt-report-note">印刷・PDF 出力は常に高コントラスト Light（A4）で生成されます。</p>
    {needsReview && <p role="alert" className="tt-report-alert">未確定または要確認の配置があります。公開前に内容を確認してください。</p>}
    <p>推奨ファイル名：<code style={{overflowWrap:'anywhere'}}>{suggestedFilename(source,mode)}</code>（保存ダイアログで指定）</p>
    {!internal && <label className="tt-report-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> プレビューの名称・特殊枠・配置状況を確認し、公開してよい内容であることを確認した</label>}
    <p><button type="button" className="t3-btn t3-btn-primary" onClick={print} disabled={!ready||(!internal&&!confirmed)}>印刷 / PDFとして保存</button></p>
    {error && <p role="alert" className="tt-report-alert">印刷できません：{error}</p>}
    <iframe ref={frame} className="tt-report-frame" title={reportTitles[mode]} srcDoc={html} onLoad={()=>setReady(true)} style={{width:'100%',borderColor:'var(--t3-border-strong)',background:'#fff',colorScheme:'light'}}/>
  </section>;
}
export function ReportPanel({source}: {source:ReportSource}) {
  const [mode,setMode]=useState<ReportProps['mode']>('venue-public');
  const [provenance,setProvenance]=useState(false);
  return <div className="tt-report-panel">
    <div className="tt-report-controls">
      <label>レポート種類 <select value={mode} onChange={e=>setMode(e.target.value as ReportProps['mode'])}>
        {Object.entries(reportTitles).map(([key,title])=><option key={key} value={key}>{title}</option>)}
      </select></label>
      {mode==='operations-internal'&&<label><input type="checkbox" checked={provenance} onChange={e=>setProvenance(e.target.checked)}/> 編集者・変更メモ等も表示</label>}
    </div>
    <ReportPreview source={source} mode={mode} includeInternalProvenance={mode==='operations-internal'&&provenance}/>
  </div>;
}
