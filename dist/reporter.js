import {issues,fieldIds,routes,blankDraft,sampleDraft,applyCategory,inferRoute,hasLocation,prettyCoords,ticketSubject,ticketBody,formPayload,emailHref,cityFormUrl,esc} from './core.js';
import {getDraft,saveDraft,listDrafts,removeDraft} from './storage.js';
import {ensureMap,showPin,mapNote,pickMap,reverseLocation,findAddress} from './map.js';
import {preparePhoto,imagePixels,imageBlob,blobData} from './photo.js';
import {icon} from './icons.js';
const $=id=>document.getElementById(id);
const btn=(id,label,glyph='',cls='light')=>'<button type="button" class="btn '+cls+'" id="'+id+'">'+(glyph?icon(glyph):'')+label+'</button>';
const header=(title,tag)=>'<div class="panel-header"><div class="panel-kicker"><span class="focus-mark"></span>'+tag+'</div><h1 tabindex="-1">'+title+'</h1></div>';
let draft,ui,visible=false,draftsView=false,bound=false,epoch=0,geoID=0,photoID=0,visionID=0;
let worker,workerTimer,saveTimer,lookup,visionText='',geoText='',fileError='',searchResults=[],storageWarning=false,picking=false,deleteID='',lastPath='';
const isCurrent=d=>visible&&!draftsView&&draft===d;
const makeID=()=>crypto.randomUUID?.()||'draft-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
const ready=d=>!!(d?.photo&&d.category&&hasLocation(d)&&d.subject.trim()&&d.description.trim());
const city=()=>routes[draft.routeOverride]?draft.routeOverride:inferRoute(draft.address,draft.place);
function collapse(on){$('inspector').classList.toggle('collapsed',on);$('sheet-open').hidden=!on;$('sheet-toggle').setAttribute('aria-expanded',String(!on));}
function stopPick(){picking=false;pickMap(null);$('locate-instruction').hidden=true;}
function cancelGeo(){geoID++;lookup?.abort();lookup=null;}
async function save(target=draft){clearTimeout(saveTimer);if(!target?.photo||target.demo)return;const ok=await saveDraft(target);if(!ok&&!storageWarning){storageWarning=true;ui.notify('Browser storage is unavailable. Export your ticket before leaving.');}}
export function flushCurrentDraft() { return save(); }
function changed(now=false){if(!draft||draft.demo)return;draft.updated=new Date().toISOString();clearTimeout(saveTimer);if(now)void save();else saveTimer=setTimeout(()=>void save(),240);}
function newReport(){location.hash='report/'+makeID();}
function bindShell(){
 if(bound)return;bound=true;
 $('new-report').onclick=newReport;$('top-drafts').onclick=()=>{if(!draftsView)location.hash='drafts';else if(lastPath)location.hash=lastPath;else newReport();};
 $('map-location').onclick=()=>{if(!draft||draftsView)return mapNote('Open a report to set its location.');if(draft.demo)return mapNote('The sample uses an illustrative location. Start a real report to use GPS.');useGPS();};
 $('sheet-toggle').onclick=()=>collapse(!$('inspector').classList.contains('collapsed'));$('sheet-open').onclick=()=>{stopPick();collapse(false);};
 $('cancel-pick').onclick=()=>{stopPick();collapse(false);};window.addEventListener('keydown',e=>{if(e.key==='Escape'&&picking){stopPick();collapse(false);}});
 document.addEventListener('visibilitychange',()=>{if(visible&&document.hidden)void save();});window.addEventListener('pagehide',()=>{if(visible)void save();});
}
export async function enterWorkspace(path,api){
 ui=api;bindShell();const n=++epoch;
 if(visible&&draft)await save(draft);if(n!==epoch)return;
 visible=true;draftsView=path==='drafts';cancelGeo();visionID++;photoID++;clearTimeout(workerTimer);visionText='';geoText='';searchResults=[];fileError='';deleteID='';
 stopPick();collapse(false);mapNote('');$('layer-menu').hidden=true;$('map-layers').setAttribute('aria-expanded','false');
 const mapReady=ensureMap();$('top-drafts').setAttribute('aria-label',draftsView?'Return to report':'Open my drafts');
 if(draftsView){draft=null;await renderDrafts();await mapReady;if(n===epoch)showPin(null);return;}
 let [kind,id,activity]=path.split('/');
 if(kind==='demo'){if(!fieldIds.includes(id))id='pothole';draft=sampleDraft(id);if(activity==='ticket')draft.step=3;}
 else{if(!id||!/^[\w-]{1,90}$/.test(id)){id=makeID();history.replaceState(null,'','#report/'+id);}const previous=await getDraft(id);if(n!==epoch)return;draft=previous||blankDraft(id);if(!draft.photo)draft.step=1;else if(draft.step===3&&!ready(draft))draft.step=2;}
 lastPath=location.hash.slice(1);render();const current=draft;
 if(current.demo&&activity==='scan')void scanSample(current);
 await mapReady;if(n!==epoch)return;showPin(current.coords,{example:current.demo});
 if(current.demo&&activity==='pin'&&current.step===2)startPick();
 if(!current.demo&&current.photo&&!current.category&&current.step===2)imageBlob(current.photo).then(blob=>{if(isCurrent(current))scanPhoto(blob,current);}).catch(()=>{});
}
export function leaveWorkspace(){if(!visible)return;visible=false;epoch++;visionID++;photoID++;cancelGeo();clearTimeout(workerTimer);worker?.terminate();worker=null;stopPick();collapse(false);void save();mapNote('');draft=null;}
function steps(){
 return '<nav class="steps" aria-label="Report progress">'+['Photo','Review','Handoff'].map((label,i)=>{const s=i+1,enabled=s===1?!draft.demo:s===2?!!draft.photo:ready(draft);
 return '<button data-step="'+s+'" '+(enabled?'':'disabled')+' class="'+(draft.step===s?'current':draft.step>s?'done':'')+'" '+(draft.step===s?'aria-current="step"':'')+'><span>'+(draft.step>s?icon('check'):s)+'</span>'+label+'</button>';}).join('')+'</nav>';
}
function capture(){
 const samples=fieldIds.map(id=>'<a href="#demo/'+id+'" aria-label="Try the '+issues[id].label+' sample"><img src="/assets/photos/'+id+'.webp" alt=""><span>'+issues[id].label+'</span></a>').join('');
 return '<div class="pane-scroll capture-content"><p class="panel-intro">Center the issue in the frame so the city can see what needs attention.</p><div class="dropzone" id="dropzone">'+(draft.photo?'<img class="current-photo" src="'+esc(draft.photo)+'" alt="Current issue photo">':'<div class="capture-glyph">'+icon('focus')+'</div>')+'<strong>'+(draft.photo?'Replace this photo':'Add your street photo')+'</strong><span>Drop a photo here, or choose one below.</span><div class="capture-buttons">'+btn('camera-button','Take photo','camera','primary')+btn('upload-button','Choose file','upload')+'</div></div><p role="status" class="form-error" id="file-error">'+esc(fileError)+'</p><label class="gps-toggle"><input type="checkbox" id="gps-opt" '+(draft.gpsOptIn?'checked':'')+'><span><strong>Locate this photo with GPS</strong><small>Use your current position and look up its nearest address. Turn this off for an older photo.</small></span></label><div class="divider-title">Try a sample photo</div><div class="mini-examples">'+samples+'</div></div>'+(draft.photo?'<div class="panel-footer">'+btn('keep-photo','Keep this photo','check','primary full')+'</div>':'');
}
function photoAlt(){return draft.demo?issues[draft.id.slice(5)]?.alt||'Example issue photograph':'Your issue photograph';}
function review(){
 const d=draft,options='<option value="">Choose an issue type</option>'+Object.entries(issues).map(([key,v])=>'<option value="'+key+'" '+(key===d.category?'selected':'')+'>'+v.label+'</option>').join('');
 return '<div class="pane-scroll review-content"><div class="photo-row"><button id="inspect-photo" class="photo-thumb" aria-label="View full issue photo"><img src="'+esc(d.photo)+'" alt="'+esc(photoAlt())+'"></button><div><strong>'+(d.demo?'Field example':'Photo added')+'</strong><small>'+(d.demo?'Illustrative Jacksonville location':'Stored on this device')+'</small></div>'+(d.demo?btn('scan-sample','Scan photo','scan','mini light'):btn('replace-photo','Replace','','mini light'))+'</div><label class="field"><span>Issue type</span><select id="issue-type">'+options+'</select></label><p id="vision-status" class="assist-message" role="status"></p><div class="field"><label for="address">Street address or intersection</label><input id="address" autocomplete="off" maxlength="280" placeholder="e.g. W Adams St &amp; N Laura St, Jacksonville, FL" value="'+esc(d.address)+'"><div class="inline-actions">'+(d.demo?'':btn('gps','Use GPS','locate','mini plain'))+btn('pick-pin','Place pin','pin','mini plain')+btn('address-search','Find address','search','mini plain')+'</div><p class="field-hint" id="location-status" role="status"></p><div class="search-results" id="address-results"></div></div><div class="form-divider"></div><label class="field"><span>Ticket subject</span><input id="subject" maxlength="140" value="'+esc(d.subject)+'" placeholder="Maintenance request"></label><label class="field"><span>Description</span><textarea id="description" rows="4" maxlength="2000" placeholder="Describe what you see and the maintenance requested.">'+esc(d.description)+'</textarea></label><p id="review-error" class="form-error" role="status"></p></div><div class="panel-footer"><span class="footer-status">'+icon(d.demo?'play-circle':'lock')+(d.demo?'Demo report':'Local draft')+'</span>'+btn('review-ticket','Preview ticket','file','primary')+'</div>';
}
function delivery(){
 const d=draft,routeID=city(),r=routes[routeID],portal=cityFormUrl(routeID,d.category);
 let options='';
 if(d.demo)options='<div class="demo-handoff">'+icon('play-circle')+'<div><strong>Demo handoff</strong><p>Explore the copy and export options. Start a real report to contact a city.</p></div></div>';
 else{
  options='<label class="field"><span>City service desk</span><select id="route">'+Object.entries(routes).map(([k,v])=>'<option value="'+k+'" '+(k===routeID?'selected':'')+'>'+v.name+'</option>').join('')+'</select></label>';
  if(routeID==='custom')options+='<label class="field"><span>City service email</span><input id="recipient" type="email" maxlength="250" placeholder="Enter your city’s service email" value="'+esc(d.email)+'"></label>';
  if(r.email||routeID==='custom')options+=btn('email-ticket','Open email draft','mail','primary full');
  if(portal)options+='<a id="form-ticket" class="btn '+(r.email?'light':'primary')+' full" href="'+portal+'" target="_blank" rel="noopener">'+icon('copy')+'Copy &amp; open city form</a>';
  options+='<p id="handoff-hint" class="field-hint">Complete the submission in your email app or city form. Attach the photo separately.</p>';
 }
 const ticket='<article class="ticket-paper"><div class="paper-heading">'+icon('file')+' MAINTENANCE REQUEST</div><h2>'+esc(ticketSubject(d))+'</h2><p>'+esc(ticketBody(d))+'</p></article>';
 return '<div class="pane-scroll delivery-content">'+options+ticket+'<div class="export-grid">'+btn('copy-ticket','Copy ticket','copy')+btn('export-ticket','Download JSON','download')+btn('save-photo','Save photo','photo')+(!d.demo&&navigator.share?btn('share-ticket','Share','share'):'')+'</div><p id="delivery-status" class="field-hint" role="status"></p></div><div class="panel-footer">'+btn('edit-ticket','Edit details','edit')+(d.demo?'<a class="btn primary" href="#report">Start real report</a>':'<a class="btn light" href="#drafts">'+icon('folder')+'My drafts</a>')+'</div>';
}
function render(focus=false){
 if(!draft||draftsView||!visible)return;
 const s=draft.step,p=$('panel');p.className='step-'+s;
 p.innerHTML=header(['','Add a street photo.','Review the details.','Your ticket is ready.'][s],draft.demo?'SAMPLE REPORT':'FIELD REPORTER')+steps()+(s===1?capture():s===2?review():delivery())+'<input type="file" id="file-upload" accept="image/*" hidden><input type="file" id="file-camera" accept="image/*" capture="environment" hidden>';
 p.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>step(Number(b.dataset.step)));for(const id of ['file-upload','file-camera'])$(id).onchange=e=>{if(e.target.files[0])acceptPhoto(e.target.files[0]);};
 if(s===1)bindCapture();else if(s===2)bindReview();else bindDelivery();if(focus)p.querySelector('h1').focus({preventScroll:true});
}
function step(n){
 if(!draft||draft.step===n||n===1&&draft.demo||n===2&&!draft.photo)return;
 if(n===3&&!ready(draft)){const error=!draft.category?['issue-type','Choose an issue type.']:!hasLocation(draft)?['address','Enter the address or pin the location.']:!draft.subject.trim()?['subject','Add a ticket subject.']:['description','Describe the issue before previewing the ticket.'];if($('review-error'))$('review-error').textContent=error[1];$(error[0])?.focus();return;}
 if(n===3){cancelGeo();visionID++;clearTimeout(workerTimer);if(visionText.startsWith('Analyzing'))visionText=draft.categoryOrigin;if(/Looking|Waiting/.test(geoText))geoText='';}
 stopPick();collapse(false);draft.step=n;changed(true);render(true);
}
function bindCapture(){
 $('camera-button').onclick=()=>$('file-camera').click();$('upload-button').onclick=()=>$('file-upload').click();
 $('gps-opt').onchange=e=>{draft.gpsOptIn=e.target.checked;changed();};if($('keep-photo'))$('keep-photo').onclick=()=>step(2);
 const z=$('dropzone');z.ondragover=e=>{e.preventDefault();z.classList.add('over');};z.ondragleave=()=>z.classList.remove('over');z.ondrop=e=>{e.preventDefault();z.classList.remove('over');if(e.dataTransfer.files[0])acceptPhoto(e.dataTransfer.files[0]);};
}
async function acceptPhoto(file){
 const d=draft,id=++photoID;visionID++;fileError='';if($('file-error'))$('file-error').textContent='Preparing photo…';
 try{const {data,blob}=await preparePhoto(file);if(!isCurrent(d)||id!==photoID)return;
  d.photo=data;d.photoName='issue-photo.jpg';if(d.categoryOrigin!=='Selected by you'){d.category='';d.categoryOrigin='';if(!d.customSubject)d.subject='';if(!d.customDescription)d.description='';}
  d.step=2;visionText='Analyzing photo on this device…';changed(true);render(true);scanPhoto(blob,d);
  if(d.gpsOptIn&&!d.coords&&!d.address)useGPS();
 }catch(e){if(isCurrent(d)&&id===photoID){fileError=e.message;if($('file-error'))$('file-error').textContent=fileError;else ui.notify(fileError);}}
}
function paintAI(){if(!$('vision-status')||!draft)return;const s=visionText||draft.categoryOrigin||'Choose the issue type that best matches the photo.';
 $('vision-status').innerHTML=icon('scan')+'<span>'+esc(s)+'</span>';$('inspect-photo')?.classList.toggle('scanning',s.startsWith('Analyzing'));}
