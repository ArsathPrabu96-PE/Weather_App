/** @jest-environment jsdom */
const fs = require('fs');
const path = require('path');
// load script.js into JSDOM environment
const scriptPath = path.resolve(__dirname, '..', 'script.js');
const scriptContent = fs.readFileSync(scriptPath, 'utf8');

// evaluate script in test scope
beforeAll(()=>{
  const vm = require('vm');
  // provide devicePixelRatio and a minimal canvas getContext implementation
  // populate document.body with index.html body content so selectors used during init exist
  const indexHtml = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  const m = indexHtml.match(/<body[^>]*>((.|\n|\r)*)<\/body>/i);
  if(m && m[1]){
    document.documentElement.innerHTML = indexHtml; // load full HTML to be safe
  } else {
    // minimal fallback
    document.body.innerHTML = '<div id="openSettings"></div><div id="closeSettings"></div><button id="saveKey"></button><button id="clearKey"></button><div id="keyStatus"><span class="ks-value"></span></div><input id="apiKeyInput" />';
  }
    // mock devicePixelRatio and ensure canvas has getContext before executing the script
    global.devicePixelRatio = global.devicePixelRatio || 1;
    const canvasEl = document.getElementById('weatherCanvas');
    if(canvasEl){
      canvasEl.getContext = function(){
        const noop = ()=>{};
        return { scale: noop, clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop, arc: noop, fill: noop, createLinearGradient: ()=>({ addColorStop: noop }), createRadialGradient: ()=>({ addColorStop: noop }), fillRect: noop, ellipse: noop, restore: noop, save: noop };
      };
    }
    // run script.js in the current jsdom environment so timers and DOM APIs exist
    const moduleFake = { exports: {} };
    const fn = new Function('module','exports','require','window','document','devicePixelRatio', scriptContent + '\nreturn module.exports;');
    const exported = fn(moduleFake, moduleFake.exports, require, window, document, 1) || moduleFake.exports;
    global.reverseGeocode = exported.reverseGeocode;
    global.showToast = exported.showToast;
    global.hideToast = exported.hideToast;
});

describe('reverseGeocode & toast', ()=>{
  test('reverseGeocode returns correct place when fetch returns data', async ()=>{
    // mock fetch
    global.fetch = jest.fn(async (url)=>{
      return { ok:true, json: async ()=> [{ name:'JestCity', state:'JS', country:'JT' }] };
    });
    // ensure an API key exists so getApiKey() does not open settings and return null
    localStorage.setItem('OPENWEATHER_API_KEY','fake-key');
    const name = await global.reverseGeocode(1.2,3.4);
    expect(name).toMatch(/JestCity/);
  });

  test('showToast creates DOM nodes and live region', async ()=>{
    // ensure clean DOM
    document.body.innerHTML = '';
    showToast('Hello from test', 2000);
    // wait briefly for creation
    await new Promise(r=>setTimeout(r,100));
    const t = document.getElementById('appToast');
    const live = document.getElementById('appToastLive');
    expect(t).not.toBeNull();
    expect(live).not.toBeNull();
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(t.querySelector('.msg').textContent).toBe('Hello from test');
  });
});