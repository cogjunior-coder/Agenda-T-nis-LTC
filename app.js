{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addD=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return ymd(d)};
/* Relógio: o site segue a hora oficial do servidor no fuso de Porto Alegre,
   mesmo que o celular ou o computador esteja com a hora ou o fuso errados. */
let SKEW=0;
const SPF=(()=>{try{return new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric',hourCycle:'h23'})}catch(e){return null}})();
const spDate=ms=>{if(!SPF)return new Date(ms);const p={};SPF.formatToParts(new Date(ms)).forEach(x=>p[x.type]=x.value);return new Date(+p.year,+p.month-1,+p.day,(+p.hour)%24,+p.minute,+p.second)};
const nowD=()=>spDate(Date.now()+SKEW);
let TODAY=ymd(nowD()),TOM=addD(TODAY,1);
const refreshDates=()=>{TODAY=ymd(nowD());TOM=addD(TODAY,1)};
const DOW=['dom','seg','ter','qua','qui','sex','sáb'],DOWL=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const fmtD=s=>{const d=parse(s);return DOW[d.getDay()]+' '+pad(d.getDate())+'/'+pad(d.getMonth()+1)};
const mins=t=>{const[h,m]=t.split(':').map(Number);return h*60+m};
const hm=x=>pad(x/60|0)+':'+pad(x%60);
const OPEN=360,CLOSE=1380,DUR=90;
const TIMES=[];for(let x=OPEN;x<=CLOSE;x+=30)TIMES.push(hm(x));
const ICON={sun:'<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',roof:'<svg class="i" viewBox="0 0 24 24"><path d="M3 11l9-6 9 6M5 10v9h14v-9"/></svg>',drop:'<svg class="i" viewBox="0 0 24 24" style="width:12px;height:12px"><path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/></svg>',lock:'<svg class="i" viewBox="0 0 24 24" style="width:14px;height:14px"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'};

/* ---------- conexão com o Supabase ---------- */
const CFG=window.LTC_CONFIG||{};
const sb=(window.supabase&&CFG.supabaseUrl&&CFG.supabaseAnonKey&&!/COLE_AQUI/.test(CFG.supabaseUrl+CFG.supabaseAnonKey))
  ?window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseAnonKey):null;
// ---------- Notificações no celular ----------
// Depois de uma ação que gera notificação, pede ao servidor para enviar já (sem esperar o minuto do agendador).
async function poke(){try{const {data}=await sb.auth.getSession();const t=data&&data.session&&data.session.access_token;if(t)fetch('/api/tick',{method:'POST',headers:{Authorization:'Bearer '+t}}).catch(()=>{})}catch(e){}}
if(sb){const _rpc=sb.rpc.bind(sb),MUTA=['criar_reserva','cancelar_reserva','bloquear_socio','criar_bloqueio','editar_bloqueio','liberar_data_bloqueio','desbloquear_socio','enviar_aviso','notificacao_teste'];
  sb.rpc=(fn,args,opts)=>MUTA.includes(fn)?Promise.resolve(_rpc(fn,args,opts)).then(r=>{if(r&&!r.error)poke();return r}):_rpc(fn,args,opts)}
const PUSH={
  ok:()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window,
  ios:()=>/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),
  app:()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true,
  st:null,
  async sub(){const r=await navigator.serviceWorker.getRegistration('/');return r?r.pushManager.getSubscription():null},
  async status(){
    if(!sb)return 'unsupported';
    if(!PUSH.ok())return PUSH.ios()&&!PUSH.app()?'needs-home':'unsupported';
    if(Notification.permission==='denied')return 'denied';
    try{return (await PUSH.sub())?'on':'off'}catch(e){return 'off'}},
  async save(s){const j=s.toJSON();const {error}=await sb.rpc('push_registrar',{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_aparelho:navigator.userAgent.slice(0,120)});if(error)throw error},
  async enable(){
    const perm=await Notification.requestPermission();
    if(perm!=='granted')throw new Error(perm==='denied'?'denied':'Permissão não concedida.');
    const reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;
    let s=await reg.pushManager.getSubscription();
    if(!s){const k=await fetch('/api/push-key').then(r=>r.json()).catch(()=>({}));
      if(!k.publicKey)throw new Error(k.error||'O servidor de notificações não respondeu. Tente mais tarde.');
      const raw=atob(k.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((k.publicKey.length+3)%4));
      s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(raw,c=>c.charCodeAt(0))})}
    await PUSH.save(s);await sb.rpc('notificacao_teste')},
  async disable(){try{const s=await PUSH.sub();if(s){await sb.rpc('push_remover',{p_endpoint:s.endpoint});await s.unsubscribe()}}catch(e){}},
  // ao abrir o site logado: garante que este aparelho está ligado à conta certa
  async sync(){try{if(!sb||!PUSH.ok()||Notification.permission!=='granted')return;const s=await PUSH.sub();if(s&&S.me)await PUSH.save(s)}catch(e){}}
};
async function refreshPush(){const st=await PUSH.status();if(st!==PUSH.st){PUSH.st=st;if((location.hash||'').includes('minhas'))render()}}
function pushBar(){
  const s=PUSH.st;if(!CFG.notificacoes||!s||s==='unsupported')return '';
  const bell='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
  if(s==='on')return `<div class="msg ok pushbar">${bell}<span>Notificações ativadas neste aparelho.</span><button class="btn sm" id="pushOff">Desativar</button></div>`;
  if(s==='needs-home')return `<div class="msg info pushbar">${bell}<span><b>Notificações no iPhone:</b> adicione o site à Tela de Início, abra pelo ícone do LTC e ative aqui.</span></div>`;
  if(s==='denied')return `<div class="msg warn pushbar">${bell}<span>As notificações estão bloqueadas neste aparelho. Libere nos ajustes do celular (Notificações).</span></div>`;
  return `<div class="msg info pushbar">${bell}<span><b>Receba avisos no celular:</b> quando alguém marcar você, cancelamentos, bloqueios e avisos do clube.</span><button class="btn sm pri" id="pushOn">Ativar notificações</button></div>`;
}
function bindPush(){
  const on=$('#pushOn');if(on)on.onclick=async()=>{on.disabled=true;on.textContent='Ativando…';
    try{await PUSH.enable();PUSH.st='on';toast('Notificações ativadas. Enviamos uma de teste para este aparelho.')}
    catch(e){PUSH.st=await PUSH.status();toast(PUSH.st==='denied'||String(e&&e.message)==='denied'?'Permissão negada. Libere nos ajustes do celular.':'Não foi possível ativar: '+(e&&e.message||e))}
    render()};
  const off=$('#pushOff');if(off)off.onclick=async()=>{off.disabled=true;await PUSH.disable();PUSH.st=await PUSH.status();toast('Notificações desativadas neste aparelho.');render()};
}
let S={fer:[],ferMap:{},courts:[],members:[],bookings:[],blocks:[],rules:{abre:8,limite:1,ciAntes:120,ciPrazo:60,pena:7,cancAntes:120},me:null,ready:false,erro:''};
let day=TODAY,wxDay=0,admTab='pre';
const msgErr=e=>{const m=String(e&&(e.message||e.error_description||e)||'Erro desconhecido.');
  if(/Invalid login credentials/i.test(m))return 'E-mail ou senha incorretos.';
  if(/Email not confirmed/i.test(m))return 'Confirme o seu e-mail antes de entrar (veja a caixa de entrada).';
  if(/Database error saving new user|não autorizado/i.test(m))return 'Cadastro não autorizado: CPF e e-mail precisam constar no pré-cadastro do clube.';
  if(/rate limit/i.test(m))return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
  if(/Password should be at least|weak password/i.test(m))return 'A senha precisa ter pelo menos 8 caracteres.';
  if(/already registered|already been registered/i.test(m))return 'Este e-mail já tem conta. Use "Entrar".';
  if(/Password should be/i.test(m))return 'A senha precisa ter pelo menos 8 caracteres.';
  if(/Failed to fetch|NetworkError|network/i.test(m))return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
  if(/duplicate key.*(cpf|matricula)/i.test(m))return 'Esse CPF já está no pré-cadastro.';
  if(/socios_cpf_valido/i.test(m))return 'CPF inválido. Confira os números.';
  if(/duplicate key.*email/i.test(m))return 'Esse e-mail já está no pré-cadastro.';
  if(/violates foreign key/i.test(m))return 'Não é possível excluir: esse sócio tem reservas ou aulas registradas.';
  if(/email_check|check constraint/i.test(m))return 'Dado inválido. Confira o preenchimento.';
  return m};
const cpfDig=v=>String(v||'').replace(/\D/g,'');
const cpfOk=v=>{const c=cpfDig(v);if(!/^\d{11}$/.test(c)||/^(\d)\1{10}$/.test(c))return false;const dv=n=>{let t=0;for(let k=0;k<n;k++)t+=+c[k]*(n+1-k);const r=t*10%11;return r===10?0:r};return dv(9)===+c[9]&&dv(10)===+c[10]};
const cpfFmt=v=>{const c=cpfDig(v);return c.length===11?c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/,'$1.$2.$3-$4'):c};
const cpfMask=v=>{const c=cpfDig(v);return c.length===11?'***.'+c.slice(3,6)+'.'+c.slice(6,9)+'-**':''};
const cpfInput=el=>{if(el)el.oninput=()=>{const c=cpfDig(el.value).slice(0,11);el.value=c.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/,'.$1-$2')}};
const hhmm=t=>String(t||'').slice(0,5);
const localHM=iso=>{if(!iso)return null;const d=spDate(new Date(iso).getTime());return pad(d.getHours())+':'+pad(d.getMinutes())};
async function load(quiet){
  refreshDates();if(day<TODAY)day=TODAY;
  if(!sb){S.ready=true;S.erro='config';render();return}
  try{
    const {data:{session}}=await sb.auth.getSession();const uid=session?.user?.id||null;
    await sb.rpc('aplicar_penalidades');   // cancela reservas suspensas por chuva que chegaram na hora do jogo
    const de=addD(TODAY,-14);
    const [cfg,qs,rs,bs]=await Promise.all([
      sb.from('configuracoes').select('*').eq('id',1).single(),
      sb.from('quadras').select('*').order('ordem'),
      sb.from('reservas').select('*,reserva_jogadores(*)').gte('data',de).order('data').order('hora_inicio'),
      sb.from('bloqueios').select('*')]);
    for(const r of [cfg,qs,rs,bs])if(r.error)throw r.error;
    const fr=await sb.from('feriados').select('*').order('data');   // sem a tabela (SQL antigo), segue sem feriados
    S.fer=fr.error?[]:(fr.data||[]).map(f=>({date:f.data,nome:f.nome}));S.ferMap=Object.fromEntries(S.fer.map(f=>[f.date,f.nome]));
    const c=cfg.data;
    S.rules={abre:c.hora_liberacao,limite:c.limite_dia,ciAntes:c.checkin_antes_min,ciPrazo:c.checkin_prazo_min,pena:c.bloqueio_dias,cancAntes:c.cancel_antes_min};
    S.courts=qs.data.map(q=>({id:q.id,nome:q.nome,tipo:q.tipo,ini:hhmm(q.referencia)}));
    let members=[],meRow=null;S.gcpf={};
    if(uid){
      const mr=await sb.from('socios').select('*').eq('user_id',uid).maybeSingle();if(mr.error)throw mr.error;meRow=mr.data;
      if(meRow&&meRow.perfil==='admin'){
        const [all,db,gc]=await Promise.all([sb.from('socios').select('*').order('nome'),sb.from('desbloqueios').select('*').order('em'),sb.from('reserva_convidados').select('*')]);
        S.gcpf={};(gc.data||[]).forEach(g=>{S.gcpf[g.reserva_id+':'+g.posicao]=g.cpf});
        if(all.error)throw all.error;
        const dmap={};(db.data||[]).forEach(d=>{(dmap[d.socio_id]=dmap[d.socio_id]||[]).push({quando:fmtT(Date.parse(d.em)),motivo:d.motivo})});
        members=all.data.map(m=>({id:m.id,nome:m.nome,mat:m.cpf,email:m.email,papel:m.perfil,adimp:m.adimplente,ativa:!!m.user_id,bloqAte:m.bloqueado_ate?Date.parse(m.bloqueado_ate):null,bloqRef:m.bloqueio_reserva,bloqMot:m.bloqueio_motivo||'',desbloq:dmap[m.id]||[]}));
      }else{
        const ns=await sb.rpc('nomes_socios');if(ns.error)throw ns.error;
        members=ns.data.map(m=>({id:m.id,nome:m.nome,mat:'',papel:m.perfil,adimp:m.apto,ativa:m.apto}));
        if(meRow){const i=members.findIndex(m=>m.id===meRow.id);const mine={id:meRow.id,nome:meRow.nome,mat:meRow.cpf,email:meRow.email,papel:meRow.perfil,adimp:meRow.adimplente,ativa:true,bloqAte:meRow.bloqueado_ate?Date.parse(meRow.bloqueado_ate):null,bloqRef:meRow.bloqueio_reserva,bloqMot:meRow.bloqueio_motivo||''};if(i>=0)members[i]=mine;else members.push(mine)}
      }
    }
    S.msgs=[];
    if(meRow){const mg=await sb.from('mensagens').select('*').order('criada_em',{ascending:false}).limit(500);
      if(!mg.error)S.msgs=mg.data.map(m=>({id:m.id,socio:m.socio_id,tipo:m.tipo,assunto:m.assunto,texto:m.texto,em:Date.parse(m.criada_em),dec:m.decisao,resp:m.resposta||'',respEm:m.respondida_em?Date.parse(m.respondida_em):null,respPor:m.respondida_por}))}
    S.members=members;S.me=meRow?meRow.id:null;S.uid=uid;
    S.bookings=rs.data.map(r=>{const js=(r.reserva_jogadores||[]).slice().sort((a,b)=>a.posicao-b.posicao);const tel={};
      const gcpf={};const players=js.length?js.map(j=>{if(j.socio_id)return j.socio_id;const k='g:'+j.convidado_nome;tel[k]=j.convidado_tel||'';if(S.gcpf[r.id+':'+j.posicao])gcpf[k]=S.gcpf[r.id+':'+j.posicao];return k}):[r.titular_id];
      return {id:r.id,date:r.data,court:r.quadra_id,slot:hhmm(r.hora_inicio),tipo:r.tipo,status:r.status,motivo:r.motivo,checkin:localHM(r.checkin_em),noshow:r.nao_utilizada,cxDia:r.cancelado_em?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(r.cancelado_em)):null,tardio:false,porAdm:!!(r.criado_por&&r.criado_por!==r.titular_id),players,tel,gcpf}});
    S.blocks=bs.data.map(b=>({id:b.id,tipo:b.tipo,prof:b.professor_id,profNome:b.professor_nome||'',socio:b.socio_id,courts:b.quadras,ini:hhmm(b.hora_inicio),fim:hhmm(b.hora_fim),date:b.data,dows:b.dias_semana,de:b.vigencia_inicio,ate:b.vigencia_fim,exc:b.excecoes||[],motivo:b.motivo||''}));
    S.ready=true;S.erro='';
  }catch(e){S.ready=true;S.erro=msgErr(e)}
  if(location.hash==='#admin'&&!isAdm())location.hash='agenda';
  const typing=quiet&&document.activeElement&&document.activeElement.closest&&document.activeElement.closest('#view')&&/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  if(!typing)render();else drawWho();
}
let _t=null;const loadSoon=()=>{clearTimeout(_t);_t=setTimeout(()=>{if(!$('#dlg').innerHTML)load(true)},600)};
const M=id=>S.members.find(m=>m.id===id);
const C=id=>S.courts.find(c=>c.id===id);
const me=()=>S.me?M(S.me):null;
const isAdm=()=>me()?.papel==='admin';
const PAPEL={admin:'Administrador',professor:'Professor',quadrista:'Quadrista',socio:'Sócio'};
const papelTxt=p=>PAPEL[p]||'Sócio';
const canBlk=()=>['admin','professor','quadrista'].includes(me()?.papel);   // fecha quadra pela agenda (manutenção ou chuva)
const semReserva=p=>p==='professor'||p==='quadrista';
const isG=p=>typeof p==='string'&&p.startsWith('g:');
const full=p=>isG(p)?p.slice(2)+' (convidado)':M(p)?.nome||'?';
const short=id=>{if(isG(id)){const p=id.slice(2).split(' ');return p[0]+' '+(p.length>1?p[p.length-1][0]+'.':'')+' (conv.)'}const m=M(id);if(!m)return'?';const p=m.nome.split(' ');return m.papel==='professor'?m.nome:p[0]+' '+(p.length>1?p[p.length-1][0]+'.':'')};
const first=id=>isG(id)?id.slice(2).split(' ')[0]+' (conv.)':M(id)?.nome.split(' ')[0]||'?';
const firstOf=c=>{let x=mins(c.ini);while(x-DUR>=OPEN)x-=DUR;return x};
const slotsOf=c=>{const o=[];for(let x=firstOf(c);x+DUR<=CLOSE;x+=DUR)o.push(hm(x));return o};
const nowMin=()=>{const n=nowD();return n.getHours()*60+n.getMinutes()};
const started=(date,slot)=>date<TODAY||(date===TODAY&&mins(slot)<=nowMin());
/* Abertura da agenda: cada dia abre às 8h do último dia útil antes dele (útil = não é sábado, domingo nem feriado).
   Sábado, domingo e segunda abrem juntos na sexta. Véspera de feriado abre o feriado e os dias seguintes até o primeiro dia útil. */
const isFer=d=>!!S.ferMap[d];
function pascoa(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=(h+l-7*m+114)%31+1;return `${y}-${pad(mo)}-${pad(da)}`}
const nacionais=y=>[['01-01','Confraternização Universal'],['04-21','Tiradentes'],['05-01','Dia do Trabalho'],['09-07','Independência do Brasil'],['10-12','Nossa Senhora Aparecida'],['11-02','Finados'],['11-15','Proclamação da República'],['11-20','Dia da Consciência Negra'],['12-25','Natal']].map(([md,n])=>({date:`${y}-${md}`,nome:n})).concat([{date:addD(pascoa(y),-2),nome:'Paixão de Cristo (Sexta-feira Santa)'}]);
// feriados do clube: nacionais + Carnaval (segunda e terça) + Porto Alegre e RS
const feriadosClube=y=>nacionais(y).concat([{date:addD(pascoa(y),-48),nome:'Carnaval (segunda)'},{date:addD(pascoa(y),-47),nome:'Carnaval (terça)'},
  {date:`${y}-02-02`,nome:'Nossa Senhora dos Navegantes (Porto Alegre)'},{date:addD(pascoa(y),60),nome:'Corpus Christi (Porto Alegre)'},{date:`${y}-09-20`,nome:'Revolução Farroupilha (RS)'}]).sort((a,b)=>a.date.localeCompare(b.date));
