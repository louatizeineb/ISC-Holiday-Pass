import { $, alertSlot, esc, notice, sheet, submit, when } from '/shared/core.js'
import { teamApi } from '/team/api.js'

// A student lost their pass: find them, then hand over a one-time code.
export function openRecovery() {
  const dialog = sheet(
    `<h2 class="section-title">Pass perdu</h2>
     <p class="section-note">Cherchez l’étudiant par son prénom ou son numéro, puis donnez-lui le code.</p>
     <form class="form" id="find" novalidate>
       <label class="field" for="who">Prénom ou téléphone
         <input id="who" name="q" autocomplete="off" enterkeyhint="search" />
       </label>
       ${alertSlot}
       <button type="submit" class="ticket ticket--wide"><span class="ticket-heading">Chercher</span></button>
     </form>
     <div id="found"></div>`,
    { slab: true, label: 'Pass perdu' },
  )
  const found = $('#found', dialog)
  submit($('#find', dialog), async (data) => {
    const q = data.get('q').trim()
    if (q.length < 2) throw Error('Tapez au moins deux caractères.')
    const results = await teamApi('team/search?q=' + encodeURIComponent(q))
    found.innerHTML = results.length
      ? `<ul class="rows">${results
          .slice(0, 8)
          .map(
            (s) =>
              `<li><button type="button" class="row" data-student="${s.id}"><span class="row-main">${esc(s.name)}<span class="row-sub">${s.phone ? esc(s.phone) + ' · ' : ''}inscrit le ${when(s.created)}</span></span><span class="row-end">Choisir</span></button></li>`,
          )
          .join('')}</ul>${results.length > 8 ? '<p class="section-note">D’autres pass correspondent. Ajoutez des lettres ou cherchez par numéro.</p>' : ''}`
      : `<div class="form">${notice('Personne à ce nom ou ce numéro. Essayez une autre orthographe, ou créez un nouveau pass.', { quiet: true })}</div>`
  })
  found.addEventListener('click', async (event) => {
    const id = event.target.closest('[data-student]')?.dataset.student
    if (!id) return
    try {
      const issued = await teamApi('team/student/' + id + '/recovery', { origin: location.origin })
      $('.sheet-body', dialog).innerHTML = `<h2 class="section-title">Code à donner</h2>
        <p class="big-code num" aria-label="Code ${issued.code.split('').join(' ')}">${issued.code.slice(0, 3)} ${issued.code.slice(3)}</p>
        <p class="section-note">Valable ${issued.minutes} minutes, une seule fois. L’étudiant le saisit sur son téléphone dans « J’ai déjà un pass », ou scanne ce QR code avec son appareil photo.</p>
        <span class="qr-frame" style="background:var(--paper);margin-top:24px"><img class="qr-img" style="width:200px;height:200px" src="${issued.qr}" alt="QR code de récupération" /></span>
        <div class="form"><button type="button" class="ticket ticket--wide" data-close><span class="ticket-heading">Terminé</span></button></div>`
    } catch (error) {
      found.insertAdjacentHTML('afterbegin', `<div class="form">${notice(esc(error.message))}</div>`)
    }
  })
  $('#who', dialog).focus()
  return dialog
}
