(async ()=>{
  // Simple mock for fetch used by reverseGeocode
  const originalFetch = window.fetch;
  try{
    // Test 1: reverseGeocode returns place when API responds
    window.fetch = async function(url){
      if(url.includes('/geo/1.0/reverse')){
        return { ok:true, json: async ()=> [{ name:'Testville', state:'Testland', country:'TL' }] };
      }
      return originalFetch.apply(this, arguments);
    };
    const name = await reverseGeocode(12.34,56.78);
    report('reverseGeocode returns name', name && name.includes('Testville'));
  }catch(e){ report('reverseGeocode returns name', false, String(e)); }

  try{
    // Test 2: showToast creates toast element and live region
    // remove any existing
    const existing = document.getElementById('appToast'); if(existing) existing.remove();
    const existingLive = document.getElementById('appToastLive'); if(existingLive) existingLive.remove();
    showToast('Hello test', 1500);
    await new Promise(r=>setTimeout(r,200));
    const t = document.getElementById('appToast');
    const live = document.getElementById('appToastLive');
    const ok = t && t.classList.contains('app-toast') && t.querySelector('.msg') && live && live.getAttribute('aria-live') === 'polite';
    report('showToast creates toast and live region', !!ok);
  }catch(e){ report('showToast creates toast and live region', false, String(e)); }

  // restore fetch
  window.fetch = originalFetch;
})();