'use strict';
const trackingKey = 'stages-amcr-student-tracking-v1';
const releaseKey = 'stages-amcr-public-release-v1';
const studentStatuses = ['À contacter', 'Contactée', 'En attente', 'Entretien', 'Refus', 'Stage trouvé'];
const dayInFrance = () => new Date().toLocaleDateString('sv-SE', {timeZone:'Europe/Paris'});
function tracking() {
  try { return JSON.parse(localStorage.getItem(trackingKey)) || {}; }
  catch { return {}; }
}
function companyKey(company) {
  return company.siret || company.registry_id || JSON.stringify([company.name, company.city, company.cp]);
}
function renderTracking() {
  const panel = byId('student-tracking-list');
  const records = Object.values(tracking()).sort((a,b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const due = records.filter(record => record.date && record.date <= dayInFrance() && !['Refus','Stage trouvé'].includes(record.status));
  byId('student-tracking-due').textContent = due.length ? ' · ' + due.length + ' à relancer' : '';
  const filter = byId('student-tracking-filter');
  const selected = filter?.value || '';
  const visible = selected === 'due' ? due : records.filter(record => !selected || record.status === selected);
  const count = byId('student-tracking-count');
  if (count) count.textContent = visible.length + ' sur ' + records.length + ' entreprise(s) suivie(s)';
  panel.replaceChildren();
  if (!records.length) panel.textContent = 'Ouvre une fiche entreprise puis enregistre-la dans « Ma prospection ».';
  else if (!visible.length) panel.textContent = 'Aucune entreprise pour ce filtre.';
  for (const record of visible) {
    const row = document.createElement('p');
    const label = document.createElement('button');
    label.type = 'button';
    label.textContent = [record.name, record.city].filter(Boolean).join(' · ');
    label.onclick = () => {
      const company = allCompaniesForTracking.find(c => companyKey(c) === record.key);
      if (company) showCompanyDialog(company);
      else {
        byId('company-dialog-body').innerHTML = '<h2 id="company-dialog-title">' + text(record.name) + '</h2><p>Cette entreprise ne figure plus dans la publication actuelle.</p>';
        renderStudentCompany(record);
        byId('company-dialog').showModal();
      }
    };
    row.append(label, ' ' + record.status + (record.date ? ' · Relance le ' + record.date.split('-').reverse().join('/') : ''));
    if (due.includes(record)) row.append(' · À relancer');
    panel.append(row);
  }
}
let allCompaniesForTracking = [];
function renderStudentCompany(company) {
  const key = company.key || companyKey(company);
  const existing = tracking()[key];
  const section = document.createElement('section');
  section.id = 'student-company-tracking';
  section.innerHTML = '<h3>Ma prospection</h3><label>État <select></select></label> <label>Date de relance <input type="date"></label> <button type="button" class="save-tracking"></button> <button type="button" class="remove-tracking">Retirer du suivi</button><p role="status"></p>';
  const status = section.querySelector('select');
  const date = section.querySelector('input');
  const save = section.querySelector('.save-tracking');
  const remove = section.querySelector('.remove-tracking');
  const message = section.querySelector('p');
  status.replaceChildren(...studentStatuses.map(value => new Option(value,value)));
  status.value = existing?.status || studentStatuses[0];
  date.value = existing?.date || '';
  save.textContent = existing ? 'Enregistrer mon suivi' : 'Ajouter à mes favoris';
  remove.hidden = !existing;
  const persist = shouldSave => {
    const records = tracking();
    if (shouldSave) records[key] = {key,name:company.name,city:company.city,status:status.value,date:date.value};
    else delete records[key];
    try {
      localStorage.setItem(trackingKey, JSON.stringify(records));
      renderTracking();
      save.textContent = shouldSave ? 'Enregistrer mon suivi' : 'Ajouter à mes favoris';
      remove.hidden = !shouldSave;
      message.textContent = shouldSave ? 'Suivi enregistré sur cet appareil.' : 'Entreprise retirée de ton suivi.';
    } catch { message.textContent = 'L’enregistrement local est indisponible sur cet appareil.'; }
  };
  save.onclick = () => persist(true);
  remove.onclick = () => persist(false);
  byId('student-company-tracking')?.remove();
  byId('company-dialog-body').append(section);
}

async function currentStudentRelease() {
  try {
    const [row] = await supabase('/rest/v1/amcr_student_release?select=version,updated_at,payload&id=is.true',undefined,'GET',false);
    if (!row?.payload) throw new Error('Publication indisponible');
    const snapshot = {...row.payload,version:row.version,updated:row.updated_at};
    try { localStorage.setItem(releaseKey, JSON.stringify(snapshot)); } catch {}
    return {snapshot,origin:'Publication en ligne'};
  } catch {
    try {
      const snapshot = JSON.parse(localStorage.getItem(releaseKey));
      if (snapshot) return {snapshot,origin:'Dernière copie enregistrée'};
    } catch {}
    const response = await fetch('./pilot-data.json');
    if (!response.ok) throw new Error('Annuaire indisponible');
    return {snapshot:await response.json(),origin:'Copie intégrée à l’application'};
  }
}

const releasePreview = byId('release-preview');
const releasePublish = byId('release-publish');
const releaseMessage = byId('release-message');
const releaseChanges = byId('release-changes');
let previewToken;
async function requestStudentPublication(publish) {
  releasePreview.disabled = releasePublish.disabled = true;
  try {
    const result = await supabase('/rest/v1/rpc/amcr_publish_student_release', {expected: publish ? previewToken : null});
    previewToken = publish ? null : result.token;
    releaseChanges.replaceChildren();
    if (!publish) for (const change of result.changes) {
      const entry = document.createElement('li');
      entry.textContent = change.action + ' · ' + (change.kind === 'companies' ? 'Entreprise' : 'Offre') + ' · ' + change.label;
      releaseChanges.append(entry);
    }
    releasePublish.hidden = publish || !result.changes.length;
    releaseMessage.textContent = publish ? 'Version ' + result.version + ' publiée dans l’annuaire étudiant.' : result.changes.length ? result.changes.length + ' changement(s) par rapport à la version ' + result.version + '.' : 'Aucun changement à publier.';
    if (publish) {
      const {snapshot} = await currentStudentRelease();
      showStudentVersion(snapshot);
    }
  } catch (error) {
    previewToken = null;
    releasePublish.hidden = true;
    releaseMessage.textContent = error.status === 409 ? 'Les données ont changé. Génère un nouvel aperçu.' : 'La publication est indisponible. Recharge la page et réessaie.';
  } finally { releasePreview.disabled = releasePublish.disabled = false; }
}
function showStudentVersion(snapshot) {
  const date = new Date(snapshot.updated).toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'});
  byId('directory-version').textContent = 'Annuaire étudiant · version ' + (snapshot.version || 1) + ' · données du ' + date + '.';
}
releasePreview.onclick = () => requestStudentPublication(false);
releasePublish.onclick = () => { if (previewToken) requestStudentPublication(true); };
const trackingFilter = byId('student-tracking-filter');
if (trackingFilter) {
  trackingFilter.append(new Option('Tous les états',''), new Option('À relancer','due'),
    ...studentStatuses.map(status => new Option(status,status)));
  trackingFilter.onchange = renderTracking;
}
const openTracking = byId('open-tracking');
if (openTracking) openTracking.onclick = () => {
  renderTracking();
  byId('student-tracking').open = true;
  byId('student-tracking-summary').focus({preventScroll:true});
  byId('student-tracking').scrollIntoView({block:'start'});
};
renderTracking();

function renderApplicationDraft(company){
  const section=document.createElement('details');
  section.innerHTML='<summary>Préparer ma candidature</summary><label>Dates du stage <input type="text" placeholder="Du … au …"></label><label>Brouillon de mail <textarea rows="9"></textarea></label><button type="button">Copier le brouillon</button><p role="status"></p>';
  const dates=section.querySelector('input'), draft=section.querySelector('textarea');
  const message=section.querySelector('p');
  let previousDraft='';
  function updateDraft(){
    if(draft.value!==previousDraft)return;
    const period=dates.value.trim()||'[dates du stage]';
    previousDraft=[
      'Objet : Candidature pour un stage de BTS AMCR',
      '', 'Bonjour,', '',
      'Je suis en première année de BTS Architectures en métal : conception et réalisation et je recherche un stage de huit semaines pour la période suivante : '+period+'.',
      '', 'Je souhaiterais effectuer ce stage chez '+company.name+' pour découvrir vos activités et participer aux missions que vous pourriez me confier.',
      '', 'Je peux vous transmettre mon CV et je reste à votre disposition pour échanger.',
      '', 'Cordialement,', '[Prénom et nom]', '[Téléphone]'
    ].join('\n');
    draft.value=previousDraft;
  }
  dates.oninput=updateDraft;
  updateDraft();
  section.querySelector('button').onclick=async()=>{
    try{await navigator.clipboard.writeText(draft.value);message.textContent='Brouillon copié. Après l’envoi, tu peux noter ta démarche dans « Ma prospection ».';}
    catch{draft.focus();draft.select();message.textContent='Le texte est sélectionné. Copie-le avec ton navigateur.';}
  };
  byId('company-dialog-body').append(section);
}
