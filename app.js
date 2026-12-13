const KEY = 'caixa-da-cidade-v1';
const CATS = {
  'Entrada': ['Impostos','Comércio','Serviços','Multas','Doações','Outras receitas'],
  'Saída':   ['Salários','Infraestrutura','Saúde','Educação','Segurança','Manutenção','Outros gastos']
};
const $ = id => document.getElementById(id);
const brl = n => n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today = () => new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
const fmtDate = d => d.split('-').reverse().join('/');

let state = { city:'Minha Cidade', items:[] };
let editId = null;

/* ---------- salvamento (nuvem + reserva local) ---------- */
let base = null;            // coleção privada na nuvem (null = modo local)
let cloud = false;
const stamp = () => new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
function setStatus(t){ $('status').textContent = t; }
function saved(){ setStatus((cloud ? 'Salvo na nuvem às ' : 'Salvo neste navegador às ') + stamp()); }
function failed(){ setStatus('Não foi possível salvar. Tente de novo.'); toast('Erro ao salvar. Verifique a conexão.'); }

function loadLocal(){
  try{
    const raw = localStorage.getItem(KEY);
    if(raw){ const s = JSON.parse(raw); if(s && Array.isArray(s.items)) state = s; }
  }catch(e){}
}
function saveLocal(){
  try{ localStorage.setItem(KEY, JSON.stringify(state)); saved(); }catch(e){ failed(); }
}
function persist(write){            // write: função que grava na nuvem
  if(cloud){ write().then(saved).catch(failed); } else saveLocal();
}
function putItem(item){
  const i = state.items.findIndex(x => x.id === item.id);
  if(i >= 0) state.items[i] = item; else state.items.push(item);
  persist(() => base.doc('l'+item.id).set({kind:'item', ...item}));
}
function removeItem(id){
  state.items = state.items.filter(x => x.id !== id);
  persist(() => base.doc('l'+id).delete());
}
function saveCity(){
  clearTimeout(saveCity.h);
  saveCity.h = setTimeout(() => persist(() => base.doc('config').set({kind:'config', city:state.city})), 500);
}
async function putMany(list){
  list.forEach(item => {
    const i = state.items.findIndex(x => x.id === item.id);
    if(i >= 0) state.items[i] = item; else state.items.push(item);
  });
  if(!cloud){ saveLocal(); return; }
  try{ for(const item of list) await base.doc('l'+item.id).set({kind:'item', ...item}); saved(); }
  catch(e){ failed(); }
}
async function connectCloud(){
  if(!(window.claude && claude.use)) return false;
  const timeout = new Promise(r => setTimeout(() => r(null), 10000));
  const start = (async () => {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    if(!db || !user) return null;
    const uid = await user.id();
    return uid ? db.collection('data/users/' + uid) : null;
  })().catch(() => null);
  base = await Promise.race([start, timeout]);
  if(!base) return false;
  cloud = true;
  return new Promise(resolve => {
    let first = true;
    base.onSnapshot(snap => {
      const items = [];
      snap.docs.forEach(d => {
        const v = d.data() || {};
        if(d.id === 'config'){
          if(v.city){ state.city = v.city; if(document.activeElement !== $('city')) $('city').value = v.city; document.title = v.city + ' · Caixa'; }
        } else if(v.kind === 'item'){
          items.push({id:+v.id, date:String(v.date), type:v.type, cat:String(v.cat), desc:String(v.desc||''), value:+v.value||0});
        }
      });
      state.items = items;
      render();
      if(first){ first = false; setStatus(items.length ? 'Dados carregados da nuvem' : 'Nuvem conectada'); resolve(true); }
    }, () => { if(first){ first = false; cloud = false; resolve(false); } else failed(); });
  });
}
function download(name, text, type){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text],{type}));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function toast(msg){
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(()=>t.classList.remove('on'),2200);
}