const isWork=d=>{const w=parse(d).getDay();return w!==0&&w!==6&&!isFer(d)};
const opener=d=>{let x=addD(d,-1);for(let i=0;i<30&&!isWork(x);i++)x=addD(x,-1);return x};
const windowOpen=date=>date===TODAY||(date>TODAY&&(opener(date)<TODAY||(opener(date)===TODAY&&nowMin()>=S.rules.abre*60)));
const upcoming=()=>[1,2,3,4,5,6,7,8,9,10].map(i=>addD(TODAY,i)).filter(d=>opener(d)<=TODAY);
const covers=(b,date)=>!(b.exc||[]).includes(date)&&(b.date?b.date===date:(b.dows.includes(parse(date).getDay())&&(!b.de||date>=b.de)&&(!b.ate||date<=b.ate)));
const blockAt=(date,court,a,z)=>S.blocks.find(b=>b.courts.includes(court)&&covers(b,date)&&mins(b.ini)<z&&mins(b.fim)>a);
const bookingAt=(date,court,slot)=>S.bookings.find(b=>b.status==='ativa'&&b.date===date&&b.court===court&&b.slot===slot);
// reserva ativa atingida por fechamento de chuva = suspensa
const rainOf=bk=>bk&&bk.status==='ativa'?S.blocks.find(b=>b.tipo==='clima'&&b.courts.includes(bk.court)&&covers(b,bk.date)&&mins(b.ini)<mins(bk.slot)+DUR&&mins(b.fim)>mins(bk.slot)):null;
const RAIN_MSG='Quadra fechada por chuva, entre em contato com a secretaria.';
const RAIN_HOW='Se a quadra reabrir, a reserva volta a valer. Se continuar fechada na hora do jogo, ela é cancelada automaticamente.';
const at=(date,min)=>{const d=parse(date);d.setMinutes(min);return d.getTime()};
const nowT=()=>nowD().getTime();
const ciOpen=b=>at(b.date,mins(b.slot)-S.rules.ciAntes),ciClose=b=>at(b.date,mins(b.slot)+DUR+S.rules.ciPrazo);
const ciState=b=>b.status!=='ativa'?'x':b.checkin?'ok':b.noshow?'miss':nowT()<ciOpen(b)?'wait':nowT()<=ciClose(b)?'open':'miss';
const fmtT=t=>{const d=spDate(new Date(t).getTime());return pad(d.getDate())+'/'+pad(d.getMonth()+1)+' às '+pad(d.getHours())+':'+pad(d.getMinutes())};
const hmT=t=>{const d=spDate(new Date(t).getTime());return pad(d.getHours())+':'+pad(d.getMinutes())};
const isBlk=m=>!!(m&&m.bloqAte&&m.bloqAte>nowT());
const pendCI=()=>[];   // check-in desativado
function applyPenalties(){}
const blkMsg=u=>`Suas reservas estão bloqueadas pela administração até ${fmtT(u.bloqAte)}${u.bloqMot?' ('+u.bloqMot+')':''}. Dúvidas: procure a secretaria do LTC.`;
const ended=b=>b.date<TODAY||(b.date===TODAY&&nowMin()>=(b.fim?mins(b.fim):mins(b.slot)+DUR));
const openOn=(id,date)=>S.bookings.filter(b=>b.status==='ativa'&&b.date===date&&b.players.includes(id)&&!ended(b));
const countDay=(id,date)=>openOn(id,date).length;
const closedFor=(date,slot)=>date<TODAY||(date===TODAY&&nowMin()>=mins(slot)+DUR);
const profTxt=b=>M(b.prof)?M(b.prof).nome:(b.profNome||'');
const blkLabel=b=>b.tipo==='fixa'?(b.motivo||'Horário fixo'):b.tipo==='aula'?(M(b.prof)?'Aula · '+short(b.prof):b.profNome?'Aula · '+b.profNome:'Aula'):b.tipo==='evento'?'Evento':b.tipo==='manut'?'Manutenção':'Chuva / clima';
const toast=t=>{const e=$('#toast');e.textContent=t;e.style.display='block';clearTimeout(e._t);e._t=setTimeout(()=>e.style.display='none',4200)};

/* ---------- previsão (exemplo, no formato Windguru) ---------- */
const HRS=[6,9,12,15,18,21],DIRS={N:0,NE:45,E:90,SE:135,S:180,SO:225,O:270,NO:315};
let WX=[],wxErr='Carregando a previsão…';
const compass=d=>['N','NE','E','SE','S','SO','O','NO'][Math.round((d||0)/45)%8];
async function fetchWx(){
  try{
    const url='https://api.open-meteo.com/v1/forecast?latitude=-30.03&longitude=-51.23&hourly=temperature_2m,precipitation_probability,precipitation,cloud_cover,wind_speed_10m,wind_direction_10m&timezone=America%2FSao_Paulo&forecast_days=7';
    const j=await (await fetch(url)).json(),H=j.hourly,idx={};
    H.time.forEach((t,i)=>idx[t]=i);
    const out=[];
    for(let d=0;d<7;d++){const ds=addD(TODAY,d),row=[];
      for(const h of HRS){const i=idx[`${ds}T${pad(h)}:00`];if(i==null)break;let p=0,mm=0;
        for(let k=0;k<3&&i+k<H.time.length;k++){p=Math.max(p,H.precipitation_probability[i+k]??0);mm+=H.precipitation[i+k]??0}
        row.push([Math.round(H.temperature_2m[i]),Math.round(H.wind_speed_10m[i]),compass(H.wind_direction_10m[i]),Math.round(H.cloud_cover[i]??0),Math.round(p),Math.round(mm*10)/10])}
      if(row.length<HRS.length)break;out.push(row)}
    WX=out;wxErr=out.length?'':'Previsão indisponível no momento.';
  }catch(e){WX=[];wxErr='Previsão indisponível no momento.'}
  drawWx();if(S.ready&&(location.hash||'#agenda')==='#agenda')drawAgenda();
}
const wxAt=(off,min)=>{const d=WX[off];if(!d)return null;const ix=m=>Math.max(0,Math.min(5,Math.floor((m/60-6)/3)));let p=0,mm=0;for(let i=ix(min);i<=ix(min+DUR-1);i++){p=Math.max(p,d[i][4]);mm+=d[i][5]}return {p,mm}};
const windCol=w=>w<10?'transparent':w<15?'color-mix(in srgb,#7CC47F 35%,transparent)':w<20?'color-mix(in srgb,#E6D35A 45%,transparent)':'color-mix(in srgb,#E8853A 45%,transparent)';
function drawWx(){
  if(!WX.length){$('#wxd').innerHTML='';$('#wxb').innerHTML='';$('#wxa').innerHTML='';$('#wxs').textContent=wxErr;return}
  if(wxDay>=WX.length)wxDay=0;
  $('#wxd').innerHTML=WX.map((d,i)=>{const dt=addD(TODAY,i),mx=Math.max(...d.map(r=>r[0])),mn=Math.min(...d.map(r=>r[0])),mm=d.reduce((s,r)=>s+r[5],0),p=Math.max(...d.map(r=>r[4]));
    const dd=parse(dt);return `<button aria-pressed="${i===wxDay}" data-wx="${i}" aria-label="${DOWL[dd.getDay()]} ${fmtD(dt).slice(4)}: mínima ${mn}, máxima ${mx} graus, chuva ${p}% e ${mm.toFixed(1)} milímetros"><b>${i?DOW[dd.getDay()]:'Hoje'}</b><small>${pad(dd.getDate())}/${pad(dd.getMonth()+1)}</small><span class="t">${mx}°</span><span class="lo">${mn}°</span><span class="r ${p<30?'d':''}">${p}%</span><span class="r ${mm<.5?'d':''}">${mm<.05?'0':mm.toFixed(mm<10?1:0).replace('.',',')}<small style="display:inline">mm</small></span></button>`}).join('');
  {const dt=addD(TODAY,wxDay),d=WX[wxDay];$('#wxs').textContent=`${DOWL[parse(dt).getDay()]}, ${fmtD(dt).slice(4)} — mín. ${Math.min(...d.map(r=>r[0]))}° · máx. ${Math.max(...d.map(r=>r[0]))}° · chuva até ${Math.max(...d.map(r=>r[4]))}% · ${d.reduce((s,r)=>s+r[5],0).toFixed(1).replace('.',',')} mm`}
  $('#wxb').innerHTML=WX[wxDay].map((r,i)=>`<tr><td>${pad(HRS[i])}h</td><td>${r[0]}°</td><td class="wd" style="background:${windCol(r[1])}">${r[1]} <span class="arr" style="display:inline-block;transform:rotate(${DIRS[r[2]]+180}deg)">↑</span> <small>${r[2]}</small></td><td>${r[3]}%</td><td class="p" style="--w:${r[4]}%">${r[4]}%</td><td class="mm" style="background:color-mix(in srgb,var(--rain) ${Math.min(70,r[5]*10)}%,transparent)">${r[5]?r[5].toFixed(1).replace('.',','):'–'}</td></tr>`).join('');
  const wet=WX[wxDay].filter(r=>r[4]>=60);
  $('#wxa').innerHTML=wet.length?`<div class="al"><b>Atenção:</b> chuva provável (≥ 60%) a partir das ${HRS[WX[wxDay].findIndex(r=>r[4]>=60)]}h. As quadras 1 e 2 são descobertas — a Quadra 3 (coberta) segue liberada.</div>`:'';
}
$('#wxm').onclick=()=>{const a=$('#wx'),o=a.classList.toggle('cmp');$('#wxm').setAttribute('aria-expanded',!o);$('#wxm').textContent=o?'Ver hora a hora':'Ocultar hora a hora'};
$('#wxd').addEventListener('click',e=>{const b=e.target.closest('[data-wx]');if(b){wxDay=+b.dataset.wx;drawWx()}});

/* ---------- cabeçalho ---------- */
function drawWho(){
  const u=me();
  const pc=u&&u.papel!=='professor'?pendCI(u.id).length:0;
  $('#who').innerHTML=(u?`<button id="sw">${esc(u.nome)}<small>${papelTxt(u.papel)} · ${u.adimp?'adimplente':'inadimplente'} · trocar</small></button>`:`<button id="sw">Entrar<small>sócios cadastrados</small></button>`);
  $('#navAdm').style.display=isAdm()?'':'none';$('#navDuv').style.display=isAdm()?'none':'';
  {const n=isAdm()?(S.msgs||[]).filter(m=>!m.resp).length:0;$('#navAdm').innerHTML='Administração'+(n?`<span class="badge" aria-label="${n} sem resposta">${n}</span>`:'')}
}
let ciFocus=false;
$('#who').addEventListener('click',e=>{if(e.target.closest('#sw'))loginDlg();});

/* ---------- agenda ---------- */
function cellOf(date,c,slot){
  const a=mins(slot),bl=blockAt(date,c.id,a,a+DUR),bk=bookingAt(date,c.id,slot),past=started(date,slot);
  if(bl&&bl.tipo==='clima'&&bk)return{k:'susp',bk,bl,past};
  if(bl)return{k:bl.tipo,bl,past};
  if(bk)return{k:bk.players.includes(S.me)?'mine':'booked',bk,past};
  if(closedFor(date,slot))return{k:'past'};
  if(!windowOpen(date))return{k:'closed'};
  return{k:'free'};
}
function eligibility(){
  const u=me();
  if(!u)return'Entre com sua conta para reservar. Só sócios pré-cadastrados pelo clube podem criar conta.';
  if(u.papel==='professor')return'Professores usam os horários de aula definidos pela administração. Para fechar uma quadra por manutenção ou chuva, toque no horário na agenda.';
  if(u.papel==='quadrista')return'Perfil de quadrista: para fechar uma quadra por manutenção ou chuva, toque no horário na agenda. Para reabrir, toque no bloqueio e em Remover bloqueio.';
  if(!u.adimp)return'Sua situação no clube está como inadimplente — as reservas ficam bloqueadas até a regularização na secretaria.';
  if(isBlk(u))return blkMsg(u);
  return '';
}
function drawAgenda(){
  if(!isAdm()&&day!==TODAY&&!upcoming().includes(day))day=TODAY;
  const u=me(),el=eligibility(),off=Math.round((parse(day)-parse(TODAY))/864e5);
  const ups=upcoming(),dayClosed=day!==TODAY&&!windowOpen(day);
  const tab=d=>{const lk=windowOpen(d)?'':ICON.lock,lab=(d===TOM?'Amanhã':DOWL[parse(d).getDay()].slice(0,3))+(isFer(d)?' · feriado':'');return `<button data-day="${d}" aria-pressed="${day===d}">${lab} ${lk}<small>${d===TOM?fmtD(d):fmtD(d).slice(4)}</small></button>`};
  let h=`<div class="head"><div><h2>Agenda das quadras</h2><p class="sub">Partidas de 1h30. Cada dia abre às ${pad(S.rules.abre)}h do dia anterior. Na sexta, às ${pad(S.rules.abre)}h, abrem sábado, domingo e segunda. Na véspera de feriado, abrem também o feriado e os dias seguintes até o próximo dia útil.</p></div>
  <div class="seg${ups.length>1?' many':''}" role="group" aria-label="Dia"><button data-day="${TODAY}" aria-pressed="${day===TODAY}">Hoje<small>${fmtD(TODAY)}</small></button>${ups.map(tab).join('')}</div>
  ${isAdm()?`<label class="f" style="width:170px">Outra data (adm.)<input type="date" id="pick" value="${day}"></label>`:''}
  ${DL&&isAdm()?`<button class="btn" id="pdf"><svg class="i" viewBox="0 0 24 24" style="width:18px;height:18px"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/></svg>Imprimir agenda (PDF)</button>`:''}${DL&&isAdm()?`<button class="btn" id="ahead">Imprimir fim de semana / antecipado</button>`:''}</div>`;
  if(S.erro==='config')h+=`<div class="msg bad">O site ainda não está ligado ao banco de dados: preencha o arquivo <b>config.js</b> com a URL e a chave do Supabase.</div>`;
  else if(S.erro)h+=`<div class="msg bad">${esc(S.erro)}</div>`;
  if(isFer(day))h+=`<div class="msg info"><b>Feriado: ${esc(S.ferMap[day])}</b> (${fmtD(day)}). As reservas deste dia abriram em ${fmtD(opener(day))}, junto com os dias seguintes até o próximo dia útil.</div>`;
  if(el)h+=`<div class="msg ${u&&(!u.adimp||isBlk(u))?'bad':'info'}">${esc(el)}</div>`;
  else if(dayClosed&&day>TODAY)h+=`<div class="msg warn">${ICON.lock} A marcação para ${fmtD(day)} abre ${opener(day)<=TODAY?'hoje':DOWL[parse(opener(day)).getDay()].toLowerCase()+' ('+fmtD(opener(day))+')'} às ${pad(S.rules.abre)}h${isAdm()?', também para a administração. Para reservar um horário antes disso, use <b>Administração → Bloqueios</b>.':'.'}</div>`;
  else if(u&&!semReserva(u.papel)&&countDay(u.id,day)>=S.rules.limite){const ob=openOn(u.id,day).sort((a,b)=>mins(b.slot)-mins(a.slot))[0],fim=ob.fim||hm(mins(ob.slot)+DUR);h+=`<div class="msg info">Você tem ${ob.fixa?'o seu horário fixo':'uma reserva em aberto'} em ${fmtD(day)}: ${esc(C(ob.court).nome)}, ${ob.slot}–${fim}. Novo horário neste dia só quando esse jogo terminar, a partir das ${fim} — não é permitido marcar horários em sequência com antecedência.</div>`}
  let g='<div class="ag" id="ag"><div class="ch" style="grid-column:1"></div>';
  S.courts.forEach((c,i)=>{g+=`<div class="ch" style="grid-column:${i+2}"><b>${esc(c.nome)}</b><span>${c.tipo==='Coberta'?ICON.roof:ICON.sun}${c.tipo}</span></div><div class="cb" style="grid-column:${i+2}"></div>`});
  TIMES.slice(0,-1).forEach((t,i)=>{g+=`<div class="tl ${t.endsWith('00')?'h':''}" style="grid-row:${i+2}${i?'':';transform:none'}">${t}</div>`});
  S.courts.forEach((c,ci)=>{
    const col=ci+2,a0=OPEN,z0=firstOf(c);
    if(z0>a0){const bl=blockAt(day,c.id,a0,z0),r1=(a0-OPEN)/30+2,r2=(z0-OPEN)/30+2;
      g+=`<div class="s pre ${bl?bl.tipo:''} ${z0-a0<=30?'tiny':''}" style="grid-column:${col};grid-row:${r1}/${r2}"><span class="hr">06:00<small>–${hm(z0)}</small></span><span class="nm">${bl?esc(blkLabel(bl)):'Antes da grade'}</span><span class="st">${bl?esc(bl.motivo):'sem marcação'}</span></div>`}
    slotsOf(c).forEach(s=>{
      const x=cellOf(day,c,s),a=mins(s),r1=(a-OPEN)/30+2,end=hm(a+DUR);
      const w=c.tipo==='Descoberta'&&off>=0?wxAt(off,a):null,rn=w&&w.p>=50&&!x.past?`<span class="rn" title="Chance de chuva">${ICON.drop}${w.p}%</span>`:'';
      let cls=x.k,nm='',st='';
      if(x.k==='susp'){nm='Suspensa (chuva)';st=S.me?x.bk.players.map(x.bk.tipo==='Duplas'?first:short).join(x.bk.tipo==='Duplas'?', ':' × '):'Reserva suspensa';if(x.bk.players.includes(S.me))cls+=' minesusp'}
      else if(x.bl){nm=blkLabel(x.bl);st=x.bl.tipo==='aula'?'Aula':x.bl.tipo==='fixa'?(x.bl.ini===s&&x.bl.fim===end?'Horário fixo':`Horário fixo · ${x.bl.ini}–${x.bl.fim}`):x.bl.motivo}
      else if(x.bk&&!S.me){nm='';st='Reservada'}
      else if(x.bk){nm=x.bk.players.map(x.bk.tipo==='Duplas'?first:short).join(x.bk.tipo==='Duplas'?', ':' × ');st=x.k==='mine'?'Sua reserva':x.bk.tipo}
      else if(x.k==='free'){nm='';st=started(day,s)?'Livre agora · reservar':'Livre · reservar'}
      else if(x.k==='past'){st='Encerrado'}
      else if(x.k==='closed'){st=day>TODAY&&opener(day)===TODAY?'Abre às '+pad(S.rules.abre)+'h':'Fora da janela'}
      if(x.past)cls+=' past';
      const act=isAdm()||(canBlk()&&(x.bl||x.bk||!x.past))||(x.k==='free'&&!el)||((x.k==='mine'||(x.k==='susp'&&x.bk.players.includes(S.me)))&&!x.past);
      const lbl=`${c.nome}, ${s} às ${end}: ${nm||st}`;
      g+=`<${act?'button':'div'} class="s ${cls}" style="grid-column:${col};grid-row:${r1}/span 3" ${act?`data-c="${c.id}" data-s="${s}" aria-label="${esc(lbl)}"`:''}>${rn}<span class="hr">${s}<small>–${end}</small></span>${nm?`<span class="nm">${esc(nm)}</span>`:''}<span class="st">${esc(st)}</span></${act?'button':'div'}>`;
    });
  });
  if(day===TODAY){const n=nowMin();if(n>=OPEN&&n<CLOSE)g+=`<div class="now" data-t="${hm(n)}" style="top:calc(8px + 56px + ${(n-OPEN)/30} * var(--rh))"></div>`}
  g+='</div>';
  h+=g+`<div class="legend"><span><i class="sw" style="border:1.5px dashed var(--pri)"></i>Livre</span><span><i class="sw" style="background:var(--pri)"></i>Sua reserva</span><span><i class="sw" style="background:var(--sch)"></i>Reservada</span><span><i class="sw" style="background:var(--okBg);box-shadow:inset 3px 0 0 var(--ok)"></i>Horário fixo</span><span><i class="sw" style="background:var(--badBg);box-shadow:inset 3px 0 0 var(--red)"></i>Aula</span><span><i class="sw" style="background:var(--evtBg);box-shadow:inset 3px 0 0 var(--evt)"></i>Evento</span><span><i class="sw" style="background:repeating-linear-gradient(45deg,var(--card2) 0 3px,#999 3px 5px)"></i>Manutenção</span><span><i class="sw" style="background:repeating-linear-gradient(45deg,var(--sch) 0 3px,var(--rain) 3px 5px)"></i>Chuva / clima</span><span style="color:var(--rain);font-weight:700">${ICON.drop} chance de chuva nas descobertas</span></div>`;
  $('#view').innerHTML=h;
}

