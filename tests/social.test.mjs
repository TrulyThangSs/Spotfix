import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleSocial } from '../server/social.js';

const origin = 'https://report.example';
const alice = 'account-41', bob = 'account-55';
const photoId = crypto.randomUUID();
const jpeg = new Uint8Array([255,216,255,219,0,1,255,217]);
const brands = ['x','facebook','instagram','youtube'];

function setup(t, enable = true) {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['schema','social-schema']) {
    sqlite.exec(readFileSync(new URL('../server/' + file + '.sql', import.meta.url), 'utf8'));
  }
  sqlite.prepare('INSERT INTO forum_profiles (user_id,name) VALUES (?,?)').run(alice,'Resident');
  sqlite.prepare("INSERT INTO forum_posts (id,owner_id,request_id,caption,category,area,photo_digest,state,created_at) VALUES (?,?,?,'Water on the block','pothole','Riverside','x','ready',?)")
    .run(photoId,alice,crypto.randomUUID(),new Date().toISOString());
  t.after(() => sqlite.close());
  const env = {
    DB:{
      prepare(sql) {
        const s = sqlite.prepare(sql);
        return {bind(...args) { return {
          first:() => s.get(...args) ?? null,
          all:() => ({results:s.all(...args)}),
          run:() => ({meta:s.run(...args)})
        }; }};
      },
      batch(items) {
        sqlite.exec('BEGIN');
        try { const result = items.map(i => i.run()); sqlite.exec('COMMIT'); return result; }
        catch (error) { sqlite.exec('ROLLBACK'); throw error; }
      }
    },
    BUCKET:{get(key) {
      assert.equal(key,'forum/photos/' + photoId + '.jpg');
      return {size:jpeg.length,body:new Blob([jpeg]).stream()};
    }}
  };
  if (enable) Object.assign(env,{
    SOCIAL_TOKEN_KEY:btoa('test-key-material-32-byte-long!!'),
    X_CLIENT_ID:'testX',X_CLIENT_SECRET:'secretX',GOOGLE_CLIENT_ID:'testGoogle',GOOGLE_CLIENT_SECRET:'secretGoogle',
    META_APP_ID:'testMeta',META_APP_SECRET:'secretMeta',SOCIAL_R2_ACCOUNT_ID:'a'.repeat(32),SOCIAL_R2_BUCKET:'ig-stage',
    SOCIAL_R2_ACCESS_KEY_ID:'staging-key',SOCIAL_R2_SECRET_ACCESS_KEY:'staging-secret'
  });
  const call = (path, viewer = alice, method = 'GET', body, headers = {}) =>
    handleSocial(new Request(origin + '/api/social/' + path,{method,body,headers:{Origin:origin,...headers}}),env,viewer);
  async function connect(p, who = alice, format = '') {
    const params = new URLSearchParams({post:photoId});
    if (format) params.set('format',format);
    const start = await call('connect/' + p + '?' + params,who);
    assert.equal(start.status,303);
    const auth = new URL(start.headers.get('location'));
    const state = auth.searchParams.get('state');
    assert.equal(auth.searchParams.get('redirect_uri'),origin + '/api/social/callback/' + p);
    return {state,auth,finish:() => call('callback/' + p + '?state=' + state + '&code=client-code',who)};
  }
  return {env,sqlite,call,connect};
}

