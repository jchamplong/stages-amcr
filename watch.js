'use strict';
function classifyWatchOffer(title,excerpt){
  const words=(title+' '+excerpt).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const signals=[
    [/charpente metallique|structure[s]? metallique|ossature acier/,'charpente ou structure métallique'],
    [/tekla|advance steel/,'modélisation de structures'],
    [/metallerie|serrurerie/,'métallerie ou serrurerie'],
    [/soudure|chaudronnerie|assemblage[\s-]+acier/,'fabrication en atelier'],
    [/bureau d.etudes|plans de fabrication|dessin industriel/,'bureau d’études ou plans de fabrication']
  ].filter(([rule])=>rule.test(words)).map(([,label])=>label);
  const duration=words.match(/\b(?:\d{1,2}|huit|deux)\s*(?:semaines?|mois)\b/g);
  const type=/\bstage\b|\bstagiaire\b/.test(words)?'Stage mentionné':'Type de contrat à vérifier';
  const warning=/alternance|apprentissage|cdi|cdd/.test(words)?' · vérifier le type de contrat indiqué':'';
  return [type+warning,signals.length?'Indices AMCR : '+signals.join(', '):'Lien avec le BTS AMCR à vérifier',
    duration?'Durée mentionnée : '+[...new Set(duration)].join(', '):'Durée à confirmer (8 semaines recherchées)'].join(' · ');
}

const watchPanel=document.querySelector('#amcr-watch');
const watchForm=document.querySelector('#watch-offer');
const watchAnalysis=document.querySelector('#watch-analysis');
const watchMessage=document.querySelector('#watch-message');
const watchList=document.querySelector('#watch-results');
const watchAdd=document.querySelector('#watch-add');
let analysedWatchOffer;