/* ---------- diálogos ---------- */
function dlg(title,body,foot,bind){
  $('#dlg').innerHTML=`<div class="ov" id="ov"><div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dt"><header><h3 id="dt">${title}</h3><button class="btn sm" data-x aria-label="Fechar">✕</button></header><div class="bd">${body}<div class="err" id="er" hidden></div></div><footer>${foot}<button class="btn" data-x>Fechar</button></footer></div></div>`;
  const ov=$('#ov');ov.addEventListener('click',e=>{if(e.target===ov||e.target.closest('[data-x]'))close()});
  bind&&bind();(ov.querySelector('input,select,.btn.pri')||ov.querySelector('button')).focus();
}
const close=()=>{$('#dlg').innerHTML=''};
const err=t=>{const e=$('#er');e.textContent=t;e.hidden=!t};
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});

function bookDlg(cid,slot){
  const c=C(cid),u=me(),adm=isAdm(),end=hm(mins(slot)+DUR);
  // a administração pode escolher qualquer sócio adimplente (mesmo sem conta) e reservar em nome de outro
  const ok=S.members.filter(m=>(adm||m.ativa)&&m.adimp&&!semReserva(m.papel)&&!isBlk(m));
  const titOpts=ok.some(m=>m.id===u.id)?ok:[u,...ok];
  const opts=(sel,i)=>'<option value="">Escolha…</option>'+(i?'<option value="__g">+ Convidado (não sócio)</option>':'')+ok.map(m=>`<option value="${m.id}" ${m.id===sel?'selected':''}>${esc(m.nome)}</option>`).join('');
  dlg('Reservar quadra',`<dl class="kv"><dt>Quadra</dt><dd>${esc(c.nome)} · ${c.tipo}</dd><dt>Dia</dt><dd>${fmtD(day)}</dd><dt>Horário</dt><dd>${slot} às ${end}</dd></dl>
  <div class="seg" role="group" aria-label="Tipo de jogo"><button data-t="Simples" aria-pressed="true">Simples</button><button data-t="Duplas" aria-pressed="false">Duplas</button></div>
  <div id="pl" style="display:flex;flex-direction:column;gap:10px">${[0,1,2,3].map(i=>`<div class="pf" data-i="${i}" ${i>1?'hidden':''}><label class="f">${i===0?'Titular (sócio)':i===1?'Adversário':'Jogador '+(i+1)}<select data-p="${i}" ${i===0&&!adm?'disabled':''}>${i===0?(adm?titOpts.map(m=>`<option value="${m.id}" ${m.id===u.id?'selected':''}>${esc(m.nome)}${m.id===u.id?' — você':''}</option>`).join(''):`<option value="${u.id}" selected>${esc(u.nome)} — você</option>`):opts('',i)}</select></label>${i===0&&adm?'<p class="sub" style="margin:4px 0 0">Administração: escolha outro sócio para reservar em nome dele.</p>':''}
   ${i?`<div class="gst fg" hidden><label class="f">Nome completo do convidado<input data-gn="${i}" autocomplete="off"></label><label class="f">CPF do convidado<input data-gc="${i}" inputmode="numeric" placeholder="000.000.000-00" autocomplete="off"></label><label class="f">Telefone (opcional)<input data-gt="${i}" inputmode="tel" autocomplete="off"></label></div>`:''}</div>`).join('')}</div>
  <p class="sub" style="margin:0">Adversário e parceiros podem ser sócios (com conta ativa e adimplentes) ou convidados. O titular é sempre sócio e responde pelos convidados. Convidado precisa de <b>nome completo e CPF válido</b> (o CPF só a administração vê). Cada sócio pode ter ${S.rules.limite>1?S.rules.limite+' reservas':'uma reserva'} em aberto por dia: o próximo horário só pode ser marcado depois que o jogo terminar.</p>`,
  `<button class="btn pri" id="go">Confirmar reserva</button>`,()=>{
    let tipo='Simples';const pl=$('#pl');
    $('#ov').querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{tipo=b.dataset.t;$('#ov').querySelectorAll('[data-t]').forEach(x=>x.setAttribute('aria-pressed',x===b));pl.querySelectorAll('.pf').forEach((l,i)=>l.hidden=i>1&&tipo==='Simples');pl.querySelector('[data-i="1"] .f').firstChild.textContent=tipo==='Simples'?'Adversário':'Parceiro'});
    pl.querySelectorAll('[data-gc]').forEach(cpfInput);
    pl.addEventListener('change',e=>{const s=e.target.closest('select[data-p]');if(!s)return;const g=s.closest('.pf').querySelector('.gst');if(g){g.hidden=s.value!=='__g';if(!g.hidden)g.querySelector('input').focus()}});
    $('#go').onclick=async()=>{
      const n=tipo==='Simples'?2:4,ps=[],tel={},gc={};
      for(let i=0;i<n;i++){const v=pl.querySelector(`[data-p="${i}"]`).value;if(!v)return err('Escolha todos os jogadores.');
        if(v==='__g'){const nm=pl.querySelector(`[data-gn="${i}"]`).value.trim().replace(/\s+/g,' ');if(nm.split(' ').length<2)return err('Informe nome e sobrenome de cada convidado.');const cp=cpfDig(pl.querySelector(`[data-gc="${i}"]`).value);if(!cp)return err(`Informe o CPF do convidado ${nm}.`);if(!cpfOk(cp))return err(`CPF do convidado ${nm} é inválido. Confira os números.`);if(Object.values(gc).includes(cp))return err('Dois convidados com o mesmo CPF.');ps.push('g:'+nm);tel['g:'+nm]=pl.querySelector(`[data-gt="${i}"]`).value.trim();gc['g:'+nm]=cp}else ps.push(v)}
      if(new Set(ps.map(x=>x.toLowerCase())).size!==ps.length)return err('Um mesmo jogador foi escolhido duas vezes.');
      const arr=ps.slice(1).map(p=>isG(p)?{nome:p.slice(2),cpf:gc[p],tel:tel[p]||''}:{socio_id:p});
      const btn=$('#go');btn.disabled=true;btn.textContent='Reservando…';
      const args={p_data:day,p_quadra:cid,p_hora:slot,p_tipo:tipo,p_jogadores:arr};if(adm&&ps[0]!==u.id)args.p_titular=ps[0];
      const {error}=await sb.rpc('criar_reserva',args);
      if(error){btn.disabled=false;btn.textContent='Confirmar reserva';await load(true);return err(msgErr(error))}
      const ng=ps.filter(isG).length;
      close();await load();toast(`Reserva confirmada${args.p_titular?' em nome de '+short(ps[0]):''}: ${c.nome}, ${fmtD(day)} às ${slot}`+(ng?` · ${ng} convidado(s): informe a secretaria e compre o convite antes do jogo.`:'.'));
    };
  });
}
function cellDlg(cid,slot){
  const x=cellOf(day,C(cid),slot),c=C(cid),end=hm(mins(slot)+DUR);
  if(x.k==='mine'&&!isAdm())return cancelDlg(x.bk);
  if(x.k==='free'&&!isAdm()&&!semReserva(me()?.papel))return bookDlg(cid,slot);
  if(x.bk)return cancelDlg(x.bk);
  if(x.bl)return blockInfo(x.bl);
  if(x.k==='past')return toast('Esse horário já passou.');
  if(x.k==='closed'){
    const quando=`${opener(day)<=TODAY?'hoje':DOWL[parse(opener(day)).getDay()].toLowerCase()+' ('+fmtD(opener(day))+')'} às ${pad(S.rules.abre)}h`;
    if(!isAdm())return toast(`A agenda de ${fmtD(day)} abre ${quando}. Só dá para bloquear dias com a agenda aberta.`);
    return dlg(`${esc(c.nome)} · ${slot}–${end}`,`<div class="msg warn" style="margin:0">${ICON.lock} A marcação para ${fmtD(day)} abre ${quando}. As reservas seguem esse horário para todos, inclusive a administração.</div><p class="sub" style="margin:0">Para reservar este horário antes da abertura (ex.: um torneio ou um horário fixo), crie um bloqueio na aba <b>Bloqueios</b>.</p>`,
      `<button class="btn pri" id="bk">Ir para Bloqueios</button>`,()=>{$('#bk').onclick=()=>{close();admTab='blq';location.hash='admin';setTimeout(()=>prefillBlock(cid,slot),0)}});
  }
  if(!isAdm())return quickBlk(cid,slot);
  dlg(`${esc(c.nome)} · ${slot}–${end}`,`<p style="margin:0">Horário livre em ${fmtD(day)}. Como administrador, você pode reservar (em seu nome ou de outro sócio), criar um horário fixo semanal ou bloquear a quadra. Em Reservar, escolha o titular no campo Titular.</p>`,
   `<button class="btn" id="qb">Manutenção ou chuva</button><button class="btn" id="bk">Horário fixo ou bloqueio</button><button class="btn pri" id="rs">Reservar</button>`,()=>{
    $('#rs').onclick=()=>bookDlg(cid,slot);$('#qb').onclick=()=>quickBlk(cid,slot);$('#bk').onclick=()=>{close();admTab='blq';location.hash='admin';setTimeout(()=>prefillBlock(cid,slot),0)}});
}
const canCancel=bk=>isAdm()||bk.players[0]===S.me;
const cancLimit=b=>at(b.date,mins(b.slot));
const isLate=()=>false;
// prazo do sócio para cancelar pelo site (2h antes do jogo); depois, só a secretaria/administração
const antesTxt=()=>{const m=S.rules.cancAntes||0;return m%60?m+' min':m/60+'h'};
const cancAte=bk=>hm(Math.max(0,mins(bk.slot)-(S.rules.cancAntes||0)));
const cancPassou=bk=>started(bk.date,cancAte(bk));
const SECRET_CX=bk=>`O prazo para cancelar pelo site terminou às ${cancAte(bk)} (${antesTxt()} antes do jogo). Para cancelar, entre em contato com a <b>secretaria do clube</b>.`;
function cancelDlg(bk){
  const c=C(bk.court),past=started(bk.date,bk.slot),open=!past&&bk.status==='ativa',can=open&&canCancel(bk)&&(isAdm()||!cancPassou(bk)),late=open&&!isAdm()&&canCancel(bk)&&cancPassou(bk),rain=!past&&rainOf(bk);
  dlg(rain?'Reserva suspensa':'Reserva',`${rain?`<div class="msg bad" style="margin:0"><b>${RAIN_MSG}</b><br>${RAIN_HOW}</div>`:''}<dl class="kv"><dt>Quadra</dt><dd>${esc(c.nome)}</dd><dt>Dia</dt><dd>${fmtD(bk.date)}, ${bk.slot}–${hm(mins(bk.slot)+DUR)}</dd><dt>Jogo</dt><dd>${bk.tipo}</dd><dt>Titular</dt><dd>${esc(full(bk.players[0]))}${bk.porAdm?' <small>(marcado pela administração)</small>':''}</dd><dt>${bk.tipo==='Duplas'?'Demais jogadores':'Adversário'}</dt><dd>${bk.players.slice(1).map(p=>esc(full(p))+(isG(p)&&bk.gcpf?.[p]&&isAdm()?' · CPF '+esc(cpfFmt(bk.gcpf[p])):'')+(isG(p)&&bk.tel?.[p]&&isAdm()?' · tel. '+esc(bk.tel[p]):'')).join('<br>')}</dd></dl>${can?`<p class="sub" style="margin:0">${isAdm()?`A administração pode cancelar até a hora do jogo (${bk.slot}).`:`Pode cancelar pelo site até as <b>${cancAte(bk)}</b> (${antesTxt()} antes do jogo). Não vai jogar? Cancele o quanto antes: o horário fica livre para outro sócio.`}</p>`:''}${late?`<p class="msg warn" style="margin:0">${SECRET_CX(bk)}</p>`:''}${open&&!can&&!late?`<p class="msg info" style="margin:0">Somente o titular (${esc(full(bk.players[0]))}) ou a administração pode cancelar esta reserva.</p>`:''}`,
   (canBlk()&&rain&&rain.id&&rain.date?`<button class="btn" id="rem">Reabrir quadra</button>`:canBlk()&&!past&&windowOpen(bk.date)?`<button class="btn" id="qb">Bloquear quadra</button>`:'')+(can?`<button class="btn dan" id="cx">Cancelar reserva</button>`:''),()=>{const q=$('#qb');if(q)q.onclick=()=>quickBlk(bk.court,bk.slot,bk.date);
    const rm=$('#rem');if(rm)rm.onclick=async()=>{rm.disabled=true;const {error}=await sb.rpc('remover_bloqueio',{p_id:rain.id});if(error){rm.disabled=false;return err(msgErr(error))}close();await load();toast('Quadra reaberta. As reservas suspensas voltaram a valer.')};const b=$('#cx');if(b)b.onclick=async()=>{b.disabled=true;const {data,error}=await sb.rpc('cancelar_reserva',{p_id:bk.id});if(error){b.disabled=false;return err(msgErr(error))}close();await load();toast('Reserva cancelada — o horário voltou a ficar livre.')}});
}
function blockInfo(bl){
  const rec=!bl.date,fx=bl.tipo==='fixa',excF=(bl.exc||[]).filter(d=>d>=TODAY).sort();
  const body=fx?`<dl class="kv"><dt>Descrição</dt><dd><b>${esc(bl.motivo||'–')}</b></dd><dt>Quadras</dt><dd>${bl.courts.map(x=>esc(C(x).nome)).join(', ')}</dd><dt>Quando</dt><dd>${esc(whenTxt(bl))}</dd><dt>Horário</dt><dd>${bl.ini}–${bl.fim}</dd>${isAdm()&&excF.length?`<dt>Cancelado em</dt><dd>${excF.map(fmtD).join(', ')}</dd>`:''}</dl><p class="sub" style="margin:0">Horário fixo semanal: não precisa ser marcado no dia anterior. Só a administração cancela uma data ou encerra o horário fixo.</p>`
    :`<dl class="kv"><dt>Quadras</dt><dd>${bl.courts.join(', ')}</dd><dt>Quando</dt><dd>${esc(whenTxt(bl))}</dd><dt>Horário</dt><dd>${bl.ini}–${bl.fim}</dd>${bl.tipo==='clima'&&canBlk()?`<dt>Reservas</dt><dd>As atingidas estão suspensas. Ao remover ou liberar, voltam a valer.</dd>`:''}${bl.tipo==='aula'&&profTxt(bl)?`<dt>Professor</dt><dd>${esc(profTxt(bl))}</dd>`:''}<dt>${bl.tipo==='evento'?'Evento':bl.tipo==='aula'?'Observação':'Motivo'}</dt><dd>${esc(bl.motivo||'–')}</dd></dl>`;
  const eqRem=!isAdm()&&canBlk()&&['manut','clima'].includes(bl.tipo)&&bl.date&&bl.date>=TODAY;
  if(eqRem)return dlg(esc(blkLabel(bl)),body,`<button class="btn dan" id="rem">${bl.tipo==='clima'?'Reabrir quadra (remover bloqueio)':'Remover bloqueio'}</button>`,()=>{
    $('#rem').onclick=async()=>{const b=$('#rem');b.disabled=true;const {error}=await sb.rpc('remover_bloqueio',{p_id:bl.id});if(error){b.disabled=false;return err(msgErr(error))}close();await load();toast(bl.tipo==='clima'?'Quadra reaberta. As reservas suspensas voltaram a valer.':'Bloqueio removido.')}});
  dlg(esc(fx?'Horário fixo':blkLabel(bl)),body,
   isAdm()?(rec?`<button class="btn" id="one">${fx?'Cancelar só':'Liberar só'} ${fmtD(day)}</button>`:'')+`<button class="btn dan" id="del">${fx?'Encerrar horário fixo':'Remover '+(rec?'série':'bloqueio')}</button>`:'',()=>{
    if(!isAdm())return;const o=$('#one');if(o)o.onclick=async()=>{const {error}=await sb.rpc('liberar_data_bloqueio',{p_id:bl.id,p_data:day});if(error)return err(msgErr(error));close();await load();toast(fx?`Horário fixo cancelado em ${fmtD(day)} — o horário ficou livre para reserva.`:'Bloqueio liberado somente nesta data.')};
    $('#del').onclick=async()=>{const {error}=await sb.from('bloqueios').delete().eq('id',bl.id);if(error)return err(msgErr(error));close();await load();toast(fx?'Horário fixo encerrado.':'Bloqueio removido.')}});
}
// Bloqueio rápido pela agenda (administração, professores e quadristas): manutenção ou chuva, só no dia mostrado
function quickBlk(cid,slot,date){
  const d=date||day;
  if(!windowOpen(d))return toast('Só dá para bloquear pela agenda os dias com a agenda aberta. Para antecipar, a administração usa a aba Bloqueios.');
  const ini=TIMES.slice(0,-1),fim=TIMES.slice(1),a=mins(slot),fimDef=hm(Math.min(a+DUR,CLOSE));
  let tipo=S.courts.find(c=>c.id===cid)?.tipo==='Descoberta'?'clima':'manut';
  dlg('Bloquear quadra',`<dl class="kv"><dt>Dia</dt><dd>${fmtD(d)}</dd></dl>
   <div class="seg" role="group" aria-label="Motivo do bloqueio"><button data-qt="clima" aria-pressed="${tipo==='clima'}">Chuva / clima</button><button data-qt="manut" aria-pressed="${tipo==='manut'}">Manutenção</button></div>
   <div><span class="sub" style="display:block;margin:0 0 6px">Quadras</span><div class="chips" id="qc">${S.courts.map(c=>`<label><input type="checkbox" value="${c.id}" ${c.id===cid?'checked':''}>${esc(c.nome)} <small>(${c.tipo.toLowerCase()})</small></label>`).join('')}</div></div>
   <div class="fg" style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label class="f">Das<select id="qi">${ini.map(t=>`<option ${t===slot?'selected':''}>${t}</option>`).join('')}</select></label><label class="f">Até<select id="qf">${fim.map(t=>`<option ${t===fimDef?'selected':''}>${t}</option>`).join('')}</select></label></div>
   <button class="btn sm" id="qe" style="align-self:flex-start">Até o fim do dia (23:00)</button>
   <label class="f">Motivo (aparece na agenda)<input id="qm" maxlength="120" placeholder="Ex.: quadra molhada, troca da rede"></label>
   <p class="sub" style="margin:0" id="qx"></p>`,
   `<button class="btn pri" id="qok">Bloquear</button>`,()=>{
    const hint=()=>{$('#qx').innerHTML=tipo==='clima'?'Chuva: as reservas atingidas ficam <b>suspensas</b> e voltam a valer quando a quadra for reaberta (toque no bloqueio e em Reabrir). Se continuar fechada na hora do jogo, são canceladas sozinhas.':'Manutenção: as reservas atingidas são <b>canceladas</b> (o site mostra a lista antes) e os jogadores, avisados.'};hint();
    $('#ov').querySelectorAll('[data-qt]').forEach(b=>b.onclick=()=>{tipo=b.dataset.qt;$('#ov').querySelectorAll('[data-qt]').forEach(x=>x.setAttribute('aria-pressed',x===b));hint()});
    $('#qe').onclick=()=>{$('#qf').value='23:00'};
    $('#qok').onclick=()=>{const courts=[...$('#qc').querySelectorAll('input:checked')].map(i=>i.value),i0=$('#qi').value,f0=$('#qf').value;
      if(!courts.length)return err('Escolha ao menos uma quadra.');
      if(mins(f0)<=mins(i0))return err('O horário final precisa ser depois do inicial.');
      if(d===TODAY&&mins(f0)<=nowMin())return err('Esse horário de hoje já passou.');
      addBlock({tipo,courts,date:d,ini:i0,fim:f0,motivo:$('#qm').value.trim()||(tipo==='clima'?'Chuva':'Manutenção')})};
  });
}
const whenTxt=b=>b.date?fmtD(b.date):(b.dows.length===7?'Todos os dias':b.dows.map(d=>DOW[d]).join(', '))+(b.de&&b.ate?` · ${parse(b.de).toLocaleDateString('pt-BR')} a ${parse(b.ate).toLocaleDateString('pt-BR')}`:b.ate?` · até ${parse(b.ate).toLocaleDateString('pt-BR')}`:b.de&&b.de>TODAY?` · a partir de ${parse(b.de).toLocaleDateString('pt-BR')}`:' · toda semana');