/* ---------- cálculo ---------- */
function filtered(withType){
  const m = $('fMonth').value, ty = $('fType').value;
  return state.items.filter(i => (!m || i.date.startsWith(m)) && (!withType || !ty || i.type===ty));
}
const sum = (list,type) => list.filter(i=>i.type===type).reduce((a,i)=>a+i.value,0);

/* ---------- tela ---------- */
function renderBars(el, list, type){
  const totals = CATS[type].map(c => [c, list.filter(i=>i.type===type && i.cat===c).reduce((a,i)=>a+i.value,0)]);
  const max = Math.max(...totals.map(t=>t[1]),0);
  const used = totals.filter(t=>t[1]>0).sort((a,b)=>b[1]-a[1]);
  el.innerHTML = used.length ? used.map(([c,v]) =>
    `<div class="bar"><div class="t"><span>${esc(c)}</span><b>${brl(v)}</b></div>
     <div class="track"><i style="width:${max?v/max*100:0}%"></i></div></div>`).join('')
    : '<p class="none">Sem lançamentos neste período.</p>';
}
function render(){
  const all = filtered(false);
  const tin = sum(all,'Entrada'), tout = sum(all,'Saída'), profit = tin - tout;
  $('tin').textContent = brl(tin);
  $('tout').textContent = brl(tout);
  $('profit').textContent = brl(profit);
  const card = $('profitCard');
  card.classList.toggle('pos', profit>0); card.classList.toggle('neg', profit<0);
  $('margin').textContent = tin>0 ? `Margem de ${(profit/tin*100).toLocaleString('pt-BR',{maximumFractionDigits:1})}% sobre as entradas` : 'Sem entradas no período';
  $('flow').firstElementChild.style.width = (tin+tout>0 ? tin/(tin+tout)*100 : 0) + '%';
  renderBars($('barsOut'), all, 'Saída');
  renderBars($('barsIn'), all, 'Entrada');

  const list = filtered(true).sort((a,b)=> b.date.localeCompare(a.date) || b.id-a.id);
  $('rows').innerHTML = list.map(i => {
    const e = i.type==='Entrada';
    return `<tr>
      <td>${fmtDate(i.date)}</td>
      <td><span class="pill ${e?'e':'s'}">${i.type}</span></td>
      <td>${esc(i.cat)}</td>
      <td>${esc(i.desc||'')}</td>
      <td class="num v ${e?'e':'s'}">${e?'+':'−'} ${brl(i.value)}</td>
      <td class="num"><button class="ic" data-edit="${i.id}" aria-label="Editar">Editar</button><button class="ic" data-del="${i.id}" aria-label="Excluir">Excluir</button></td>
    </tr>`;}).join('');
  $('empty').hidden = state.items.length > 0;
}
function fillCats(){
  const type = document.querySelector('input[name=type]:checked').value;
  const cur = $('cat').value;
  $('cat').innerHTML = CATS[type].map(c=>`<option>${c}</option>`).join('');
  if(CATS[type].includes(cur)) $('cat').value = cur;
}
function resetForm(){
  editId = null;
  $('form').reset(); $('date').value = today();
  document.querySelector('input[name=type][value=Entrada]').checked = true;
  fillCats();
  $('formTitle').textContent = 'Novo lançamento';
  $('submitBtn').textContent = 'Adicionar';
  $('cancelEdit').hidden = true;
}

