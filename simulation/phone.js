const pick=$('#pick'),order=$('#order'),frame=$('iframe'),statusText=$('#status')
let selected,session,profile,receipt,pendingScan=false
const request=(url,body)=>api(url,body,{'x-session':session||''})
function lockPick(lock){pick.elements.id.disabled=lock;pick.querySelector('button').disabled=lock}
function basket(){
 const items={}
 let amount=0
 for(const item of profile.menu){
  const n=Number(order.elements[item.id].value)
  if(n){items[item.id]=n;amount+=n*item.price}
 }
 return {items,amount}
}
order.oninput=()=>{
 const {amount}=basket()
 $('#total').textContent='Total : '+money(amount)
 $('#confirm').disabled=amount<=0 || !order.checkValidity()
}
pick.onsubmit=async event=>{
 event.preventDefault()
 const id=pick.elements.id.value.trim().toUpperCase().replace(/^ISC-/,'')
 if(!/^[A-F0-9]{16}$/.test(id)){statusText.textContent='Collez le numéro ISC complet.';return}
 lockPick(true);order.hidden=true;$('#next').hidden=true
 try{
  statusText.textContent='Connexion au pass…'
  session=(await request('login',{key:'service-demo'})).session
  profile=await request('team/student/'+id)
  selected=id;pendingScan=true
  sessionStorage.setItem('phone-session',session)
  frame.hidden=true;$('#empty').hidden=false
  frame.src='/simulation/pass/'+id
 }catch(error){statusText.textContent=error.message;lockPick(false)}
}
window.addEventListener('message',async event=>{
 if(!pendingScan||event.origin!==location.origin||event.source!==frame.contentWindow||event.data?.type!=='pass-ready'||event.data.id!==selected)return
 pendingScan=false;frame.hidden=false;$('#empty').hidden=true
 try{
  profile=await request('team/student/'+selected+'/scan',{})
  if(profile.closed){statusText.textContent='Saison clôturée. Le pass est consultable.';lockPick(false);return}
  receipt=crypto.randomUUID()
  $('#customer').textContent='Commande de '+profile.name
  $('#items').innerHTML=profile.menu.map(item=>`<label><span>${esc(item.name)}<br>${money(item.price)}</span><input aria-label="Quantité : ${esc(item.name)}" type="number" min="0" max="99" step="1" inputmode="numeric" name="${item.id}" placeholder="0"></label>`).join('')
  order.hidden=false;order.oninput()
  statusText.textContent='Pass reconnu. Choisissez les quantités.'
 }catch(error){statusText.textContent=error.message}
 finally{lockPick(false)}
})
order.onsubmit=async event=>{
 event.preventDefault()
 const payload={receipt,...basket()}
 if(!payload.amount)return
 lockPick(true);$('#confirm').disabled=true
 for(const field of $('#items').querySelectorAll('input'))field.disabled=true
 try{
  await request('team/student/'+selected+'/visit',payload)
  order.hidden=true;$('#next').hidden=false
  statusText.textContent='Commande confirmée · '+money(payload.amount)
 }catch(error){statusText.textContent=error.message}
 finally{lockPick(false);for(const field of $('#items').querySelectorAll('input'))field.disabled=false;order.oninput()}
}
$('#next').onclick=()=>pick.requestSubmit()