function mockNetwork(t, responder) {
  const history = [];
  t.mock.method(globalThis, 'fetch', async (location, init = {}) => {
    const url = new URL(location);
    history.push({url,init});
    const response = await responder(url,init);
    assert.notEqual(response,undefined,'Unexpected provider call ' + url.pathname);
    return response instanceof Response ? response : Response.json(response);
  });
  return history;
}
function shareForm(id,caption='Water by the crossing',extras={}) {
  const f = new FormData();
  f.set('postId',photoId); f.set('requestId',id); f.set('caption',caption);
  for (const [k,v] of Object.entries(extras)) f.set(k,v);
  return f;
}
function oauth(u, init) {
  const forms = init.body;
  if (u.pathname === '/youtube/v3/channels') return {items:[{id:'channel345',snippet:{title:'Riverside Lens'}}]};
  if (u.hostname === 'oauth2.googleapis.com') return {access_token:'google-private-key',refresh_token:'ref-google',expires_in:3600};
  if (u.pathname === '/2/oauth2/token') {
    assert.match(init.headers.Authorization,/^Basic /);
    assert.equal(forms.get('grant_type'),'authorization_code');
    assert.ok(forms.get('code_verifier').length >= 43);
    return {access_token:'x-private-key',refresh_token:'ref-x',expires_in:7200};
  }
  if (u.pathname === '/2/users/me') return {data:{id:'21',username:'riverwalker'}};
  if (u.pathname.endsWith('/oauth/access_token')) return {access_token:'meta-private-key',expires_in:5184000};
  if (u.pathname.endsWith('/me/accounts')) return {data:[
    {id:'11',name:'Neighborhood A',tasks:['CREATE_CONTENT'],access_token:'page-secret-a',instagram_business_account:{id:'601',username:'greenwalk'}},
    {id:'12',name:'Neighborhood B',tasks:['MANAGE'],access_token:'page-secret-b',instagram_business_account:{id:'602',username:'riverblock'}}
  ]};
}

test('missing identity and unconfigured publishers never contact a provider', async t => {
  const {call,env} = setup(t,false);
  const history = mockNetwork(t,() => { throw Error('Network should be idle'); });
  assert.equal(await handleSocial(new Request(origin + '/api/forum/session'),env,null),null);
  assert.equal((await call('status',null)).status,401);
  const result = await (await call('status')).json();
  for (const key of brands) assert.deepEqual(result.providers[key],{configured:false,connected:false,targets:[]});
  const request = await call('publish/x',alice,'POST',shareForm(crypto.randomUUID()));
  assert.equal(request.status,503);
  assert.equal((await request.json()).code,'unconfigured');
  assert.equal(history.length,0);
});

test('OAuth requires the originating site, a single-use state and the correct viewer, returns to the post, encrypts the grant', async t => {
  const {call,connect,sqlite} = setup(t);
  const history = mockNetwork(t,oauth);
  const denied = await call('connect/x',alice,'GET',undefined,{Origin:'https://elsewhere.example','Sec-Fetch-Site':'cross-site'});
  assert.equal(denied.status,403);
  const session = await connect('x');
  assert.equal(session.auth.searchParams.get('code_challenge_method'),'S256');
  assert.equal(new URL(session.auth).hostname,'x.com');
  assert.equal((await call('callback/x?state=' + session.state + '&code=wrong-user',bob)).status,400);
  const ok = await session.finish();
  assert.equal(ok.status,303);
  assert.equal(new URL(ok.headers.get('location')).searchParams.get('post'),photoId);
  assert.equal(new URL(ok.headers.get('location')).searchParams.get('connection'),'connected');
  assert.equal((await session.finish()).status,400);
  const stored = sqlite.prepare('SELECT token_box FROM social_connections').get();
  assert.ok(!stored.token_box.includes('private-key') && !stored.token_box.includes('riverwalker'));
  const data = await (await call('status')).json();
  assert.equal(data.providers.x.connected,true);
  assert.equal(data.providers.x.label,'@riverwalker');
  assert.equal((await (await call('status',bob)).json()).providers.x.connected,false);
  assert.equal((await call('connections/x',alice,'DELETE',undefined,{Origin:'https://bad.example'})).status,403);
  const pending = await connect('x');
  await call('connections/x',alice,'DELETE');
  assert.equal((await pending.finish()).status,400);
  assert.equal((await (await call('status')).json()).providers.x.connected,false);
  assert.equal(history.length,2);
});

