/* Connects the existing UI to the API. Loaded only when FastAPI serves the page. */
window.API=true;let token='';
const num=p=>p.id.slice(3),say=m=>ask(e(m),[],()=>{});
async function call(path,method='GET',body){const r=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token&&{Authorization:'Bearer '+token})},body:body&&JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(typeof d.detail==='string'?d.detail:'Check your input');return d}
async function load_(){const[u,p,n]=await Promise.all([call('/users'),call('/projects'),call('/notifications')]);S.users=u;S.projects=p;S.notes=n;render()}
const run=f=>f().then(load_).catch(x=>say(x.message));
const local=render;
render=function(){if(token){local();return}$('#app').innerHTML=`<main><h1>BriefReady</h1><div class="c">${field('em','Email')}<label>Password<input id="pw" type="password"></label>${btn('signin','Sign in','','p')}</div></main>`};
A.signin=()=>run(async()=>{const r=await call('/auth/login','POST',{email:val('em'),password:$('#pw').value});token=r.token;S.me=r.user.id;S.users=[r.user];location.hash='dashboard'});
A.logout=()=>{token='';S=seed();S.users=[]};
A.create=()=>run(async()=>{const p={};['name','cat','desc','obj','aud','deliv','date','budget','links'].forEach(k=>p[k]=val(k));analyse(p);p.pref=+val('pref')||null;const r=await call('/projects','POST',p);location.hash='p-'+r.id});
const patch=(p,i,b)=>run(()=>call(`/projects/${num(p)}/requirements/${p.items[i].id}`,'PATCH',b));
A.item=(v,p)=>{const[i,state]=v.split(':');patch(p,i,{state})};
A.edit=(i,p)=>ask('Edit requirement',[['Requirement',p.items[i].text]],text=>patch(p,i,{text}));
A.ans=(i,p)=>ask(e(p.items[i].q),[['Your answer',p.items[i].ans]],ans=>patch(p,i,{ans}));
const act=(p,a,b={})=>run(()=>call(`/projects/${num(p)}/${a}`,'POST',b));
for(const a of['submit','accept','start','done'])A[a]=(_,p)=>ask('Confirm: '+a+'?',[],()=>act(p,a));
A.decline=(_,p)=>ask('Decline this project',[['Reason','']],reason=>act(p,'decline',{reason}));
A.revise=(_,p)=>ask('Request a revision',[['What is missing or unclear',''],['Revise by (date)','']],(reason,deadline)=>act(p,'revise',{reason,deadline}));
for(const a of['upload','comment','toggle','role','adduser'])A[a]=()=>say('Not connected to the server yet. Nothing was saved.');
addEventListener('change',ev=>{const d=ev.target.dataset;if(d.perm){ev.stopPropagation();say('Permission editing is not connected yet.');render()}else if(d.as){ev.stopPropagation();const[id,kind]=d.as.split(':');run(()=>call(`/projects/${id.slice(3)}/assignment`,'PUT',{kind,user_id:+ev.target.value||null}))}},true);
S=seed();S.users=[];render();
