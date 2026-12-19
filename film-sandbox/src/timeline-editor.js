import { saveTimelineDraft, getTimelineDraft } from "./storage.js";
const EPS=0.0001, clone=x=>JSON.parse(JSON.stringify(x)), num=(x,d=0)=>Number.isFinite(Number(x))?Number(x):d;
const lane=(id,label,kind,color,items)=>({id,label,kind,color,items});
export function collectTimelineTracks(s){
 if(!s)return[];const out=[];
 const cameras=(s.cameraShots||[]).map((x,i)=>({id:"camera:"+i,collection:"cameraShots",index:i,kind:"range",start:num(x.start),end:num(x.end,num(x.start)+1),label:x.preset||x.mode||"Camera shot"}));
 if(cameras.length)out.push(lane("camera","CAMERA","camera","#5b9ee8",cameras));
 for(const a of s.actors||[]){
  const clips=(a.clips||[]).map((x,i)=>({id:"actor:"+a.id+":clip:"+i,collection:"actorClips",actorId:a.id,index:i,kind:"range",start:num(x.start),end:num(x.end,num(x.start)+1),label:x.anim||x.name||"Animation"}));
  if(clips.length)out.push(lane("actor:"+a.id,"ACTOR · "+a.id,"actor","#42bfa1",clips));
  const poses=(a.poseKeyframes||[]).map((x,i)=>({id:"pose:"+a.id+":"+i,collection:"poseKeyframes",actorId:a.id,index:i,kind:"point",time:num(x.time??x.start),label:x.name||x.label||"Pose"}));
  if(poses.length)out.push(lane("pose:"+a.id,"POSE · "+a.id,"pose","#a78bfa",poses));
 }
 const groups={animation:[],prop:[],camera:[],effects:[]};
 (s.events||[]).forEach((x,i)=>{const t=String(x.type||"event"),item={id:"event:"+i,collection:"events",index:i,kind:"point",time:num(x.time),label:x.clip||t};const g=t==="propAction"?"prop":["assetAnimation","actorAction","animation","action"].includes(t)?"animation":/^camera/i.test(t)?"camera":"effects";groups[g].push(item);});
 for(const [k,label,color] of [["animation","ANIMATION CUES","#34c9b1"],["prop","PROP ACTIONS","#d6a45e"],["camera","CAMERA CUES","#5b9ee8"],["effects","VFX / SOUND / EVENTS","#e58a72"]])if(groups[k].length)out.push(lane(k,label,k,color,groups[k]));
 const cues=(s.dialogueCues||[]).map((x,i)=>({id:"cue:"+i,collection:"dialogueCues",index:i,kind:"range",start:num(x.start),end:num(x.end,num(x.start)+.5),label:x.coverage||"Dialogue cue"}));
 if(cues.length)out.push(lane("dialogue","DIALOGUE / COVERAGE","dialogue","#c084fc",cues));
 if(s.manualPerformance?.length){const frames=[...s.manualPerformance].sort((x,y)=>num(x.time)-num(y.time));out.push(lane("manual","MANUAL PERFORMANCE","manual","#f0b45d",[{id:"manual:0",collection:"manualPerformance",index:0,kind:"range",start:num(frames[0].time),end:Math.max(num(frames.at(-1).time),num(frames[0].time)+1/24),label:"Recorded direction · "+frames.length+" samples"}]));}
 return out;
}
function collection(s,d){if(d.collection==="actorClips"||d.collection==="poseKeyframes"){const a=(s.actors||[]).find(x=>x.id===d.actorId);if(!a)return null;const k=d.collection==="actorClips"?"clips":"poseKeyframes";return a[k]||(a[k]=[]);}if(d.collection==="manualPerformance")return s.manualPerformance||[];return s[d.collection]||(s[d.collection]=[]);}
export function moveTimelineItem(s,d,delta){if(!d||!Number.isFinite(Number(delta)))return false;const duration=Math.max(1,num(s.duration,600));if(d.collection==="manualPerformance"){if(!s.manualPerformance?.length)return false;const times=s.manualPerformance.map(f=>num(f.time));const shift=Math.max(-Math.min(...times),Math.min(Number(delta),duration-Math.max(...times)));s.manualPerformance.forEach(f=>f.time=Math.max(0,Math.min(duration,num(f.time)+shift)));return true;}const x=collection(s,d)?.[d.index];if(!x)return false;if(d.kind==="point"){const k=d.collection==="events"?"time":("time"in x?"time":"start");x[k]=Math.max(0,Math.min(duration,num(x[k])+Number(delta)));}else{const length=Math.min(duration-EPS,Math.max(EPS,num(x.end)-num(x.start)));x.start=Math.max(0,Math.min(duration-length,num(x.start)+Number(delta)));x.end=x.start+length;}return true;}
export function trimTimelineItem(s,d,edge,time){if(!d||d.kind!=="range"||d.collection==="manualPerformance")return false;const x=collection(s,d)?.[d.index];if(!x)return false;const t=Math.max(0,Math.min(Math.max(1,num(s.duration,600)),num(time)));if(edge==="start")x.start=Math.min(t,num(x.end)-EPS);else if(edge==="end")x.end=Math.max(num(x.start)+EPS,t);else return false;return true;}
export function splitTimelineItem(s,d,time){if(!d||d.kind!=="range"||d.collection==="manualPerformance")return false;const list=collection(s,d),x=list?.[d.index],t=num(time);if(!x||t<=num(x.start)+EPS||t>=num(x.end)-EPS)return false;const second=clone(x);second.start=t;x.end=t;list.splice(d.index+1,0,second);return true;}
export function duplicateTimelineItem(s,d,offset=1){if(!d||d.collection==="manualPerformance")return false;const list=collection(s,d),x=list?.[d.index];if(!x)return false;const copy=clone(x),duration=Math.max(1,num(s.duration,600));if(d.kind==="point"){const k=d.collection==="events"?"time":("time"in copy?"time":"start");copy[k]=Math.max(0,Math.min(duration,num(copy[k])+offset));}else{const length=Math.min(duration-EPS,Math.max(EPS,num(copy.end)-num(copy.start)));copy.start=Math.max(0,Math.min(duration-length,num(copy.start)+offset));copy.end=copy.start+length;}list.splice(d.index+1,0,copy);return true;}
export function deleteTimelineItem(s,d){if(!d)return false;if(d.collection==="manualPerformance"){if(!s.manualPerformance?.length)return false;s.manualPerformance=[];return true;}const list=collection(s,d);if(!list?.[d.index]||(d.collection==="cameraShots"&&list.length<=1))return false;list.splice(d.index,1);return true;}
export function createTimelineHistory(limit=80){const undo=[],redo=[];return{push(s){undo.push(clone(s));if(undo.length>limit)undo.shift();redo.length=0;},undo(current){if(!undo.length)return null;redo.push(clone(current));return undo.pop();},redo(current){if(!redo.length)return null;undo.push(clone(current));return redo.pop();},clear(){undo.length=0;redo.length=0;},get canUndo(){return !!undo.length;},get canRedo(){return !!redo.length;}};}
export function createTimelineEditor({root,getScene,onChange,onSeek,getPlayhead}){
 if(!root)throw Error("Timeline editor root is required.");const history=createTimelineHistory();let zoom=1,snap=true,selected=null,drag=null;
 const pps=()=>58*zoom,labelWidth=()=>parseFloat(getComputedStyle(root).getPropertyValue("--timeline-label-width"))||112,quantize=t=>snap?Math.round(t*4)/4:t;
 const make=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;};
 root.replaceChildren();root.className="timeline-editor";const toolbar=make("div","timeline-toolbar"),actions=make("div","timeline-actions");
 const btn=(txt,fn)=>{const b=make("button","timeline-tool",txt);b.type="button";b.onclick=fn;actions.append(b);return b;};
 const undo=btn("↶ Undo",()=>restore(history.undo(getScene()))),redo=btn("↷ Redo",()=>restore(history.redo(getScene())));
 const duplicate=btn("Duplicate",()=>edit(s=>duplicateTimelineItem(s,find(s),1)));
 const split=btn("Split",()=>edit(s=>splitTimelineItem(s,find(s),getPlayhead())));
 const remove=btn("Delete",()=>edit(s=>deleteTimelineItem(s,find(s)),true));
 const snapBtn=btn("Snap ✓",()=>{snap=!snap;snapBtn.textContent=snap?"Snap ✓":"Snap";});
 const zoomLabel=make("label","timeline-zoom","ZOOM"),zoomInput=make("input");zoomInput.type="range";zoomInput.min=".5";zoomInput.max="3";zoomInput.step=".1";zoomInput.value="1";zoomInput.setAttribute("aria-label","Timeline zoom");zoomInput.oninput=()=>{zoom=Number(zoomInput.value);render();};zoomLabel.append(zoomInput);toolbar.append(actions,zoomLabel);
 const summary=make("div","timeline-summary"),viewport=make("div","timeline-viewport");viewport.tabIndex=0;viewport.setAttribute("aria-label","Multi-track scene timeline");const canvas=make("div","timeline-canvas");viewport.append(canvas);root.append(toolbar,summary,viewport);
 function find(s){return collectTimelineTracks(s).flatMap(t=>t.items).find(x=>x.id===selected)||null;}
 function buttons(){const x=find(getScene());undo.disabled=!history.canUndo;redo.disabled=!history.canRedo;duplicate.disabled=!x||x.collection==="manualPerformance";split.disabled=!x||x.kind!=="range"||x.collection==="manualPerformance";remove.disabled=!x;}
 function save(){const s=getScene(),key=String(s.id||s.name||"active-scene");saveTimelineDraft({id:"timeline:"+key,scene:clone(s),updatedAt:Date.now()}).catch(()=>{summary.textContent="Timeline active · recovery storage unavailable";});}
 function publish(s){onChange(s);save();render();}
 function edit(fn,clear=false){const before=clone(getScene()),draft=clone(before);if(!fn(draft))return;history.push(before);if(clear)selected=null;publish(draft);}
 function restore(s){if(s)publish(s);else buttons();}
 function seek(t){onSeek(Math.max(0,Math.min(Number(getScene().duration)||10,t)));}
 function render(){const s=getScene();if(!s)return;const tracks=collectTimelineTracks(s),duration=Math.max(1,num(s.duration,10)),scale=pps(),lw=labelWidth(),width=Math.max(460,duration*scale);canvas.style.width=(width+lw)+"px";canvas.replaceChildren();
  const ruler=make("div","timeline-ruler");ruler.style.width=width+"px";const step=zoom>=2?1:zoom>=1?2:5;for(let t=0;t<=duration+.0001;t+=step){const tick=make("span","timeline-tick",t+"s");tick.style.left=t*scale+"px";ruler.append(tick);}ruler.onpointerdown=e=>{const r=ruler.getBoundingClientRect();seek(quantize(Math.max(0,Math.min(duration,(e.clientX-r.left)/scale))));};canvas.append(ruler);
  for(const track of tracks){const row=make("div","timeline-lane"),head=make("div","timeline-lane-head",track.label),body=make("div","timeline-lane-body");head.style.borderLeftColor=track.color;body.style.width=width+"px";
   for(const item of track.items){const start=item.kind==="point"?item.time:item.start,end=item.kind==="point"?start:item.end,clip=make("button","timeline-clip"+(selected===item.id?" selected":"")+(item.kind==="point"?" point":""));clip.type="button";clip.style.left=start*scale+"px";clip.style.width=Math.max(item.kind==="point"?13:18,(end-start)*scale)+"px";clip.style.setProperty("--clip-color",track.color);clip.title=item.label+" · "+start.toFixed(2)+"s";clip.append(make("span","timeline-clip-label",item.label));
    if(item.kind==="range"){for(const edge of ["start","end"]){const h=make("span","timeline-trim timeline-trim-"+edge);h.dataset.edge=edge;clip.append(h);}}
    clip.onpointerdown=e=>{e.stopPropagation();selected=item.id;canvas.querySelectorAll(".timeline-clip.selected").forEach(x=>x.classList.remove("selected"));clip.classList.add("selected");buttons();begin(e,clip,item,e.target.closest(".timeline-trim")?.dataset.edge||"move");};
    clip.onclick=e=>{e.stopPropagation();if(clip.dataset.dragged==="true"){clip.dataset.dragged="false";return;}seek(start);};body.append(clip);
   }
   body.onpointerdown=e=>{if(e.target.closest(".timeline-clip"))return;const r=body.getBoundingClientRect();seek(quantize(Math.max(0,Math.min(duration,(e.clientX-r.left)/scale))));};row.append(head,body);canvas.append(row);
  }
  const marker=make("div","timeline-playhead");marker.style.left=(lw+num(getPlayhead())*scale)+"px";canvas.append(marker);summary.textContent=tracks.length+" TRACKS · "+tracks.reduce((n,t)=>n+t.items.length,0)+" CLIPS / CUES · "+duration.toFixed(1)+"s";buttons();
 }
 function begin(e,target,item,mode){if(e.pointerType==="mouse"&&e.button!==0)return;const origin=e.clientX,initial=item.kind==="point"?item.time:item.start,initialEnd=item.end,scale=pps(),id=item.id;let moved=false;try{target.setPointerCapture(e.pointerId);}catch{}
  const move=ev=>{if(ev.pointerId!==e.pointerId)return;const d=(ev.clientX-origin)/scale;if(Math.abs(d)>3/scale)moved=true;const next=Math.max(0,quantize(initial+d));if(mode==="move")target.style.left=(next*scale)+"px";else if(mode==="start"){const n=Math.min(next,initialEnd-.02);target.style.left=n*scale+"px";target.style.width=Math.max(18,(initialEnd-n)*scale)+"px";}else target.style.width=Math.max(18,(Math.max(next,initial+.02)-initial)*scale)+"px";};
  const finish=ev=>{if(ev.pointerId!==e.pointerId)return;target.removeEventListener("pointermove",move);target.removeEventListener("pointerup",finish);target.removeEventListener("pointercancel",finish);if(!moved)return;target.dataset.dragged="true";const delta=quantize((ev.clientX-origin)/scale);edit(s=>{const d=collectTimelineTracks(s).flatMap(t=>t.items).find(x=>x.id===id);if(!d)return false;return mode==="move"?moveTimelineItem(s,d,delta):trimTimelineItem(s,d,mode,Math.max(0,quantize(initial+delta)));});};
  target.addEventListener("pointermove",move);target.addEventListener("pointerup",finish);target.addEventListener("pointercancel",finish);
 }
 viewport.onkeydown=e=>{if(e.target.matches("input,textarea,select"))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();restore(history.undo(getScene()));}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"){e.preventDefault();restore(history.redo(getScene()));}else if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();remove.click();}};
 async function recover(){try{const s=getScene(),saved=await getTimelineDraft("timeline:"+String(s.id||s.name||"active-scene"));if(!saved?.scene||JSON.stringify(saved.scene)===JSON.stringify(s))return;const bar=make("div","timeline-recovery","A recovered timeline draft is available.");const yes=make("button","timeline-tool","Restore"),no=make("button","timeline-tool","Dismiss");yes.onclick=()=>{history.push(clone(getScene()));publish(clone(saved.scene));bar.remove();};no.onclick=()=>bar.remove();bar.append(yes,no);root.insertBefore(bar,viewport);}catch{}}
 render();void recover();return{render,setPlayhead(){const p=canvas.querySelector(".timeline-playhead");if(p)p.style.left=(labelWidth()+num(getPlayhead())*pps())+"px";},setScene(){history.clear();selected=null;render();void recover();}};
}
