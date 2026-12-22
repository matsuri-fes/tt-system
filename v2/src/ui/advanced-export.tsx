import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {VersionController} from '../contract';
import type {ReportSource} from '../version-report-contract';
import {ExportDialog} from './versioning';
import {ReportPanel} from './report';
import {errorText} from './shared';
import './report/report.css';

export function AdvancedExport({controller,initialPanel=null}:{controller:VersionController;initialPanel?:'edition'|'report'|null}){
  const snapshot=useSyncExternalStore(controller.subscribe,controller.getSnapshot);
  const [panel,setPanel]=useState<'edition'|'report'|null>(initialPanel==='edition'?'edition':null);
  const [source,setSource]=useState<ReportSource>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const appliedRef=useRef(false);

  const openReport=useCallback(async()=>{
    setBusy(true);setError('');
    try{
      const value=await controller.getReportSource(controller.getSnapshot().revision);
      setSource(value);setPanel('report');
    }catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  },[controller]);

  useEffect(()=>{
    if(appliedRef.current)return;
    appliedRef.current=true;
    if(initialPanel==='report'){
      if(snapshot.saveStatus==='saved')void openReport();
      else setError('未保存の変更または保存エラーがあるため、PDF資料を表示できません。先に保存を完了してください。');
    }
  },[initialPanel,openReport,snapshot.saveStatus]);

  const close=()=>{setPanel(null);setSource(undefined);setError('');};
  return <section aria-label="版管理・PDF資料" className="tt-advanced-export">
    {!panel&&<><h3>版管理・PDF資料</h3><div className="tt-advanced-export-actions"><button type="button" disabled={busy} onClick={()=>{setPanel('edition');setError('');}}>名前付き版・履歴</button><button type="button" disabled={busy||snapshot.saveStatus!=='saved'} onClick={()=>void openReport()}>PDF資料</button></div></>}
    {panel==='edition'&&<ExportDialog controller={controller} onClose={close}/>}
    {panel==='report'&&source&&<>
      <div className="tt-report-meta">
        <span>{source.stamp.kind==='edition'?'確定済みスナップショット':'現在の内容（草案）'} · {source.snapshot.event.name}</span>
        <button type="button" onClick={close}>資料選択に戻る</button>
      </div>
      {source.snapshot.revision!==snapshot.revision&&<p role="alert" className="tt-report-alert">表示中の資料は取得時点のスナップショットです。最新内容は再取得してください。 <button type="button" disabled={busy} onClick={()=>void openReport()}>再取得</button></p>}
      <ReportPanel source={source}/>
    </>}
    {error&&<p role="alert" className="tt-report-alert">{error}</p>}
  </section>;
}