/* ---------- eventos ---------- */
document.querySelectorAll('input[name=type]').forEach(r => r.addEventListener('change', fillCats));
$('form').addEventListener('submit', ev => {
  ev.preventDefault();
  const value = Math.round(parseFloat($('value').value)*100)/100;
  if(!(value>=0) || !$('date').value){ toast('Preencha a data e um valor válido.'); return; }
  const item = {
    id: editId ?? Date.now(),
    date: $('date').value,
    type: document.querySelector('input[name=type]:checked').value,
    cat: $('cat').value,
    desc: $('desc').value.trim(),
    value
  };
  const isEdit = !!editId;
  putItem(item);
  toast(isEdit ? 'Lançamento atualizado' : 'Lançamento adicionado');
  resetForm(); render();
});
$('cancelEdit').addEventListener('click', resetForm);
$('rows').addEventListener('click', ev => {
  const ed = ev.target.closest('[data-edit]'), del = ev.target.closest('[data-del]');
  if(ed){
    const i = state.items.find(x => x.id === +ed.dataset.edit); if(!i) return;
    editId = i.id;
    document.querySelector(`input[name=type][value="${i.type}"]`).checked = true;
    fillCats();
    $('date').value = i.date; $('value').value = i.value; $('cat').value = i.cat; $('desc').value = i.desc || '';
    $('formTitle').textContent = 'Editar lançamento';
    $('submitBtn').textContent = 'Salvar alterações';
    $('cancelEdit').hidden = false;
    $('value').focus();
  }
  if(del && confirm('Excluir este lançamento?')){
    removeItem(+del.dataset.del);
    render(); toast('Lançamento excluído');
  }
});
$('city').addEventListener('input', () => { state.city = $('city').value; document.title = state.city + ' · Caixa'; saveCity(); });
['fMonth','fType'].forEach(id => $(id).addEventListener('input', render));
$('clearF').addEventListener('click', () => { $('fMonth').value=''; $('fType').value=''; render(); });

$('exportJson').addEventListener('click', () => {
  download(`caixa-${(state.city||'cidade').toLowerCase().replace(/\s+/g,'-')}-${today()}.json`, JSON.stringify(state,null,2), 'application/json');
  toast('Backup baixado');
});
$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', async ev => {
  const f = ev.target.files[0]; if(!f) return;
  try{
    const s = JSON.parse(await f.text());
    if(!s || !Array.isArray(s.items)) throw new Error();
    const list = s.items.map((i,k) => ({
      id:Math.floor(+i.id||Date.now()+k), date:String(i.date), type:i.type==='Saída'?'Saída':'Entrada',
      cat:String(i.cat), desc:String(i.desc||''), value:+i.value||0 }));
    await putMany(list); render(); toast('Backup carregado');
  }catch(e){ toast('Arquivo inválido. Use um backup salvo por este app.'); }
  ev.target.value = '';
});
$('exportCsv').addEventListener('click', () => {
  const q = s => '"' + String(s).replace(/"/g,'""') + '"';
  const rows = [['Data','Tipo','Categoria','Descrição','Valor']].concat(
    state.items.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(i => [fmtDate(i.date), i.type, i.cat, i.desc, String(i.value).replace('.',',')]));
  download('caixa-da-cidade.csv', '\ufeff' + rows.map(r=>r.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
});
$('demo').addEventListener('click', () => {
  const m = today().slice(0,8);
  const ex = [
    ['01','Entrada','Impostos','Arrecadação de impostos',50000],
    ['02','Entrada','Comércio','Taxas de lojas',12000],
    ['03','Saída','Salários','Folha de pagamento',30000],
    ['04','Saída','Infraestrutura','Obras de ruas',8000],
    ['05','Saída','Saúde','Hospital',6000],
    ['06','Saída','Segurança','Polícia',5000],
    ['07','Entrada','Serviços','Serviços públicos',9000]
  ];
  putMany(ex.map((e,k) => ({id:Date.now()+k, date:m+e[0], type:e[1], cat:e[2], desc:e[3], value:e[4]}))).then(render);
  render();
});

/* ---------- início ---------- */
resetForm(); render();
setStatus('Conectando…');
connectCloud().then(ok => {
  if(ok) return;
  cloud = false;
  loadLocal();
  $('city').value = state.city; document.title = state.city + ' · Caixa';
  render();
  setStatus('Modo local: dados salvos só neste navegador');
});