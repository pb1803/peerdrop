import {zipSync,strToU8} from 'fflate';
export const MAX_FOLDER_BYTES=50*1024*1024;
export function safeRelativePath(path) {
  if(typeof path!=='string'||!path||path.length>1024) return false;
  const segments=path.replace(/\\/g,'/').split('/');
  return segments.every(x=>x&&x!=='.'&&x!=='..'&&!/[\x00-\x1f:<>?"|*]/.test(x));
}
export async function packageFolder(files){
  const selected=Array.from(files);
  if(!selected.length) throw Error('Choose a folder containing at least one file.');
  if(selected.length>1000) throw Error('Maximum 1000 files per folder.');
  const total=selected.reduce((a,f)=>a+f.size,0);
  if(total>MAX_FOLDER_BYTES) throw Error('Folder exceeds the 50 MiB browser packaging limit.');
  const items={},root=new Set();
  for(const f of selected){
    const rel=(f.webkitRelativePath||f.name||'').replace(/\\/g,'/');
    if(!safeRelativePath(rel)||Object.hasOwn(items,rel)) throw Error('Invalid or duplicate folder path.');
    root.add(rel.split('/')[0]);
    items[rel]=new Uint8Array(await f.arrayBuffer());
  }
  // ZIP creation is local-only: paths and bytes never visit the signaling server.
  const result=zipSync(items,{level:0});
  const filename=(root.size===1?[...root][0]:'shared-folder').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,90)+'.zip';
  return new File([result],filename,{type:'application/zip'});
}
