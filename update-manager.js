/* A deployment version, not a fingerprint of network responses, controls updates. */
(() => {
  const current = document.querySelector('meta[name="dfl-app-version"]')?.content
  if (!current) return
  let pending = '', dismissed = '', checking = false, lastCheck = 0, banner
  let registration
  const safeToUpdate = () => {
    if (typeof window.dflCanApplyUpdate === 'function' && !window.dflCanApplyUpdate()) return false
    if (document.querySelector('#composeModal:not(.hidden)')) return false
    if (document.querySelector('#undoSendToast:not([hidden])')?.textContent.match(/will send|sending/i)) return false
    if (document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return false
    return ![...document.querySelectorAll('form:not(#composeForm)')].some(form =>
      [...form.querySelectorAll('input:not([type=hidden]), textarea, select')].some(field =>
        field.type === 'checkbox' || field.type === 'radio' ? field.checked !== field.defaultChecked :
          field.value !== field.defaultValue && field.tagName !== 'SELECT'))
  }
  function hide() { banner?.remove(); banner = null }
  function show() {
    if (banner || !pending || pending === dismissed || !safeToUpdate()) return
    banner = document.createElement('aside')
    banner.className = 'dfl-release-notice'
    banner.setAttribute('role','status')
    banner.innerHTML = '<div><strong>DFL Email update available</strong><small>Update whenever you are ready.</small></div><button type="button" data-update>Update</button><button type="button" data-later>Later</button>'
    banner.querySelector('[data-later]').onclick = () => { dismissed = pending; hide() }
    banner.querySelector('[data-update]').onclick = async () => {
      if (!safeToUpdate()) { hide(); return }
      if (registration?.waiting) registration.waiting.postMessage({type:'SKIP_WAITING'})
      const url = new URL(location.href)
      url.searchParams.set('__release', pending)
      location.replace(url.href)
    }
    document.body.append(banner)
  }
  async function check() {
    if (!navigator.onLine || checking || Date.now() - lastCheck < 60000) { show(); return }
    checking = true; lastCheck = Date.now()
    try {
      const response = await fetch('/version.json', {cache:'no-store', credentials:'same-origin'})
      if (!response.ok) return
      const data = await response.json()
      const version = typeof data.version === 'string' && /^\d{4}\.\d{1,2}\.\d{1,2}\.\d+$/.test(data.version) ? data.version : ''
      if (!version) return
      const newer = version.localeCompare(current, undefined, {numeric:true}) > 0
      if (!newer) { pending = ''; hide(); return }
      pending = version
      // Do not interrupt a reader or composer; explicitly apply from the notice.
      show()
    } catch { /* A failed check is not a deployment. */ }
    finally { checking = false }
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/service-worker.js', {scope:'/',updateViaCache:'none'}).then(r => { registration = r }).catch(()=>{})
  // Remove the one-time reload query without touching mailbox navigation.
  const url = new URL(location.href)
  if (url.searchParams.has('__release')) { url.searchParams.delete('__release'); history.replaceState(history.state,'',url.href) }
  setTimeout(check, 3000)
  setInterval(check, 5 * 60 * 1000)
  setInterval(() => { if (!safeToUpdate()) hide(); else show() }, 1500)
  window.addEventListener('online', check)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()})
})()