function loginDlg(){
  if(!sb)return toast('Preencha o config.js para ligar o site ao Supabase.');
  dlg(S.me?'Sua conta':'Entrar',S.me?`<p style="margin:0">Conectado como <b>${esc(me().nome)}</b>.</p>`:`<label class="f">E-mail<input type="email" id="em" autocomplete="username" placeholder="seu@email.com"></label><label class="f">Senha<input type="password" id="pw" autocomplete="current-password"></label>
  <button class="btn ghost sm" id="fg" style="align-self:flex-start;border:0;padding:0;color:var(--accInk)">Esqueci a senha</button>`,
  `${S.me?'<button class="btn" id="out">Sair</button>':'<button class="btn" id="new">Criar conta</button><button class="btn pri" id="in">Entrar</button>'}`,()=>{
    const i=$('#in');if(i){const go=async()=>{const e=$('#em').value.trim().toLowerCase(),p=$('#pw').value;if(!e||!p)return err('Informe e-mail e senha.');
      i.disabled=true;const {error}=await sb.auth.signInWithPassword({email:e,password:p});i.disabled=false;if(error)return err(msgErr(error));
      close();await load();toast('Olá, '+(me()?.nome.split(' ')[0]||'')+'!')};
      i.onclick=go;$('#pw').addEventListener('keydown',ev=>{if(ev.key==='Enter')go()})}
    const n=$('#new');if(n)n.onclick=signupDlg;
    const f=$('#fg');if(f)f.onclick=forgotDlg;
    const o=$('#out');if(o)o.onclick=async()=>{await PUSH.disable();PUSH.st=null;await sb.auth.signOut();close();location.hash='agenda';await load();toast('Você saiu da sua conta.')};
  });
}
function signupDlg(){
  dlg('Criar conta',`<p style="margin:0">O cadastro só é aceito para quem já foi <b>pré-cadastrado pelo clube</b>. Use o CPF e o e-mail informados na secretaria.</p>
  <div class="fg"><label class="f">CPF<input id="mt" inputmode="numeric" placeholder="000.000.000-00" autocomplete="off"></label><label class="f">E-mail<input type="email" id="em2" autocomplete="username"></label></div><label class="f">Crie uma senha (mín. 8 caracteres)<input type="password" id="pw2" autocomplete="new-password"></label>`,`<button class="btn pri" id="mk">Criar conta</button>`,()=>{
    cpfInput($('#mt'));$('#mk').onclick=async()=>{const mt=$('#mt').value.trim(),em=$('#em2').value.trim().toLowerCase(),pw=$('#pw2').value,b=$('#mk');
      if(!mt||!em)return err('Informe o CPF e o e-mail.');
      if(!cpfOk(mt))return err('CPF inválido. Confira os números.');
      if(pw.length<8)return err('A senha precisa ter pelo menos 8 caracteres.');
      b.disabled=true;
      const ck=await sb.rpc('checar_pre_cadastro',{p_cpf:cpfDig(mt),p_email:em});
      if(ck.error){b.disabled=false;return err(msgErr(ck.error))}
      if(ck.data!=='ok'){b.disabled=false;return err(ck.data)}
      const {data,error}=await sb.auth.signUp({email:em,password:pw,options:{data:{cpf:cpfDig(mt)},emailRedirectTo:location.origin+location.pathname}});
      b.disabled=false;if(error)return err(msgErr(error));
      if(!data.session){close();return dlg('Confirme o seu e-mail','<p style="margin:0">Enviamos um link de confirmação para <b>'+esc(em)+'</b>. Abra o e-mail, clique no link e depois entre no site.</p>','',null)}
      close();await load();toast('Conta criada! '+(me()&&me().adimp?'Você já pode reservar.':''))};
  });
}
function forgotDlg(){
  if(!CFG.recuperarSenhaPorEmail)return dlg('Esqueci a senha','<p style="margin:0">Procure a secretaria ou a administração do clube para redefinir a sua senha.</p>','',null);
  dlg('Esqueci a senha','<label class="f">E-mail da sua conta<input type="email" id="fe"></label>','<button class="btn pri" id="fs">Enviar link</button>',()=>{
    $('#fs').onclick=async()=>{const e=$('#fe').value.trim().toLowerCase();if(!e)return err('Informe o e-mail.');
      const {error}=await sb.auth.resetPasswordForEmail(e,{redirectTo:location.origin+location.pathname});if(error)return err(msgErr(error));
      close();toast('Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha.')}});
}
function newPassDlg(){
  dlg('Nova senha','<label class="f">Digite a nova senha (mín. 8 caracteres)<input type="password" id="np1" autocomplete="new-password"></label>','<button class="btn pri" id="nps">Salvar senha</button>',()=>{
    $('#nps').onclick=async()=>{const p=$('#np1').value;if(p.length<8)return err('A senha precisa ter pelo menos 8 caracteres.');
      const {error}=await sb.auth.updateUser({password:p});if(error)return err(msgErr(error));close();await load();toast('Senha alterada.')}});
}


/* ---------- minhas reservas ---------- */
function drawMine(){
  const u=me();
  if(!u){$('#view').innerHTML=`<div class="head"><div><h2>Minhas reservas</h2></div></div><div class="card empty">Entre com sua conta para ver suas reservas.<br><br><button class="btn pri" id="lg">Entrar</button></div>`;$('#lg').onclick=loginDlg;return}
  let h=`<div class="head"><div><h2>${u.papel==='professor'?'Minhas aulas':u.papel==='quadrista'?'Quadras fechadas':'Minhas reservas'}</h2><p class="sub">${esc(u.nome)} ${u.mat?'· CPF '+esc(cpfMask(u.mat))+' ':''}${u.papel==='quadrista'?'· Quadrista':`· <span class="tag ${u.adimp?'ok':'bad'}">${u.adimp?'Adimplente':'Inadimplente'}</span>`}</p></div></div>`;
  h+=pushBar();
  if(u.papel==='quadrista'){const fs=S.blocks.filter(b=>['manut','clima'].includes(b.tipo)&&b.date&&b.date>=TODAY).sort((a,b)=>(a.date+a.ini).localeCompare(b.date+b.ini));
    h+=`<p class="sub" style="margin:-4px 0 12px">Perfil de quadrista: para fechar uma quadra, toque no horário na <a href="#agenda">Agenda</a>. Abaixo, os fechamentos de manutenção e chuva de hoje em diante. Toque em um para reabrir.</p>`;
    h+=fs.length?'<div class="list">'+fs.map(b=>`<button class="it" data-fb="${b.id}" style="text-align:left;width:100%;font:inherit;color:inherit;cursor:pointer"><div class="when">${b.ini}<small>até ${b.fim}</small></div><div class="grow"><b>${b.courts.map(x=>esc(C(x).nome)).join(', ')}</b><br><span class="sub">${fmtD(b.date)} · ${esc(b.motivo||'')}</span></div><span class="tag ${b.tipo==='clima'?'bad':'mut'}">${b.tipo==='clima'?'Chuva':'Manutenção'}</span></button>`).join('')+'</div>':'<div class="card empty">Nenhuma quadra fechada por manutenção ou chuva.</div>';
    $('#view').innerHTML=h;bindPush();$('#view').querySelectorAll('[data-fb]').forEach(x=>x.onclick=()=>{const bl=S.blocks.find(k=>k.id===x.dataset.fb);day=bl.date;blockInfo(bl)});return}
  if(u.papel==='professor'){const mine=S.blocks.filter(b=>b.prof===u.id);
    h+=mine.length?'<div class="list">'+mine.map(b=>`<div class="it"><div class="when">${b.ini}<small>até ${b.fim}</small></div><div class="grow"><b>${b.courts.map(x=>C(x).nome).join(', ')}</b><br><span class="sub">${esc(whenTxt(b))}</span></div><span class="tag info">Aula</span></div>`).join('')+'</div>':'<div class="card empty">Nenhum horário de aula cadastrado.</div>';
    $('#view').innerHTML=h;bindPush();return}
  h+=`<p class="sub" style="margin:-4px 0 12px">Não vai jogar? Cancele pelo site até ${antesTxt()} antes do jogo: o horário fica livre para outro sócio. Depois disso, só pela secretaria do clube.</p>`;
  if(isBlk(u))h+=`<div class="msg bad">${esc(blkMsg(u))}</div>`;
  // Ativas: somem quando o jogo termina. Canceladas: ficam até 24 h depois do horário marcado.
  const ate24h=r=>r.date>=TODAY||(r.date===addD(TODAY,-1)&&nowMin()<mins(r.slot));
  const list=S.bookings.filter(b=>b.players.includes(u.id)&&(b.status==='ativa'?!ended(b):ate24h(b))).sort((a,b)=>(a.date+a.slot).localeCompare(b.date+b.slot));
  h+=list.length?'<div class="list">'+list.map(b=>{const past=started(b.date,b.slot),c=C(b.court),tit=b.players[0]===u.id;
    let act;
    const rain=!past&&rainOf(b);
    if(b.status!=='ativa')act='<span class="tag bad">Cancelada</span>';
    else act=`${rain?'<span class="tag bad">Suspensa</span>':past?(ended(b)?'<span class="tag mut">Realizada</span>':'<span class="tag info">Em andamento</span>'):'<span class="tag ok">Confirmada</span>'}${!past&&tit?(cancPassou(b)?`<span class="tag mut">prazo para cancelar encerrado · fale com a secretaria</span>`:`<button class="btn sm dan" data-cx="${b.id}">Cancelar</button><span class="tag mut">cancelar até ${cancAte(b)}</span>`):''}${!tit?`<span class="tag mut">Titular: ${esc(short(b.players[0]))}</span>`:''}${b.porAdm&&tit?'<span class="tag info">marcado pela administração</span>':''}`;
    return `<div class="it"><div class="when">${b.slot}<small>${fmtD(b.date)}</small></div><div class="grow"><b>${esc(c.nome)}</b> · ${c.tipo} · ${b.tipo}<br><span class="sub" style="margin:0">${b.players.map(p=>esc(full(p))).join(' · ')}</span>${b.motivo?`<br><span class="sub" style="margin:0;color:var(--bad)">${esc(b.motivo)}</span>`:''}${rain?`<br><span class="sub" style="margin:0;color:var(--bad)"><b>${RAIN_MSG}</b> ${RAIN_HOW}</span>`:''}</div><div class="row" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${act}</div></div>`}).join('')+'</div>':`<div class="card empty">Você não tem jogos marcados. <a href="#agenda">Ver horários livres</a></div>`;
  $('#view').innerHTML=h;bindPush();
  $('#view').querySelectorAll('[data-cx]').forEach(b=>b.onclick=()=>cancelDlg(S.bookings.find(x=>x.id===b.dataset.cx)));
}


/* ---------- dúvidas e sugestões ---------- */
const ASSUNTOS=['Criar conta e entrar','Senha e acesso','Como reservar','Abertura da agenda e horários','Cancelar reserva','Duplas e convidados','Um jogo por dia','Bloqueio e situação no clube','Chuva e quadras fechadas','Horários fixos, aulas e eventos','Notificações no celular','Atalho na tela de início','Previsão do tempo','Regras de uso das quadras','Outro assunto'];
const msgTipo=t=>t==='duvida'?'Dúvida':'Sugestão';
const msgDec=m=>m.resp?`<span class="tag ${m.dec==='aceita'?'ok':'bad'}">${m.dec==='aceita'?'Aceita':'Negada'}</span>`:'<span class="tag mut">Aguardando resposta</span>';
const msgResp=m=>m.resp?`<div class="msg ${m.dec==='aceita'?'ok':'bad'}" style="margin:8px 0 0"><b>Resposta da administração</b> <span class="sub" style="margin:0">· ${fmtT(m.respEm)}</span><br>${esc(m.resp).replace(/\n/g,'<br>')}</div>`:'';
function drawDuv(){
  if(isAdm()){admTab='duv';location.hash='admin';return}
  const u=me();
  let h=`<div class="head"><div><h2>Dúvidas e sugestões</h2><p class="sub">A marcação on-line é novidade para todos. Mande a sua dúvida ou sugestão: a administração responde por aqui${u?'':'.'}${u?' e você recebe o aviso no celular, se tiver ativado as notificações.':''}</p></div></div>`;
  if(!u){$('#view').innerHTML=h+`<div class="card empty">Entre com a sua conta para enviar dúvidas e sugestões.<br><br><button class="btn pri" id="lg">Entrar</button></div>`;$('#lg').onclick=loginDlg;return}
  let tipo='duvida';
  h+=`<div class="card"><div class="fg">
    <div class="f" style="grid-column:1/-1"><span>Tipo</span><div class="seg" role="radiogroup" aria-label="Tipo de mensagem" id="mt"><button type="button" role="radio" data-t="duvida" aria-checked="true">Dúvida</button><button type="button" role="radio" data-t="sugestao" aria-checked="false">Sugestão</button></div></div>
    <label class="f" style="grid-column:1/-1">Assunto<select id="ma"><option value="">Escolha o assunto…</option>${ASSUNTOS.map(a=>`<option>${esc(a)}</option>`).join('')}</select></label>
    <label class="f" style="grid-column:1/-1">Mensagem<textarea id="mx" rows="5" maxlength="1500" placeholder="Escreva aqui a sua dúvida ou sugestão."></textarea><small class="sub" id="mc" style="margin:2px 0 0">0 / 1.500</small></label></div>
    <div class="err" id="me" role="alert" hidden></div>
    <div style="display:flex;justify-content:flex-end;margin-top:10px"><button class="btn pri" id="ms">Enviar</button></div></div>`;
  const mine=(S.msgs||[]).filter(m=>m.socio===u.id);
  h+=`<h3 style="margin:22px 0 10px">Suas mensagens</h3>`+(mine.length?'<div class="list">'+mine.map(m=>`<div class="it" style="align-items:flex-start"><div class="grow"><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="tag info">${msgTipo(m.tipo)}</span><b>${esc(m.assunto)}</b>${msgDec(m)}</div><span class="sub" style="margin:2px 0 0">${fmtT(m.em)}</span><p style="margin:6px 0 0;white-space:pre-wrap">${esc(m.texto)}</p>${msgResp(m)}</div></div>`).join('')+'</div>':'<div class="card empty">Você ainda não enviou nenhuma mensagem.</div>');
  $('#view').innerHTML=h;
  $('#mt').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;tipo=b.dataset.t;$('#mt').querySelectorAll('[data-t]').forEach(x=>x.setAttribute('aria-checked',x===b));$('#mx').placeholder=tipo==='duvida'?'Escreva aqui a sua dúvida.':'Escreva aqui a sua sugestão.'};
  $('#mx').oninput=()=>{$('#mc').textContent=$('#mx').value.length.toLocaleString('pt-BR')+' / 1.500'};
  $('#ms').onclick=async()=>{const fail=t=>{$('#me').textContent=t;$('#me').hidden=false};$('#me').hidden=true;
    if(!$('#ma').value)return fail('Escolha o assunto.');if($('#mx').value.trim().length<5)return fail('Escreva a sua mensagem.');
    $('#ms').disabled=true;const {error}=await sb.rpc('enviar_mensagem',{p_tipo:tipo,p_assunto:$('#ma').value,p_texto:$('#mx').value});$('#ms').disabled=false;
    if(error)return fail(msgErr(error));await load();toast((tipo==='duvida'?'Dúvida':'Sugestão')+' enviada. A administração vai responder por aqui.')};
}
let duvFiltro='abertas';
function admDuv(){
  const ap=$('#ap'),all=S.msgs||[],ab=all.filter(m=>!m.resp),rp=all.filter(m=>m.resp);
  const list=duvFiltro==='abertas'?ab.slice().reverse():duvFiltro==='respondidas'?rp:all;
  const nome=id=>M(id)?.nome||'Sócio removido';
  const item=m=>`<div class="it" style="align-items:flex-start" data-m="${m.id}"><div class="grow">
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="tag info">${msgTipo(m.tipo)}</span><b>${esc(m.assunto)}</b>${msgDec(m)}</div>
    <span class="sub" style="margin:2px 0 0">${esc(nome(m.socio))} · ${fmtT(m.em)}</span>
    <p style="margin:6px 0 0;white-space:pre-wrap">${esc(m.texto)}</p>
    ${m.resp?msgResp(m)+`<div style="margin-top:8px"><button class="btn sm" data-ed="${m.id}">Editar resposta</button></div>`:formResp(m)}</div></div>`;
  ap.innerHTML=`<p class="sub" style="margin:0 0 10px">Toda mensagem precisa de resposta, marcada como <b>Aceita</b> ou <b>Negada</b>. O sócio vê a resposta em Dúvidas e sugestões e recebe o aviso no celular.</p>
   <div class="seg" role="tablist" id="df" style="margin-bottom:12px">${[['abertas',`Sem resposta (${ab.length})`],['respondidas',`Respondidas (${rp.length})`],['todas','Todas']].map(([k,l])=>`<button type="button" data-f="${k}" aria-pressed="${duvFiltro===k}">${l}</button>`).join('')}</div>
   ${list.length?'<div class="list">'+list.map(item).join('')+'</div>':`<div class="card empty">${duvFiltro==='abertas'?'Nenhuma mensagem esperando resposta.':'Nenhuma mensagem.'}</div>`}`;
  $('#df').onclick=e=>{const b=e.target.closest('[data-f]');if(b){duvFiltro=b.dataset.f;admDuv()}};
  ap.querySelectorAll('[data-ed]').forEach(b=>b.onclick=()=>{const m=all.find(x=>x.id===b.dataset.ed);const box=b.closest('.grow');box.querySelector('.msg').remove();b.parentElement.outerHTML=formResp(m);bindResp(ap)});
  bindResp(ap);
}
function formResp(m){
  return `<div class="rf" data-id="${m.id}" style="margin-top:10px;display:flex;flex-direction:column;gap:8px">
    <div class="seg" role="radiogroup" aria-label="Decisão" style="align-self:flex-start"><button type="button" role="radio" data-d="aceita" aria-checked="${m.dec==='aceita'}">Aceita</button><button type="button" role="radio" data-d="negada" aria-checked="${m.dec==='negada'}">Negada</button></div>
    <textarea rows="3" maxlength="1500" placeholder="Resposta (obrigatória)" aria-label="Resposta">${esc(m.resp||'')}</textarea>
    <div class="err" role="alert" hidden></div>
    <div><button class="btn pri sm" data-rsp>${m.resp?'Salvar resposta':'Responder'}</button></div></div>`}