test('X uploads the actual owned JPEG, attaches its id, and replays the receipt without a second post', async t => {
  const {call,connect} = setup(t);
  let postCount = 0, mediaCount = 0;
  mockNetwork(t,async (u,init) => {
    if (u.pathname === '/2/media/upload') {
      mediaCount++;
      assert.deepEqual(new Uint8Array(await init.body.get('media').arrayBuffer()),jpeg);
      assert.equal(init.body.get('media_category'),'tweet_image');
      return {data:{id:'media789'}};
    }
    if (u.pathname === '/2/tweets') {postCount++;assert.deepEqual(JSON.parse(init.body),{text:'Water by the crossing',media:{media_ids:['media789']}});return {data:{id:'784'}};}
    return oauth(u,init);
  });
  await (await connect('x')).finish();
  const id = crypto.randomUUID();
  assert.equal((await call('publish/x',bob,'POST',shareForm(id))).status,404);
  assert.equal((await call('publish/x',alice,'POST',shareForm(id,'a'.repeat(281)))).status,400);
  const first = await (await call('publish/x',alice,'POST',shareForm(id))).json();
  assert.deepEqual(first,{published:true,id:'784',url:'https://x.com/i/web/status/784'});
  assert.deepEqual(await (await call('publish/x',alice,'POST',shareForm(id))).json(),first);
  assert.deepEqual(await (await call('publish/x',alice,'POST',shareForm(crypto.randomUUID()))).json(),first);
  assert.equal(postCount,1); assert.equal(mediaCount,1);
});

test('no ambiguous external publish is retried, including with a different client id', async t => {
  const {call,connect} = setup(t);
  let submissions = 0;
  mockNetwork(t,(u,init) => {
    if (u.pathname === '/2/media/upload') return {data:{id:'image'}};
    if (u.pathname === '/2/tweets') { submissions++; throw Error('Connection lost after writing'); }
    return oauth(u,init);
  });
  await (await connect('x')).finish();
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await call('publish/x',alice,'POST',shareForm(crypto.randomUUID()));
    assert.equal(reply.status,409); assert.equal((await reply.json()).code,'uncertain');
  }
  assert.equal(submissions,1);
});

test('Facebook exposes eligible Page names, requires selection, uses only its stored Page grant', async t => {
  const {call,connect} = setup(t);
  mockNetwork(t,async (u,init) => {
    if (u.pathname.endsWith('/12/photos')) {
      assert.equal(init.headers.Authorization,'Bearer page-secret-b');
      assert.equal(init.body.get('caption'),'Water by the crossing');
      assert.equal(init.body.get('published'),'true');
      assert.deepEqual(new Uint8Array(await init.body.get('source').arrayBuffer()),jpeg);
      return {id:'5555'};
    }
    return oauth(u,init);
  });
  await (await connect('facebook')).finish();
  const status = await (await call('status')).json();
  assert.deepEqual(status.providers.facebook.targets,[{id:'11',name:'Neighborhood A'},{id:'12',name:'Neighborhood B'}]);
  const id = crypto.randomUUID();
  assert.equal((await (await call('publish/facebook',alice,'POST',shareForm(id))).json()).code,'target_required');
  assert.equal((await (await call('publish/facebook',alice,'POST',shareForm(id,undefined,{targetId:'12'}))).json()).published,true);
});

test('Instagram stages only the chosen object, resumes the original container and cleans up after acknowledgement', async t => {
  const {call,connect} = setup(t);
  let uploads = 0, created = 0, polled = 0, published = 0, deleted = 0;
  mockNetwork(t,async (u,init) => {
    if (u.hostname.endsWith('.r2.cloudflarestorage.com')) {
      assert.match(u.pathname,/^\/ig-stage\/social-exports\/[a-f\d-]+\.jpg$/);
      assert.match(u.searchParams.get('X-Amz-Signature'),/^[a-f\d]{64}$/);
      if (init.method === 'PUT') { uploads++; assert.deepEqual(new Uint8Array(await init.body.arrayBuffer()),jpeg); }
      else { assert.equal(init.method,'DELETE'); deleted++; }
      return new Response('');
    }
    if (u.pathname.endsWith('/601/media')) {
      created++;
      const image = new URL(init.body.get('image_url'));
      assert.equal(image.searchParams.get('X-Amz-Expires'),'3600');
      assert.ok(!image.href.includes('secret'));
      return {id:'container1'};
    }
    if (u.pathname.endsWith('/container1')) return {status_code:++polled === 1 ? 'IN_PROGRESS' : 'FINISHED'};
    if (u.pathname.endsWith('/601/media_publish')) {published++; assert.equal(init.body.get('creation_id'),'container1'); return {id:'3222'};}
    return oauth(u,init);
  });
  await (await connect('instagram')).finish();
  const id = crypto.randomUUID();
  const send = () => call('publish/instagram',alice,'POST',shareForm(id,undefined,{targetId:'601'}));
  const pending = await send();
  assert.equal(pending.status,202); assert.equal((await pending.json()).code,'processing');
  assert.deepEqual(await (await send()).json(),{published:true,id:'3222'});
  assert.deepEqual([uploads,created,polled,published,deleted],[1,1,2,1,1]);
});

