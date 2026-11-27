import test from 'node:test';
import assert from 'node:assert/strict';
import {issues,fieldIds,blankDraft,sampleDraft,applyCategory,hasLocation,formatPlace,inferRoute,formPayload,ticketSubject,ticketBody,emailHref,cityFormUrl,safeEmail} from '../dist/core.js';
test('service desks require matching cities and states',()=>{
 assert.equal(inferRoute('W Adams St, Jacksonville, FL 32202'),'jax');assert.equal(inferRoute('',{city:'Jacksonville',state:'Florida'}),'jax');assert.equal(inferRoute('Jacksonville, NC'),'custom');assert.equal(inferRoute('Jacksonville Beach, FL'),'custom');assert.equal(inferRoute('Jacksonville Road, Boston, MA'),'bos');assert.equal(inferRoute('Brooklyn, NY'),'nyc');assert.equal(inferRoute('Main and First'),'custom');
});
test('correcting a suggested category preserves the resident’s wording',()=>{
 const d=blankDraft('test');applyCategory(d,'pothole','Suggested');d.description='The inlet is blocked.';d.customDescription=true;applyCategory(d,'drain','Selected by you');assert.equal(d.subject,issues.drain.subject);assert.equal(d.description,'The inlet is blocked.');
});
test('selected visual cues become editable observations',()=>{const d=blankDraft('cue');applyCategory(d,'drain','Suggested','Leaves are visible near the inlet.');assert.match(d.description,/^Leaves are visible near the inlet\. Please /);});
test('GPS-only reports retain a valid zero-coordinate pair, accuracy, and photo',()=>{
 const d=blankDraft('test');applyCategory(d,'drain','Selected');d.coords=[0,0];d.accuracy=12;d.source='Device GPS';d.photo='data:image/jpeg;base64,AA==';assert.ok(hasLocation(d));const p=formPayload(d,d.photo);assert.equal(p.location.latitude,0);assert.equal(p.location.longitude,0);assert.equal(p.photo.data_url,d.photo);assert.match(p.message,/12 m/);assert.match(p.message,/Location: 0.00000, 0.00000/);
});
test('all sample exports remain clearly marked and cannot generate a city email',()=>{for(const k of fieldIds){const d=sampleDraft(k);assert.ok(d.description.length>40);assert.ok(hasLocation(d));assert.ok(ticketSubject(d).startsWith('[DEMO]'));assert.match(ticketBody(d),/DEMONSTRATION ONLY/);assert.ok(formPayload(d,'data:image/webp;base64,AA==').demonstration);assert.equal(emailHref(d,'311@boston.gov'),'');}});
test('address formatting preserves the returned house number and street',()=>{assert.equal(formatPlace({housenumber:'24',street:'Main St',city:'Boston',state:'Massachusetts'}),'24 Main St, Boston, Massachusetts');assert.equal(formatPlace({street:'Pine St',city:'Jacksonville'}),'Pine St, Jacksonville');});
test('email and portals hand off exactly the reviewed ticket',()=>{const d=blankDraft('send');applyCategory(d,'streetlight','Selected');d.address='A & B, Boston, MA';d.description='The cover is missing & the mast appears intact.';const uri=new URL(emailHref(d,'311@boston.gov'));assert.equal(uri.pathname,'311@boston.gov');assert.equal(uri.searchParams.get('subject'),ticketSubject(d));assert.equal(uri.searchParams.get('body'),ticketBody(d));assert.equal(safeEmail('a@b.gov?bcc=c@d.gov'),false);assert.match(cityFormUrl('nyc','drain'),/KA-01084$/);assert.equal(cityFormUrl('custom','drain'),'');});