function bindResp(ap){
  ap.querySelectorAll('.rf').forEach(f=>{if(f.dataset.b)return;f.dataset.b=1;
    f.querySelector('.seg').onclick=e=>{const b=e.target.closest('[data-d]');if(!b)return;f.querySelectorAll('[data-d]').forEach(x=>x.setAttribute('aria-checked',x===b))};
    f.querySelector('[data-rsp]').onclick=async()=>{const er=f.querySelector('.err'),fail=t=>{er.textContent=t;er.hidden=false};er.hidden=true;
      const d=f.querySelector('[data-d][aria-checked="true"]')?.dataset.d,r=f.querySelector('textarea').value.trim();
      if(!d)return fail('Marque Aceita ou Negada.');if(r.length<2)return fail('Escreva a resposta: ela é obrigatória.');
      const bt=f.querySelector('[data-rsp]');bt.disabled=true;const {error}=await sb.rpc('responder_mensagem',{p_id:f.dataset.id,p_decisao:d,p_resposta:r});bt.disabled=false;
      if(error)return fail(msgErr(error));await load();toast('Resposta enviada.')}})}

/* ---------- administração ---------- */
function drawAdmin(){
  if(!isAdm()){location.hash='agenda';return}
  const nAb=(S.msgs||[]).filter(m=>!m.resp).length;
  const T=[['pre','Pré-cadastro'],['blq','Bloqueios'],['res','Reservas'],['duv','Dúvidas e sugestões'+(nAb?` (${nAb})`:'')],['avs','Avisos'],['reg','Regras e grade']];
  let h=`<div class="head"><div><h2>Administração</h2><p class="sub">Pré-cadastro de sócios, situação financeira, bloqueios de quadra e regras de marcação.</p></div></div><div class="tabs" role="tablist">${T.map(([k,l])=>`<button role="tab" data-tab="${k}" aria-selected="${admTab===k}">${l}</button>`).join('')}</div><div id="ap"></div>`;
  $('#view').innerHTML=h;
  $('#view').querySelector('.tabs').onclick=e=>{const b=e.target.closest('[data-tab]');if(b){admTab=b.dataset.tab;drawAdmin()}};
  ({pre:admPre,blq:admBlq,res:admRes,duv:admDuv,avs:admAvs,reg:admReg})[admTab]();
}
function admAvs(){
  const ap=$('#ap');
  ap.innerHTML=(CFG.notificacoes?'':`<div class="msg warn" style="margin-bottom:12px"><b>Notificações ainda desligadas.</b> Depois de concluir a instalação (README → Notificações no celular), troque <b>notificacoes: false</b> por <b>true</b> no arquivo config.js. Até lá, os sócios não veem o botão de ativar.</div>`)+`<div class="grid2"><div class="card"><h3>Enviar aviso no celular</h3><p class="sub">Vai para todos os sócios que ativaram as notificações (em Minhas reservas). Use para recados do clube: torneio, quadra fechada, mudança de horário.</p>
  <div class="fg" style="margin-top:10px;grid-template-columns:1fr"><label class="f">Título<input id="avT" maxlength="60" placeholder="Aviso do LTC"></label>
  <label class="f">Mensagem<textarea id="avM" maxlength="240" rows="4" placeholder="Ex.: Sábado, torneio interno: quadras fechadas das 8h às 14h."></textarea></label></div>
  <div class="err" id="ave" hidden style="margin-top:8px"></div><button class="btn pri" id="avGo" style="margin-top:12px">Enviar aviso</button></div>
  <div class="card"><h3>Notificações automáticas</h3><ul class="sub" style="margin:8px 0 0;padding-left:18px;line-height:1.6">
  <li><b>Você foi incluído num jogo</b> — para o parceiro, quando alguém o marca.</li>
  <li><b>Jogo marcado para você</b> — para o titular, quando a administração reserva em nome dele.</li>
  <li><b>Jogo cancelado</b> — para os parceiros (pelo titular) ou para todos (pela administração ou bloqueio).</li>
  <li><b>Reservas bloqueadas / liberadas</b> — bloqueio e desbloqueio pela administração.</li></ul>
  <p class="sub" style="margin-top:10px">Ative também no seu celular, em Minhas reservas, para conferir como chegam.</p></div></div>`;
  $('#avGo').onclick=()=>{const t=$('#avT').value.trim(),m=$('#avM').value.trim(),e=$('#ave');
    if(!m){e.textContent='Escreva a mensagem do aviso.';e.hidden=false;return}
    dlg('Enviar aviso',`<p style="margin:0">Enviar para todos os sócios com notificações ativadas?</p><div class="msg info" style="margin:0"><b>${esc(t||'Aviso do LTC')}</b><br>${esc(m)}</div>`,'<button class="btn pri" id="avOk">Enviar</button>',()=>{
      $('#avOk').onclick=async()=>{$('#avOk').disabled=true;const {data,error}=await sb.rpc('enviar_aviso',{p_titulo:t,p_texto:m});if(error)return err(msgErr(error));close();
        if(data&&data.socios)$('#avM').value='';toast(data&&data.socios?`Aviso enviado para ${data.socios} sócio(s) com notificações ativadas.`:'Ninguém ativou as notificações ainda: o aviso não foi enviado.')}})};
}
/* ---------- Importar lista de sócios (Excel .xlsx ou CSV) ---------- */
const semAc=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
async function lerXlsx(buf){
  const u8=new Uint8Array(buf),dv=new DataView(buf);let e=-1;
  for(let i=u8.length-22;i>=Math.max(0,u8.length-66000);i--)if(dv.getUint32(i,true)===0x06054b50){e=i;break}
  if(e<0)throw new Error('O arquivo não parece ser um Excel (.xlsx) válido.');
  const files={};let p=dv.getUint32(e+16,true);const n=dv.getUint16(e+10,true),td=new TextDecoder();
  for(let k=0;k<n;k++){if(dv.getUint32(p,true)!==0x02014b50)break;
    const met=dv.getUint16(p+10,true),cs=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),lo=dv.getUint32(p+42,true);
    files[td.decode(u8.subarray(p+46,p+46+nl))]={met,cs,lo};p+=46+nl+xl+cl}
  const get=async nm=>{const f=files[nm];if(!f)return null;const st=f.lo+30+dv.getUint16(f.lo+26,true)+dv.getUint16(f.lo+28,true),raw=u8.subarray(st,st+f.cs);
    if(f.met===0)return td.decode(raw);if(f.met!==8)throw new Error('Formato de compactação não suportado.');
    return await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()};
  const xml=t=>new DOMParser().parseFromString(t,'application/xml'),tags=(d,t)=>[...d.getElementsByTagNameNS('*',t)];
  const wb=await get('xl/workbook.xml');if(!wb)throw new Error('O arquivo não parece ser um Excel (.xlsx) válido.');
  const sh=tags(xml(wb),'sheet')[0],rid=sh&&(sh.getAttribute('r:id')||[...sh.attributes].find(a=>a.localName==='id')?.value);
  let alvo='xl/worksheets/sheet1.xml';const rels=await get('xl/_rels/workbook.xml.rels');
  if(rels&&rid){const r=tags(xml(rels),'Relationship').find(x=>x.getAttribute('Id')===rid);if(r){const t=r.getAttribute('Target');alvo=t.startsWith('/')?t.slice(1):'xl/'+t.replace(/^\.\//,'')}}
  const ssx=await get('xl/sharedStrings.xml'),ss=ssx?tags(xml(ssx),'si').map(si=>tags(si,'t').map(t=>t.textContent).join('')):[];
  const shx=await get(alvo);if(!shx)throw new Error('Não encontrei a primeira planilha do arquivo.');
  const rows=[];
  for(const row of tags(xml(shx),'row')){const out=[];
    for(const c of tags(row,'c')){const ref=c.getAttribute('r')||'',col=[...ref.replace(/\d/g,'')].reduce((a,ch)=>a*26+ch.charCodeAt(0)-64,0)-1,t=c.getAttribute('t'),v=tags(c,'v')[0]?.textContent??'';
      let val=t==='s'?(ss[+v]??''):t==='inlineStr'?tags(c,'t').map(x=>x.textContent).join(''):v;
      if((!t||t==='n')&&/e/i.test(val)&&!isNaN(+val))val=Number(val).toFixed(0);
      out[col<0?out.length:col]=val}
    rows.push([...out].map(v=>v??''))}
  return rows}
function lerCsv(txt){
  txt=txt.replace(/^\uFEFF/,'');const l1=txt.split(/\r?\n/)[0]||'',cnt=c=>l1.split(c).length;
  const sep=[';','\t',','].sort((a,b)=>cnt(b)-cnt(a))[0];const rows=[];let row=[],f='',q=false;
  for(let i=0;i<txt.length;i++){const ch=txt[i];
    if(q){if(ch==='"'){if(txt[i+1]==='"'){f+='"';i++}else q=false}else f+=ch}
    else if(ch==='"')q=true;else if(ch===sep){row.push(f);f=''}
    else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&txt[i+1]==='\n')i++;row.push(f);rows.push(row);row=[];f=''}
    else f+=ch}
  if(f||row.length){row.push(f);rows.push(row)}
  return rows}
async function lerArquivo(file){
  const buf=await file.arrayBuffer(),nm=file.name.toLowerCase();
  if(nm.endsWith('.xls'))throw new Error('Arquivos .xls (Excel antigo) não são aceitos. No Excel, use Arquivo → Salvar como → Pasta de Trabalho do Excel (.xlsx) ou CSV.');
  if(nm.endsWith('.xlsx')||new Uint8Array(buf.slice(0,2)).join()==='80,75')return lerXlsx(buf);
  let txt;try{txt=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch(_){txt=new TextDecoder('windows-1252').decode(buf)}
  return lerCsv(txt)}
function analisarLista(rows){
  rows=rows.map(r=>r.map(c=>String(c??'').trim())).filter(r=>r.some(Boolean));
  if(!rows.length)return {erro:'A lista está vazia.'};
  const h=rows[0].map(semAc),achar=f=>h.findIndex(f);
  let ci={nome:0,cpf:1,email:2,sit:-1,perfil:-1},ini=0;
  if(h.some(c=>/nome|cpf|mail/.test(c))&&!rows[0].some(c=>c.includes('@')||cpfDig(c).length>=8)){
    ci={nome:achar(c=>c.includes('nome')),cpf:achar(c=>c.includes('cpf')),email:achar(c=>c.includes('mail')),sit:achar(c=>c.includes('situa')||c.includes('adimpl')),perfil:achar(c=>c.includes('perfil')||c.includes('tipo'))};ini=1;
    const falta=['nome','cpf','email'].filter(k=>ci[k]<0).map(k=>({nome:'Nome',cpf:'CPF',email:'E-mail'})[k]);
    if(falta.length)return {erro:`Não encontrei a coluna ${falta.join(' e ')} no cabeçalho. A primeira linha deve ter os títulos Nome, CPF e E-mail.`}}
  const porCpf=new Map(S.members.map(m=>[m.mat,m])),porMail=new Map(S.members.map(m=>[String(m.email||'').toLowerCase(),m]));
  const vistosC=new Map(),vistosE=new Map(),novos=[],ja=[],probs=[];
  rows.slice(ini).forEach((r,k)=>{const lin=k+ini+1,nome=(r[ci.nome]||'').replace(/\s+/g,' ');let cpf=cpfDig(r[ci.cpf]);const email=(r[ci.email]||'').toLowerCase().replace(/\s/g,'');
    if(cpf.length>=8&&cpf.length<11)cpf=cpf.padStart(11,'0');
    const sit=ci.sit>=0?semAc(r[ci.sit]):'',pf=ci.perfil>=0?semAc(r[ci.perfil]):'';
    const pr=m=>probs.push({lin,nome:nome||'(sem nome)',m});
    if(!nome)return pr('Nome em branco.');
    if(!cpfOk(cpf))return pr(cpf?`CPF inválido (${cpfFmt(cpf)}).`:'CPF em branco.');
    if(!/^\S+@\S+\.\S+$/.test(email))return pr(email?`E-mail inválido (${email}).`:'E-mail em branco.');
    if(porCpf.has(cpf))return ja.push({lin,nome,cpf});
    if(porMail.has(email))return pr(`E-mail já usado por ${porMail.get(email).nome}.`);
    if(vistosC.has(cpf))return pr(`CPF repetido na lista (linha ${vistosC.get(cpf)}).`);
    if(vistosE.has(email))return pr(`E-mail repetido na lista (linha ${vistosE.get(email)}).`);
    vistosC.set(cpf,lin);vistosE.set(email,lin);
    novos.push({nome,cpf,email,perfil:pf.startsWith('prof')?'professor':pf.startsWith('quad')?'quadrista':pf.startsWith('adm')?'admin':'socio',adimplente:!sit.startsWith('inadim')})});
  return {novos,ja,probs}}
function baixarModelo(){
  const t='\uFEFFNome;CPF;E-mail;Situação\r\nMaria Souza;123.456.789-09;maria.souza@email.com;Adimplente\r\n';
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'text/csv;charset=utf-8'}));a.download='modelo_pre-cadastro_LTC.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
function previaImport(res){
  if(res.erro)return dlg('Importar lista',`<div class="err" style="margin:0">${esc(res.erro)}</div>`,'');
  const {novos,ja,probs}=res,nI=novos.filter(n=>!n.adimplente).length,nP=novos.filter(n=>n.perfil!=='socio').length;
  const tab=(lst,f)=>`<div class="tw" style="max-height:220px;overflow:auto"><table class="t"><thead><tr><th>Linha</th><th>Nome</th><th>${f}</th></tr></thead><tbody>${lst}</tbody></table></div>`;
  dlg('Conferir antes de importar',`<p style="margin:0">Encontrei na lista:</p>
   <div style="display:flex;flex-wrap:wrap;gap:8px"><span class="tag ok">${novos.length} novo(s) para incluir</span><span class="tag mut">${ja.length} já cadastrado(s)</span><span class="tag ${probs.length?'bad':'mut'}">${probs.length} com problema</span></div>
   ${novos.length?`<p class="sub" style="margin:0">Serão incluídos como ${nI?`<b>${nI}</b> inadimplente(s) e os demais adimplentes`:'adimplentes'}${nP?`; ${nP} com perfil de professor, quadrista ou administrador`:''}. Cada um poderá criar a conta com o CPF e o e-mail da lista.</p>`:''}
   ${probs.length?`<p style="margin:0"><b>Com problema (não serão incluídos):</b></p>${tab(probs.map(p=>`<tr><td>${p.lin}</td><td>${esc(p.nome)}</td><td>${esc(p.m)}</td></tr>`).join(''),'Motivo')}`:''}
   ${ja.length?`<details><summary>Ver os ${ja.length} já cadastrados (ficam como estão)</summary>${tab(ja.map(p=>`<tr><td>${p.lin}</td><td>${esc(p.nome)}</td><td class="nw">${esc(cpfFmt(p.cpf))}</td></tr>`).join(''),'CPF')}</details>`:''}`,
   novos.length?`<button class="btn pri" id="impOk">Incluir ${novos.length} no pré-cadastro</button>`:'',
   ()=>{const b=$('#impOk');if(!b)return;b.onclick=async()=>{b.disabled=true;b.textContent='Incluindo…';let ok=0,bad=0;
     for(let i=0;i<novos.length;i+=100){const lote=novos.slice(i,i+100);const {error}=await sb.from('socios').insert(lote);
       if(!error){ok+=lote.length;continue}
       for(const r of lote){const {error:e2}=await sb.from('socios').insert(r);e2?bad++:ok++}}
     close();await load();toast(`${ok} sócio(s) incluído(s) no pré-cadastro.`+(bad?` ${bad} não entraram (CPF ou e-mail já existente).`:''))}})}