test('YouTube private video uploads require a clip and disable subscriber notifications', async t => {
  const {call,connect} = setup(t);
  mockNetwork(t,async (u,init) => {
    if (u.pathname === '/upload/youtube/v3/videos') {
      assert.equal(u.searchParams.get('notifySubscribers'),'false');
      assert.equal(u.searchParams.get('uploadType'),'multipart');
      assert.match(init.headers['Content-Type'],/^multipart\/related/);
      const body = await init.body.text();
      assert.match(body,/"privacyStatus":"private"/);
      assert.match(body,/Content-Type: video\/webm/);
      return {id:'myVideo12'};
    }
    return oauth(u,init);
  });
  await (await connect('youtube')).finish();
  const id = crypto.randomUUID();
  const bad = await call('publish/youtube',alice,'POST',shareForm(id,undefined,{video:new Blob([jpeg],{type:'image/jpeg'})}));
  assert.equal(bad.status,415);
  const video = new Blob([new Uint8Array([0x1a,0x45,0xdf,0xa3,0x55])],{type:'video/webm'});
  const ok = await call('publish/youtube',alice,'POST',shareForm(id,undefined,{video}));
  assert.deepEqual(await ok.json(),{published:true,id:'myVideo12',url:'https://www.youtube.com/watch?v=myVideo12'});
});

const photoFormat = {format:'community-photo',visibility:'public',targetId:'channel345'};
const photoScope = 'https://www.googleapis.com/auth/youtube.force-ssl';

test('a public YouTube photo needs pilot access, photo consent and review; its receipt is independent of the private video', async t => {
  const {env,call,connect} = setup(t);
  let photos = 0, publications = 0, videos = 0;
  mockNetwork(t,async (u,init) => {
    if (u.pathname === '/upload/youtube/v3/posts/image') {
      photos++;
      assert.equal(u.searchParams.get('channelId'),'channel345');
      assert.equal(u.searchParams.get('uploadType'),'media');
      assert.equal(init.headers.Authorization,'Bearer google-private-key');
      assert.equal(init.headers['Content-Type'],'image/jpeg');
      assert.deepEqual(new Uint8Array(await init.body.arrayBuffer()),jpeg);
      return {imageUploadToken:'opaque-one-use-token'};
    }
    if (u.pathname === '/youtube/v3/posts') {
      publications++;
      assert.deepEqual(new Set(u.searchParams.get('part').split(',')),new Set(['id','snippet','attachments']));
      assert.deepEqual(JSON.parse(init.body),{snippet:{channelId:'channel345',textDisplay:'Water by the crossing'},attachments:{imageAttachments:[{uploadToken:'opaque-one-use-token'}]}});
      return {id:'UgkxPhoto'};
    }
    if (u.pathname === '/upload/youtube/v3/videos') { videos++; return {id:'video123'}; }
    return oauth(u,init);
  });
  const sendPhoto = (extras = photoFormat, id = crypto.randomUUID()) => call('publish/youtube',alice,'POST',shareForm(id,undefined,extras));
  const initial = await connect('youtube');
  assert.ok(!initial.auth.searchParams.get('scope').includes(photoScope));
  await initial.finish();
  assert.equal((await (await call('connect/youtube?format=community-photo')).json()).code,'manual_photo');
  assert.equal((await (await sendPhoto()).json()).code,'manual_photo');
  const video = new Blob([new Uint8Array([0x1a,0x45,0xdf,0xa3,0x55])],{type:'video/webm'});
  const videoRequest = crypto.randomUUID();
  assert.equal((await (await call('publish/youtube',alice,'POST',shareForm(videoRequest,undefined,{video}))).json()).id,'video123');
  env.YOUTUBE_COMMUNITY_POSTS = 'true';
  const old = (await (await call('status')).json()).providers.youtube;
  assert.equal(old.communityPostsEnabled,true);
  assert.equal(old.communityPostsAuthorized,false);
  assert.equal((await (await sendPhoto()).json()).code,'community_reconnect');
  const added = await connect('youtube',alice,photoFormat.format);
  assert.equal(added.auth.searchParams.get('scope'),photoScope);
  const back = new URL((await added.finish()).headers.get('Location'));
  assert.equal(back.searchParams.get('format'),photoFormat.format);
  assert.equal((await (await call('status')).json()).providers.youtube.communityPostsAuthorized,true);
  assert.equal((await (await sendPhoto({...photoFormat,visibility:'private'})).json()).code,'public_review_required');
  assert.equal((await (await sendPhoto({...photoFormat,targetId:'previous-channel'})).json()).code,'review_target');
  assert.equal((await call('publish/youtube',bob,'POST',shareForm(crypto.randomUUID(),undefined,photoFormat))).status,404);
  assert.equal((await sendPhoto(photoFormat,videoRequest)).status,409);
  assert.deepEqual([photos,publications],[0,0]);
  const submitted = await (await sendPhoto()).json();
  assert.deepEqual(submitted,{id:'UgkxPhoto',url:'https://www.youtube.com/post/UgkxPhoto',published:true});
  assert.deepEqual(await (await sendPhoto()).json(),submitted);
  assert.equal((await (await call('publish/youtube',alice,'POST',shareForm(crypto.randomUUID(),undefined,{video,format:'video'}))).json()).id,'video123');
  assert.deepEqual([photos,publications,videos],[1,1,1]);
});

