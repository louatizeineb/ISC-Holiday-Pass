import { api } from '/shared/core.js'

const info = await api('public').catch(() => null)
if (info) {
  document.getElementById('owner').textContent = info.cafe.name
  if (info.contact)
    document.getElementById('contact').textContent = 'demandez au comptoir ou écrivez à ' + info.contact
}