function admPre(){
  const ap=$('#ap'),q=(ap.dataset.q||'');
  const rows=S.members.filter(m=>(m.nome+' '+m.mat+' '+cpfFmt(m.mat)+' '+m.email).toLowerCase().includes(q.toLowerCase()));
  const nA=S.members.filter(m=>m.ativa).length,nI=S.members.filter(m=>!m.adimp).length,nB=S.members.filter(isBlk).length;
  ap.innerHTML=`<div class="grid2"><div class="card"><h3>Novo pré-cadastro</h3><p class="sub">Só quem está nesta lista consegue criar conta no site.</p><div class="fg" style="margin-top:10px"><label class="f">Nome<input id="nn"></label><label class="f">CPF<input id="nm" inputmode="numeric" placeholder="000.000.000-00"></label><label class="f">E-mail<input type="email" id="ne"></label><label class="f">Perfil<select id="np"><option value="socio">Sócio</option><option value="professor">Professor</option><option value="quadrista">Quadrista</option><option value="admin">Administrador</option></select></label><label class="f">Situação<select id="ns"><option value="1">Adimplente</option><option value="0">Inadimplente</option></select></label></div><div class="err" id="pe" hidden style="margin-top:10px"></div><button class="btn pri" id="add" style="margin-top:12px">Adicionar ao pré-cadastro</button></div>
  <div class="card"><h3>Importar lista</h3><p class="sub">Envie a planilha do clube em <b>Excel (.xlsx)</b> ou <b>CSV</b>, com as colunas <b>Nome</b>, <b>CPF</b> e <b>E-mail</b> (opcional: <b>Situação</b>). O site confere tudo antes de incluir.</p>
   <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><label class="btn pri" style="cursor:pointer">Escolher arquivo<input type="file" id="impF" accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden></label><button class="btn" id="impM">Baixar modelo</button></div>
   <details style="margin-top:10px"><summary>Ou cole as linhas</summary><p class="sub">Uma linha por sócio: <b>Nome;CPF;E-mail</b></p><textarea id="csv" rows="4" style="margin-top:6px" placeholder="Maria Souza;123.456.789-09;maria.souza@email.com"></textarea><button class="btn" id="imp" style="margin-top:8px">Conferir e importar</button></details></div></div>
  <div class="head" style="margin-top:18px"><div><h3>Sócios pré-cadastrados</h3><p class="sub">${S.members.length} no total · ${nA} com conta criada · ${nI} inadimplente(s) · ${nB} bloqueado(s) pela administração</p></div><label class="f" style="width:240px">Buscar<input id="q" value="${esc(q)}" placeholder="nome, CPF ou e-mail"></label></div>
  <div class="tw"><table class="t stack"><thead><tr><th>Nome</th><th>CPF</th><th>E-mail</th><th>Perfil</th><th>Conta no site</th><th>Situação</th><th></th></tr></thead><tbody>${rows.map(m=>`<tr><td><b>${esc(m.nome)}</b></td><td class="nw">${esc(cpfFmt(m.mat))}</td><td>${esc(m.email)}</td><td>${papelTxt(m.papel)}</td><td>${m.ativa?'<span class="tag ok">Criada</span>':'<span class="tag mut">Aguardando cadastro</span>'}</td><td><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><button class="btn sm" data-fl="${m.id}" aria-label="Alternar situação de ${esc(m.nome)}"><span class="tag ${m.adimp?'ok':'bad'}">${m.adimp?'Adimplente':'Inadimplente'}</span> alterar</button>${isBlk(m)?`<span class="tag bad" title="${esc(m.bloqMot||'')}">Bloqueado até ${fmtT(m.bloqAte)}</span><button class="btn sm" data-ub="${m.id}">Desbloquear</button>`:m.papel==='socio'?`<button class="btn sm dan" data-bq="${m.id}">Bloquear ${S.rules.pena} dias</button>`:''}</div>${isBlk(m)&&m.bloqMot?`<small>${esc(m.bloqMot)}</small>`:''}</td><td><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm" data-ed="${m.id}" aria-label="Editar cadastro de ${esc(m.nome)}">Editar</button>${m.id!==S.me?`<button class="btn sm dan" data-rm="${m.id}">Excluir</button>`:''}</div></td></tr>`).join('')||'<tr><td colspan="7" class="empty">Ninguém encontrado.</td></tr>'}</tbody></table></div>`;
  const q$=$('#q');q$.oninput=()=>{ap.dataset.q=q$.value;admPre();const n=$('#q');n.focus();n.setSelectionRange(n.value.length,n.value.length)};
  const val=(nome,mat,email)=>{nome=String(nome||'').trim();mat=cpfDig(mat);email=String(email||'').trim().toLowerCase();
    if(!nome||!/^\S+@\S+\.\S+$/.test(email))return {erro:'Preencha o nome e um e-mail válido.'};if(!cpfOk(mat))return {erro:'CPF inválido. Confira os números.'};return {nome,cpf:mat,email}};
  cpfInput($('#nm'));$('#add').onclick=async()=>{const pe=$('#pe'),v=val($('#nn').value,$('#nm').value,$('#ne').value);if(v.erro){pe.textContent=v.erro;pe.hidden=false;return}
    const {error}=await sb.from('socios').insert({...v,perfil:$('#np').value,adimplente:$('#ns').value==='1'});
    if(error){pe.textContent=msgErr(error);pe.hidden=false;return}await load();toast('Pré-cadastro incluído. A pessoa já pode criar a conta.')};
  $('#imp').onclick=()=>{const t=$('#csv').value.trim();if(!t)return toast('Cole ao menos uma linha.');previaImport(analisarLista(lerCsv(t)))};
  $('#impM').onclick=baixarModelo;
  $('#impF').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
    try{previaImport(analisarLista(await lerArquivo(f)))}catch(x){previaImport({erro:x.message||'Não consegui ler o arquivo.'})}};
  ap.querySelectorAll('[data-bq]').forEach(b=>b.onclick=()=>{const m=M(b.dataset.bq);dlg('Bloquear reservas',`<p style="margin:0">Bloquear <b>${esc(m.nome)}</b> por <b>${S.rules.pena} dias</b>? Durante o bloqueio, ele não faz novas reservas nem pode ser escolhido como parceiro. As reservas já feitas continuam (cancele-as na agenda, se for o caso).</p><label class="f">Motivo (aparece para o sócio)<textarea id="bqm" rows="3" maxlength="200" placeholder="Ex.: não compareceu ao horário reservado"></textarea></label>`,'<button class="btn dan" id="bqok">Bloquear</button>',()=>{$('#bqok').onclick=async()=>{const {data,error}=await sb.rpc('bloquear_socio',{p_socio:m.id,p_motivo:$('#bqm').value.trim()});if(error)return err(msgErr(error));close();await load();toast(`${m.nome} bloqueado até ${fmtT(Date.parse(data))}.`)}})});
  ap.querySelectorAll('[data-ub]').forEach(b=>b.onclick=()=>{const m=M(b.dataset.ub);dlg('Desbloquear reservas',`<p style="margin:0"><b>${esc(m.nome)}</b> está bloqueado até ${fmtT(m.bloqAte)}${m.bloqMot?` (${esc(m.bloqMot)})`:''}.</p><label class="f">Observação (opcional)<textarea id="ubm" rows="2" placeholder="Ex.: conversou com a secretaria"></textarea></label>`,'<button class="btn pri" id="ubok">Desbloquear agora</button>',()=>{$('#ubok').onclick=async()=>{const t=$('#ubm').value.trim();const {error}=await sb.rpc('desbloquear_socio',{p_socio:m.id,p_motivo:t});if(error)return err(msgErr(error));close();await load();toast(m.nome+' desbloqueado — já pode reservar.')}})});
  ap.querySelectorAll('[data-fl]').forEach(b=>b.onclick=async()=>{const m=M(b.dataset.fl);const {error}=await sb.from('socios').update({adimplente:!m.adimp}).eq('id',m.id);if(error)return toast(msgErr(error));await load();toast(`${m.nome}: ${!m.adimp?'adimplente — reservas liberadas':'inadimplente — novas reservas bloqueadas'}.`)});
  ap.querySelectorAll('[data-ed]').forEach(b=>b.onclick=()=>{const m=M(b.dataset.ed),eu=m.id===S.me,trava=m.ativa;
    const opt=(v,t,cur)=>`<option value="${v}"${v===cur?' selected':''}>${t}</option>`;
    dlg('Editar cadastro',`<div class="fg"><label class="f">Nome<input id="en" value="${esc(m.nome)}"></label>
      <label class="f">CPF<input id="ec" inputmode="numeric" value="${esc(cpfFmt(m.mat))}"${trava?' disabled':''}></label>
      <label class="f">E-mail<input type="email" id="ee" value="${esc(m.email)}"${trava?' disabled':''}></label>
      <label class="f">Perfil<select id="ep"${eu?' disabled':''}>${opt('socio','Sócio',m.papel)}${opt('professor','Professor',m.papel)}${opt('quadrista','Quadrista',m.papel)}${opt('admin','Administrador',m.papel)}</select></label>
      <label class="f">Situação<select id="es">${opt('1','Adimplente',m.adimp?'1':'0')}${opt('0','Inadimplente',m.adimp?'1':'0')}</select></label></div>
      ${trava?`<div class="msg info" style="margin:0">${esc(m.nome.split(' ')[0])} já criou a conta no site, por isso o <b>CPF</b> e o <b>e-mail</b> ficam travados (o e-mail é o login dele). Para trocar, fale com o desenvolvedor.</div>`:'<p class="sub" style="margin:0">A pessoa ainda não criou a conta: ela vai usar o CPF e o e-mail que ficarem aqui.</p>'}
      ${eu?'<p class="sub" style="margin:0">O seu próprio perfil não pode ser alterado por você.</p>':''}`,
      '<button class="btn pri" id="edOk">Salvar alterações</button>',()=>{if(!trava)cpfInput($('#ec'));
      $('#edOk').onclick=async()=>{const v=val($('#en').value,trava?m.mat:$('#ec').value,trava?m.email:$('#ee').value);if(v.erro)return err(v.erro);
        const up={nome:v.nome,adimplente:$('#es').value==='1'};if(!trava){up.cpf=v.cpf;up.email=v.email}if(!eu)up.perfil=$('#ep').value;
        $('#edOk').disabled=true;const {error}=await sb.from('socios').update(up).eq('id',m.id);$('#edOk').disabled=false;
        if(error)return err(msgErr(error));close();await load();toast('Cadastro de '+v.nome+' atualizado.')}})});
  ap.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{const m=M(b.dataset.rm);dlg('Excluir pré-cadastro',`<p style="margin:0">Excluir <b>${esc(m.nome)}</b> (CPF ${esc(cpfFmt(m.mat))})?${m.ativa?' A pessoa já criou a conta e perde o acesso.':''} Sócios com reservas registradas não podem ser excluídos: nesse caso, marque como inadimplente.</p>`,'<button class="btn dan" id="ok">Excluir</button>',()=>{$('#ok').onclick=async()=>{const {error}=await sb.from('socios').delete().eq('id',m.id);if(error)return err(msgErr(error));close();await load();toast('Pré-cadastro excluído.')}})});
}
let pre=null;
function prefillBlock(cid,slot){pre={cid,slot};admBlq()}
function admBlq(){
  const ap=$('#ap'),profs=S.members.filter(m=>m.papel==='professor');
  const tOpt=(sel)=>TIMES.map(t=>`<option ${t===sel?'selected':''}>${t}</option>`).join('');
  const p=pre||{};pre=null;const ed=p.edit||null;
  ap.innerHTML=`<div class="grid2"><div class="card" id="bcard" style="scroll-margin-top:110px${ed?';outline:2px solid var(--pri);outline-offset:2px':''}"><h3>${ed?'Editar '+{fixa:'horário fixo',aula:'aula fixa',evento:'evento',manut:'manutenção',clima:'fechamento por chuva'}[ed.tipo]:'Horário fixo, aula ou bloqueio'}</h3>${ed?'<p class="sub" style="margin:4px 0 0">Altere o que precisar e clique em <b>Salvar alterações</b>. Datas já liberadas continuam liberadas.</p>':''}<div class="fg" style="margin-top:10px">
  <label class="f">Tipo<select id="bt"><option value="fixa">Horário fixo de sócios</option><option value="aula">Aula fixa (professor)</option><option value="evento">Evento (torneio, festa…)</option><option value="manut">Manutenção</option><option value="clima">Condição climática</option></select></label>
  <label class="f" id="bpw">Professor<select id="bp">${profs.map(m=>`<option value="${m.id}">${esc(m.nome)}</option>`).join('')}<option value="__n">Outro (escrever o nome)</option></select></label>
  <label class="f" id="bpnw">Nome do professor<input id="bpn" maxlength="80" placeholder="Ex.: Prof. Marcos Lima"></label>
  <label class="f">Das<select id="bi">${tOpt(p.slot||'06:00')}</select></label><label class="f">Até<select id="bf">${tOpt(p.slot?hm(mins(p.slot)+DUR):'23:00')}</select></label></div>
  <p class="f" style="margin:12px 0 6px;font-size:14px;font-weight:600;color:var(--mut)">Quadras</p><div class="chips" id="bc">${S.courts.map(c=>`<label><input type="checkbox" value="${c.id}" ${p.cid===c.id?'checked':''}>${esc(c.nome)} <small>(${c.tipo.toLowerCase()})</small></label>`).join('')}</div>
  <p class="f" style="margin:12px 0 6px;font-size:14px;font-weight:600;color:var(--mut)">Quando</p><div class="seg" role="group" id="bw"><button data-w="d" aria-pressed="true">Data única</button><button data-w="r" aria-pressed="false">Toda semana</button></div>
  <div id="bwd" class="fg" style="margin-top:10px"><label class="f">Data<input type="date" id="bd" value="${day}"></label></div>
  <div id="bwr" hidden style="margin-top:10px"><div class="chips" id="bdw">${[1,2,3,4,5,6,0].map(d=>`<label><input type="checkbox" value="${d}">${DOW[d]}</label>`).join('')}</div><div class="fg" style="margin-top:10px"><label class="f">A partir de<input type="date" id="bde" value="${TODAY}"></label><label class="f">Até (opcional)<input type="date" id="bae"></label></div></div>
  <label class="f" style="margin-top:10px"><span id="bml">Motivo / observação</span><input id="bm" placeholder="Ex.: troca da rede, quadra encharcada"></label>
  <div class="err" id="be" hidden style="margin-top:10px"></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn pri" id="bsv">${ed?'Salvar alterações':'Salvar'}</button>${ed?'<button class="btn" id="bcx">Cancelar edição</button>':''}</div>
  <p class="sub" id="bhelp"></p></div>
  <div class="card"><h3>Chuva agora</h3><p class="sub">Fecha as quadras descobertas (1 e 2) a partir do próximo horário até o fim do dia. A Quadra 3, coberta, continua liberada. As reservas atingidas ficam <b>suspensas</b>: voltam a valer se a quadra reabrir (remova o bloqueio) e são canceladas sozinhas se a quadra continuar fechada na hora do jogo.</p>
  <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn pri" data-rain="${TODAY}">Fechar Q1 e Q2 — hoje</button><button class="btn" data-rain="${TOM}">Fechar Q1 e Q2 — amanhã (dia todo)</button></div></div></div>
  <h3 style="margin:18px 0 10px">Bloqueios cadastrados</h3>
  <div class="tw"><table class="t stack"><thead><tr><th>Tipo</th><th>Quadras</th><th>Quando</th><th>Horário</th><th>Descrição / professor / motivo</th><th></th></tr></thead><tbody>${S.blocks.slice().sort((a,b)=>({fixa:0,aula:1,evento:2,manut:3,clima:4}[a.tipo]-{fixa:0,aula:1,evento:2,manut:3,clima:4}[b.tipo])||((a.dows||[])[0]??9)-((b.dows||[])[0]??9)||mins(a.ini)-mins(b.ini)).map(b=>{const exF=(b.exc||[]).filter(d=>d>=TODAY).sort();return `<tr><td><span class="tag ${b.tipo==='fixa'?'ok':b.tipo==='aula'?'bad':b.tipo==='evento'?'evt':b.tipo==='clima'?'info':'mut'}">${b.tipo==='fixa'?'Horário fixo':b.tipo==='aula'?'Aula':b.tipo==='evento'?'Evento':b.tipo==='manut'?'Manutenção':'Clima'}</span></td><td>${b.courts.join(', ')}</td><td>${esc(whenTxt(b))}${exF.length?`<br><small>cancelado em ${exF.map(fmtD).join(', ')}</small>`:''}</td><td class="nw">${b.ini}–${b.fim}</td><td>${b.tipo==='fixa'||b.tipo==='evento'?`<b>${esc(b.motivo||'–')}</b>`:esc(b.tipo==='aula'?profTxt(b):b.motivo)}</td><td class="nw"><button class="btn sm" data-eb="${b.id}">Editar</button> <button class="btn sm dan" data-db="${b.id}">${b.tipo==='fixa'?'Encerrar':'Remover'}</button></td></tr>`}).join('')||'<tr><td colspan="6" class="empty">Nenhum bloqueio.</td></tr>'}</tbody></table></div>`;
  let w='d';
  const setW=v=>{w=v;$('#bw').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.w===v));$('#bwd').hidden=w!=='d';$('#bwr').hidden=w!=='r'};
  const HELP={fixa:'Horário fixo: vaga garantida toda semana, sem marcar no dia anterior. A descrição aparece na agenda (ex.: Quinto Set). Se as quadras têm horários diferentes, crie um horário fixo para cada quadra. Para cancelar uma data, clique no horário na agenda daquele dia.',
    aula:'Aula fixa: bloqueia as quadras nos dias e horários do professor. Para liberar uma data, clique na aula na agenda daquele dia.',
    evento:'Evento: bloqueia as quadras para torneios e eventos do clube. O nome do evento aparece na agenda. Reservas que caírem no evento são canceladas e os jogadores, avisados.',
    manut:'Reservas que caírem no bloqueio são canceladas e os jogadores, avisados.',clima:'Chuva: as reservas atingidas ficam suspensas, com o aviso para procurar a secretaria. Removendo o bloqueio, elas voltam a valer; se a quadra continuar fechada na hora do jogo, são canceladas automaticamente.'};
  const syncP=()=>{$('#bpnw').style.display=$('#bt').value==='aula'&&$('#bp').value==='__n'?'':'none'};$('#bp').onchange=syncP;
  const syncT=()=>{const t=$('#bt').value;$('#bpw').style.display=t==='aula'?'':'none';syncP();$('#bml').textContent=t==='fixa'?'Descrição (aparece na agenda)':t==='aula'?'Observação':t==='evento'?'Qual é o evento (aparece na agenda)':'Motivo';
    $('#bw').querySelector('[data-w="d"]').disabled=t==='fixa';if(t==='fixa'){setW('r');$('#bf').value=hm(mins($('#bi').value)+DUR)}
    $('#bm').placeholder=t==='fixa'?'Ex.: Quinto Set':t==='aula'?'Opcional. Ex.: turma infantil':t==='evento'?'Ex.: Torneio de Verão do LTC':'Ex.: troca da rede, quadra encharcada';$('#bhelp').textContent=HELP[t]};
  $('#bt').onchange=syncT;$('#bi').addEventListener('change',()=>{if($('#bt').value==='fixa')$('#bf').value=hm(mins($('#bi').value)+DUR)});
  $('#bw').onclick=e=>{const b=e.target.closest('[data-w]');if(!b||b.disabled)return;setW(b.dataset.w)};
  if(ed){$('#bt').value=ed.tipo;
    if(ed.tipo==='aula'){if(ed.prof&&profs.some(m=>m.id===ed.prof))$('#bp').value=ed.prof;else{$('#bp').value='__n';$('#bpn').value=ed.profNome||profTxt(ed)}}
    $('#bi').value=ed.ini;$('#bf').value=ed.fim;$('#bc').querySelectorAll('input').forEach(i=>i.checked=ed.courts.includes(i.value));
    $('#bm').value=ed.motivo||'';
    if(ed.date){$('#bd').value=ed.date;setW('d')}else{$('#bdw').querySelectorAll('input').forEach(i=>i.checked=(ed.dows||[]).includes(+i.value));$('#bde').value=ed.de||'';$('#bae').value=ed.ate||'';setW('r')}}
  syncT();if(ed)$('#bf').value=ed.fim;
  if(ed){$('#bcx').onclick=()=>admBlq();setTimeout(()=>$('#bcard')?.scrollIntoView({behavior:'smooth',block:'start'}),30)}
  $('#bsv').onclick=()=>{const be=$('#be'),fail=t=>{be.textContent=t;be.hidden=false};
    const courts=[...$('#bc').querySelectorAll('input:checked')].map(i=>i.value),ini=$('#bi').value,fim=$('#bf').value,tipo=$('#bt').value;
    if(!courts.length)return fail('Escolha ao menos uma quadra.');if(mins(fim)<=mins(ini))return fail('O horário final precisa ser depois do inicial.');
    if(tipo==='fixa'&&!$('#bm').value.trim())return fail('Escreva a descrição do horário fixo (ex.: Quinto Set).');
    if(tipo==='evento'&&!$('#bm').value.trim())return fail('Escreva qual é o evento (ex.: Torneio de Verão).');
    const pv=tipo==='aula'?$('#bp').value:'',pn=$('#bpn').value.trim();
    if(tipo==='aula'&&pv==='__n'&&!pn)return fail('Escreva o nome do professor.');
    if(tipo==='aula'&&!pv)return fail('Escolha o professor.');
    const b={id:'k'+Date.now(),tipo,prof:tipo==='aula'&&pv!=='__n'?pv:null,profNome:tipo==='aula'&&pv==='__n'?pn:'',courts,ini,fim,exc:[],motivo:$('#bm').value.trim()||(tipo==='aula'?'Aulas':'')};
    if(w==='d'){if(!$('#bd').value)return fail('Informe a data.');b.date=$('#bd').value;b.dows=null}
    else{b.dows=[...$('#bdw').querySelectorAll('input:checked')].map(i=>+i.value);if(!b.dows.length)return fail('Marque os dias da semana.');b.date=null;b.de=$('#bde').value||null;b.ate=$('#bae').value||null}
    if((tipo==='manut'||tipo==='clima')&&!b.motivo)return fail('Descreva o motivo do bloqueio.');
    if(tipo==='fixa'||tipo==='aula'){
      const offs=courts.map(C).filter(c=>{const sl=slotsOf(c);return !sl.includes(ini)||!sl.map(t=>hm(mins(t)+DUR)).includes(fim)});
      if(offs.length){const det=offs.map(c=>{const occ=slotsOf(c).filter(t=>mins(t)<mins(fim)&&mins(t)+DUR>mins(ini));
          return `<li><b>${esc(c.nome)}</b> — a grade dela é ${slotsOf(c).filter(t=>Math.abs(mins(t)-mins(ini))<=DUR).join(', ')}… Ficam ocupados: <b>${occ.map(t=>t+'–'+hm(mins(t)+DUR)).join(' e ')}</b>.</li>`}).join('');
        return dlg('Horário fora da grade',`<p style="margin:0">${ini}–${fim} não coincide com a grade de 1h30 de cada quadra. Na agenda, ${tipo==='fixa'?'o horário fixo':'a aula'} ocupa os horários inteiros que ele toca:</p><ul style="margin:0;padding-left:18px">${det}</ul><p class="sub" style="margin:0">Se der, ajuste para um horário da grade e libere mais horários para os sócios.</p>`,
          '<button class="btn" id="offadj">Voltar e ajustar</button><button class="btn pri" id="offok">Salvar assim mesmo</button>',()=>{$('#offadj').onclick=close;$('#offok').onclick=()=>{close();addBlock(b,ed&&ed.id)}})}
    }
    addBlock(b,ed&&ed.id);
  };
  ap.querySelectorAll('[data-rain]').forEach(x=>x.onclick=()=>{const d=x.dataset.rain;let ini='06:00';if(d===TODAY){const n=nowMin();ini=hm(Math.min(CLOSE-30,Math.ceil(Math.max(n,OPEN)/30)*30))}
    addBlock({id:'k'+Date.now(),tipo:'clima',prof:null,courts:['Q1','Q2'],ini,fim:'23:00',date:d,dows:null,exc:[],motivo:'Chuva — quadras descobertas fechadas'})});
  ap.querySelectorAll('[data-eb]').forEach(x=>x.onclick=()=>{const bl=S.blocks.find(k=>k.id===x.dataset.eb);if(!bl)return;pre={edit:bl};admBlq()});
  ap.querySelectorAll('[data-db]').forEach(x=>x.onclick=()=>{const bl=S.blocks.find(k=>k.id===x.dataset.db),fx=bl.tipo==='fixa';dlg(fx?'Encerrar horário fixo':'Remover',`<p style="margin:0">${fx?`Encerrar o horário fixo <b>${esc(bl.motivo||'')}</b> (${esc(whenTxt(bl))}, ${bl.courts.join(', ')}, ${bl.ini}–${bl.fim})? O horário volta a ficar livre para reservas.`:`Remover ${esc(blkLabel(bl))} (${esc(whenTxt(bl))}, ${bl.ini}–${bl.fim})?`}</p>`,`<button class="btn dan" id="okdb">${fx?'Encerrar':'Remover'}</button>`,()=>{$('#okdb').onclick=async()=>{const {error}=await sb.from('bloqueios').delete().eq('id',bl.id);if(error)return err(msgErr(error));close();await load();toast(fx?'Horário fixo encerrado.':'Bloqueio removido.')}})});
}
async function addBlock(b,editId){
  const p={tipo:b.tipo,professor_id:b.prof||'',professor_nome:b.profNome||'',socio_id:b.socio||'',quadras:b.courts,data:b.date||'',dias_semana:b.dows||null,vigencia_inicio:b.de||'',vigencia_fim:b.ate||'',hora_inicio:b.ini,hora_fim:b.fim,motivo:b.motivo||''};
  const send=async conf=>{const {data,error}=await (editId?sb.rpc('editar_bloqueio',{p_id:editId,p,p_confirmar:conf}):sb.rpc('criar_bloqueio',{p,p_confirmar:conf}));if(error){toast(msgErr(error));return null}return data};
  const done=async r=>{close();await load();if(editId)return toast('Alterações salvas'+(r.cancelados?` · ${r.cancelados} reserva(s) cancelada(s).`:r.suspensas?` · ${r.suspensas} reserva(s) suspensa(s) pela chuva.`:'.'));if(b.tipo==='clima')return toast('Quadras fechadas por chuva'+(r.suspensas?` · ${r.suspensas} reserva(s) suspensa(s).`:'.'));toast((b.tipo==='fixa'?'Horário fixo criado':b.tipo==='aula'?'Aula fixa criada':b.tipo==='evento'?'Evento criado':'Bloqueio criado')+(r.cancelados?` · ${r.cancelados} reserva(s) cancelada(s).`:'.'))};
  const r=await send(false);if(!r)return;
  if(!r.pendente)return done(r);
  const hit=r.conflitos||[];
  dlg('Reservas afetadas',`<p style="margin:0">${editId?'Com esta alteração, '+(b.tipo==='fixa'?'o horário fixo':b.tipo==='aula'?'a aula':b.tipo==='evento'?'o evento':'o bloqueio'):b.tipo==='fixa'?'Este horário fixo':b.tipo==='aula'?'Esta aula':b.tipo==='evento'?'Este evento':'Este bloqueio'} atinge ${hit.length} reserva(s) já confirmada(s), que serão canceladas:</p><ul style="margin:0;padding-left:18px">${hit.map(k=>`<li>${fmtD(k.data)} ${esc(k.hora)} · ${esc(k.quadra)} · ${esc(k.titular)}</li>`).join('')}</ul>`,`<button class="btn dan" id="ok">${editId?'Salvar alterações':'Salvar'} e cancelar essas reservas</button>`,()=>{$('#ok').onclick=async()=>{const r2=await send(true);if(r2)done(r2)}});
}
function admRes(){
  const ap=$('#ap'),list=S.bookings.filter(b=>b.status==='ativa'?b.date>=TODAY:(b.cxDia||b.date)>=TODAY&&b.date>=TODAY).sort((a,b)=>(a.date+a.slot+a.court).localeCompare(b.date+b.slot+b.court));
  ap.innerHTML=`<p class="sub" style="margin:0 0 10px">Reservas de hoje em diante. Jogo realizado sai da lista no dia seguinte; reserva cancelada sai no dia seguinte ao cancelamento.</p><div class="tw"><table class="t stack"><thead><tr><th>Dia</th><th>Horário</th><th>Quadra</th><th>Jogo</th><th>Jogadores</th><th>Situação</th><th></th></tr></thead><tbody>${list.map(b=>`<tr><td class="nw">${fmtD(b.date)}</td><td class="nw">${b.slot}–${hm(mins(b.slot)+DUR)}</td><td>${b.court}</td><td>${b.tipo}</td><td>${b.players.map(p=>esc(short(p))).join(', ')}${b.porAdm?'<br><small>marcado pela administração</small>':''}</td><td>${b.status==='ativa'?(started(b.date,b.slot)?'<span class="tag mut">Realizada</span>':rainOf(b)?'<span class="tag bad">Suspensa (chuva)</span>':'<span class="tag ok">Confirmada</span>'):`<span class="tag bad">Cancelada</span><br><small>${esc(b.motivo||'')}</small>`}</td><td>${b.status==='ativa'&&!started(b.date,b.slot)?`<button class="btn sm dan" data-cx="${b.id}">Cancelar</button>`:''}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">Nenhuma reserva de hoje em diante.</td></tr>'}</tbody></table></div>`;
  ap.querySelectorAll('[data-cx]').forEach(x=>x.onclick=()=>cancelDlg(S.bookings.find(b=>b.id===x.dataset.cx)));
}
function admReg(){
  const ap=$('#ap'),ini=[];for(let x=OPEN;x<=600;x+=30)ini.push(hm(x));
  ap.innerHTML=`<div class="grid2"><div class="card"><h3>Regras de marcação</h3><div class="fg" style="margin-top:10px"><label class="f">Abertura da agenda<select id="ra">${[6,7,8,9,10,12].map(h=>`<option value="${h}" ${h===S.rules.abre?'selected':''}>${pad(h)}:00</option>`).join('')}</select></label><label class="f">Reservas em aberto por sócio no mesmo dia<select id="rl">${[1,2,3].map(n=>`<option ${n===S.rules.limite?'selected':''}>${n}</option>`).join('')}</select></label><label class="f">Bloqueio aplicado pela administração<select id="rpe">${[3,7,14,30].map(n=>`<option value="${n}" ${n===S.rules.pena?'selected':''}>${n} dias</option>`).join('')}</select></label></div>
  <ul class="sub" style="padding-left:18px"><li>Funcionamento: 06:00 às 23:00. Partidas de 1h30.</li><li>Marcação para o mesmo dia e para o dia seguinte, após a abertura. Na sexta, abrem juntos sábado, domingo e segunda. Na véspera de feriado, abrem o feriado e os dias seguintes até o próximo dia útil (feriado na sexta: a quinta abre sex, sáb, dom e seg).</li><li>Sem reservas em sequência: com um jogo em aberto no dia, o sócio (titular ou parceiro) só marca outro horário depois que esse jogo terminar.</li><li>Horário sem reserva continua livre até acabar — pode ser reservado mesmo já em andamento.</li><li>Inadimplente não reserva e não aparece como parceiro.</li><li>Adversário e parceiros podem ser convidados (não sócios), com nome e sobrenome; o titular é sempre sócio. Convidado não conta no limite diário.</li><li>Só cria conta quem está no pré-cadastro.</li><li>A reserva é em nome de quem está logado (titular). A administração pode reservar em nome de qualquer sócio.</li><li>Cancelamento: pelo titular, pelo site, até ${antesTxt()} antes do jogo. Depois disso, só pela secretaria do clube (administração), até a hora do jogo.</li><li>Bloqueio: a administração pode bloquear um sócio pelo prazo acima (botão em Pré-cadastro) e desbloquear antes, se quiser.</li></ul></div>
  <div class="card"><h3>Grade das quadras</h3><p class="sub">Horário de referência de cada quadra. A grade se estende de 1h30 em 1h30 para antes (até 06:00) e para depois (até 23:00).</p><div class="fg" style="margin-top:10px">${S.courts.map(c=>`<label class="f">${esc(c.nome)} (${c.tipo.toLowerCase()})<select data-ini="${c.id}">${ini.map(t=>`<option ${t===c.ini?'selected':''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
  <p class="sub" id="gp"></p></div></div>
  <div class="card" style="margin-top:14px"><h3>Feriados</h3><p class="sub">Na véspera de um feriado, a agenda abre (às ${pad(S.rules.abre)}h) o feriado e os dias seguintes até o próximo dia útil. Feriado na sexta: a quinta abre sex, sáb, dom e seg. Na segunda: a sexta abre sáb, dom, seg e ter. Numa quarta: a terça abre qua e qui.</p>
  <div class="fg" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px"><label class="f" style="width:170px">Data<input type="date" id="fd" min="${TODAY}"></label><label class="f" style="flex:1;min-width:200px">Nome<input id="fn" maxlength="80" placeholder="Ex.: Confraternização Universal"></label><button class="btn pri" id="fadd">Adicionar feriado</button></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${[+TODAY.slice(0,4),+TODAY.slice(0,4)+1].filter(y=>feriadosClube(y).some(f=>f.date>=TODAY&&!isFer(f.date))).map(y=>`<button class="btn sm" data-fnac="${y}">Adicionar os feriados de ${y}</button>`).join('')}</div>
  <p class="sub" style="margin:8px 0 0">O botão inclui os feriados nacionais, o Carnaval (segunda e terça) e os de Porto Alegre e do RS (Navegantes, 2/2; Corpus Christi; Revolução Farroupilha, 20/9). Os que já estiverem na lista não são repetidos; algum que o clube não adote, é só remover.</p>
  ${(()=>{const fs=S.fer.filter(f=>f.date>=TODAY);return fs.length?`<div class="tw" style="margin-top:12px"><table class="t"><thead><tr><th>Data</th><th>Feriado</th><th>Abre em</th><th></th></tr></thead><tbody>${fs.map(f=>`<tr><td class="nw">${fmtD(f.date)}</td><td>${esc(f.nome)}</td><td class="nw">${fmtD(opener(f.date))} às ${pad(S.rules.abre)}h</td><td><button class="btn sm dan" data-fdel="${f.date}">Remover</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="sub" style="margin:12px 0 0">Nenhum feriado cadastrado de hoje em diante.</p>'})()}
  </div>`;
  const addFer=async rows=>{rows=rows.filter(f=>!isFer(f.data));if(!rows.length)return toast('Esses feriados já estão cadastrados.');const {error}=await sb.from('feriados').insert(rows);if(error)return toast(msgErr(error));await load();toast(rows.length===1?'Feriado adicionado.':rows.length+' feriados adicionados.')};
  $('#fadd').onclick=()=>{const d=$('#fd').value,n=$('#fn').value.trim();if(!d)return toast('Escolha a data do feriado.');if(d<TODAY)return toast('A data já passou.');if(!n)return toast('Escreva o nome do feriado.');addFer([{data:d,nome:n}])};
  ap.querySelectorAll('[data-fnac]').forEach(b=>b.onclick=()=>addFer(feriadosClube(+b.dataset.fnac).filter(f=>f.date>=TODAY).map(f=>({data:f.date,nome:f.nome}))));
  ap.querySelectorAll('[data-fdel]').forEach(b=>b.onclick=async()=>{const {error}=await sb.from('feriados').delete().eq('data',b.dataset.fdel);if(error)return toast(msgErr(error));await load();toast('Feriado removido.')});
  const prev=()=>{$('#gp').innerHTML=S.courts.map(c=>`<b>${c.id}:</b> ${slotsOf(c).join(' · ')}`).join('<br>')};prev();
  const setCfg=async(k,v,msg)=>{const {error}=await sb.from('configuracoes').update({[k]:v}).eq('id',1);if(error)return toast(msgErr(error));await load();toast(msg)};
  $('#ra').onchange=e=>setCfg('hora_liberacao',+e.target.value,'Abertura da agenda: '+pad(+e.target.value)+'h do dia anterior (sáb, dom e seg: sexta; feriados: véspera).');
  $('#rl').onchange=e=>setCfg('limite_dia',+e.target.value,'Limite atualizado.');
  $('#rpe').onchange=e=>setCfg('bloqueio_dias',+e.target.value,'Prazo do bloqueio atualizado.');
  ap.querySelectorAll('[data-ini]').forEach(s=>s.onchange=async()=>{const {error}=await sb.from('quadras').update({referencia:s.value}).eq('id',s.dataset.ini);if(error)return toast(msgErr(error));await load();toast('Grade atualizada. Reservas já feitas não são movidas.')});
}


/* ---------- PDF da agenda (gerador próprio, sem bibliotecas) ---------- */
const MESES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const _mc=document.createElement('canvas').getContext('2d');
function mkPdf(PW=297,PH=210){
  let ops;
  const K=72/25.4,pages=[[]],n=v=>(Math.round(v*100)/100).toString();
  const enc=s=>String(s).replace(/[–—]/g,'-').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/…/g,'...').replace(/[^\x20-\xff]/g,'?').replace(/[\\()]/g,'\\$&');
  ops=pages[0];
  const P={
    newPage(){ops=[];pages.push(ops)},
    col(r,g,b,stroke){ops.push(`${n(r/255)} ${n(g/255)} ${n(b/255)} ${stroke?'RG':'rg'}`)},
    lw(w){ops.push(`${n(w*K)} w`)},
    rect(x,y,w,h,m='F'){ops.push(`${n(x*K)} ${n((PH-y-h)*K)} ${n(w*K)} ${n(h*K)} re ${m==='F'?'f':m==='S'?'S':'B'}`)},
    line(x1,y1,x2,y2){ops.push(`${n(x1*K)} ${n((PH-y1)*K)} m ${n(x2*K)} ${n((PH-y2)*K)} l S`)},
    dash(on){ops.push(on?'[1 1.5] 0 d':'[] 0 d')},
    clip(x,y,w,h){ops.push(`q ${n(x*K)} ${n((PH-y-h)*K)} ${n(w*K)} ${n(h*K)} re W n`)},
    unclip(){ops.push('Q')},
    w(s,size,bold){_mc.font=`${bold?'bold ':''}100px Helvetica, Arial, 'Liberation Sans', sans-serif`;return _mc.measureText(String(s)).width/100*size/K},
    text(s,x,y,size=10,bold=false,align='left'){const w=P.w(s,size,bold);if(align==='center')x-=w/2;else if(align==='right')x-=w;ops.push(`BT /${bold?'F2':'F1'} ${n(size)} Tf ${n(x*K)} ${n((PH-y)*K)} Td (${enc(s)}) Tj ET`)},
    fit(s,maxW,size,bold){s=String(s);if(P.w(s,size,bold)<=maxW)return s;while(s.length>1&&P.w(s+'...',size,bold)>maxW)s=s.slice(0,-1);return s+'...'},
    wrap(s,maxW,size,bold){const out=[];let cur='';String(s).split(' ').forEach(wd=>{const t=cur?cur+' '+wd:wd;if(P.w(t,size,bold)<=maxW||!cur)cur=t;else{out.push(cur);cur=wd}});if(cur)out.push(cur);return out},
    img:null,
    image(x,y,w,h){if(P.img)ops.push(`q ${n(w*K)} 0 0 ${n(h*K)} ${n(x*K)} ${n((PH-y-h)*K)} cm /Im1 Do Q`)},
    build(){
      const objs=[],te=new TextEncoder(),np=pages.length,first=P.img?6:5;
      const res=`/Font << /F1 3 0 R /F2 4 0 R >>${P.img?' /XObject << /Im1 5 0 R >>':''}`;
      objs.push('<< /Type /Catalog /Pages 2 0 R >>',`<< /Type /Pages /Kids [${pages.map((_,i)=>(first+2*i)+' 0 R').join(' ')}] /Count ${np} >>`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      if(P.img)objs.push({head:`<< /Type /XObject /Subtype /Image /Width ${P.img.w} /Height ${P.img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${P.img.bytes.length} >>`,bytes:P.img.bytes});
      pages.forEach((pg,i)=>{const content=pg.join('\n');
        objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(PW*K)} ${n(PH*K)}] /Resources << ${res} >> /Contents ${first+2*i+1} 0 R >>`,
          {head:`<< /Length ${content.length} >>`,bytes:Uint8Array.from(content,c=>c.charCodeAt(0))})});
      const parts=[te.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')],off=[];let len=parts[0].length;
      const push=b=>{parts.push(b);len+=b.length};
      objs.forEach((o,i)=>{off.push(len);if(typeof o==='string')push(te.encode(`${i+1} 0 obj\n${o}\nendobj\n`));else{push(te.encode(`${i+1} 0 obj\n${o.head}\nstream\n`));push(o.bytes);push(te.encode('\nendstream\nendobj\n'))}});
      const xo=len;push(te.encode(`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`+off.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${xo}\n%%EOF`));
      return new Blob(parts,{type:'application/pdf'});
    }};
  return P;
}
const LOGO=new Image();LOGO.src='data:image/png;base64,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';
function logoJpeg(){
  try{const im=LOGO;if(!im.naturalWidth)return null;
    const sc=3,c=document.createElement('canvas');c.width=im.naturalWidth*sc;c.height=im.naturalHeight*sc;const x=c.getContext('2d');
    x.fillStyle='#1C3566';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);
    const b=atob(c.toDataURL('image/jpeg',0.92).split(',')[1]);return {w:c.width,h:c.height,bytes:Uint8Array.from(b,ch=>ch.charCodeAt(0))};
  }catch(e){return null}
}
function agendaPdf(dates){
  const P=mkPdf(297,210);P.img=logoJpeg();
  [].concat(dates).forEach((d,i)=>{if(i)P.newPage();agendaPage(P,d)});
  return P.build();
}
function agendaPage(P,date){
  const W=297,H=210,dd=parse(date),u=me();
  const NAVY=[28,53,102],BLUE=[46,84,154],RED=[207,44,41],INK=[31,38,51],MUT=[96,104,118],LINE=[205,212,224];
  const M=8,HB=19;
  // cabeçalho compacto
  P.col(...NAVY);P.rect(0,0,W,HB);
  P.col(255,255,255);P.rect(0,HB,W/3,1.2);P.col(...RED);P.rect(W/3,HB,W/3,1.2);P.col(...BLUE);P.rect(2*W/3,HB,W/3,1.2);
  const lh=15;if(P.img)P.image(M,2,lh*P.img.w/P.img.h,lh);
  const tx=M+(P.img?lh*P.img.w/P.img.h+4:0);
  P.col(255,255,255);P.text('LINDÓIA TÊNIS CLUBE',tx,7.5,8,true);
  P.text('Agenda das Quadras de Tênis',tx,14.5,14,true);
  P.col(205,215,235);P.text('Partidas de 1h30 · Quadras 1 e 2 descobertas · Quadra 3 coberta',tx+P.w('Agenda das Quadras de Tênis',14,true)+5,14.5,7.5);
  // caixa do dia — bem evidente
  const dow=DOWL[dd.getDay()].toUpperCase(),dt=`${pad(dd.getDate())} de ${MESES[dd.getMonth()]} de ${dd.getFullYear()}`;
  const bw=Math.max(P.w(dow,20,true),P.w(dt,11,true))+14,bx=W-M-bw;
  P.col(255,255,255);P.rect(bx,2,bw,15);P.col(...RED);P.rect(bx,2,2,15);
  P.col(...RED);P.text(dow,bx+bw/2+1,10.2,20,true,'center');
  P.col(...NAVY);P.text(dt,bx+bw/2+1,15.4,10.5,true,'center');
  // linha de informações
  const off=Math.round((dd-parse(TODAY))/864e5),wx=off>=0&&off<WX.length?WX[off]:null,now=nowD();
  P.col(...MUT);P.text(`Emitido em ${now.toLocaleDateString('pt-BR')} às ${pad(now.getHours())}:${pad(now.getMinutes())}${u?' por '+u.nome:''}`,M,25,7);
  if(date>TODAY){P.col(...RED);P.text('IMPRESSO ANTECIPADAMENTE: reservas feitas depois deste horário não aparecem. Confira no sistema.',W/2,25,7,true,'center')}
  if(wx){const mm=wx.reduce((s,r)=>s+r[5],0),pc=Math.max(...wx.map(r=>r[4]));P.col(...(pc>=60?RED:MUT));
    P.text(`Previsão Porto Alegre: mín. ${Math.min(...wx.map(r=>r[0]))}° · máx. ${Math.max(...wx.map(r=>r[0]))}° · chuva até ${pc}% · ${mm.toFixed(1).replace('.',',')} mm`,W-M,25,7,pc>=60,'right')}
  // grade
  const gy=28,hh=7.5,tw=12,cw=(W-2*M-tw)/3,gb=196,rh=(gb-gy-hh)/34;
  const Y=min=>gy+hh+(min-OPEN)/30*rh;
  S.courts.forEach((c,i)=>{const x=M+tw+i*cw;P.col(...NAVY);P.rect(x+0.6,gy,cw-1.2,hh-0.8);P.col(255,255,255);
    const t=c.nome.toUpperCase();P.text(t,x+cw/2-P.w(' · '+c.tipo,7)/2,gy+4.6,10,true,'center');P.col(200,212,235);P.text(' · '+c.tipo,x+cw/2+P.w(t,10,true)/2-P.w(' · '+c.tipo,7)/2,gy+4.6,7)});
  P.lw(0.15);P.col(...LINE,true);
  for(let t=OPEN;t<=CLOSE;t+=30){const y=Y(t);P.dash(t%60!==0);P.line(M+tw-1,y,W-M,y);P.dash(false);
    if(t<CLOSE){P.col(...(t%60?MUT:INK));P.text(hm(t),M+tw-2,y+2.2,t%60?6.2:7.2,t%60===0,'right')}}
  S.courts.forEach((c,i)=>{const x=M+tw+i*cw;P.col(...LINE,true);P.line(x,Y(OPEN),x,Y(CLOSE))});P.line(W-M,Y(OPEN),W-M,Y(CLOSE));
  const hatch=(x,y,w,h,rgb)=>{P.clip(x,y,w,h);P.col(...rgb,true);P.lw(0.25);for(let k=-h;k<w;k+=2.2)P.line(x+k,y+h,x+k+h,y);P.unclip()};
  const box=(x,y,w,h,kind,lines)=>{
    const fills={free:[255,255,255],booked:[226,234,248],fixa:[226,242,233],aula:[251,228,225],evento:[238,230,248],manut:[240,242,246],clima:[226,236,250],pre:[246,247,250]};
    P.col(...(fills[kind]||fills.free));P.col(...(kind==='free'?[150,165,195]:LINE),true);P.lw(kind==='free'?0.3:0.2);P.rect(x,y,w,h,'B');
    if(kind==='manut')hatch(x,y,w,h,[200,205,214]);if(kind==='clima')hatch(x,y,w,h,[160,190,232]);
    if(kind==='aula'){P.col(...RED);P.rect(x,y,1.1,h)}
    if(kind==='evento'){P.col(122,79,181);P.rect(x,y,1.1,h)}
    if(kind==='booked'){P.col(...BLUE);P.rect(x,y,1.1,h)}
    if(kind==='fixa'){P.col(30,122,79);P.rect(x,y,1.1,h)}
    let ty=y+3.1;lines.forEach(([s,sz,b,clr])=>{if(ty>y+h-0.6)return;P.col(...(clr||INK));P.text(P.fit(s,w-4,sz,b),x+2.2,ty,sz,b);ty+=sz*0.4+0.5});
  };
  const nm=p=>full(p).replace(' (convidado)',' (conv.)');
  S.courts.forEach((c,i)=>{
    const x=M+tw+i*cw+0.7,w=cw-1.4,z0=firstOf(c);
    if(z0>OPEN){const bl=blockAt(date,c.id,OPEN,z0);box(x,Y(OPEN)+0.3,w,Y(z0)-Y(OPEN)-0.6,bl?bl.tipo:'pre',[[`${z0-OPEN>30?'06:00 - '+hm(z0)+'  ':''}${bl?blkLabel(bl):'Sem marcação'}`,6.5,false,MUT]])}
    slotsOf(c).forEach(s=>{const a=mins(s),bl=blockAt(date,c.id,a,a+DUR),bk=bookingAt(date,c.id,s),y=Y(a)+0.3,h=Y(a+DUR)-Y(a)-0.6,L=[[`${s} - ${hm(a+DUR)}`,8,true]];
      let kind='free';
      if(bl){kind=bl.tipo;L[0][0]+='  '+blkLabel(bl);if(bl.tipo==='aula')L[0][3]=RED;if(bl.tipo==='evento')L[0][3]=[122,79,181];if(bl.tipo==='fixa')L[0][3]=[30,122,79];if(bl.tipo==='fixa'){if(bl.ini!==s||bl.fim!==hm(a+DUR))L.push([`Horário fixo ${bl.ini}-${bl.fim}`,7,false,MUT])}else if(bl.tipo!=='aula'&&bl.motivo)L.push([bl.motivo,7,false,MUT]);if(bl.tipo==='clima'&&bk&&S.me)L.push(['Suspensa: '+bk.players.map(short).join(' x '),7,true,RED])}
      else if(bk){kind='booked';
        if(!S.me)L.push(['Reservada',7.5,false,MUT]);
        else{L[0][0]+=' · '+bk.tipo;const ps=bk.players;
          const one=bk.tipo==='Duplas'?`${nm(ps[0])} / ${nm(ps[1])}  x  ${nm(ps[2])} / ${nm(ps[3])}`:`${nm(ps[0])}  x  ${nm(ps[1])}`;
          if(P.w(one,7.8)<=w-4)L.push([one,7.8]);
          else if(bk.tipo==='Duplas'){L.push([`${nm(ps[0])} / ${nm(ps[1])}`,7.5]);L.push([`x  ${nm(ps[2])} / ${nm(ps[3])}`,7.5])}
          else{L.push([nm(ps[0]),7.5]);L.push(['x  '+nm(ps[1]),7.5])}}}
      box(x,y,w,h,kind,L)});
  });
  // rodapé
  const fy=201;let lx=M;
  [['Livre',[255,255,255],'free'],['Reservada',[226,234,248]],['Horário fixo',[226,242,233]],['Aula',[251,228,225]],['Evento',[238,230,248]],['Manutenção',[240,242,246],'manut'],['Chuva / clima',[226,236,250],'clima']].forEach(([t,c,k])=>{
    P.col(...c);P.col(...(k==='free'?[150,165,195]:LINE),true);P.lw(0.2);P.rect(lx,fy-2.5,3.2,3.2,'B');if(k==='manut')hatch(lx,fy-2.5,3.2,3.2,[200,205,214]);if(k==='clima')hatch(lx,fy-2.5,3.2,3.2,[160,190,232]);
    P.col(...INK);P.text(t,lx+4.4,fy,7);lx+=P.w(t,7)+8});
  P.col(...MUT);P.text('Sujeita a alterações por clima, manutenção e eventos. Confira sempre no site.',lx+2,fy,6.8);
  P.text('Reserva de Quadras de Tênis · LTC',W-M,fy,6.8,true,'right');
}
let DL=true;
async function printPdf(btn,dates){
  dates=dates||[day];if(btn)btn.disabled=true;
  try{const blob=agendaPdf(dates),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=`Agenda Quadras de Tênis LTC ${dates[0]}${dates.length>1?' a '+dates[dates.length-1]:''}.pdf`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
    toast(dates.length>1?`PDF gerado: ${dates.length} dias (${fmtD(dates[0])} a ${fmtD(dates[dates.length-1])}), uma página por dia.`:'PDF da agenda de '+fmtD(dates[0])+' gerado.')}
  catch(e){toast('Não foi possível gerar o PDF agora.')}
  finally{if(btn)btn.disabled=false}
}
// Impressão antecipada (administração/secretaria): fim de semana ou feriados
function aheadDlg(){
  const t=parse(TODAY),sat=addD(TODAY,(6-t.getDay()+7)%7),sun=addD(sat,1);
  // próximo feriado (até 14 dias): os dias sem expediente que abrem juntos com ele
  const fz=[...Array(14)].map((_,i)=>addD(TODAY,i+1)).find(isFer),grp=fz?[...Array(14)].map((_,i)=>addD(TODAY,i+1)).filter(d=>opener(d)===opener(fz)&&!isWork(d)):[];
  dlg('Imprimir agenda antecipada',`<p style="margin:0">Gera um PDF com <b>uma página por dia</b>, para deixar com a portaria. Saem os horários fixos, as aulas, os bloqueios e as reservas já feitas até agora.</p>
  <div class="seg" role="group" id="ahw" style="margin-top:4px">${grp.length?`<button data-a="fer" aria-pressed="true">Feriado${grp.length>1?' e fim de semana':''} (${grp.length>1?fmtD(grp[0])+' a '+fmtD(grp[grp.length-1]):fmtD(grp[0])})</button>`:''}<button data-a="fds" aria-pressed="${!grp.length}">Sábado e domingo (${fmtD(sat)} e ${fmtD(sun)})</button><button data-a="per" aria-pressed="false">Outro período</button></div>
  <div class="fg" id="ahp" style="display:none"><label class="f">De<input type="date" id="ahd" value="${addD(TODAY,1)}"></label><label class="f">Até<input type="date" id="aha" value="${addD(TODAY,3)}"></label></div>
  <p class="msg warn" style="margin:0">As reservas de sábado, domingo e segunda abrem juntas na sexta às ${pad(S.rules.abre)}h; na véspera de feriado, abrem o feriado e os dias seguintes. O que for marcado depois da impressão <b>não aparece no papel</b>: a portaria deve conferir o site. Cada página sai com o aviso "impresso antecipadamente".</p>`,
  '<button class="btn pri" id="ahgo">Gerar PDF</button>',()=>{let m=grp.length?'fer':'fds';
    $('#ahw').onclick=e=>{const b=e.target.closest('[data-a]');if(!b)return;m=b.dataset.a;$('#ahw').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b));$('#ahp').style.display=m==='per'?'':'none'};
    $('#ahgo').onclick=()=>{let ds;if(m==='fer')ds=grp;else if(m==='fds')ds=[sat,sun];else{const a=$('#ahd').value,z=$('#aha').value;if(!a||!z||z<a)return err('Informe o período (a data final depois da inicial).');ds=[];for(let d=a;d<=z&&ds.length<14;d=addD(d,1))ds.push(d);if(addD(a,13)<z)return err('No máximo 14 dias por PDF.')}
      close();printPdf(null,ds)}});
}

