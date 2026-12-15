'use strict';
const admin = document.querySelector('#admin');
const adminList = document.querySelector('#admin-list');
const adminForm = document.querySelector('#admin-form');
const companyFields = {
  status:'Statut de la fiche',registry_status:'Situation au registre',registry_checked_on:'Date de vérification',registry_source:'Lien vers le registre',siret:'SIRET',registry_id:'Identifiant étranger',name:'Nom',area:'Département ou canton',city:'Commune',cp:'Code postal',address:'Adresse',
  family:'Famille d’activité',activity:'Activité détaillée',precision:'Précision',
  lon:'Longitude',lat:'Latitude',contact:'Contacts (séparés par des points-virgules)',phone:'Téléphones (séparés par des points-virgules)',email:'Courriels (séparés par des points-virgules)',site:'Site',source:'Source',be:'Bureau d’études',work:'Atelier / pose'
};
const offerFields = {title:'Titre',place:'Lieu',description:'Description',kind:'Type',link:'Lien',reviewed_on:'Dernière vérification',expires_on:'Expiration'};
const selections = {
  family:['Charpente / structures','Métallerie / serrurerie','Bureau d’études structures','Activité connexe / à préciser'],
  status:['À confirmer','Retenu','Écarté'],registry_status:['Non confirmé','Actif','Fermé'],kind:['stage','spontaneous'],
  precision:['Adresse géocodée','Commune · approximatif','À localiser']
};
let adminRows=[], adminTable='establishments', editing=null;
function adminOptions(){
  const q=normalize(document.querySelector('#admin-query').value);
  adminList.replaceChildren(...adminRows.filter(row=>normalize(row.data?.name||row.title).includes(q))
   .map(row=>new Option(row.data?.name||row.title,String(row.id))));
}
async function reloadAdmin(){
  adminTable=document.querySelector('#admin-table').value;
  document.querySelector('#admin-message').textContent='Chargement…';
  adminRows=await fetchRows(adminTable,adminTable==='establishments'?'id,data,published':'*',true);
  adminOptions();
  document.querySelector('#admin-message').textContent=adminRows.length+' fiches.';
}
function openEditor(row){
  editing=row;
  const isCompany=adminTable==='establishments';
  const values=row?.data||row||{};
  const fields={...(isCompany?companyFields:offerFields),published:'Visible par les étudiants'};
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
      if(['reviewed_on','expires_on','registry_checked_on'].includes(key)) field.type='date';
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
      note.textContent=retained?'Confirmez l’activité AMCR et renseignez le registre avant d’enregistrer.':'La fiche sera retirée de la vue des étudiants.';
    }
    status.addEventListener('change',updateStatus);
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
      if(values.status==='Retenu'&&(values.registry_status!=='Actif'||!values.registry_checked_on||
        !/^https:\/\//.test(values.registry_source)||(!/^\d{14}$/.test(values.siret)&&!values.registry_id.trim())))
        throw new Error('Pour retenir une fiche, vérifie l’activité AMCR et renseigne le statut actif, la date, le lien et l’identifiant au registre.');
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
    await supabase('/rest/v1/'+adminTable+(editing?'?id=eq.'+editing.id:''),payload,editing?'PATCH':'POST');
    const savedId=editing?.id;
    await reloadAdmin();
    if(savedId&&adminTable==='establishments'&&adminRows.find(row=>row.id===savedId)?.data.status!==payload.data.status)
      throw new Error('Le statut enregistré n’a pas pu être confirmé.');
    await initialize();
    document.querySelector('#admin-message').textContent='Enregistré.';
    adminForm.replaceChildren();
  }catch(error){reportAdmin(error);}
};
