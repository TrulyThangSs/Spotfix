export const issues={
 pothole:{label:'Pothole',plural:'Potholes',icon:'road',color:'#e4dafb',ink:'#5b3899',subject:'Road surface repair',request:'I would like to report a possible pothole or damaged road surface. Please inspect the pavement and schedule a repair if needed.',example:'A jagged opening in the asphalt is holding muddy water. Please inspect the pavement and arrange a repair.',alt:'A jagged, water-filled pothole in grey asphalt.',coords:[30.32864,-81.66058]},
 streetlight:{label:'Streetlight',plural:'Streetlights',icon:'light',color:'#dce5fb',ink:'#3c5b9a',subject:'Streetlight inspection',request:'I would like to report a streetlight that may need maintenance. Please inspect the fixture and arrange the appropriate repair.',example:'The streetlight’s outer cover appears to be missing, with mesh visible around the lamp. Please inspect the fixture and check whether the cover needs replacement.',alt:'A pole-mounted streetlight with a wire guard around the lamp.',coords:[30.33036,-81.65765]},
 dumping:{label:'Illegal dumping',plural:'Illegal dumping',icon:'waste',color:'#ffdacc',ink:'#884d38',subject:'Dumped material removal',request:'I would like to report discarded material in a public area. Please inspect the site and arrange collection if it falls within your jurisdiction.',example:'A sofa, loose boards, and several bags are piled beside a brick wall. Please inspect the site and arrange collection of the discarded material.',alt:'Discarded furniture, boards, and bags beside a brick wall.',coords:[30.32447,-81.65648]},
 drain:{label:'Storm drain',plural:'Storm drains',icon:'drain',color:'#cfe9de',ink:'#38695b',subject:'Storm drain inspection',request:'I would like to report a drainage concern. Please check the inlet for debris, inspect the drainage, and clear any blockage you find.',example:'Plastic containers, sticks, and leaves are pressed against the drain, and water is pooling across the pavement. Please inspect the inlet and clear the blockage.',alt:'Containers and natural debris against a storm drain in pooled water.',coords:[30.33078,-81.66098]},
 other:{label:'Other maintenance',icon:'file',subject:'Civic maintenance request',request:'I would like to report a maintenance concern in a public area. Please inspect the location and refer this request to the appropriate team.'}
};
export const fieldIds=['pothole','streetlight','dumping','drain'];
export const routes={
 jax:{name:'Jacksonville, FL',email:'myjax@custhelp.com',portal:'https://myjax.custhelp.com/'},
 bos:{name:'Boston, MA',email:'311@boston.gov',portal:'https://311.boston.gov/tickets/new'},
 nyc:{name:'New York City, NY',portal:'https://portal.311.nyc.gov/report-problems/',categories:{pothole:'KA-01093',streetlight:'KA-02463',dumping:'KA-02097',drain:'KA-01084'}},
 custom:{name:'Other city'}
};
export function inferRoute(address,place={}){
 const city=(place.city||'').toLowerCase().trim(),state=(place.state||'').toLowerCase().trim();
 if((city==='jacksonville'&&['fl','florida'].includes(state))||/\bjacksonville\s*,?\s+(fl|florida)\b/i.test(address))return 'jax';
 if((['new york','new york city'].includes(city)&&['ny','new york'].includes(state))||/\b(new york( city)?|brooklyn|bronx|queens|staten island|manhattan)\s*,?\s+(ny|new york)\b/i.test(address))return 'nyc';
 if((city==='boston'&&['ma','massachusetts'].includes(state))||/\bboston\s*,?\s+(ma|massachusetts)\b/i.test(address))return 'bos';
 return 'custom';
}
export function blankDraft(id){const now=new Date().toISOString();return {id,created:now,updated:now,demo:false,step:1,photo:null,photoName:'issue-photo.jpg',category:'',categoryOrigin:'',address:'',coords:null,accuracy:null,source:'',place:{},subject:'',description:'',customSubject:false,customDescription:false,routeOverride:'',email:'',gpsOptIn:true};}
export function sampleDraft(key){const x=issues[key];return Object.assign(blankDraft('demo-'+key),{demo:true,step:2,photo:'/assets/photos/'+key+'.webp',photoName:key+'.webp',category:key,categoryOrigin:'Example category',address:'Downtown Jacksonville, FL',coords:[...x.coords],source:'Illustrative pin',place:{city:'Jacksonville',state:'Florida'},subject:x.subject,description:x.example,customDescription:true,gpsOptIn:false});}
export function applyCategory(d,key,origin,observation=''){
 if(!issues[key])return;
 d.category=key;d.categoryOrigin=origin;
 if(!d.customSubject)d.subject=issues[key].subject;
 if(!d.customDescription){const req=issues[key].request;d.description=observation.trim()?observation.trim()+' '+req.slice(req.indexOf('Please')):req;}
}
export function validCoords(c){return Array.isArray(c)&&c.length===2&&c.every(Number.isFinite)&&Math.abs(c[0])<=90&&Math.abs(c[1])<=180;}
export function prettyCoords(c){return validCoords(c)?c[0].toFixed(5)+', '+c[1].toFixed(5):'';}
export function hasLocation(d){return !!d.address.trim()||validCoords(d.coords);}
export function ticketSubject(d){return (d.demo?'[DEMO] ':'')+d.subject.trim()+(d.address.trim()?' — '+d.address.trim():'');}
export function ticketBody(d){
 const lines=['Hello City Services,','',d.description.trim(),'','Location: '+(d.address.trim()||prettyCoords(d.coords))];
 if(validCoords(d.coords)&&d.address.trim())lines.push('GPS coordinates: '+prettyCoords(d.coords));
 if(Number.isFinite(d.accuracy))lines.push('Device accuracy: approximately '+Math.round(d.accuracy)+' m');
 lines.push('Category: '+(issues[d.category]?.label||'Maintenance'),'','Thank you for looking into this.');
 if(d.demo)lines.unshift('DEMONSTRATION ONLY — illustrative location.','');
 return lines.join('\n');
}
export function formPayload(d,data){return {format:'spotfix/1',demonstration:d.demo,created_at:d.created,category:d.category,category_label:issues[d.category]?.label,subject:ticketSubject(d),description:d.description.trim(),message:ticketBody(d),location:{address:d.address.trim()||null,latitude:d.coords?.[0]??null,longitude:d.coords?.[1]??null,accuracy_m:d.accuracy??null,source:d.source||'Manually entered'},photo:d.photo?{filename:d.photoName,data_url:data}:null};}
export function formatPlace(p={}){const town=p.city||p.town||p.village||p.municipality||p.county;const street=[p.housenumber||p.house_number,p.street||p.road||p.pedestrian].filter(Boolean).join(' ');return [...new Set([street||p.name||p.district,town,p.state,p.postcode].filter(Boolean))].join(', ');}
export function cityFormUrl(id,key){const r=routes[id]||routes.custom;return r.categories?.[key]?'https://portal.311.nyc.gov/article/?kanumber='+r.categories[key]:r.portal||'';}
export function safeEmail(v){return /^[^\s@,;?&#<>:]+@[^\s@,;?&#<>:]+\.[^\s@,;?&#<>:]+$/.test(v);}
export function emailHref(d,email){return !d.demo&&safeEmail(email)?'mailto:'+encodeURIComponent(email).replace('%40','@')+'?subject='+encodeURIComponent(ticketSubject(d))+'&body='+encodeURIComponent(ticketBody(d)):'';}
export {esc} from './ui.js';