/* ---------- rotas ---------- */
function render(){
  drawWho();drawWx();
  if(!S.ready){$('#view').innerHTML='<div class="card empty">Carregando a agenda…</div>';return}
  const r=(location.hash||'#agenda').slice(1);
  $('#nav').querySelectorAll('a').forEach(a=>{if(a.getAttribute('href')==='#'+r)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  if(r==='minhas')drawMine();else if(r==='admin')drawAdmin();else if(r==='duvidas')drawDuv();else drawAgenda();
}
window.addEventListener('hashchange',render);
$('#view').addEventListener('click',e=>{
  const d=e.target.closest('[data-day]');if(d){day=d.dataset.day;const o=Math.round((parse(day)-parse(TODAY))/864e5);if(o>=0&&o<WX.length){wxDay=o;drawWx()}drawAgenda();return}
  const pb=e.target.closest('#pdf');if(pb){if(isAdm())printPdf(pb);return}
  if(e.target.closest('#ahead')){aheadDlg();return}
  const s=e.target.closest('.s[data-c]');if(s)cellDlg(s.dataset.c,s.dataset.s);
});
$('#view').addEventListener('change',e=>{if(e.target.id==='pick'&&e.target.value){day=e.target.value;drawAgenda()}});
async function syncClock(){
  try{const ac=new AbortController(),to=setTimeout(()=>ac.abort(),4000);
    const t0=Date.now(),r=await fetch('/api/hora',{cache:'no-store',signal:ac.signal});clearTimeout(to);
    if(r.ok){const j=await r.json(),t1=Date.now();if(j&&typeof j.agora==='number'&&t1-t0<4000)SKEW=Math.round(j.agora+(t1-t0)/2-t1)}}catch(e){}
  const old=TODAY;refreshDates();if(day===old)day=TODAY;
}
async function init(){
  render();fetchWx();setInterval(fetchWx,60*60000);
  await syncClock();setInterval(syncClock,30*60000);
  if(sb){
    sb.auth.onAuthStateChange((ev)=>{if(ev==='PASSWORD_RECOVERY')setTimeout(newPassDlg,300);else if(ev==='SIGNED_OUT')load()});
    try{sb.channel('agenda').on('postgres_changes',{event:'*',schema:'public',table:'reservas'},loadSoon).on('postgres_changes',{event:'*',schema:'public',table:'bloqueios'},loadSoon).subscribe()}catch(e){}
  }
  await load();
  if(sb&&PUSH.ok()){try{await navigator.serviceWorker.register('/sw.js')}catch(e){}}
  await refreshPush();PUSH.sync();
  sb&&sb.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_IN')setTimeout(()=>{refreshPush();PUSH.sync()},800)});
  setInterval(()=>{if(!$('#dlg').innerHTML)load(true)},60000);
}
init();
}
