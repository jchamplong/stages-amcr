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
  status:'Statut de la fiche',registry_status:'Situation au registre',registry_checked_on:'Date de vérification',registry_source:'Lien vers le registre',siret:'SIRET',registry_id:'Identifiant étranger',name:'Nom',area:'Département ou canton',city:'Commune',cp:'Code postal',address:'Adresse',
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
const adminFilters=document.createElement('fieldset');
adminFilters.innerHTML='<legend>Filtres de validation</legend>';
const validationFilters={};
for(const [key,label] of Object.entries({
  status:'Statut', completeness:'Informations de validation', area:'Département ou canton', family:'Type d’activité'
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
  const q=normalize(document.querySelector('#admin-query').value);
  const selected=adminList.value;
  const rows=adminRows.filter(row=>{
    if(!normalize(row.data?.name||row.title).includes(q))return false;
    if(adminTable!=='establishments')return true;
    const data=row.data;
    const {status,completeness,area,family}=validationFilters;
    return (!status.value||data.status===status.value)
      &&(!area.value||data.area===area.value)
      &&(!family.value||data.family===family.value)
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
  document.querySelector('#admin-message').textContent=adminRows.length+' fiches.';
}
function openEditor(row){
  saveMessage.textContent='';
  editing=row;
  const isCompany=adminTable==='establishments';
  const values=row?.data||row||{};
  const fields={...(isCompany?companyFields:offerFields),published:'Inclure dans la prochaine publication étudiante'};
  adminForm.replaceChildren();
  for(const [key,name] of Object.entries(fields)){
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
    label.append(field);adminForm.append(label);
  }
  if(isCompany){
    const status=adminForm.elements.namedItem('status');
    const publication=adminForm.elements.namedItem('published');
    const note=document.createElement('p');
    note.className='meta';
    status.parentElement.after(note);
    function updateStatus(){
      const retained=status.value==='Retenu';
      if(!retained)publication.checked=false;
      publication.disabled=!retained;
      const missing=missingValidation(Object.fromEntries(new FormData(adminForm)));
      note.textContent=missing.length?'Informations manquantes : '+missing.join(', ')+'.':retained?'Confirmez l’activité AMCR et renseignez le registre avant d’enregistrer.':'La fiche sera retirée de la vue des étudiants.';
    }
    status.addEventListener('change',updateStatus);
    for(const key of ['registry_status','registry_checked_on','registry_source','siret','registry_id']){
      adminForm.elements.namedItem(key).addEventListener('input',updateStatus);
    }
    updateStatus();
  }
  const button=document.createElement('button');button.textContent='Enregistrer';adminForm.append(button);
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
  const button=adminForm.querySelector('button');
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
