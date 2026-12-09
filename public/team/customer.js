import { $, alertSlot, dayLabel, esc, money, notice, plural, sheet, submit, toast, when } from '/shared/core.js'
import { teamApi } from '/team/api.js'

const itemsLabel = (visit) => visit.items.map((item) => item.qty + ' × ' + esc(item.name)).join(', ')

export async function openCustomer(id, { onChange }) {
  let p
  try {
    p = await teamApi('team/admin/customer/' + id)
  } catch (error) {
    return toast(esc(error.message))
  }
  const favourite = [...p.history.flatMap((visit) => visit.items).reduce((tally, item) => tally.set(item.name, (tally.get(item.name) || 0) + item.qty), new Map())].sort((a, b) => b[1] - a[1])[0]
  const dialog = sheet(
    `<h2 class="section-title">${esc(p.name)}</h2>
     <p class="section-note">Pass ISC-${esc(p.id)} · inscrit le ${dayLabel(p.created)}${p.source === 'isc' ? ' via l’affiche ISC' : ''}${p.phone ? ' · <span class="nowrap">' + esc(p.phone) + '</span>' : ''}</p>
     <ul class="rows">
       <li class="row"><span class="row-main">Visites comptées</span><span class="row-end">${p.visits}</span></li>
       <li class="row"><span class="row-main">Total dépensé</span><span class="row-end">${money(p.total)}</span></li>
       <li class="row"><span class="row-main">Panier moyen</span><span class="row-end">${p.history.length ? money(Math.round(p.total / p.history.length / 100) * 100) : '—'}</span></li>
       <li class="row"><span class="row-main">Commande préférée</span><span class="row-end row-end--wrap">${favourite ? esc(favourite[0]) : '—'}</span></li>
       <li class="row"><span class="row-main">Amis invités</span><span class="row-end">${p.invited}</span></li>
       <li class="row row--stack"><span class="row-main">Récompenses à remettre</span><span class="row-end">${p.available.length ? p.available.map((r) => esc(r.reward)).join(', ') : 'aucune'}</span></li>
     </ul>
     <form class="form" id="note" novalidate>
       <label class="field" for="noteText">Note pour l’équipe
         <textarea id="noteText" name="note" maxlength="400">${esc(p.note)}</textarea>
       </label>
       ${alertSlot}
       <div><button type="submit" class="ticket is-inverted"><span class="ticket-heading">Enregistrer la note</span></button></div>
     </form>
     <h3 class="section-title" style="margin-top:40px;font-size:20px;line-height:24px;letter-spacing:-0.5px">Passages de cette campagne</h3>
     ${
       p.history.length
         ? `<ul class="rows" style="margin-top:16px">${p.history.map((visit) => `<li class="row"><span class="row-main">${when(visit.at)}<span class="row-sub">${visit.items.length ? itemsLabel(visit) : 'Au comptoir'}${visit.counted ? '' : ' · visite du jour déjà comptée'}</span></span><span class="row-end">${money(visit.amount)}</span></li>`).join('')}</ul>`
         : '<p class="section-note">Pas encore de passage.</p>'
     }
     <div class="form" id="eraseZone"><button type="button" class="link" id="erase"><span>Supprimer ce pass et ses données personnelles</span></button></div>`,
    { label: 'Fiche de ' + p.name },
  )
  submit($('#note', dialog), async (data) => {
    await teamApi('team/admin/customer/' + id, { note: data.get('note') })
    toast('Note enregistrée.')
    dialog.close()
  })
  $('#erase', dialog).onclick = () => {
    $('#eraseZone', dialog).innerHTML = `${notice(`Supprimer le pass de ${esc(p.name)} ? Son prénom, son numéro et sa note disparaissent pour de bon. Ses ${plural(p.history.length, 'addition reste', 'additions restent')} dans vos totaux.`)}
      <div><button type="button" class="ticket is-inverted" id="confirmErase"><span class="ticket-heading">Supprimer pour de bon</span></button></div>
      <button type="button" class="link" data-close><span>Garder ce pass</span></button>`
    $('#confirmErase', dialog).onclick = async (event) => {
      event.currentTarget.disabled = true
      try {
        await teamApi('team/admin/customer/' + id + '/erase', {})
        dialog.close()
        toast('Pass supprimé.')
        onChange()
      } catch (error) {
        event.currentTarget.disabled = false
        toast(esc(error.message))
      }
    }
  }
}