function syncWords(){if(!$('issue-type'))return;$('issue-type').value=draft.category;if(!draft.customSubject)$('subject').value=draft.subject;if(!draft.customDescription)$('description').value=draft.description;}
async function scanPhoto(blob,d){
 const id=++visionID;let pixelsSent=false;clearTimeout(workerTimer);visionText='Analyzing photo on this device…';paintAI();
 const current=()=>id===visionID&&isCurrent(d)&&d.step===2;
 function fail(){if(!current())return;clearTimeout(workerTimer);visionText=d.categoryOrigin||'Vision is unavailable here. Choose an issue type to continue.';paintAI();}
 async function pixels(){pixelsSent=true;const data=await imagePixels(blob);if(current())worker.postMessage({id,pixels:data},[data.data.buffer]);}
 try{worker??=new Worker('/vision/worker.js');
  worker.onmessage=({data:r})=>{if(!current()||r.id!==id)return;
   if(r.type==='error'){if(r.code==='pixels-required'&&!pixelsSent)pixels().catch(fail);else fail();return;}
   if(r.type!=='result')return;clearTimeout(workerTimer);
   if(d.categoryOrigin==='Selected by you')visionText='Selected by you';
   else if(!r.needsReview&&r.category!=='other'&&issues[r.category]){applyCategory(d,r.category,'Suggested by on-device AI',r.observation||'');visionText='Suggested by on-device AI · check the category.';}
   else{visionText=r.category!=='other'&&issues[r.category]?'Possible '+issues[r.category].label.toLowerCase()+'. Choose a category to confirm.':'The image is unclear. Choose the best category.';}
   syncWords();paintAI();changed(true);
  };
  worker.onerror=()=>{worker?.terminate();worker=null;fail();};workerTimer=setTimeout(()=>{if(current()){worker?.terminate();worker=null;fail();}},60000);
  if(typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')await pixels();else worker.postMessage({id,image:blob});
 }catch{fail();}
}
async function scanSample(sample){
 try{
  const blob=await imageBlob(sample.photo);
  if(isCurrent(sample)&&sample.step===2)scanPhoto(blob,sample);
 }catch{if(isCurrent(sample))ui.notify('Could not load the sample photo.');}
}
function bindReview(){
 $('inspect-photo').onclick=()=>ui.showPhoto(draft.photo,photoAlt());
 if($('replace-photo'))$('replace-photo').onclick=()=>$('file-upload').click();
 if($('scan-sample'))$('scan-sample').onclick=()=>scanSample(draft);
 $('issue-type').onchange=e=>{if(e.target.value)applyCategory(draft,e.target.value,'Selected by you');else{draft.category='';draft.categoryOrigin='';if(!draft.customSubject)draft.subject='';if(!draft.customDescription)draft.description='';}visionText=draft.categoryOrigin;syncWords();paintAI();changed(true);};
 $('address').oninput=e=>{cancelGeo();geoText='';searchResults=[];Object.assign(draft,{address:e.target.value,coords:null,accuracy:null,source:'Manually entered',place:{},routeOverride:''});showPin(null);paintLocation();changed();};
 $('subject').oninput=e=>{draft.subject=e.target.value;draft.customSubject=true;changed();};$('description').oninput=e=>{draft.description=e.target.value;draft.customDescription=true;changed();};
 for(const key of ['subject','description','address'])$(key).onblur=()=>void save();
 if($('gps'))$('gps').onclick=useGPS;$('pick-pin').onclick=startPick;$('address-search').onclick=search;$('review-ticket').onclick=()=>step(3);paintLocation();paintAI();
}
function paintLocation(){
 if(!$('location-status')||!draft)return;
 const coords=prettyCoords(draft.coords);$('location-status').textContent=geoText||(coords?draft.source+' · '+coords+(Number.isFinite(draft.accuracy)?' · ±'+Math.round(draft.accuracy)+' m':''):draft.address?'Manually entered address.':'Use GPS, select a point, or type an address.');
 $('address-results').innerHTML=searchResults.map((v,i)=>'<button data-choice="'+i+'">'+icon('pin')+esc(v.address)+'</button>').join('');
 $('address-results').querySelectorAll('button').forEach(b=>b.onclick=()=>{const v=searchResults[Number(b.dataset.choice)];cancelGeo();Object.assign(draft,{address:v.address,place:v.place||{},coords:v.coords,source:'Address search',accuracy:null,routeOverride:''});
  searchResults=[];geoText='';$('address').value=draft.address;showPin(draft.coords,{example:draft.demo});paintLocation();changed(true);});
}
function startPick(){if(!$('map').classList.contains('leaflet-container'))return ui.notify('Map unavailable. Enter an address or use GPS.');
 cancelGeo();searchResults=[];picking=true;$('locate-instruction').hidden=false;collapse(true);pickMap(c=>{if(!draft)return;stopPick();collapse(false);resolvePoint(c,'Map pin',null);});
}
function useGPS(){
 if(!draft||draft.demo)return;cancelGeo();const d=draft,id=geoID;searchResults=[];
 function failure(message){if(!isCurrent(d)||id!==geoID)return;geoText=message;paintLocation();if(d.step!==2)mapNote(message);}
 if(!navigator.geolocation)return failure('GPS is unavailable. Enter an address or place a pin.');
 failure('Waiting for device location…');navigator.geolocation.getCurrentPosition(p=>{if(isCurrent(d)&&id===geoID)resolvePoint([p.coords.latitude,p.coords.longitude],'Device GPS',p.coords.accuracy,id);},
 e=>failure(e.code===1?'Location permission was declined. Enter an address or place a pin.':'GPS could not get a fix. Enter an address or place a pin.'),{enableHighAccuracy:true,timeout:13000,maximumAge:15000});
}
async function resolvePoint(coords,source,accuracy,id){
 const d=draft;if(id===undefined){cancelGeo();id=geoID;}const controller=new AbortController();lookup=controller;
 Object.assign(d,{coords,address:'',accuracy:Number.isFinite(accuracy)?accuracy:null,source,place:{},routeOverride:''});geoText='Looking up nearest address · '+prettyCoords(coords);if($('address'))$('address').value='';showPin(coords,{example:d.demo});paintLocation();changed(true);
 const current=()=>isCurrent(d)&&id===geoID;
 try{const result=await reverseLocation(coords,controller.signal);if(!current())return;
  if(result){d.address=result.address;d.place=result.place||{};geoText='';}else geoText='Pin saved at '+prettyCoords(coords)+'. Add a nearby street if known.';
 }catch{if(!current())return;geoText='Pin saved at '+prettyCoords(coords)+'. Address lookup is unavailable.';}
 if($('address'))$('address').value=d.address;paintLocation();changed(true);
}
async function search(){
 const d=draft,q=d.address.trim();if(q.length<3){geoText='Type an address and city first.';paintLocation();$('address').focus();return;}
 cancelGeo();const id=geoID,controller=new AbortController();lookup=controller;searchResults=[];geoText='Searching for matching addresses…';paintLocation();
 try{const results=await findAddress(q,controller.signal);if(!isCurrent(d)||id!==geoID)return;searchResults=results;geoText=results.length?'Select the matching location.':'No match found. You can use the address as entered.';}
 catch{if(!isCurrent(d)||id!==geoID)return;geoText='Search unavailable. You can use the address as entered.';}paintLocation();
}
const fullText=d=>ticketSubject(d)+'\n\n'+ticketBody(d);
async function copy(text){
 try{await navigator.clipboard.writeText(text);return true;}catch{const t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;left:-5000px';document.body.append(t);t.select();let ok=false;try{ok=document.execCommand('copy');}catch{}t.remove();if(!ok)ui.showSelectable(text);return ok;}
}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function bindDelivery(){
 $('edit-ticket').onclick=()=>step(2);if($('route'))$('route').onchange=e=>{draft.routeOverride=e.target.value;changed(true);render();};
 if($('recipient'))$('recipient').oninput=e=>{draft.email=e.target.value.trim();changed();};
 if($('email-ticket'))$('email-ticket').onclick=()=>{const uri=emailHref(draft,routes[city()].email||draft.email);if(!uri){$('handoff-hint').textContent='Enter a valid city service email, or copy the ticket for a form.';$('recipient')?.focus();return;}location.href=uri;$('delivery-status').textContent='Finish sending in your email app. If it did not open, use Copy ticket.';};
 if($('form-ticket'))$('form-ticket').onclick=()=>{void copy(fullText(draft)).then(ok=>{if(ok)ui.notify('Ticket copied. Paste it into the city form.');});};
 $('copy-ticket').onclick=async()=>{if(await copy(fullText(draft)))ui.notify('Ticket copied.');};
 $('export-ticket').onclick=async()=>{const d=draft;try{const data=d.photo.startsWith('data:')?d.photo:await blobData(await imageBlob(d.photo));download(new Blob([JSON.stringify(formPayload(d,data),null,2)],{type:'application/json'}),(d.demo?'sample-':'')+'spotfix-'+d.category+'.json');ui.notify('Report and photo exported.');}catch{ui.notify('Could not export the photo. Copy the ticket text instead.');}};
 $('save-photo').onclick=async()=>{const d=draft;try{download(await imageBlob(d.photo),d.photoName);ui.notify('Photo download started.');}catch{ui.notify('Photo download unavailable.');}};
 if($('share-ticket'))$('share-ticket').onclick=async()=>{const d=draft;try{const b=await imageBlob(d.photo),file=new File([b],d.photoName,{type:b.type}),share={title:ticketSubject(d),text:fullText(d)};if(navigator.canShare?.({files:[file]}))share.files=[file];await navigator.share(share);}catch(e){if(e.name!=='AbortError')ui.notify('Sharing is unavailable here. Copy the ticket and save the photo.');}};
}
async function renderDrafts(){
 const all=await listDrafts();if(!visible||!draftsView)return;
 const rows=all.map(d=>'<article class="draft-row"><img src="'+esc(d.photo)+'" alt=""><div><a href="#report/'+esc(d.id)+'">'+esc(d.subject||issues[d.category]?.label||'Untitled report')+'</a><small>'+esc(d.address||prettyCoords(d.coords)||'Location pending')+'</small><small>'+esc(new Date(d.updated).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}))+'</small></div><button class="icon-btn" data-delete="'+esc(d.id)+'" aria-label="Delete '+esc(d.subject||'draft')+'">'+icon('waste')+'</button></article>'+(deleteID===d.id?'<div class="confirm-delete"><span>Delete this draft from this device?</span><button data-confirm="'+esc(d.id)+'">Delete</button><button id="cancel-delete">Keep</button></div>':'')).join('');
 const p=$('panel');p.className='drafts-panel';p.innerHTML=header('My drafts.','FIELD REPORTER')+'<div class="pane-scroll drafts-content"><p class="panel-intro">Reports saved in this browser. Open a draft to edit it or finish the handoff.</p>'+(rows||'<div class="empty-drafts">'+icon('folder')+'<h2>No saved drafts yet.</h2><p>Add a photo to start your first local draft.</p></div>')+'</div><div class="panel-footer">'+btn('start-fresh','Start a report','plus','primary full')+'</div>';
 $('start-fresh').onclick=newReport;p.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{deleteID=b.dataset.delete;renderDrafts();});
 p.querySelectorAll('[data-confirm]').forEach(b=>b.onclick=async()=>{try{await removeDraft(b.dataset.confirm);if(lastPath==='report/'+b.dataset.confirm)lastPath='';deleteID='';await renderDrafts();ui.notify('Draft deleted.');}catch{ui.notify('Could not delete this draft.');}});
 if($('cancel-delete'))$('cancel-delete').onclick=()=>{deleteID='';renderDrafts();};
}