function refreshWatchAccess(canEdit){
  watchPanel.hidden=!canEdit;
  supabase('/rest/v1/amcr_data_revision?select=version,updated_at,changed_table,registry_checked_at&limit=1').then(([row])=>{
    if(!row)return;
    const date=new Date(row.updated_at).toLocaleString('fr-FR',{timeZone:'Europe/Paris'});
    const change=row.changed_table==='internship_offers'?'offres':row.changed_table==='establishments'?'entreprises':'activation du suivi';
    document.querySelector('#work-version').textContent='Base Supabase · révision '+row.version+' · '+date+' ('+change+').'+(row.registry_checked_at?' Dernier contrôle du registre le '+new Date(row.registry_checked_at).toLocaleString('fr-FR',{timeZone:'Europe/Paris'})+'.':'');
  }).catch(()=>{});
  if(canEdit&&watchPanel.open)loadWatch().catch(reportWatchError);
}
function reportWatchError(){watchMessage.textContent='Veille indisponible. Recharge la page ou reconnecte-toi.';}
async function renderWatchDiagnostics(){
  const panel=document.querySelector('#watch-diagnostics');
  try {
    const {sources,pending}=await supabase('/rest/v1/rpc/amcr_offer_watch_status',{});
    const summary=document.createElement('p');
    summary.textContent=pending+' suggestion(s) à examiner'+(pending>100?' · 100 affichées ci-dessous.':'.');
    const list=document.createElement('ul');
    const format=value=>value?new Date(value).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'—';
    for(const source of sources){
      const entry=document.createElement('li');
      entry.textContent=({Ingrop:'Ingérop',StaubliGroup:'Stäubli'}[source.company]||source.company)+' · Dernier passage réussi : '+format(source.last_success_at)+' · Dernière erreur : '+format(source.last_error_at);
      list.append(entry);
    }
    if(!sources.length) list.textContent='Aucun passage enregistré pour les sources automatiques.';
    panel.replaceChildren(summary,list);
  } catch { panel.textContent='État des sources indisponible.'; }
}
async function loadWatch(){
  void renderWatchDiagnostics();
  const rows=await supabase('/rest/v1/amcr_watch?select=id,kind,title,department,source,evidence,detected_at&state=eq.pending&order=detected_at.desc&limit=100');
  watchList.replaceChildren();
  if(!rows.length)watchList.textContent='Aucune suggestion à examiner.';
  for(const row of rows){
    const card=document.createElement('article');
    const heading=document.createElement('h3');
    heading.textContent=row.title+' · '+row.department;
    const date=document.createElement('p');
    date.className='meta';
    date.textContent=(row.kind==='registry'?'Contrôle du registre':'Offre repérée')+' · '+new Date(row.detected_at).toLocaleDateString('fr-FR');
    const evidence=document.createElement('p');
    evidence.style.whiteSpace='pre-line';
    evidence.textContent=row.evidence;
    const source=document.createElement('a');
    source.href=row.source;
    source.target='_blank';
    source.rel='noopener noreferrer';
    source.textContent='Ouvrir la source';
    const actions=document.createElement('div');
    if(row.kind==='offer'){
      const prepare=document.createElement('button');
      prepare.type='button';
      prepare.textContent='Préparer une offre';
      prepare.onclick=async()=>{
        const table=document.querySelector('#admin-table');
        table.value='internship_offers';
        admin.open=true;
        try{
          await reloadAdmin();
          openEditor(null);
          adminForm.elements.title.value=row.title;
          adminForm.elements.place.value=row.department==='73'?'Savoie (73)':'Haute-Savoie (74)';
          adminForm.elements.link.value=row.source;
          adminForm.elements.kind.value='stage';
          adminForm.scrollIntoView({block:'start'});
          adminForm.elements.title.focus({preventScroll:true});
        }catch{reportWatchError();}
      };
      actions.append(prepare);
    }
    for(const [state,label] of [['reviewed','Marquer comme traitée'],['dismissed','Écarter']]){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=label;
      button.onclick=async()=>{
        button.disabled=true;
        try{
          const saved=await supabase('/rest/v1/amcr_watch?id=eq.'+row.id+'&state=eq.pending',{state},'PATCH',true,'return=representation');
          if(!saved?.length){watchMessage.textContent='Cette suggestion a déjà été traitée.';await loadWatch();return;}
          watchMessage.textContent='Suggestion enregistrée.';
          await loadWatch();
        }catch{reportWatchError();}
        finally{button.disabled=false;}
      };
      actions.append(button);
    }
    card.append(heading,date,evidence,source,actions);
    watchList.append(card);
  }
}
watchPanel.addEventListener('toggle',()=>{if(watchPanel.open)loadWatch().catch(reportWatchError);});
watchForm.addEventListener('input',()=>{
  analysedWatchOffer=null;
  watchAdd.hidden=true;
  watchAnalysis.textContent='';
});
watchForm.addEventListener('submit',event=>{
  event.preventDefault();
  const values=Object.fromEntries(new FormData(watchForm));
  let url;
  try{url=new URL(values.source);if(url.protocol!=='https:'||url.username||url.password)throw Error();}
  catch{watchAnalysis.textContent='Saisis un lien HTTPS valide.';return;}
  url.hash='';
  const title=values.title.trim(), excerpt=values.excerpt.trim();
  if(!title||!excerpt){watchAnalysis.textContent='Saisis un titre et un extrait.';return;}
  const analysis=classifyWatchOffer(title,excerpt);
  analysedWatchOffer={kind:'offer',department:values.department,title,source:url.href,evidence:analysis+'\n\n'+excerpt};
  watchAnalysis.textContent=analysis;
  watchAdd.hidden=false;
});
watchAdd.addEventListener('click',async()=>{
  if(!analysedWatchOffer)return;
  watchAdd.disabled=true;
  try{
    await supabase('/rest/v1/amcr_watch',analysedWatchOffer);
    watchForm.reset();
    analysedWatchOffer=null;
    watchAdd.hidden=true;
    watchAnalysis.textContent='';
    watchMessage.textContent='Offre ajoutée à la veille pour examen.';
    await loadWatch();
  }catch(error){if(error.status===409)watchMessage.textContent='Ce lien est déjà dans la veille.';else reportWatchError();}
  finally{watchAdd.disabled=false;}
});
