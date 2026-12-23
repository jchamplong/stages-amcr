'use strict';
const admin = document.querySelector('#admin');
const adminList = document.querySelector('#admin-list');
const adminForm = document.querySelector('#admin-form');
const saveMessage = document.createElement('p');
saveMessage.setAttribute('role','status');
saveMessage.setAttribute('aria-atomic','true');
adminForm.after(saveMessage);
let saving = false;
const companyFields = {
  status:'Statut de la fiche',registry_status:'Situation au registre',registry_checked_on:'Date de vérification',registry_source:'Lien vers le registre',siret:'SIRET',registry_ape:'Code APE au registre',registry_id:'Identifiant étranger',name:'Nom',area:'Département ou canton',city:'Commune',cp:'Code postal',address:'Adresse',
  family:'Famille d’activité',activity:'Activité détaillée',precision:'Précision',stage_missions:'Missions de stage proposées',stage_period:'Période d’accueil',stage_duration:'Accueil de huit semaines',stage_checked_on:'Date de vérification des informations de stage',
  lon:'Longitude',lat:'Latitude',contact:'Contacts (séparés par des points-virgules)',phone:'Téléphones (séparés par des points-virgules)',email:'Courriels (séparés par des points-virgules)',site:'Site',source:'Source',be:'Bureau d’études',work:'Atelier / pose'
};
const offerFields = {title:'Titre',place:'Lieu',description:'Description',kind:'Type',link:'Lien',reviewed_on:'Dernière vérification',expires_on:'Expiration'};
const selections = {
  stage_duration:['À confirmer','Possible','Impossible'],
  family:['Charpente / structures','Métallerie / serrurerie','Bureau d’études structures','Activité connexe / à préciser'],
  status:['À confirmer','Retenu','Écarté'],registry_status:['Non confirmé','Actif','Fermé'],kind:['stage','spontaneous'],
  precision:['Adresse géocodée','Commune · approximatif','À localiser']
};
let adminRows=[], adminTable='establishments', editing=null;
function missingValidation(data){
  return [
    [data.registry_status!=='Actif','statut actif au registre'],
    [!data.registry_checked_on,'date de vérification'],
    [!/^https:\/\//.test(data.registry_source||''),'lien HTTPS vers le registre'],
    [!/^\d{14}$/.test(data.siret||'')&&!String(data.registry_id||'').trim(),'SIRET ou identifiant étranger']
  ].filter(([missing])=>missing).map(([,label])=>label);
}
function matchesContactFilter(data, filter){
  const hasValue=key=>contactValues(data[key]).some(value=>value.trim());
  if(filter==='none')return !['phone','email','site'].some(hasValue);
  return !filter||!hasValue(filter);
}
const adminFilters=document.createElement('fieldset');
adminFilters.innerHTML='<legend>Filtres de validation</legend>';
const validationFilters={};
for(const [key,label] of Object.entries({
  status:'Statut', completeness:'Informations de validation', area:'Département ou canton', family:'Type d’activité', contacts:'Coordonnées'
})){
  const wrapper=document.createElement('label');
  wrapper.textContent=label;
  const select=document.createElement('select');
  select.onchange=adminOptions;
  validationFilters[key]=select;
  wrapper.append(select);
  adminFilters.append(wrapper);
}
const adminCount=document.createElement('p');
adminCount.setAttribute('role','status');
adminList.parentElement.before(adminFilters,adminCount);
function refreshFilterOptions(){
  adminFilters.hidden=adminTable!=='establishments';
  if(adminFilters.hidden)return;
  const options={
    status:selections.status.map(value=>[value,value]),
    contacts:[['none','Sans téléphone, courriel ni site'],['phone','Sans téléphone'],['email','Sans courriel'],['site','Sans site web']],
    completeness:[['complete','Informations complètes'],['incomplete','Informations manquantes']],
  };
  for(const key of ['area','family']){
    options[key]=[...new Set(adminRows.map(row=>row.data?.[key]).filter(Boolean))]
      .sort((a,b)=>a.localeCompare(b,'fr',{numeric:true})).map(value=>[value,value]);
  }
  for(const [key,select] of Object.entries(validationFilters)){
    const previous=select.value;
    select.replaceChildren(new Option('Tous',''),...options[key].map(([value,label])=>new Option(label,value)));
    if(options[key].some(([value])=>value===previous))select.value=previous;
  }
}
function adminOptions(){
  const q=document.querySelector('#admin-query').value;
  const selected=adminList.value;
  const rows=adminRows.filter(row=>{
    if(!matchesSearch(q,row.data?.name||row.title,row.data?.city,row.data?.cp))return false;
    if(adminTable!=='establishments')return true;
    const data=row.data;
    const {status,completeness,area,family,contacts}=validationFilters;
    return (!status.value||data.status===status.value)
      &&(!area.value||data.area===area.value)
      &&(!family.value||data.family===family.value)
      &&matchesContactFilter(data,contacts.value)
      &&(!completeness.value||(missingValidation(data).length?'incomplete':'complete')===completeness.value);
  }).sort((a,b)=>(a.data?.name||a.title).localeCompare(b.data?.name||b.title,'fr'));
  adminList.replaceChildren(...rows.map(row=>new Option(row.data
    ? row.data.name+' · '+row.data.status+' · '+(missingValidation(row.data).length?'À compléter':'Infos complètes')
    : row.title,String(row.id))));
  adminList.value=selected;
  if(editing&&!adminList.value&&!rows.some(row=>row.id===editing.id)){
    editing=null;
    adminForm.replaceChildren();
  }
  adminCount.textContent=rows.length+' résultat'+(rows.length===1?'':'s')+' sur '+adminRows.length;
}
async function reloadAdmin(){
  adminTable=document.querySelector('#admin-table').value;
  document.querySelector('#admin-message').textContent='Chargement…';
  adminRows=await fetchRows(adminTable,adminTable==='establishments'?'id,data,published':'*',true);
  refreshFilterOptions();
  adminOptions();
  adminForm.dispatchEvent(new Event('amcr-company-import'));
  document.querySelector('#admin-message').textContent=adminRows.length+' fiches.';
}
function registryLookup(form, updateStatus){
  const field=key=>form.elements.namedItem(key);
  const panel=document.createElement('fieldset');
  panel.innerHTML='<legend>Rechercher l’entreprise</legend><label>Nom, SIREN, SIRET ou lien officiel <input type="search"></label><label>Code postal (facultatif) <input type="search" inputmode="numeric" maxlength="5"></label><button type="button">Chercher dans l’Annuaire des entreprises</button> <a target="_blank" rel="noopener noreferrer">Rechercher sur le Web ↗</a><p role="status"></p><div></div>';
  const [query,postcode]=panel.querySelectorAll('input');
  const search=panel.querySelector('button');
  const web=panel.querySelector('a');
  const message=panel.querySelector('p');
  const results=panel.querySelector('div');
  query.value=field('siret').value||field('name').value;
  postcode.value=field('cp').value;
  const refreshWeb=()=>{
    web.href='https://www.google.com/search?'+new URLSearchParams({q:[field('name').value||query.value,field('cp').value,field('city').value].filter(Boolean).join(' ')});
  };
  panel.addEventListener('input',refreshWeb);
  web.addEventListener('focus',refreshWeb);
  web.addEventListener('click',refreshWeb);
  refreshWeb();
  search.onclick=async()=>{
    let terms=query.value.trim();
    if(/^https?:\/\//i.test(terms)){
      let url;
      try{url=new URL(terms);}catch{}
      terms=url?.hostname==='annuaire-entreprises.data.gouv.fr' ? url.pathname.match(/(?:^|[-/])(\d{14}|\d{9})\/?$/)?.[1]||'' : '';
    }
    const compact=terms.replace(/\s/g,'');
    if(/^\d{9}(\d{5})?$/.test(compact))terms=compact;
    if(!/^\d{9}(\d{5})?$/.test(terms))terms=terms.replace(/\./g,'').replace(/[\p{P}\p{S}]+/gu,' ').trim();
    if(terms.length<2){message.textContent='Saisis un nom, un identifiant ou un lien de l’Annuaire des entreprises.';return;}
    search.disabled=true;
    results.replaceChildren();
    message.textContent='Recherche en cours…';
    const params=new URLSearchParams({q:terms,per_page:'10'});
    if(!/^\d{9}(\d{5})?$/.test(terms)&&/^\d{5}$/.test(postcode.value.trim()))params.set('code_postal',postcode.value.trim());
    try{
      const response=await fetch('https://recherche-entreprises.api.gouv.fr/search?'+params,{signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw new Error('Recherche indisponible');
      const payload=await response.json();
      const candidates=new Map();
      for(const company of payload.results){
        for(const site of [...(company.matching_etablissements||[]),company.siege]){
          if(!/^\d{14}$/.test(site?.siret)||candidates.has(site.siret))continue;
          if(terms.length===14&&/^\d+$/.test(terms)&&site.siret!==terms)continue;
          if(params.has('code_postal')&&site.code_postal!==params.get('code_postal'))continue;
          candidates.set(site.siret,{company,site});
        }
      }
      message.textContent=candidates.size
        ? candidates.size+' établissement(s) affiché(s). Compare les adresses avant de choisir.'
        : 'Aucun établissement trouvé. Essaie un nom plus court, retire le code postal ou saisis le SIRET.';
      for(const {company,site} of candidates.values()){
        const state=site.etat_administratif==='A'?'Actif':site.etat_administratif==='F'?'Fermé':'Non confirmé';
        const name=company.nom_complet||company.nom_raison_sociale||field('name').value;
        const row=document.createElement('p');
        row.textContent=[name,site.adresse||[site.code_postal,site.libelle_commune].filter(Boolean).join(' '),'SIRET '+site.siret,state,site.activite_principale&&'APE '+site.activite_principale].filter(Boolean).join(' · ')+' ';
        const choose=document.createElement('button');
        choose.type='button';
        choose.textContent='Utiliser cet établissement';
        choose.onclick=()=>{
          if(saving||!panel.isConnected)return;
          const cp=site.code_postal;
          const city=site.libelle_commune;
          const address=site.geo_adresse||site.adresse;
          const previousAddress=normalize(field('address').value).trim();
          const changedAddress=address&&(!previousAddress||!normalize(address).includes(previousAddress));
          const changedLocation=changedAddress||(cp&&cp!==field('cp').value)||(city&&normalize(city)!==normalize(field('city').value));
          if(changedLocation){
            const lat=site.latitude;
            const lon=site.longitude;
            const hasPosition=lat!=null&&lon!=null&&String(lat).trim()!==''&&String(lon).trim()!==''&&Number.isFinite(Number(lat))&&Number.isFinite(Number(lon));
            field('lat').value=hasPosition?lat:'';
            field('lon').value=hasPosition?lon:'';
            field('precision').value=hasPosition?'Commune · approximatif':'À localiser';
          }
          const department=site.departement;
          const area=department&&(adminRows.find(row=>row.data?.area?.startsWith(department+' · '))?.data.area||department);
          const imported={name,siret:site.siret,registry_status:state,registry_source:'https://annuaire-entreprises.data.gouv.fr/etablissement/'+site.siret,
            registry_checked_on:new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Paris'}),cp,city,address,area,registry_ape:site.activite_principale||company.activite_principale};
          for(const [key,value] of Object.entries(imported))if(value)field(key).value=value;
          if(state!=='Actif'&&field('status').value==='Retenu')field('status').value='À confirmer';
          updateStatus();
          form.dispatchEvent(new Event('amcr-company-import'));
          refreshWeb();
          results.replaceChildren();
          message.textContent='Établissement repris dans la fiche. Vérifie l’activité AMCR et enregistre la fiche.'+
            (changedLocation?' L’adresse a changé. Vérifie sa position sur la carte.':'');
        };
        row.append(choose);
        results.append(row);
      }
    }catch{
      message.textContent='L’Annuaire des entreprises est indisponible. Réessaie ou utilise la recherche Web.';
    }finally{search.disabled=false;}
  };
  query.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();search.click();}});
  postcode.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();search.click();}});
  form.prepend(panel);
}
function findDuplicateCompanies(rows, fields){
  const key=value=>normalize(value).replace(/ /g,'');
  const identifier=value=>String(value??'').replace(/[\s.-]/g,'');
  const name=key(fields.name);
  const city=key(fields.city);
  const postcode=key(fields.cp);
  const siret=identifier(fields.siret);
  return rows.flatMap(row=>{
    const data=row.data;
    const sameSiret=/^\d{14}$/.test(siret)&&identifier(data.siret)===siret;
    const sameName=name.length>=2&&key(data.name)===name;
    if(!sameSiret&&!sameName)return [];
    const samePlace=(postcode&&postcode===key(data.cp))||(city&&city===key(data.city));
    return [{row,rank:sameSiret?0:samePlace?1:2}];
  }).sort((a,b)=>a.rank-b.rank);
}
function showDuplicateCheck(form){
  const panel=document.createElement('section');
  panel.className='panel';
  const notice=document.createElement('p');
  notice.setAttribute('role','status');
  const matches=document.createElement('ul');
  panel.append(notice,matches);
  form.elements.namedItem('name').parentElement.after(panel);
  const refresh=()=>{
    if(!panel.isConnected)return;
    const fields=Object.fromEntries(new FormData(form));
    const duplicates=findDuplicateCompanies(adminRows,fields);
    matches.replaceChildren();
    notice.textContent=duplicates.length
      ? 'Doublons possibles dans l’annuaire ('+duplicates.length+'). Vérifie le SIRET et l’adresse.'
      : 'Aucune fiche avec le même nom ou SIRET dans la liste chargée.';
    panel.hidden=!String(fields.name||fields.siret||'').trim();
    for(const {row,rank} of duplicates){
      const {data}=row;
      const item=document.createElement('li');
      const open=document.createElement('button');
      open.type='button';
      open.textContent='Ouvrir la fiche existante';
      open.onclick=()=>{
        if(saving||!window.confirm('Ouvrir la fiche existante et quitter cette saisie ?'))return;
        adminList.value=String(row.id);
        openEditor(row);
        form.elements.namedItem('name').focus();
      };
      item.append([rank===0?'Même SIRET':rank===1?'Même nom et même secteur géographique':'Même nom',data.name,data.city,data.cp,data.siret,data.status].filter(Boolean).join(' · ')+' ',open);
      matches.append(item);
    }
  };
  form.addEventListener('input',refresh,{signal:editorListeners.signal});
  form.addEventListener('amcr-company-import',refresh,{signal:editorListeners.signal});
  refresh();
}
let editorListeners;
const companySections={
  'Identification et adresse':'name area city cp address',
  'Vérification et publication':'siret registry_id registry_status registry_checked_on registry_source registry_ape status published',
  'Coordonnées et sources':'contact phone email site source',
  'Activité et accueil en stage':'family activity be work stage_missions stage_period stage_duration stage_checked_on',
  'Position sur la carte':'precision lat lon'
};
const importContactsFields={site:'Site',phone:'Téléphone',email:'Courriel',address:'Adresse',cp:'Code postal',city:'Commune'};
function parseContacts(raw,siret){
  const data=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,''));
  if(data?.siret&&siret&&String(data.siret).replace(/\s/g,'')!==siret.replace(/\s/g,''))throw new Error('Le SIRET ne correspond pas à la fiche.');
  const https=value=>{try{return typeof value==='string'&&new URL(value).protocol==='https:';}catch{return false;}};
  return Object.entries(importContactsFields).flatMap(([key,label])=>{
    const value=data?.[key]?.valeur;
    const source=data?.[key]?.source;
    if(typeof value!=='string'||!value.trim()||!https(source)||(key==='site'&&!https(value)))return [];
    if(key==='cp'&&!/^\d{4,5}$/.test(value.trim()))return [];
    return [{key,label,value:value.trim(),source}];
  });
}
function contactImport(form){
  const panel=document.createElement('details');
  panel.style.gridColumn='1 / -1';
  panel.innerHTML='<summary>Importer la réponse de ChatGPT</summary><label>Colle ici le bloc JSON complet <textarea rows="4" spellcheck="false"></textarea></label><button type="button">Prévisualiser</button><p role="status"></p><div></div>';
  const input=panel.querySelector('textarea'), message=panel.querySelector('p'), preview=panel.querySelector('div');
  const field=key=>form.elements.namedItem(key);
  input.oninput=()=>{preview.replaceChildren();message.textContent='';};
  panel.querySelector('button').onclick=()=>{
    preview.replaceChildren();
    let entries;
    try{entries=parseContacts(input.value,field('siret').value);}
    catch(error){message.textContent=error instanceof SyntaxError?'Colle le bloc JSON complet.':error.message;return;}
    message.textContent=entries.length?'Vérifie les sources et coche les valeurs à reprendre.':'Aucune donnée avec une source HTTPS utilisable.';
    if(!entries.length)return;
    for(const entry of entries){
      const current=field(entry.key).value;
      const row=document.createElement('p'), label=document.createElement('label');
      const box=document.createElement('input'), link=document.createElement('a');
      box.type='checkbox';box.checked=!current.trim();
      entry.box=box;
      link.href=entry.source;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Voir la source ↗';
      label.append(box,' '+entry.label+' · '+entry.value+(current?' (actuel : '+current+')':''));
      row.append(label,' ',link);preview.append(row);
    }
    const apply=document.createElement('button');
    apply.type='button';apply.textContent='Intégrer les champs cochés';
    apply.onclick=()=>{
      if(saving||!panel.isConnected)return;
      const chosen=entries.filter(entry=>entry.box.checked&&field(entry.key).value!==entry.value);
      if(!chosen.length){message.textContent='Coche une valeur différente de la fiche.';return;}
      const moved=chosen.some(entry=>['address','cp','city'].includes(entry.key)&&normalize(field(entry.key).value)!==normalize(entry.value));
      for(const entry of chosen)field(entry.key).value=entry.value;
      if(moved){field('lat').value='';field('lon').value='';field('precision').value='À localiser';}
      if(!field('source').value.trim())field('source').value=chosen[0].source;
      form.dispatchEvent(new Event('amcr-company-import'));
      preview.replaceChildren();input.value='';
      message.textContent=chosen.length+' champ(s) repris. Enregistre la fiche.'+(moved?' Vérifie le département et la position sur la carte.':'');
    };
    preview.append(apply);
  };
  return panel;
}
function openEditor(row){
  editorListeners?.abort();
  editorListeners=new AbortController();
  saveMessage.textContent='';
  editing=row;
  const isCompany=adminTable==='establishments';
  const values=row?.data||row||{};
  const fields={...(isCompany?companyFields:offerFields),published:'Inclure dans la prochaine publication étudiante'};
  adminForm.replaceChildren();
  const sections=isCompany?Object.entries(companySections):[['',Object.keys(fields).join(' ')]];
  for(const [heading,keys] of sections){
    const group=heading?document.createElement('fieldset'):adminForm;
    if(heading){
      group.className='company-editor-group';
      const legend=document.createElement('legend');
      legend.textContent=heading;
      group.append(legend);
      adminForm.append(group);
    }
    for(const key of keys.split(' ')){
      const name=fields[key];
      const label=document.createElement('label');
      label.textContent=name;
      const field=document.createElement(selections[key]?'select':'input');
      field.name=key;
      if(selections[key]){
        for(const value of selections[key])field.add(new Option(value,value));
        field.value=values[key]||selections[key][0];
      }else if(['be','work','published'].includes(key)){
        field.type='checkbox';field.checked=Boolean(key==='published'?row?.published:values[key]);
      }else{
        field.value=values[key]??'';
        if(['reviewed_on','expires_on','registry_checked_on','stage_checked_on'].includes(key)) field.type='date';
        if(['name','title'].includes(key))field.required=true;
      }
      if(key==='area'){
        const suggestions=document.createElement('datalist');
        suggestions.id='company-area-options';
        const areas=[...new Set(adminRows.map(row=>row.data?.area).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr',{numeric:true}));
        suggestions.replaceChildren(...areas.map(area=>new Option(area,area)));
        field.setAttribute('list',suggestions.id);
        group.append(suggestions);
      }
      label.append(field);
      group.append(label);
    }
  }
  if(isCompany){
    const status=adminForm.elements.namedItem('status');
    const publication=adminForm.elements.namedItem('published');
    const note=document.createElement('p');
    note.className='meta';
    status.parentElement.after(note);
    let previousStatus=status.value;
    function updateStatus(){
      const retained=status.value==='Retenu';
      if(!retained)publication.checked=false;
      else if(previousStatus!=='Retenu')publication.checked=true;
      previousStatus=status.value;
      publication.disabled=!retained;
      const missing=missingValidation(Object.fromEntries(new FormData(adminForm)));
      note.textContent=missing.length?'Informations manquantes : '+missing.join(', ')+'.':retained?'Confirmez l’activité AMCR et renseignez le registre avant d’enregistrer.':'La fiche sera retirée de la vue des étudiants.';
    }
    status.addEventListener('change',updateStatus);
    for(const key of ['registry_status','registry_checked_on','registry_source','siret','registry_id']){
      adminForm.elements.namedItem(key).addEventListener('input',updateStatus);
    }
    updateStatus();
    registryLookup(adminForm,updateStatus);
    if(!row)showDuplicateCheck(adminForm);
    const contactHelp=document.createElement('a');
    contactHelp.target='_blank';
    contactHelp.rel='noopener noreferrer';
    contactHelp.textContent='Rechercher les coordonnées avec ChatGPT ↗';
    const updateContactSearch=()=>{
      const value=key=>adminForm.elements.namedItem(key).value.trim();
      const company=[value('name'),value('cp'),value('city'),value('siret')&&'SIRET '+value('siret')].filter(Boolean).join(' · ');
      contactHelp.hidden=!value('name');
      const format=Object.fromEntries(Object.keys(importContactsFields).map(key=>[key,{valeur:null,source:null}]));
      const prompt='Recherche les coordonnées professionnelles publiques et l’adresse du bon établissement : '+company+
        '. Réponds uniquement par un bloc JSON conforme à ce modèle : '+JSON.stringify({siret:null,...format})+
        '. Chaque valeur est du texte et chaque source est l’URL HTTPS qui la confirme. Utilise null pour les informations manquantes ou incertaines. Pour address, donne uniquement le numéro et la voie.';
      contactHelp.href='https://chatgpt.com/?'+new URLSearchParams({q:prompt});
    };
    adminForm.elements.namedItem('contact').parentElement.before(contactHelp,contactImport(adminForm));
    adminForm.addEventListener('input',updateContactSearch,{signal:editorListeners.signal});
    adminForm.addEventListener('amcr-company-import',updateContactSearch,{signal:editorListeners.signal});
    updateContactSearch();
  }
  const button=document.createElement('button');button.type='submit';button.textContent='Enregistrer';adminForm.append(button);
}
function reportAdmin(error){document.querySelector('#admin-message').textContent=error.message;}
adminList.onchange=()=>openEditor(adminRows.find(row=>String(row.id)===adminList.value));
document.querySelector('#admin-query').oninput=adminOptions;
document.querySelector('#admin-new').onclick=()=>openEditor(null);
document.querySelector('#admin-table').onchange=()=>{editing=null;adminForm.replaceChildren();reloadAdmin().catch(reportAdmin);};
admin.ontoggle=()=>{if(admin.open)reloadAdmin().catch(reportAdmin);};
adminForm.onsubmit=async event=>{
  event.preventDefault();
  if(saving)return;
  saving=true;
  const button=adminForm.querySelector('button[type="submit"]');
  const controls=[button,adminList,document.querySelector('#admin-new'),document.querySelector('#admin-table')];
  controls.forEach(control=>control.disabled=true);
  saveMessage.textContent='Enregistrement en cours…';
  let confirmed=false;
  try {
    const values=Object.fromEntries(new FormData(adminForm));
    const published=values.published==='on';delete values.published;
    let payload;
    if(adminTable==='establishments'){
      for(const key of ['lon','lat']){
        const value=values[key].trim().replace(',','.');
        values[key]=value===''?null:Number(value);
        if(values[key]!==null&&(!Number.isFinite(values[key])||Math.abs(values[key])>(key==='lon'?180:90))) throw new Error('Coordonnées GPS invalides.');
      }
      if((values.lon===null)!==(values.lat===null))throw new Error('Renseigne ensemble latitude et longitude.');
      values.be=values.be==='on';values.work=values.work==='on';
      for(const key of ['site','source'])if(values[key]&&!/^https?:\/\//i.test(values[key]))throw new Error('Utilise un lien commençant par https:// ou http://.');
      if(values.phone!==(editing?.data?.phone??'')&&contactValues(values.phone).some(value=>!/^\+?[0-9 .()-]+$/.test(value)))throw new Error('Téléphone invalide.');
      if(values.email!==(editing?.data?.email??'')&&contactValues(values.email).some(value=>!/^[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(value)))throw new Error('Courriel invalide.');
      const missing=missingValidation(values);
      if(values.status==='Retenu'&&missing.length)
        throw new Error('Informations manquantes pour retenir la fiche : '+missing.join(', ')+'.');
      if(published&&values.status!=='Retenu')throw new Error('Seules les fiches retenues peuvent être visibles par les étudiants.');
      if(values.status!==editing?.data?.status){
        values.audit_reason=values.status==='Retenu'?'Établissement actif et activité AMCR validés par l’administration':
          values.status==='À confirmer'?'Fiche à réexaminer par l’administration':'Fiche écartée par l’administration';
      }
      if(/^\d{14}$/.test(values.siret))values.siren=values.siret.slice(0,9);
      payload={data:{...editing?.data,...values},published};
    }else{
      values.reviewed_on ||= new Date().toISOString().slice(0,10);
      values.expires_on ||= null;
      payload={...values,published};
    }
    const [saved]=await supabase('/rest/v1/'+adminTable+(editing?'?id=eq.'+editing.id:''),payload,editing?'PATCH':'POST',true,'return=representation')||[];
    if(!saved)throw new Error('Supabase n’a confirmé l’enregistrement d’aucune fiche.');
    confirmed=true;
    const name=saved.data?.name||saved.title;
    const statusChanged=saved.data&&saved.data.status!==editing?.data?.status;
    const message=statusChanged
      ? '✓ '+name+' · Statut enregistré : '+saved.data.status+'.'
      : '✓ '+name+' · Fiche enregistrée.';
    editing=null;
    adminForm.replaceChildren();
    saveMessage.textContent=message;
    saveMessage.scrollIntoView({block:'nearest'});
    try{
      await reloadAdmin();
      await initialize();
    }catch{
      saveMessage.textContent=message+' Impossible d’actualiser la liste. Recharge la page.';
    }
  }catch(error){
    if(!confirmed)saveMessage.textContent='Enregistrement non confirmé. '+error.message;
    saveMessage.scrollIntoView({block:'nearest'});
  }finally{
    controls.forEach(control=>control.disabled=false);
    saving=false;
  }
};

const teacherPanel=document.querySelector('#teachers');
if(teacherPanel){
  const teacherForm=document.querySelector('#teacher-form');
  const teacherList=document.querySelector('#teacher-list');
  const teacherMessage=document.querySelector('#teacher-message');
  const linkPanel=document.querySelector('#teacher-link');
  const linkInput=linkPanel?.querySelector('input');
  let generatingLink=false;
  async function copyTeacherLink(){
    try{
      await navigator.clipboard.writeText(linkInput.value);
      teacherMessage.textContent='Lien copié. Envoie-le uniquement au collègue concerné.';
    }catch{linkInput.select();teacherMessage.textContent='Sélectionne et copie le lien manuellement.';}
  }
  if(linkPanel)linkPanel.querySelector('button').onclick=copyTeacherLink;
  async function showTeacherLink(email,type){
    if(generatingLink)return;
    generatingLink=true;
    linkInput.value='';
    linkPanel.hidden=true;
    teacherMessage.textContent='Génération du lien…';
    try{
      if(!await restoreSession())throw new Error('Reconnecte-toi.');
      const {link}=await supabase('/functions/v1/teacher-link',{email,type});
      linkInput.value=link;
      linkPanel.hidden=false;
      teacherMessage.textContent='Lien prêt pour '+email+'. Copie-le pour l’envoyer par e-mail.';
    }catch(error){
      teacherMessage.textContent=error.status===409
        ? (type==='invite'?'Invitation impossible. Si le compte existe déjà, utilise Réinitialiser le mot de passe.':'Réinitialisation impossible. Vérifie que le compte a été créé.')
        : 'Lien indisponible. Vérifie que ta session Authenticator est active.';
    }finally{generatingLink=false;}
  }
  async function loadTeachers(){
    const rows=await supabase('/rest/v1/directory_members?role=eq.teacher&select=email&order=email');
    teacherList.replaceChildren(...rows.map(({email})=>{
      const row=document.createElement('li');
      const remove=document.createElement('button');
      remove.type='button';
      remove.textContent='Retirer l’accès';
      remove.setAttribute('aria-label','Retirer l’accès de '+email);
      remove.onclick=async()=>{
        if(!confirm('Retirer l’accès de '+email+' ?'))return;
        remove.disabled=true;
        try{
          const query=new URLSearchParams({email:'eq.'+email,role:'eq.teacher'});
          const removed=await supabase('/rest/v1/directory_members?'+query,undefined,'DELETE',true,'return=representation');
          if(!removed?.length)throw new Error('Retrait non confirmé.');
          row.remove();
          teacherMessage.textContent='Accès retiré pour '+email+'.';
        }catch(error){teacherMessage.textContent=error.message;}
        finally{remove.disabled=false;}
      };
      row.append(email+' ');
      if(linkPanel){
        for(const [type,label] of [['invite','Générer une invitation'],['recovery','Réinitialiser le mot de passe']]){
          const button=document.createElement('button');
          button.type='button';
          button.textContent=label;
          button.onclick=()=>showTeacherLink(email,type);
          row.append(button,' ');
        }
      }
      row.append(remove);
      return row;
    }));
  }
  teacherPanel.ontoggle=()=>{
    if(teacherPanel.open)loadTeachers().catch(error=>{teacherMessage.textContent=error.message;});
  };
  teacherForm.onsubmit=async event=>{
    event.preventDefault();
    const button=teacherForm.querySelector('button');
    const email=new FormData(teacherForm).get('email').trim().toLowerCase();
    button.disabled=true;
    try{
      await supabase('/rest/v1/directory_members',{email,role:'teacher'});
      teacherForm.reset();
      teacherMessage.textContent='Accès autorisé pour '+email+'. Génère son invitation dans la liste.';
      await loadTeachers().catch(()=>{teacherMessage.textContent+=' Recharge le panneau pour actualiser la liste.';});
    }catch(error){
      teacherMessage.textContent=error.status===409?'Cette adresse a déjà un accès.':error.message;
    }finally{button.disabled=false;}
  };
}