test('YouTube keeps video consent when photo rights are declined, and handles an ambiguous public write without resending', async t => {
  const {env,call,connect} = setup(t);
  env.YOUTUBE_COMMUNITY_POSTS = 'true';
  let grantScope = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';
  let posts = 0, uploads = 0;
  mockNetwork(t,(u,init) => {
    if (u.hostname === 'oauth2.googleapis.com') return {...oauth(u,init),scope:grantScope};
    if (u.pathname === '/upload/youtube/v3/posts/image') {
      uploads++;
      return uploads === 1 ? Response.json({error:{code:403}},{status:403}) : {imageUploadToken:'valid-token'};
    }
    if (u.pathname === '/youtube/v3/posts') { posts++; throw Error('Confirmation lost after publishing'); }
    return oauth(u,init);
  });
  await (await connect('youtube')).finish();
  const refused = new URL((await (await connect('youtube',alice,photoFormat.format)).finish()).headers.get('Location'));
  assert.equal(refused.searchParams.get('connection'),'error');
  const existing = (await (await call('status')).json()).providers.youtube;
  assert.equal(existing.connected,true);
  assert.equal(existing.communityPostsAuthorized,false);
  grantScope = photoScope;
  await (await connect('youtube',alice,photoFormat.format)).finish();
  const send = () => call('publish/youtube',alice,'POST',shareForm(crypto.randomUUID(),undefined,photoFormat));
  assert.equal((await (await send()).json()).code,'youtube_photo_denied');
  assert.equal((await (await send()).json()).code,'uncertain');
  assert.equal((await (await send()).json()).code,'uncertain');
  assert.deepEqual([uploads,posts],[2,1]);
});

test('a provider connection started in settings returns there after sign-in', async t => {
  const {call} = setup(t);
  mockNetwork(t,oauth);
  const start = new URL((await call('connect/youtube')).headers.get('Location'));
  const back = new URL((await call('callback/youtube?code=ok&state=' + start.searchParams.get('state'))).headers.get('Location'));
  assert.equal(back.pathname,'/forum/connections/');
  assert.equal(back.searchParams.get('social'),'youtube');
  assert.equal(back.searchParams.get('connection'),'connected');
});
