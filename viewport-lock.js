/* Use the same zoom policy on every app page, independent of authentication.
   Safari can ignore user-scalable=no, so also cancel its zoom gestures.
   Never cancel single-finger scrolling, ordinary taps, or typing. */
(() => {
  const cancel = event => {
    if (event.cancelable) event.preventDefault()
  }
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, cancel, {passive:false, capture:true})
  }
  document.addEventListener('touchmove', event => {
    if (event.touches && event.touches.length > 1) cancel(event)
  }, {passive:false, capture:true})
  document.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey) cancel(event)
  }, {passive:false, capture:true})
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && ['+', '=', '-', '_', '0'].includes(event.key)) cancel(event)
  }, {capture:true})
})()
